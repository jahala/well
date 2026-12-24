// The shared spending ledger: one door for every paid call on a budget. The contract is
// jahala/plotplot:contracts/ledger.md. This file holds what the command calls; the rule it applies is
// src/ledger/rule.ts. Clients call the `well` command and never copy this folder. The folder, the
// moment and the tool are arguments, and a fault in the files throws, while a refusal is a value.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { limitsOf } from "./budgets.ts";
import { appendLine, budgetsWithLedger, monthFile, monthsOf, readBudget, readBudgets, readBytes, sizeOf } from "./files.ts";
import { parseLedger, periodOf, writeProblem, type LedgerLine, type Parsed, type ReleaseWhy } from "./lines.ts";
import { underLock } from "./lock.ts";
import { dollars, micro } from "./money.ts";
import { DAY_MINUTES, decide, heldIn, judgeMonth, settledWithin, WEEK_MINUTES, type Decision, type Judged } from "./rule.ts";
import { saveState, standingAt } from "./totals.ts";

const LOCK_WAIT_MS = 30_000;

export type NoBudget = { ok: false; reason: "no-budget" };
export type Locked = { ok: false; reason: "locked" };
const NO_BUDGET: NoBudget = { ok: false, reason: "no-budget" };
const LOCKED: Locked = { ok: false, reason: "locked" };

export type AppendRequest = {
  dir: string;
  budget: string;
  tool: string;
  key: string;
  at: string;
  lockWaitMs?: number;
} & ({ event: "reserve" | "settle"; usd: number } | { event: "release"; why: ReleaseWhy });

export type Appended = Decision | NoBudget | Locked;

/** Writes one event if the rule allows it, under the lock. */
export function appendEvent(request: AppendRequest): Appended {
  const { dir, budget, tool, key, at, lockWaitMs = LOCK_WAIT_MS } = request;
  const period = periodOf(at);
  const line: LedgerLine = { at, budget, period, tool, key, event: request.event, usd: request.event === "release" ? 0 : request.usd };
  if (request.event === "release") line.why = request.why;
  const problem = writeProblem(line);
  if (problem !== null) throw new Error(problem);
  const set = readBudget(dir, budget);
  if (!set) return NO_BUDGET;
  if (line.event === "reserve") line.cap_usd = set.cap_usd;
  const file = monthFile(dir, budget, period);
  mkdirSync(path.dirname(file), { recursive: true });
  const decision = underLock(file, lockWaitMs, () => {
    const { totals, advanced } = standingAt(dir, budget, period);
    // The state is saved before the event is written, so nothing can fail once the event stands: a
    // caller told of a fault knows its event was not written.
    if (advanced) saveState(dir, budget, advanced);
    const decided = decide(totals, line, limitsOf(set));
    if (decided.ok) appendLine(file, line);
    return decided;
  });
  return decision ?? LOCKED;
}

export interface Status {
  ok: true;
  budget: string;
  period: string;
  spent_usd: number;
  held_usd: number;
  cap_usd: number;
  day: { spent_usd: number; limit_usd: number };
  week: { spent_usd: number; limit_usd: number };
  /** Lines that are not whole events; present only when there are some, so a person can look. */
  torn_lines?: number;
}

/** A budget's spent, held and limits for one period. It writes nothing. */
export function readStatus(request: { dir: string; budget: string; period: string; at: string; lockWaitMs?: number }): Status | NoBudget | Locked {
  const { dir, budget, period, at, lockWaitMs = LOCK_WAIT_MS } = request;
  const set = readBudget(dir, budget);
  if (!set) return NO_BUDGET;
  const limits = limitsOf(set);
  const answer = (spent: number, held: number, day: number, week: number): Status => ({
    ok: true,
    budget,
    period,
    spent_usd: dollars(spent),
    held_usd: dollars(held),
    cap_usd: set.cap_usd,
    day: { spent_usd: dollars(day), limit_usd: dollars(limits.day) },
    week: { spent_usd: dollars(week), limit_usd: dollars(limits.week) },
  });
  const newest = monthsOf(dir, budget).at(-1);
  if (newest === undefined) return answer(0, 0, 0, 0);
  // An older month is read whole, so it is read under its own lock, where no writer waits for it.
  const guarded = monthFile(dir, budget, period < newest ? period : newest);
  const standing = underLock(guarded, lockWaitMs, () => standingAt(dir, budget, period));
  if (!standing) return LOCKED;
  const { totals, torn } = standing;
  const status = answer(totals.spent[period] ?? 0, heldIn(totals), settledWithin(totals.recent, at, DAY_MINUTES).spent, settledWithin(totals.recent, at, WEEK_MINUTES).spent);
  return torn > 0 ? { ...status, torn_lines: torn } : status;
}

/**
 * One month's lines, or null when the lock keeps the reader out. Only the file's length is taken
 * under the lock: a ledger is append-only, so the lines up to it never change, and no writer waits
 * while a large month is read.
 */
