// The ledger folder on disk (default ~/.local/share/well):
//   budgets.json                    {"judge": {"period": "month", "cap_usd": 5}}, set by the owner
//   <budget>/<yyyy-mm>.jsonl        one event per line, append-only
//   <budget>/ledger.lock            an empty directory, held only while one writer decides and appends
//   <budget>/state.json             the running totals (src/ledger/totals.ts)
import { appendFileSync, closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import path from "node:path";
import { parseBudgets, type Budget } from "./budgets.ts";

const MONTH_FILE = /^(\d{4}-\d{2})\.jsonl$/;

export const monthFile = (dir: string, budget: string, period: string): string => path.join(dir, budget, `${period}.jsonl`);

/** The months a budget has a ledger file for, oldest first. */
export function monthsOf(dir: string, budget: string): string[] {
  const folder = path.join(dir, budget);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .flatMap((name) => MONTH_FILE.exec(name)?.[1] ?? [])
    .sort();
}

/** What a budget's lock stands beside: `ledger.lock` guards every month, because a decision reads them all. */
export const guarded = (dir: string, budget: string): string => path.join(dir, budget, "ledger");

/** How long each month's file is, oldest month first. */
export const sizesOf = (dir: string, budget: string): Map<string, number> => new Map(monthsOf(dir, budget).map((period) => [period, sizeOf(monthFile(dir, budget, period))]));

/** Every budget with a ledger, by name, whether or not budgets.json still sets it. */
export function budgetsWithLedger(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && monthsOf(dir, entry.name).length > 0)
    .map((entry) => entry.name)
    .sort();
}

/**
 * Every budget the owner set, by name; empty when there is no budgets file. A file that is not
 * exactly the owner's shape is a fault, never a missing budget, so a broken file never reads as a
 * refusal: it throws, and the command turns that into exit 3 with the fault named.
 */
export function readBudgets(dir: string): Map<string, Budget> {
  const file = path.join(dir, "budgets.json");
  if (!existsSync(file)) return new Map();
  const parsed = parseBudgets(readFileSync(file, "utf8"));
  if (!parsed.ok) throw new Error(`budgets.json ${parsed.problem}`);
  return parsed.budgets;
}

/** The budget the owner set, or null when there is none. */
export const readBudget = (dir: string, budget: string): Budget | null => readBudgets(dir).get(budget) ?? null;

export const sizeOf = (file: string): number => statSync(file, { throwIfNoEntry: false })?.size ?? 0;

/** The bytes of a file from one offset up to another. */
export function readBytes(file: string, from: number, to: number): Buffer {
  const fd = openSync(file, "r");
  try {
    const bytes = Buffer.alloc(to - from);
    return bytes.subarray(0, readSync(fd, bytes, 0, bytes.length, from));
  } finally {
    closeSync(fd);
  }
}

/**
 * Appends one value as a line. After a last line torn by a writer that died, it starts on a line of
 * its own, so it is never glued to the fragment; the fragment is left as it was.
 */
export function appendLine(file: string, value: object): void {
  const size = sizeOf(file);
  const torn = size > 0 && readBytes(file, size - 1, size)[0] !== 0x0a;
  appendFileSync(file, `${torn ? "\n" : ""}${JSON.stringify(value)}\n`);
}
