// The ledger at the size it will meet. A list spread into one call's arguments fails past about
// 125,000 items, which a busy budget reaches within a month or two.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { appendEvent, readBreaches } from "../src/ledger/ledger.ts";
import type { LedgerLine } from "../src/ledger/lines.ts";
import { key, ledgerFolder, outcome, unpaced, writeLines } from "./support/ledger.ts";

test("a month of 150,000 calls, and totals rebuilt from 150,000 busy minutes, are read whole", (t) => {
  const dir = ledgerFolder(t, { month: unpaced(1000), minutes: unpaced(1000) });
  const call = (budget: string, i: number, when: string): LedgerLine[] => {
    const line = { at: when, budget, period: when.slice(0, 7), tool: "a", key: String(i).padStart(64, "0"), usd: 0.0001 };
    return [{ ...line, event: "reserve", cap_usd: 1000 }, { ...line, event: "settle" }];
  };
  const calls = Array.from({ length: 150_000 }, (_, i) => i);
  const start = Date.parse("2026-06-01T00:00:00.000Z");
  writeLines(dir, calls.flatMap((i) => call("month", i, "2026-10-02T10:00:00.000Z")), "month");
  writeLines(dir, calls.flatMap((i) => call("minutes", i, new Date(start + i * 60_000).toISOString())), "minutes");
  const last = { dir, budget: "minutes", tool: "a", key: key("f"), usd: 0.01, now: () => "2026-10-27T00:00:00.000Z" };
  const breaches = readBreaches({ dir });
  assert.ok("breaches" in breaches && breaches.ok && breaches.periods === 5);
  assert.equal(outcome(appendEvent({ ...last, event: "reserve" })), "allow");
  writeFileSync(path.join(dir, "minutes", "state.json"), "");
  assert.equal(outcome(appendEvent({ ...last, event: "settle" })), "allow", "and again when the state is lost");
});
