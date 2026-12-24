// The owner's budgets.json is read strictly: a limit that is silently ignored never holds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { limitsOf, parseBudgets, type Budget } from "../src/ledger/budgets.ts";

const judge: Budget = { period: "month", cap_usd: 20, day_usd: 4, week_usd: 10 };

test("a budgets file in the owner's shape is read, with or without its format", () => {
  const budgets = new Map<string, Budget>([["judge", judge], ["search", { period: "month", cap_usd: 5 }]]);
  const file = Object.fromEntries(budgets);
  assert.deepEqual(parseBudgets(JSON.stringify(file)), { ok: true, budgets });
  assert.deepEqual(parseBudgets(JSON.stringify({ format: "well-budgets/2", ...file })), { ok: true, budgets });
});

test("a budgets file in any other shape is refused, naming the fault", () => {
  const cases: [string, RegExp][] = [
    ["{not json", /not valid JSON/],
    ["[]", /must be an object/],
    ['{"judge": 5}', /judge must be an object/],
    ['{"judge": {"period": "year", "cap_usd": 50}}', /judge\.period must be "month"/],
    ['{"judge": {"cap_usd": 5}}', /judge\.period must be "month"/],
    ['{"judge": {"period": "month", "cap_usd": "5"}}', /judge\.cap_usd must be a number/],
    ['{"judge": {"period": "month", "cap_usd": true}}', /judge\.cap_usd must be a number/],
    ['{"judge": {"period": "month", "cap_usd": null}}', /judge\.cap_usd must be a number/],
    ['{"judge": {"period": "month"}}', /judge\.cap_usd must be a number/],
    ['{"judge": {"period": "month", "cap_usd": -1}}', /judge\.cap_usd must be a number of dollars at least 0/],
    ['{"judge": {"period": "month", "cap_usd": 5, "hour_usd": 1}}', /judge has an unknown field hour_usd: .*newer than this copy of well, which reads well-budgets\/2/],
    ['{"judge": {"period": "month", "cap_usd": 5, "day_usd": "1"}}', /judge\.day_usd must be a number/],
    ['{"judge": {"period": "month", "cap_usd": 5, "week_usd": -1}}', /judge\.week_usd must be a number of dollars at least 0/],
    ['{"judge": {"period": "month", "cap_usd": 5}, "search": {"period": "week", "cap_usd": 2}}', /search\.period must be "month"/],
    ['{"format": "well-budgets/3", "judge": {"period": "quarter"}}', /names the format "well-budgets\/3", and this copy of well reads well-budgets\/2/],
  ];
  for (const [text, named] of cases) {
    const parsed = parseBudgets(text);
    assert.ok(!parsed.ok, text);
    assert.match(parsed.problem, named, text);
  }
});

test("a budget's own day and week limits win over the ones derived from its cap", () => {
  assert.deepEqual(limitsOf({ period: "month", cap_usd: 20, day_usd: 4, week_usd: 10 }), { month: 20e6, week: 10e6, day: 4e6 });
  assert.deepEqual(limitsOf({ period: "month", cap_usd: 5 }), { month: 5e6, week: 1.875e6, day: 0.5e6 });
});
