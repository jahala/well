// The owner's budgets: the exact shape of budgets.json, and the limits each budget sets. Pure.
import { micro } from "./money.ts";

export interface Budget {
  period: "month";
  cap_usd: number;
  /** The most a budget may spend in the 24 hours before a reserve; derived from the cap when absent. */
  day_usd?: number;
  /** The most it may spend in the 7 days before a reserve; derived from the cap when absent. */
  week_usd?: number;
}

/**
 * The shape this copy reads, which budgets.json may name as its `format`. It changes with the
 * budgets' fields, so an older copy meeting a newer file says which of the two to update.
 */
export const BUDGETS_FORMAT = "well-budgets/2";

const AMOUNTS = ["cap_usd", "day_usd", "week_usd"] as const;
const FIELDS: ReadonlySet<string> = new Set(["period", ...AMOUNTS]);

export type ParsedBudgets = { ok: true; budgets: Map<string, Budget> } | { ok: false; problem: string };

const wrong = (problem: string): ParsedBudgets => ({ ok: false, problem });
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

/** A budgets file's budgets by name, or what is wrong with its text. */
export function parseBudgets(text: string): ParsedBudgets {
  let all: unknown;
  try {
    all = JSON.parse(text);
  } catch {
    return wrong("is not valid JSON");
  }
  if (!isObject(all)) return wrong("must be an object of budgets by name");
  const { format = BUDGETS_FORMAT, ...entries } = all;
  if (format !== BUDGETS_FORMAT) return wrong(`names the format ${JSON.stringify(format)}, and this copy of well reads ${BUDGETS_FORMAT}: update whichever is older`);
  const budgets = new Map<string, Budget>();
  for (const [name, entry] of Object.entries(entries)) {
    if (!isObject(entry)) return wrong(`${name} must be an object`);
    const unknown = Object.keys(entry).find((field) => !FIELDS.has(field));
    if (unknown !== undefined) return wrong(`${name} has an unknown field ${unknown}: either it is mistyped, or the file is newer than this copy of well, which reads ${BUDGETS_FORMAT}`);
    if (entry.period !== "month") return wrong(`${name}.period must be "month"`);
    const budget: Budget = { period: "month", cap_usd: 0 };
    for (const field of AMOUNTS) {
      const value = entry[field];
      if (value === undefined && field !== "cap_usd") continue;
      if (typeof value !== "number" || !Number.isFinite(value)) return wrong(`${name}.${field} must be a number`);
      if (value < 0) return wrong(`${name}.${field} must be a number of dollars at least 0`);
      budget[field] = value;
    }
    budgets.set(name, budget);
  }
  return { ok: true, budgets };
}

/** A budget's three limits, in millionths. */
export interface Limits {
  month: number;
  week: number;
  day: number;
}

/**
 * The limits a reserve must fit. A budget's own day_usd and week_usd win; without them a day is the
 * cap times 3/30 and a week the cap times 1.5/4, rounded down to the millionth: three times an even
 * day's share, and one and a half times an even week's (the umbrella's vector, `pacing`).
 */
export function limitsOf(budget: Budget): Limits {
  const month = micro(budget.cap_usd);
  return {
    month,
    week: budget.week_usd !== undefined ? micro(budget.week_usd) : Math.floor((month * 3) / 8),
    day: budget.day_usd !== undefined ? micro(budget.day_usd) : Math.floor((month * 3) / 30),
  };
}
