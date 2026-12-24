// The rule: what a ledger's lines add up to, and whether one more event is allowed. Its home is the
// umbrella's vector (jahala/plotplot:contracts/fixtures/ledger/vector.json), copied whole as
// test/fixtures/ledger-vector.json. Everything here is pure, in millionths of a dollar.
import type { Limits } from "./budgets.ts";
import { periodOf, type LedgerLine } from "./lines.ts";
import { dollars, micro } from "./money.ts";

/** An open reservation. */
export interface Held {
  /** Its estimate. */
  usd: number;
  /** The tool that made it, which alone may close it; empty when its line names none. */
  tool: string;
  /** Made under a cap of 0, so its call cannot have been charged. A line that carries no cap was not. */
  free: boolean;
}

export interface Totals {
  /** Settled per period. */
  spent: Record<string, number>;
  /** Every open reservation, by key: a reserve with no later settle or release, in any month. */
  open: Map<string, Held>;
  /** Settled per minute, by the minute's index since 1970, for the day and the week. */
  recent: Record<string, number>;
  /** How many of those settles nobody could price, per period and per minute. */
  unpriced: { spent: Record<string, number>; recent: Record<string, number> };
}

export const noTotals = (): Totals => ({ spent: {}, open: new Map(), recent: {}, unpriced: { spent: {}, recent: {} } });

const add = (sums: Record<string, number>, at: string | number, amount: number): void => {
  sums[at] = (sums[at] ?? 0) + amount;
};

/** Adds one month's lines to the totals, in the order they were written. */
export function addLines(totals: Totals, period: string, lines: readonly LedgerLine[]): void {
  for (const line of lines) {
    if (line.event === "reserve") totals.open.set(line.key, { usd: micro(line.usd), tool: typeof line.tool === "string" ? line.tool : "", free: line.cap_usd === 0 });
    else totals.open.delete(line.key);
    if (line.event !== "settle") continue;
    const minute = minuteOf(line.at);
    add(totals.spent, period, micro(line.usd));
    add(totals.recent, minute, micro(line.usd));
    if (!line.unpriced) continue;
    add(totals.unpriced.spent, period, 1);
    add(totals.unpriced.recent, minute, 1);
  }
}

/** Everything held by open reservations. */
export function heldIn(totals: Totals): number {
  let held = 0;
  for (const { usd } of totals.open.values()) held += usd;
  return held;
}

export const DAY_MINUTES = 1_440;
export const WEEK_MINUTES = 7 * DAY_MINUTES;
const minuteOf = (at: string): number => Math.floor(Date.parse(at) / 60_000);

/**
 * What was settled in the window of whole minutes up to and including a moment's minute, and the
 * oldest minute with a charge in it. The umbrella's contract counts windows by the minute, so a
 * client keeps one sum per minute instead of every settle.
 */
export function settledWithin(recent: Record<string, number>, at: string, minutes: number): { sum: number; oldest: number | null } {
  const last = minuteOf(at);
  let sum = 0;
  let oldest: number | null = null;
  for (const [index, amount] of Object.entries(recent)) {
    const minute = Number(index);
    if (minute <= last - minutes || minute > last) continue;
    sum += amount;
    if (amount > 0 && (oldest === null || minute < oldest)) oldest = minute;
  }
  return { sum, oldest };
}

/** Keeps the minutes the day and the week can still reach: eight days before the newest settle. */
export function prune(recent: Totals["recent"]): Totals["recent"] {
  const minutes = Object.entries(recent);
  const newest = minutes.reduce((max, [minute]) => Math.max(max, Number(minute)), 0);
  return Object.fromEntries(minutes.filter(([minute]) => Number(minute) > newest - WEEK_MINUTES - DAY_MINUTES));
}

export type LimitMissed = "cap" | "cap-week" | "cap-day";

