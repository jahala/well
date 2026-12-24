// The shared spending ledger: one door for every paid call on a budget. The contract is
// jahala/plotplot:contracts/ledger.md. This file holds what the command calls; the rule it applies is
// src/ledger/rule.ts. Clients call the `well` command and never copy this folder. The folder, the
// clock and the tool are arguments, and a fault in the files throws, while a refusal is a value.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { limitsOf } from "./budgets.ts";
import { appendLine, budgetsWithLedger, guarded, monthFile, monthsOf, readBudget, readBudgets, readBytes, sizesOf } from "./files.ts";
import { isMoment, parseLedger, periodOf, writeProblem, type LedgerLine, type Parsed, type ReleaseWhy } from "./lines.ts";
import { underLock } from "./lock.ts";
import { dollars, micro } from "./money.ts";
import { DAY_MINUTES, decide, heldIn, judgeMonth, noTotals, settledWithin, WEEK_MINUTES, type Decision, type Judged } from "./rule.ts";
import { saveState, standingAt, type Standing } from "./totals.ts";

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
  /** Read once the lock is held, so a writer that waited counts what was charged meanwhile. */
  now: () => string;
  lockWaitMs?: number;
} & ({ event: "reserve"; usd: number } | { event: "settle"; usd: number; unpriced?: true } | { event: "release"; why: ReleaseWhy });

export type Appended = Decision | NoBudget | Locked;

/** What an event's line holds beside the moment it is decided at. */
function lineOf(request: AppendRequest, capUsd: number): Omit<LedgerLine, "at" | "period"> {
  const { budget, tool, key, event } = request;
  if (event === "release") return { budget, tool, key, event, usd: 0, why: request.why };
  if (event === "reserve") return { budget, tool, key, event, usd: request.usd, cap_usd: capUsd };
  return { budget, tool, key, event, usd: request.usd, ...(request.unpriced ? { unpriced: true } : {}) };
}

/** Writes one event if the rule allows it, under the budget's lock. */
export function appendEvent(request: AppendRequest): Appended {
  const { dir, budget, now, lockWaitMs = LOCK_WAIT_MS } = request;
  const problem = writeProblem(lineOf(request, 0));
  if (problem !== null) throw new Error(problem);
  const set = readBudget(dir, budget);
  if (!set) return NO_BUDGET;
  mkdirSync(path.join(dir, budget), { recursive: true });
  const decision = underLock(guarded(dir, budget), lockWaitMs, () => {
    const at = now();
    if (!isMoment(at)) throw new Error(`an event's moment must be in UTC, such as 2026-10-27T00:00:00.000Z, not ${at}`);
    const period = periodOf(at);
    const line: LedgerLine = { at, period, ...lineOf(request, set.cap_usd) };
    const { totals, advanced } = standingAt(dir, budget, period);
    // The state is saved before the event is written, so nothing can fail once the event stands: a
    // caller told of a fault knows its event was not written.
    if (advanced) saveState(dir, budget, advanced);
    const decided = decide(totals, line, limitsOf(set));
    if (decided.ok) appendLine(monthFile(dir, budget, period), line);
    return decided;
  });
  return decision ?? LOCKED;
}

/** What was settled in a window, its limit, and how many of its calls nobody could price, when some were. */
export interface Window {
  spent_usd: number;
  limit_usd: number;
  unpriced_calls?: number;
}

export interface Status {
  ok: true;
  budget: string;
  period: string;
  spent_usd: number;
  held_usd: number;
  cap_usd: number;
  /** How many of the calls in spent_usd nobody could price; present only when there are some. */
  unpriced_calls?: number;
  day: Window;
  week: Window;
  /** Lines that are not whole events; present only when there are some, so a person can look. */
  torn_lines?: number;
}

const unpricedCalls = (count: number): { unpriced_calls?: number } => (count > 0 ? { unpriced_calls: count } : {});

