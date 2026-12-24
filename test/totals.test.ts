// The running totals: a decision folds only the lines written since the last one into a small
// state file, instead of rereading the whole month. These checks hold the totals equal to sums
// counted straight from the ledger's lines across random histories, with writers that never touch
// the state, torn lines, a lost state file and a line written to an older month; and they hold a
// decision's cost flat from a thousand lines to two hundred thousand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, rmSync } from "node:fs";
import path from "node:path";
import { monthFile } from "../src/ledger/files.ts";
import { appendEvent } from "../src/ledger/ledger.ts";
import type { EventKind, LedgerLine } from "../src/ledger/lines.ts";
import { DAY_MINUTES, settledWithin, WEEK_MINUTES } from "../src/ledger/rule.ts";
import { standingAt } from "../src/ledger/totals.ts";
import { key, ledgerFolder, ledgerLines, ledgerText, sums, unpaced, writeLines } from "./support/ledger.ts";

const budgets = { judge: { period: "month", cap_usd: 1000 } };

/** Everything a decision reads at a moment, as the running totals hold it. */
function kept(dir: string, at: string): object {
  const period = at.slice(0, 7);
  const { totals, torn } = standingAt(dir, "judge", period);
  const [day, week] = [DAY_MINUTES, WEEK_MINUTES].map((minutes) => settledWithin(totals.recent, at, minutes).sum);
  const unpriced = [totals.unpriced.spent[period] ?? 0, settledWithin(totals.unpriced.recent, at, WEEK_MINUTES).sum];
  return { spent: totals.spent[period] ?? 0, open: [...totals.open].sort(), day, week, unpriced, torn };
}

/** The same, counted straight from the ledger's lines. */
function counted(dir: string, at: string, torn: number): object {
  const lines = ledgerLines(dir);
  const { spent, open } = sums(lines, at.slice(0, 7));
  const minute = (moment: string) => Math.floor(Date.parse(moment) / 60_000);
  const settles = lines.filter((l) => l.event === "settle");
  const within = (minutes: number) => settles.filter((l) => minute(l.at) <= minute(at) && minute(l.at) > minute(at) - minutes);
  const [day, week] = [DAY_MINUTES, WEEK_MINUTES].map((minutes) => within(minutes).reduce((n, l) => n + Math.round(l.usd * 1e6), 0));
  const unpriced = [settles.filter((l) => l.period === at.slice(0, 7)), within(WEEK_MINUTES)].map((some) => some.filter((l) => l.unpriced).length);
  return { spent, open, day, week, unpriced, torn };
}

/** A small seeded generator, so a failing history can be replayed. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

for (const seed of [1, 2, 3, 4, 5]) {
  test(`the running totals equal the ledger's own sums after every event of random history ${seed}`, (t) => {
    const dir = ledgerFolder(t, budgets);
    const next = random(seed);
    const keys = [..."0123456789ab"].map(key);
    let clock = Date.parse("2026-09-03T00:00:00.000Z");
    let torn = 0;
    for (let step = 0; step < 240; step++) {
      clock += Math.floor(next() * 9 * 3600_000);
      const at = new Date(clock).toISOString();
      const period = at.slice(0, 7);
      if (period > "2026-11") break;
      const roll = next();
      const k = keys[Math.floor(next() * keys.length)] ?? "";
      if (roll < 0.08) {
        // A writer that never touches the state appends a whole line of its own.
        const event: EventKind = next() < 0.5 ? "reserve" : "settle";
        const text = ledgerText(dir, period);
        if (text !== "" && !text.endsWith("\n")) appendFileSync(monthFile(dir, "judge", period), "\n");
        const mark = event === "reserve" ? (next() < 0.5 ? { cap_usd: 0 } : {}) : next() < 0.5 ? { unpriced: true } : {};
        writeLines(dir, [{ at, budget: "judge", period, tool: "other", key: k, event, usd: 0.25, ...mark }]);
      } else if (roll < 0.11) {
        // A writer died mid-append, on a line of its own or on another's fragment.
        writeLines(dir, []);
        const text = ledgerText(dir, period);
        if (text === "" || text.endsWith("\n")) torn += 1;
        appendFileSync(monthFile(dir, "judge", period), `{"at":"${at}","budget":"judge","event":"rese`);
      } else if (roll < 0.14) {
        // The state file is lost.
        rmSync(path.join(dir, "judge", "state.json"), { force: true });
      } else {
        const request = { dir, budget: "judge", tool: next() < 0.7 ? "a" : "other", key: k, now: () => at };
        const usd = Math.round(next() * 100) / 100;
        appendEvent(roll < 0.6 ? { ...request, event: "reserve", usd } : roll < 0.85 ? { ...request, event: "settle", usd } : { ...request, event: "release", why: "reconciled" });
      }
      assert.deepEqual(kept(dir, at), counted(dir, at, torn), `step ${step}`);
    }
  });
}

test("a line written to an older month after a newer one still leaves the totals equal to the ledger's sums", (t) => {
  const dir = ledgerFolder(t, budgets);
  const request = { dir, budget: "judge", tool: "a", key: key("a"), usd: 1 };
  assert.ok(appendEvent({ ...request, event: "reserve", now: () => "2026-09-20T00:00:00.000Z" }).ok);
  assert.ok(appendEvent({ ...request, event: "settle", now: () => "2026-11-02T00:00:00.000Z" }).ok);
  const now = "2026-11-02T00:00:01.000Z";
  assert.ok(!appendEvent({ ...request, event: "settle", now: () => now }).ok, "the next decision folds November, and finds nothing open");
  // A writer with a slow clock, that never touches the state, appends the same request to October
  // after November was folded. Read in order, November's settle closes it; folded out of order, it
  // would stay open.
  writeLines(dir, [{ at: "2026-10-31T23:00:00.000Z", budget: "judge", period: "2026-10", tool: "other", key: key("a"), event: "reserve", usd: 2 }]);
  assert.deepEqual(kept(dir, now), counted(dir, now, 0));
});

test("a decision's cost stays flat from a thousand lines to two hundred thousand", (t) => {
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
  const cost = (lines: number): number => {
    const dir = ledgerFolder(t, { judge: unpaced(1000) });
    const line = (i: number): LedgerLine => ({ at: "2026-11-02T10:00:00.000Z", budget: "judge", period: "2026-11", tool: "a", key: String(Math.floor(i / 2)).padStart(64, "0"), event: i % 2 ? "settle" : "reserve", usd: 0.001 });
    writeLines(dir, Array.from({ length: lines }, (_, i) => line(i)));
    const reserve = (k: string) => assert.ok(appendEvent({ dir, budget: "judge", tool: "a", event: "reserve", key: k, usd: 0.001, now: () => "2026-11-04T12:00:00.000Z" }).ok);
    reserve(key("f"));
    const times: number[] = [];
    for (let i = 0; i < 15; i++) {
      const started = process.cpuUsage();
      reserve(`${i}`.padStart(64, "e"));
      const used = process.cpuUsage(started);
      times.push((used.user + used.system) / 1000);
    }
    return median(times);
  };
  const small = cost(1_000);
  const large = cost(200_000);
  assert.ok(large < small * 5 + 2, `a decision took ${large.toFixed(1)} ms at 200,000 lines against ${small.toFixed(1)} ms at 1,000`);
});