export type Decision =
  | { ok: true }
  | {
      ok: false;
      reason: LimitMissed;
      /** The most a reserve could hold now, under the month, the week and the day together. */
      fits_usd: number;
      /** For a week or a day with charges in it: when its oldest charge leaves the window. */
      frees_at?: string;
    }
  | { ok: false; reason: "unsettled" | "no-reservation" | "not-yours" | "unpriced" };

export type Event = Pick<LedgerLine, "event" | "tool" | "key" | "usd" | "at" | "why" | "unpriced">;

/**
 * Decides a settle or a release. Only the tool that reserved a call knows what became of it, so only
 * that tool may close it, or a person who checked the bill. A call nobody can price is settled at its
 * own estimate, and one estimated at 0 on a budget that charges waits for a person, because 0 would
 * be a guess.
 */
function decideClosing(held: Held | undefined, event: Event): Decision {
  if (!held) return { ok: false, reason: "no-reservation" };
  if (event.why !== "reconciled" && event.tool !== held.tool) return { ok: false, reason: "not-yours" };
  if (event.unpriced && (micro(event.usd) !== held.usd || (held.usd === 0 && !held.free))) return { ok: false, reason: "unpriced" };
  return { ok: true };
}

/**
 * Decides one event against what the ledger adds up to. A reserve must fit the month, the week and
 * the day: spent in each, plus every open reservation, plus its estimate. Refused, it names the first
 * it misses, in that order.
 */
export function decide(totals: Totals, event: Event, limits: Limits): Decision {
  if (event.event !== "reserve") return decideClosing(totals.open.get(event.key), event);
  if (totals.open.has(event.key)) return { ok: false, reason: "unsettled" };
  const held = heldIn(totals);
  const week = settledWithin(totals.recent, event.at, WEEK_MINUTES);
  const day = settledWithin(totals.recent, event.at, DAY_MINUTES);
  const checks: { reason: LimitMissed; room: number; freesMinute: number | null }[] = [
    { reason: "cap", room: limits.month - (totals.spent[periodOf(event.at)] ?? 0) - held, freesMinute: null },
    { reason: "cap-week", room: limits.week - week.sum - held, freesMinute: week.oldest === null ? null : week.oldest + WEEK_MINUTES },
    { reason: "cap-day", room: limits.day - day.sum - held, freesMinute: day.oldest === null ? null : day.oldest + DAY_MINUTES },
  ];
  const missed = checks.find((check) => micro(event.usd) > check.room);
  if (!missed) return { ok: true };
  return {
    ok: false,
    reason: missed.reason,
    fits_usd: dollars(Math.max(0, Math.min(...checks.map((check) => check.room)))),
    ...(missed.freesMinute === null ? {} : { frees_at: new Date(missed.freesMinute * 60_000).toISOString() }),
  };
}

export interface Judged {
  spent_usd: number;
  cap_usd: number;
  cap_from: "ledger" | "budgets";
  breach: boolean;
  /** How many of its settles nobody could price; present only when there are some. */
  unpriced_calls?: number;
}

/**
 * Judges one month's lines: it breaches when its settled spend passes the highest cap its reserve
 * lines carry. A month whose reserves carry none, written before reserves carried the cap, is
 * judged against today's cap, and the answer says so.
 */
export function judgeMonth(lines: readonly LedgerLine[], todayCapUsd: number): Judged {
  let spent = 0;
  let unpriced = 0;
  let carried: number | null = null;
  for (const line of lines) {
    if (line.event === "settle") spent += micro(line.usd);
    if (line.event === "settle" && line.unpriced) unpriced += 1;
    if (line.event === "reserve" && line.cap_usd !== undefined) carried = Math.max(carried ?? 0, micro(line.cap_usd));
  }
  const cap = carried ?? micro(todayCapUsd);
  return { spent_usd: dollars(spent), cap_usd: dollars(cap), cap_from: carried === null ? "budgets" : "ledger", breach: spent > cap, ...(unpriced > 0 ? { unpriced_calls: unpriced } : {}) };
}
