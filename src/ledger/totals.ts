// The running totals, kept in <budget>/state.json so a decision folds in only the lines written
// since the last one, instead of rereading every month. The state is derived from the ledger and
// nothing else: for each month file it records how many bytes it has folded, and it holds what those
// bytes add up to. A writer that never touches it is still counted, because the next decision folds
// whatever follows the recorded position. When the state is missing or cannot be read, or a month
// older than the newest one grew, or a file shrank, it is rebuilt from the whole ledger, which gives
// the same totals. Only bytes up to the last newline are folded; a trailing partial line is read each
// time, until a writer completes or terminates it.
//
// Every copy of well on the machine shares this file, whatever its version. A copy that finds another
// STATE_VERSION rebuilds, so a new version makes old and new copies rebuild in turns, each decision
// rereading the whole ledger, until every copy is updated (docs/engineering.md).
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { monthFile, readBytes, sizesOf } from "./files.ts";
import { parseLedger } from "./lines.ts";
import { countable } from "./money.ts";
import { addLines, noTotals, prune, type Held, type Totals } from "./rule.ts";

const STATE_VERSION = 4;

/** The state as the file holds it. */
interface StateFile {
  version: typeof STATE_VERSION;
  /** Bytes folded, by month file name. */
  files: Record<string, number>;
  spent: Record<string, number>;
  open: Record<string, Held>;
  recent: Record<string, number>;
  unpriced: Totals["unpriced"];
  torn: number;
}

interface State {
  files: Record<string, number>;
  totals: Totals;
  torn: number;
}

/** What a budget's ledger adds up to at one moment. */
export interface Standing {
  totals: Totals;
  /** Lines that are not whole events. */
  torn: number;
  /** The state to save when this reading folded new lines, or null when the saved one is current. */
  advanced: State | null;
}

const stateFile = (dir: string, budget: string): string => path.join(dir, budget, "state.json");
const emptyState = (): State => ({ files: {}, totals: noTotals(), torn: 0 });

const isSums = (value: unknown): value is Record<string, number> => value !== null && typeof value === "object" && Object.values(value).every(countable);

const isHeld = (value: unknown): value is Held => {
  const held = value as Partial<Held> | null;
  return typeof held === "object" && held !== null && countable(held.usd) && typeof held.tool === "string" && typeof held.free === "boolean";
};
const isOpen = (value: unknown): value is Record<string, Held> => value !== null && typeof value === "object" && Object.values(value).every(isHeld);

/**
 * The saved state, or an empty one to rebuild from. Every value is checked, because a sum that is not
 * a number would read as nothing spent.
 */
function loadState(file: string): State {
  if (!existsSync(file)) return emptyState();
  try {
    const { version, files, spent, open, recent, unpriced, torn } = JSON.parse(readFileSync(file, "utf8")) as Partial<StateFile>;
    if (version === STATE_VERSION && isSums(files) && isSums(spent) && isOpen(open) && isSums(recent) && isSums(unpriced?.spent) && isSums(unpriced.recent) && countable(torn)) {
      return { files, totals: { spent, open: new Map(Object.entries(open)), recent, unpriced }, torn };
    }
  } catch {
    // An unreadable state is rebuilt from the ledger.
  }
  return emptyState();
}

/** Saves the state through a rename. Call it under the lock: one writer at a time, so one temporary name is enough. */
export function saveState(dir: string, budget: string, { files, totals, torn }: State): void {
  const file = stateFile(dir, budget);
  const state: StateFile = { version: STATE_VERSION, files, spent: totals.spent, open: Object.fromEntries(totals.open), recent: totals.recent, unpriced: totals.unpriced, torn };
  writeFileSync(`${file}.tmp`, JSON.stringify(state));
  renameSync(`${file}.tmp`, file);
}

/** Folds what every month file gained into the state. Null when the state must be rebuilt from nothing. */
function fold(state: State, dir: string, budget: string, sizes: ReadonlyMap<string, number>): { advanced: boolean } | null {
  const newest = Object.keys(state.files).sort().at(-1);
  let advanced = false;
  for (const [period, size] of sizes) {
    const file = monthFile(dir, budget, period);
    const name = path.basename(file);
    const done = state.files[name] ?? 0;
    if (size < done) return null;
    if (size === done) continue;
    if (newest !== undefined && name < newest) return null;
    const bytes = readBytes(file, done, size);
    const whole = bytes.lastIndexOf(0x0a) + 1;
    if (whole === 0) continue;
    const { lines, torn } = parseLedger(bytes.subarray(0, whole).toString("utf8"));
    addLines(state.totals, period, lines);
    state.totals.recent = prune(state.totals.recent);
    state.totals.unpriced.recent = prune(state.totals.unpriced.recent);
    state.torn += torn;
    state.files[name] = done + whole;
    advanced = true;
  }
  return { advanced };
}

/** Totals from the last whole line on: what the state holds, plus each file's trailing partial line. */
function withTails(state: State, dir: string, budget: string, sizes: ReadonlyMap<string, number>): { totals: Totals; torn: number } {
  const { spent, open, recent, unpriced } = state.totals;
  const totals: Totals = { spent: { ...spent }, open: new Map(open), recent: { ...recent }, unpriced: { spent: { ...unpriced.spent }, recent: { ...unpriced.recent } } };
  let torn = state.torn;
  for (const [period, size] of sizes) {
    const file = monthFile(dir, budget, period);
    const tail = parseLedger(readBytes(file, state.files[path.basename(file)] ?? 0, size).toString("utf8"));
    addLines(totals, period, tail.lines);
    torn += tail.torn;
  }
  return { totals, torn };
}

/**
 * What a budget's ledger adds up to for a period: spent in it, every open reservation of any age, and
 * the lines that are not events. A period older than the newest month is reread whole, as the ledger
 * stood then. It writes nothing. Call it under the budget's lock; an older period may instead be read
 * outside it, from the sizes taken under it, because a ledger is append-only.
 */
export function standingAt(dir: string, budget: string, period: string, sizes: ReadonlyMap<string, number> = sizesOf(dir, budget)): Standing {
  const upTo = new Map([...sizes].filter(([month]) => month <= period));
  if (upTo.size < sizes.size) return { ...withTails(emptyState(), dir, budget, upTo), advanced: null };
  let state = loadState(stateFile(dir, budget));
  let folded = fold(state, dir, budget, sizes);
  if (!folded) {
    state = emptyState();
    folded = fold(state, dir, budget, sizes);
  }
  return { ...withTails(state, dir, budget, sizes), advanced: folded?.advanced ? state : null };
}