/** A budget's spent, held and limits for one period. It writes nothing. */
export function readStatus(request: { dir: string; budget: string; period: string; at: string; lockWaitMs?: number }): Status | NoBudget | Locked {
  const { dir, budget, period, at, lockWaitMs = LOCK_WAIT_MS } = request;
  const set = readBudget(dir, budget);
  if (!set) return NO_BUDGET;
  const limits = limitsOf(set);
  const standing = readStanding(dir, budget, period, lockWaitMs);
  if (!standing) return LOCKED;
  const { totals, torn } = standing;
  const window = (minutes: number, limit: number): Window => ({
    spent_usd: dollars(settledWithin(totals.recent, at, minutes).sum),
    limit_usd: dollars(limit),
    ...unpricedCalls(settledWithin(totals.unpriced.recent, at, minutes).sum),
  });
  return {
    ok: true,
    budget,
    period,
    spent_usd: dollars(totals.spent[period] ?? 0),
    held_usd: dollars(heldIn(totals)),
    cap_usd: set.cap_usd,
    ...unpricedCalls(totals.unpriced.spent[period] ?? 0),
    day: window(DAY_MINUTES, limits.day),
    week: window(WEEK_MINUTES, limits.week),
    ...(torn > 0 ? { torn_lines: torn } : {}),
  };
}

/**
 * What a budget adds up to for a period, or null when the lock keeps the reader out. An older month
 * is read whole, so only the files' sizes are taken under the lock, and no writer waits for the rest.
 */
function readStanding(dir: string, budget: string, period: string, lockWaitMs: number): Pick<Standing, "totals" | "torn"> | null {
  if (monthsOf(dir, budget).length === 0) return { totals: noTotals(), torn: 0 };
  const read = underLock(guarded(dir, budget), lockWaitMs, () => {
    const sizes = sizesOf(dir, budget);
    const older = [...sizes.keys()].some((month) => month > period);
    return { sizes, standing: older ? null : standingAt(dir, budget, period, sizes) };
  });
  return read && (read.standing ?? standingAt(dir, budget, period, read.sizes));
}

/**
 * A budget's months as they stand at one moment, each read when it is asked for, or null when the
 * lock keeps the reader out. Only the files' sizes are taken under the lock: a ledger is append-only,
 * so the lines up to them never change, and no writer waits while a large month is read.
 */
function readMonths(dir: string, budget: string, lockWaitMs: number): Map<string, () => Parsed> | null {
  if (monthsOf(dir, budget).length === 0) return new Map();
  const sizes = underLock(guarded(dir, budget), lockWaitMs, () => sizesOf(dir, budget));
  return sizes && new Map([...sizes].map(([period, size]) => [period, () => parseLedger(readBytes(monthFile(dir, budget, period), 0, size).toString("utf8"))]));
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
  /** How many of those nobody could price; present only when there are some. */
  unpriced_calls?: number;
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
  let unpriced = 0;
  let torn = 0;
  const months = readMonths(dir, budget, lockWaitMs);
  if (!months) return LOCKED;
  for (const [period, read] of months) {
    if (period < periodOf(since)) continue;
    const month = read();
    torn += month.torn;
    for (const line of month.lines) {
      if (Date.parse(line.at) < from) continue;
      const counted = tool === undefined || line.tool === tool;
      if (line.event !== "reserve") open.delete(line.key);
      else if (counted) open.set(line.key, micro(line.usd));
      if (line.event === "settle" && counted) {
        spent += micro(line.usd);
        calls += 1;
        if (line.unpriced) unpriced += 1;
      }
    }
  }
  const held = [...open.values()].reduce((sum, usd) => sum + usd, 0);
  return { ok: true, budget, ...(tool === undefined ? {} : { tool }), since, spent_usd: dollars(spent), held_usd: dollars(held), calls, ...unpricedCalls(unpriced), ...(torn > 0 ? { torn_lines: torn } : {}) };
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
    if (budget !== undefined && name !== budget) continue;
    const months = readMonths(dir, name, lockWaitMs);
    if (!months) return LOCKED;
    const month = months.get(period)?.();
    if (!month) continue;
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
    const months = readMonths(dir, budget, lockWaitMs);
    if (!months) return LOCKED;
    for (const [period, read] of months) {
      periods += 1;
      const { breach, ...judged } = judgeMonth(read().lines, today ?? lastNamed ?? Infinity);
      if (judged.cap_from === "ledger") lastNamed = judged.cap_usd;
      if (breach) breaches.push({ budget, period, ...judged, cap_from: today === undefined ? "ledger" : judged.cap_from });
    }
  }
  return { ok: breaches.length === 0, periods, breaches };
}
