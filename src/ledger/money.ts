// Amounts: dollars at the edges, whole millionths inside, so a sum of cents never fails on rounding.

/** The largest amount one event may carry: a million dollars, far below where millionths lose precision. */
export const MAX_USD = 1_000_000;

/** Dollars as whole millionths. */
export const micro = (usd: number): number => Math.round(usd * 1e6);

/** Millionths as dollars. */
export const dollars = (micros: number): number => micros / 1e6;

/** An amount a reader counts: the contract sets no most, so another client may have written more than MAX_USD. */
export const countable = (value: unknown): value is number => typeof value === "number" && value >= 0 && Number.isFinite(value);

/** An amount well itself may write. */
export const holdable = (usd: number): boolean => countable(usd) && usd <= MAX_USD;

/**
 * Dollars written as a plain decimal with at most six places, the millionths the ledger counts, and
 * at most MAX_USD; null for anything else. The one check for an amount given as text, by the command
 * and by a child's charge file.
 */
export function parseDollars(text: string): number | null {
  if (!/^\d{1,7}(\.\d{1,6})?$/.test(text)) return null;
  const usd = Number(text);
  return usd <= MAX_USD ? usd : null;
}