function readMonth(dir: string, budget: string, period: string, lockWaitMs: number): Parsed | null {
  const file = monthFile(dir, budget, period);
  const size = underLock(file, lockWaitMs, () => sizeOf(file));
  return size === null ? null : parseLedger(readBytes(file, 0, size).toString("utf8"));
}

export interface Spend {
  ok: true;
  budget: string;
  /** Present when the answer counts one tool alone. */
  tool?: string;
  since: string;
  /** Settled since the moment. */
  spent_usd: number;
  /** Reserved since the moment, and still open. */
  held_usd: number;
  /** How many calls settled since the moment. */
  calls: number;
  /** Lines of those months that are not whole events; present only when there are some. */
  torn_lines?: number;
}

/** What a budget, or one tool on it, spent and holds since a moment. It writes nothing. */
export function readSpend(request: { dir: string; budget: string; tool?: string; since: string; lockWaitMs?: number }): Spend | NoBudget | Locked {
  const { dir, budget, tool, since, lockWaitMs = LOCK_WAIT_MS } = request;
  if (!readBudget(dir, budget)) return NO_BUDGET;
  const from = Date.parse(since);
  const open = new Map<string, number>();
  let spent = 0;
  let calls = 0;
  let torn = 0;
  for (const period of monthsOf(dir, budget).filter((month) => month >= periodOf(since))) {
    const month = readMonth(dir, budget, period, lockWaitMs);
    if (!month) return LOCKED;
    torn += month.torn;
    for (const line of month.lines) {
      if (Date.parse(line.at) < from) continue;
      const counted = tool === undefined || line.tool === tool;
      if (line.event !== "reserve") open.delete(line.key);
      else if (counted) open.set(line.key, micro(line.usd));
      if (line.event === "settle" && counted) {
        spent += micro(line.usd);
        calls += 1;
      }
    }
  }
  const held = [...open.values()].reduce((sum, usd) => sum + usd, 0);
  return { ok: true, budget, ...(tool === undefined ? {} : { tool }), since, spent_usd: dollars(spent), held_usd: dollars(held), calls, ...(torn > 0 ? { torn_lines: torn } : {}) };
}

/**
 * Every settle and release of a month, as the ledger holds them, for one budget or for all: what a
 * wider ledger takes in to total spending across machines. It says how many lines it skipped because
 * they are not whole events.
 */
export function readClosed(request: { dir: string; budget?: string; period: string; lockWaitMs?: number }): { ok: true; lines: LedgerLine[]; torn: number } | NoBudget | Locked {
  const { dir, budget, period, lockWaitMs = LOCK_WAIT_MS } = request;
  const recorded = budgetsWithLedger(dir);
  if (budget !== undefined && !recorded.includes(budget) && !readBudget(dir, budget)) return NO_BUDGET;
  const lines: LedgerLine[] = [];
  let torn = 0;
  for (const name of recorded) {
    if ((budget !== undefined && name !== budget) || !monthsOf(dir, name).includes(period)) continue;
    const month = readMonth(dir, name, period, lockWaitMs);
    if (!month) return LOCKED;
    torn += month.torn;
    for (const line of month.lines) if (line.event !== "reserve") lines.push(line);
  }
  return { ok: true, lines, torn };
}

export type Breach = { budget: string; period: string } & Omit<Judged, "breach">;

export interface Breaches {
  /** True when no month breached. */
  ok: boolean;
  periods: number;
  breaches: Breach[];
}

/**
 * Every month of every ledger that breached, by judgeMonth(), which must never happen. A charge may
 * exceed its estimate, so a settle can pass the cap that its reservation fit under. A budget the owner
 * has since removed has no cap today, so a month of it that carries none is judged by the last cap its
 * ledger names, and one before any cap was named cannot be judged.
 */
export function readBreaches(request: { dir: string; lockWaitMs?: number }): Breaches | Locked {
  const { dir, lockWaitMs = LOCK_WAIT_MS } = request;
  const budgets = readBudgets(dir);
  const breaches: Breach[] = [];
  let periods = 0;
  for (const budget of budgetsWithLedger(dir)) {
    const today = budgets.get(budget)?.cap_usd;
    let lastNamed: number | undefined;
    for (const period of monthsOf(dir, budget)) {
      const month = readMonth(dir, budget, period, lockWaitMs);
      if (!month) return LOCKED;
      periods += 1;
      const { breach, ...judged } = judgeMonth(month.lines, today ?? lastNamed ?? Infinity);
      if (judged.cap_from === "ledger") lastNamed = judged.cap_usd;
      if (breach) breaches.push({ budget, period, ...judged, cap_from: today === undefined ? "ledger" : judged.cap_from });
    }
  }
  return { ok: breaches.length === 0, periods, breaches };
}
