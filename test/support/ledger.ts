// What the ledger's tests share: the umbrella's vector, a ledger folder under WELL_TMP, and the sums
// of a ledger counted without well's own code, to hold its answers against.
import type { TestContext } from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { monthFile, monthsOf } from "../../src/ledger/files.ts";
import { appendEvent, type Appended, type AppendRequest } from "../../src/ledger/ledger.ts";
import type { EventKind, LedgerLine, ReleaseWhy } from "../../src/ledger/lines.ts";
import type { Held, Judged } from "../../src/ledger/rule.ts";
import { scratchRoot } from "./scratch.ts";

/** An event as the vector writes it, before it has a folder and a budget. */
export interface VectorEvent {
  tool: string;
  event: EventKind;
  key: string;
  usd: number;
  why?: ReleaseWhy;
  unpriced?: true;
}
export interface Step extends VectorEvent {
  owner_sets_cap_usd?: number;
  writes?: { cap_usd: number };
  expect: string;
  because: string;
}
interface Limited {
  cap_usd: number;
  day_usd?: number;
  week_usd?: number;
}
interface Case {
  because: string;
  lines: LedgerLine[];
  event: VectorEvent & { at: string };
  expect: string;
}
interface Vector extends Required<Limited> {
  budget: string;
  period: string;
  steps: Step[];
  breaches: {
    after_steps: { today_cap_usd: number; expect: Judged; because: string };
    months: { because: string; today_cap_usd: number; lines: LedgerLine[]; expect: Judged }[];
  };
  across_months: { cases: (Case & Limited)[] };
  unpriced: { cases: (Case & Limited)[] };
  pacing: { cases: (Case & { budget: Limited })[] };
}

export const fixtures = path.join(import.meta.dirname, "..", "fixtures");
export const vector = JSON.parse(readFileSync(path.join(fixtures, "ledger-vector.json"), "utf8")) as Vector;

/** A request key made of one hex digit, so a test can name its requests a, b, c. */
export const key = (digit: string): string => digit.repeat(64);

/** The steps' budget: its cap, with the day and week limits the vector declares beside it. */
export const stepsBudget = (capUsd: number) => ({ [vector.budget]: { period: "month", cap_usd: capUsd, day_usd: vector.day_usd, week_usd: vector.week_usd } });

/** A budget for a check that is not about pacing: its day and week limits are its cap, so only the month binds. */
export const unpaced = (capUsd: number) => ({ period: "month", cap_usd: capUsd, day_usd: capUsd, week_usd: capUsd });

export const setBudgets = (dir: string, budgets: object): void => writeFileSync(path.join(dir, "budgets.json"), JSON.stringify(budgets));

/** A ledger folder under WELL_TMP, removed when the test ends. */
export function ledgerFolder(t: TestContext, budgets?: object): string {
  const dir = mkdtempSync(path.join(scratchRoot(), "ledger-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  if (budgets) setBudgets(dir, budgets);
  return dir;
}

/** Sends one of the vector's events through the library. A release without a reason is a person's. */
export function send({ at, ...where }: { dir: string; budget?: string; at: string; lockWaitMs?: number }, { tool, event, key, usd, why = "reconciled", unpriced }: VectorEvent): Appended {
  const closing = event === "release" ? { event, why } : event === "settle" ? { event, usd, unpriced } : { event, usd };
  const request: AppendRequest = { budget: vector.budget, ...where, now: () => at, tool, key, ...closing };
  return appendEvent(request);
}

export const outcome = (answer: Appended): string => (answer.ok ? "allow" : `refuse:${answer.reason}`);

/** Writes lines straight into their month files, as another client would. */
export function writeLines(dir: string, lines: readonly object[], budget = vector.budget): void {
  mkdirSync(path.join(dir, budget), { recursive: true });
  const byMonth = Map.groupBy(lines as readonly LedgerLine[], (line) => line.period);
  for (const [period, month] of byMonth) writeFileSync(monthFile(dir, budget, period), month.map((line) => `${JSON.stringify(line)}\n`).join(""), { flag: "a" });
}

export function ledgerText(dir: string, period: string, budget = vector.budget): string {
  return monthsOf(dir, budget).includes(period) ? readFileSync(monthFile(dir, budget, period), "utf8") : "";
}

/** Every whole line of a budget's ledger, in every month, read without well's own parser. */
export function ledgerLines(dir: string, budget = vector.budget): LedgerLine[] {
  return monthsOf(dir, budget).flatMap((period) =>
    ledgerText(dir, period, budget)
      .split("\n")
      .filter((line) => line.endsWith("}"))
      .map((line) => JSON.parse(line) as LedgerLine),
  );
}

/** Spent and held in whole millionths, and what is open and whose, counted straight from the lines. */
export function sums(lines: readonly LedgerLine[], period: string): { spent: number; held: number; open: [string, Held][] } {
  const open = new Map<string, Held>();
  let spent = 0;
  for (const line of lines.filter((l) => l.period <= period)) {
    const usd = Math.round(line.usd * 1e6);
    if (line.event === "reserve") open.set(line.key, { usd, tool: line.tool, free: line.cap_usd === 0 });
    else open.delete(line.key);
    if (line.event === "settle" && line.period === period) spent += usd;
  }
  return { spent, held: [...open.values()].reduce((n, v) => n + v.usd, 0), open: [...open].sort() };
}
