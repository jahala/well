// One ledger line: its shape (jahala/plotplot:contracts/ledger.schema.json), what a client may write,
// and what a reader accepts. Everything here is pure.
import { countable, holdable, MAX_USD } from "./money.ts";

const EVENT_KINDS = ["reserve", "settle", "release"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const RELEASE_WHYS = ["not-sent", "refused", "reconciled"] as const;
export type ReleaseWhy = (typeof RELEASE_WHYS)[number];

export interface LedgerLine {
  at: string;
  budget: string;
  /** The month the line's file is named for, such as 2026-10. */
  period: string;
  tool: string;
  key: string;
  event: EventKind;
  usd: number;
  /** On a release only. */
  why?: ReleaseWhy;
  /** On a reserve: the cap the decision compared against. Lines written before reserves carried it lack it. */
  cap_usd?: number;
  /** On a settle only: nobody could price the call, so usd repeats the reservation's estimate. */
  unpriced?: true;
}

export const periodOf = (at: string): string => at.slice(0, 7);
export const isPeriod = (text: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(text);

/** A request's sha256, as 64 lowercase hex digits. */
export const isKey = (text: string): boolean => /^[0-9a-f]{64}$/.test(text);

/** A budget's or a tool's name. */
export const isName = (text: string): boolean => /^[a-z][a-z0-9-]*$/.test(text);

/** A moment in UTC, written as toISOString() writes it, on a day the calendar has. */
export function isMoment(at: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(at)) return false;
  const date = new Date(at);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 19) === at.slice(0, 19);
}

/** Why an event may not be written, or null when it may. Its moment is checked apart, once it is known. */
export function writeProblem(line: Pick<LedgerLine, "usd" | "key" | "budget" | "tool">): string | null {
  if (!holdable(line.usd)) return `an amount of ${line.usd} dollars cannot be held in the ledger; it must be from 0 to ${MAX_USD}`;
  if (!isKey(line.key)) return "a key must be the request's sha256 as 64 lowercase hex digits";
  for (const name of [line.budget, line.tool]) {
    if (!isName(name)) return `a budget's or a tool's name must be lowercase letters, digits and dashes, starting with a letter, not ${name}`;
  }
  return null;
}

/**
 * True when a parsed line carries everything a decision reads. A line that names no known event, or
 * whose amount is not a number, must not be counted: an amount that is not a number makes every
 * later sum compare as within the cap.
 */
function isEvent(value: unknown): value is LedgerLine {
  if (value === null || typeof value !== "object") return false;
  const line = value as Partial<Record<keyof LedgerLine, unknown>>;
  return (
    EVENT_KINDS.some((kind) => kind === line.event) &&
    typeof line.key === "string" &&
    countable(line.usd) &&
    typeof line.at === "string" &&
    !Number.isNaN(Date.parse(line.at))
  );
}

export interface Parsed {
  lines: LedgerLine[];
  /** How many lines are not whole events. */
  torn: number;
}

/**
 * A ledger file's events, and how many of its lines are not events. A writer that died mid-append
 * leaves a torn last line; it never returned an answer, so its caller never sent the call, and the
 * line is skipped and counted, never rewritten.
 */
export function parseLedger(text: string): Parsed {
  const lines: LedgerLine[] = [];
  let torn = 0;
  for (const raw of text.split("\n")) {
    if (raw === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      torn += 1;
      continue;
    }
    if (isEvent(parsed)) lines.push(parsed);
    else torn += 1;
  }
  return { lines, torn };
}
