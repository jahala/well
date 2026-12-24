// The shared spending ledger. Its rule lives in test/fixtures/ledger-vector.json, copied whole
// from the umbrella: every step must get the decision the vector names, written to real files in a
// folder under WELL_TMP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { readBudget } from "../src/ledger/files.ts";
import { appendEvent, readBreaches, readClosed, readSpend, readStatus } from "../src/ledger/ledger.ts";
import { judgeMonth } from "../src/ledger/rule.ts";
import { fixtures, key, ledgerFolder, ledgerLines, outcome, send, setBudgets, stepsBudget, unpaced, vector, writeLines, type VectorEvent } from "./support/ledger.ts";

for (const [name, cases] of [
  ["across-months case gets the decision the vector names: a reservation stays open however old", vector.across_months.cases],
  ["unpriced case gets the decision the vector names: a call nobody can price counts at its estimate, never at a guess of 0", vector.unpriced.cases],
] as const) {
  test(`every ${name}`, (t) => {
    assert.ok(cases.length > 0);
    for (const c of cases) {
      const dir = ledgerFolder(t, { [vector.budget]: { period: "month", cap_usd: c.cap_usd, day_usd: c.day_usd, week_usd: c.week_usd } });
      writeLines(dir, c.lines);
      assert.equal(outcome(send({ dir, at: c.event.at }, c.event)), c.expect, c.because);
      if (c.expect === "allow") assert.equal(ledgerLines(dir).at(-1)?.unpriced, c.event.unpriced, `${c.because}: the line carries the mark`);
    }
  });
}

test("every pacing case of the vector gets the decision it names: day and week limits inside the month", (t) => {
  const { cases } = vector.pacing;
  assert.ok(cases.length > 0);
  for (const c of cases) {
    const dir = ledgerFolder(t, { [vector.budget]: { period: "month", ...c.budget } });
    writeLines(dir, c.lines);
    assert.equal(outcome(send({ dir, at: c.event.at }, c.event)), c.expect, c.because);
  }
});

interface LockCases {
  lock: string;
  breaker: string;
  moment: { held_ms: number; wait_ms: number };
  budget: string;
  cap_usd: number;
  event: VectorEvent & { at: string };
  cases: { because: string; lock_age_s: number | null; breaker_age_s: number | null; wait_ms: number; expect: "written" | "not written"; after: { lock: boolean; breaker: boolean } }[];
}

const lock = JSON.parse(readFileSync(path.join(fixtures, "ledger-lock.json"), "utf8")) as LockCases;

/** Makes a lock directory as old as a case names. */
function makeAged(dir: string, ageS: number): void {
  mkdirSync(dir, { recursive: true });
  const then = new Date(Date.now() - ageS * 1000);
  utimesSync(dir, then, then);
}

test("every lock case from the umbrella holds: a stale lock is broken only under the breaker", (t) => {
  for (const c of lock.cases) {
    const dir = ledgerFolder(t, { [lock.budget]: { period: "month", cap_usd: lock.cap_usd } });
    const [held, breaker] = [lock.lock, lock.breaker].map((name) => path.join(dir, lock.budget, name)) as [string, string];
    if (c.lock_age_s !== null) makeAged(held, c.lock_age_s);
    if (c.breaker_age_s !== null) makeAged(breaker, c.breaker_age_s);
    const got = send({ dir, budget: lock.budget, at: lock.event.at, lockWaitMs: c.wait_ms }, lock.event);
    const written = ledgerLines(dir, lock.budget).length > 0;
    assert.equal(written ? "written" : "not written", c.expect, c.because);
    assert.equal(got.ok, written, c.because);
    assert.deepEqual({ lock: existsSync(held), breaker: existsSync(breaker) }, c.after, c.because);
  }
});

test("an event's moment is read under the lock, so a writer that waited counts what was charged meanwhile", async (t) => {
  const { held_ms, wait_ms } = lock.moment;
  const dir = ledgerFolder(t, { [lock.budget]: unpaced(lock.cap_usd) });
  const held = path.join(dir, lock.budget, lock.lock);
  mkdirSync(held, { recursive: true });
  const { at: _at, ...event } = lock.event;
  const request = { dir, budget: lock.budget, ...event, lockWaitMs: wait_ms };
  const library = JSON.stringify(path.join(import.meta.dirname, "..", "src", "ledger", "ledger.ts"));
  // It says when it is about to ask for the lock, so the test holds the lock from a known moment.
  const code = `const { appendEvent } = await import(${library}); process.stdout.write("asking"); appendEvent({ ...${JSON.stringify(request)}, now: () => new Date().toISOString() });`;
  const writer = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"] });
  const ended = once(writer, "exit");
  await once(writer.stdout, "data");
  await setTimeout(held_ms);
  const freed = new Date().toISOString();
  rmdirSync(held);
  await ended;
  const lines = ledgerLines(dir, lock.budget);
  assert.equal(lines.length, 1);
  assert.ok((lines[0]?.at ?? "") >= freed, `decided at ${lines[0]?.at}, and the lock was free from ${freed}`);
});

test("one lock guards every month, so writers at a month's turn decide one after the other", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(1) });
  mkdirSync(path.join(dir, "judge", lock.lock), { recursive: true });
  for (const when of ["2026-10-31T23:59:59.999Z", "2026-11-01T00:00:00.000Z"]) {
    assert.deepEqual(appendEvent({ dir, budget: "judge", tool: "a", event: "reserve", key: key("a"), usd: 0.6, now: () => when, lockWaitMs: 0 }), { ok: false, reason: "locked" }, when);
  }
});

test("a total says beside it how many of its calls nobody could price, and says nothing when there are none", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(9) });
  const unpriced = (digit: string, usd: number, when: string) => {
    assert.equal(outcome(reserve(dir, digit, usd, when)), "allow");
    assert.equal(outcome(appendEvent({ dir, budget: "judge", tool: "a", event: "settle", key: key(digit), usd, unpriced: true, now: () => when })), "allow");
  };
  unpriced("1", 1, "2026-10-02T00:00:00.000Z");
  unpriced("2", 2, "2026-10-24T00:00:00.000Z");
  unpriced("3", 3, "2026-10-27T00:00:00.000Z");
  reserve(dir, "4", 0.5);
  settle(dir, "4", 0.5);
  const status = readStatus({ dir, budget: "judge", period: "2026-10", at });
  assert.ok(status.ok);
  assert.deepEqual([status.spent_usd, status.unpriced_calls], [6.5, 3], "the month");
  assert.deepEqual(status.week, { spent_usd: 5.5, limit_usd: 9, unpriced_calls: 2 });
  assert.deepEqual(status.day, { spent_usd: 3.5, limit_usd: 9, unpriced_calls: 1 });
  assert.deepEqual(readSpend({ dir, budget: "judge", since: "2026-10-24T00:00:00Z" }), { ok: true, budget: "judge", since: "2026-10-24T00:00:00Z", spent_usd: 5.5, held_usd: 0, calls: 3, unpriced_calls: 2 });
  const later = readStatus({ dir, budget: "judge", period: "2026-12", at: "2026-12-01T00:00:00.000Z" });
  assert.ok(later.ok && !("unpriced_calls" in later) && !("unpriced_calls" in later.day));
  setBudgets(dir, { judge: unpaced(9) });
  writeLines(dir, [{ at, budget: "judge", period: "2026-10", tool: "a", key: key("5"), event: "settle", usd: 9, unpriced: true }]);
  const breaches = readBreaches({ dir });
  assert.ok("breaches" in breaches);
  assert.equal(breaches.breaches[0]?.unpriced_calls, 4, "a breach says it too");
});

test("every step of the vector gets the decision the vector names, and an allowed reserve writes the cap", (t) => {
  const dir = ledgerFolder(t, stepsBudget(vector.cap_usd));
  const at = `${vector.period}-15T12:00:00.000Z`;
  vector.steps.forEach((step, i) => {
    if (step.owner_sets_cap_usd !== undefined) setBudgets(dir, stepsBudget(step.owner_sets_cap_usd));
    const before = ledgerLines(dir).length;
    const got = send({ dir, at }, step);
    const lines = ledgerLines(dir);
    assert.equal(outcome(got), step.expect, `step ${i + 1} (${step.because})`);
    assert.equal(lines.length - before, got.ok ? 1 : 0, `step ${i + 1} appends exactly when allowed`);
    const written = got.ok ? lines.at(-1) : undefined;
    assert.equal(written?.cap_usd, step.writes?.cap_usd, `step ${i + 1} writes the cap the vector names, and only on a reserve`);
  });
  const { today_cap_usd, expect, because } = vector.breaches.after_steps;
  assert.deepEqual(judgeMonth(ledgerLines(dir), today_cap_usd), expect, because);
});

test("every month of the vector's breaches is judged as the vector names, from real files", (t) => {
  for (const month of vector.breaches.months) {
    const dir = ledgerFolder(t, { [vector.budget]: { period: "month", cap_usd: month.today_cap_usd } });
    writeLines(dir, month.lines);
    assert.deepEqual(judgeMonth(month.lines, month.today_cap_usd), month.expect, month.because);
    const { breach, ...judged } = month.expect;
    const breaches = breach ? [{ budget: vector.budget, period: month.lines[0]?.period, ...judged }] : [];
    assert.deepEqual(readBreaches({ dir }), { ok: !breach, periods: 1, breaches }, month.because);
  }
});

const at = "2026-10-27T00:00:00.000Z";
const reserve = (dir: string, digit: string, usd: number, when = at, budget = "judge", tool = "a") => appendEvent({ dir, budget, tool, event: "reserve", key: key(digit), usd, now: () => when });
const settle = (dir: string, digit: string, usd: number, when = at, budget = "judge", tool = "a") => appendEvent({ dir, budget, tool, event: "settle", key: key(digit), usd, now: () => when });

test("an event the ledger's contract does not allow is a fault, and nothing is written", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(1) });
  for (const usd of [Infinity, Number.NaN, -0.1, 1_000_000.5, 2 ** 53]) assert.throws(() => reserve(dir, "e", usd), /amount/, `usd ${usd}`);
  assert.throws(() => appendEvent({ dir, budget: "judge", tool: "a", event: "reserve", key: "short", usd: 0.1, now: () => at }), /key/);
  assert.throws(() => reserve(dir, "e", 0.1, at, "judge", "My Tool"), /name/);
  assert.throws(() => reserve(dir, "e", 0.1, at, "../judge"), /name/);
  assert.throws(() => reserve(dir, "e", 0.1, "2026-02-31T00:00:00.000Z"), /moment/);
  assert.deepEqual(ledgerLines(dir), []);
});

test("amounts are rounded to the nearest millionth, never truncated", (t) => {
  // 0.000249 is 248.99999999999997 millionths as a float: rounded it is 249, truncated 248. Two of
  // them are 498 millionths, which passes a cap of 497; truncated they would be 496 and fit.
  const dir = ledgerFolder(t, { judge: { period: "month", cap_usd: 0.000497, day_usd: 1, week_usd: 1 } });
  assert.equal(outcome(reserve(dir, "a", 0.000249)), "allow");
  assert.equal(outcome(reserve(dir, "b", 0.000249)), "refuse:cap");
});

test("a line that is not a whole event is skipped and counted, and never opens the cap or frees a request", (t) => {
  const malformed: [string, object][] = [
    ["a settle with no amount", { event: "settle" }],
    ["a settle whose amount is null", { event: "settle", usd: null }],
    ["a settle whose amount is text", { event: "settle", usd: "0.1" }],
    ["a settle of a negative amount", { event: "settle", usd: -5 }],
    ["an event of no known kind", { event: "note", usd: 0 }],
    ["a release at no moment", { event: "release", usd: 0, at: "yesterday" }],
  ];
  for (const [name, fields] of malformed) {
    const dir = ledgerFolder(t, { judge: unpaced(1) });
    assert.equal(outcome(reserve(dir, "a", 0.6)), "allow");
    writeLines(dir, [{ at, budget: "judge", period: "2026-10", tool: "other", key: key("a"), ...fields }]);
    assert.equal(outcome(reserve(dir, "b", 900)), "refuse:cap", `${name}: the cap still holds`);
    assert.equal(outcome(reserve(dir, "a", 0.1)), "refuse:unsettled", `${name}: the open request is still never resent`);
    const status = readStatus({ dir, budget: "judge", period: "2026-10", at });
    assert.deepEqual(status.ok && [status.spent_usd, status.held_usd, status.torn_lines], [0, 0.6, 1], name);
  }
});

test("a state that holds anything but whole sums is rebuilt from the ledger", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(1) });
  reserve(dir, "a", 0.9);
  settle(dir, "a", 0.9);
  assert.equal(outcome(reserve(dir, "b", 0.05)), "allow");
  const file = path.join(dir, "judge", "state.json");
  const state = JSON.parse(readFileSync(file, "utf8")) as { spent: object; open: object; recent: object };
  for (const [part, poisoned] of [["spent", { "2026-10": null }], ["open", { [key("d")]: { usd: "0.05", tool: "a", free: false } }], ["open", { [key("d")]: 50_000 }], ["unpriced", {}], ["recent", { 1: null }], ["files", { "2026-10.jsonl": -1 }]] as const) {
    writeFileSync(file, JSON.stringify({ ...state, [part]: poisoned }));
    assert.equal(outcome(reserve(dir, "c", 0.9)), "refuse:cap", part);
  }
});

test("a charge larger than well may write is still counted when another client wrote it", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(3_000_000) });
  const line = { at, budget: "judge", period: "2026-10", tool: "other", key: key("a") };
  writeLines(dir, [{ ...line, event: "reserve", usd: 1_500_000 }, { ...line, event: "settle", usd: 2_500_000 }]);
  assert.equal(outcome(reserve(dir, "b", 900_000)), "refuse:cap");
  const status = readStatus({ dir, budget: "judge", period: "2026-10", at });
  assert.deepEqual(status.ok && [status.spent_usd, status.torn_lines], [2_500_000, undefined]);
});

test("a reserve refused on a limit says what fits under every limit, and when its window frees", (t) => {
  const dir = ledgerFolder(t, { judge: { period: "month", cap_usd: 10, day_usd: 2, week_usd: 5 } });
  const spend = (digit: string, usd: number, when: string) => {
    assert.equal(outcome(reserve(dir, digit, usd, when)), "allow");
    assert.equal(outcome(settle(dir, digit, usd, when)), "allow");
  };
  spend("1", 0.5, "2026-10-20T08:15:30.000Z");
  spend("2", 1.2, "2026-10-20T10:00:00.000Z");
  const now = "2026-10-20T12:00:00.000Z";
  assert.equal(outcome(reserve(dir, "3", 0.1, now)), "allow");
  assert.deepEqual(reserve(dir, "4", 0.3, now), { ok: false, reason: "cap-day", fits_usd: 0.2, frees_at: "2026-10-21T08:15:00.000Z" }, "$2 a day, less 1.70 settled and 0.10 held");
  assert.equal(outcome(reserve(dir, "4", 0.3, "2026-10-21T08:14:59.999Z")), "refuse:cap-day", "the minute before, it is still refused");
  assert.equal(outcome(reserve(dir, "4", 0.3, "2026-10-21T08:15:00.000Z")), "allow", "at the moment named, the oldest charge has left the day");

  setBudgets(dir, { judge: { period: "month", cap_usd: 10, day_usd: 9, week_usd: 2.5 } });
  assert.deepEqual(reserve(dir, "5", 1, "2026-10-22T00:00:00.000Z"), { ok: false, reason: "cap-week", fits_usd: 0.4, frees_at: "2026-10-27T08:15:00.000Z" });

  setBudgets(dir, { judge: { period: "month", cap_usd: 2.25, day_usd: 0.5, week_usd: 9 } });
  assert.deepEqual(reserve(dir, "5", 0.12, "2026-10-22T00:00:00.000Z"), { ok: false, reason: "cap-day", fits_usd: 0.1 }, "only held reservations fill the day, and those have no moment they leave");
  assert.deepEqual(reserve(dir, "5", 0.2, "2026-10-22T00:00:00.000Z"), { ok: false, reason: "cap", fits_usd: 0.1 }, "the month's 0.15 is wider than the day's 0.10, so 0.10 fits");
  setBudgets(dir, { judge: { period: "month", cap_usd: 2.15, day_usd: 0.6, week_usd: 9 } });
  assert.deepEqual(reserve(dir, "5", 0.3, "2026-10-22T00:00:00.000Z"), { ok: false, reason: "cap", fits_usd: 0.05 }, "the month's cap is the tighter limit");
  setBudgets(dir, { judge: unpaced(1) });
  assert.deepEqual(reserve(dir, "5", 0.01, "2026-10-22T00:00:00.000Z"), { ok: false, reason: "cap", fits_usd: 0 }, "a budget already passed fits nothing, never less");
});

test("spend counts one tool alone, from a moment on, in every month since", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(100) });
  const calls: [string, string, number, number | null, string][] = [
    ["1", "pollen", 1, 1, "2026-10-30T10:00:00.000Z"],
    ["2", "pollen", 2, 1.5, "2026-10-31T10:00:00.000Z"],
    ["3", "glean", 4, 4, "2026-10-31T11:00:00.000Z"],
    ["4", "pollen", 8, 8, "2026-11-01T10:00:00.000Z"],
    ["5", "pollen", 16, null, "2026-11-01T11:00:00.000Z"],
    ["6", "glean", 32, null, "2026-11-01T12:00:00.000Z"],
  ];
  for (const [digit, tool, held, charged, when] of calls) {
    assert.equal(outcome(reserve(dir, digit, held, when, "judge", tool)), "allow");
    if (charged !== null) assert.equal(outcome(settle(dir, digit, charged, when, "judge", tool)), "allow");
  }
  const since = "2026-10-31T10:00:00Z";
  assert.deepEqual(readSpend({ dir, budget: "judge", tool: "pollen", since }), { ok: true, budget: "judge", tool: "pollen", since, spent_usd: 9.5, held_usd: 16, calls: 2 });
  assert.deepEqual(readSpend({ dir, budget: "judge", since }), { ok: true, budget: "judge", since, spent_usd: 13.5, held_usd: 48, calls: 3 });
  assert.deepEqual(readSpend({ dir, budget: "judge", tool: "nobody", since }), { ok: true, budget: "judge", tool: "nobody", since, spent_usd: 0, held_usd: 0, calls: 0 });
  assert.deepEqual(readSpend({ dir, budget: "search", since }), { ok: false, reason: "no-budget" });
});

test("a tool's spend and a month's closed lines say when lines were skipped", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(9) });
  writeLines(dir, [{ at, budget: "judge", period: "2026-10", tool: "a", key: key("a"), event: "settle", usd: "0.1" }]);
  assert.deepEqual(readSpend({ dir, budget: "judge", since: at }), { ok: true, budget: "judge", since: at, spent_usd: 0, held_usd: 0, calls: 0, torn_lines: 1 });
  assert.deepEqual(readClosed({ dir, period: "2026-10" }), { ok: true, lines: [], torn: 1 });
});

test("what closed in a month comes out as the ledger holds it: every settle and release, and no reserve", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(9), search: unpaced(9) });
  reserve(dir, "1", 1);
  settle(dir, "1", 0.5);
  reserve(dir, "2", 1);
  appendEvent({ dir, budget: "judge", tool: "a", event: "release", key: key("2"), why: "refused", now: () => at });
  reserve(dir, "3", 1, at, "search");
  settle(dir, "3", 0.25, at, "search");
  reserve(dir, "4", 1);
  settle(dir, "4", 1, "2026-11-01T00:00:00.000Z");
  const line = (budget: string, digit: string, rest: object) => ({ at, budget, period: "2026-10", tool: "a", key: key(digit), ...rest });
  const judge = [line("judge", "1", { event: "settle", usd: 0.5 }), line("judge", "2", { event: "release", usd: 0, why: "refused" })];
  const search = [line("search", "3", { event: "settle", usd: 0.25 })];
  assert.deepEqual(readClosed({ dir, period: "2026-10" }), { ok: true, lines: [...judge, ...search], torn: 0 });
  assert.deepEqual(readClosed({ dir, period: "2026-10", budget: "search" }), { ok: true, lines: search, torn: 0 });
  assert.deepEqual(readClosed({ dir, period: "2026-09" }), { ok: true, lines: [], torn: 0 });
  assert.deepEqual(readClosed({ dir, period: "2026-10", budget: "nothing" }), { ok: false, reason: "no-budget" });
});

test("a breach is found in a ledger whose budget the owner has since removed", (t) => {
  const dir = ledgerFolder(t, { search: unpaced(1) });
  const line = { at, budget: "judge", period: "2026-10", tool: "a", key: key("a") };
  writeLines(dir, [{ ...line, event: "reserve", usd: 1, cap_usd: 1 }, { ...line, event: "settle", usd: 9 }]);
  assert.deepEqual(readBreaches({ dir }), { ok: false, periods: 1, breaches: [{ budget: "judge", period: "2026-10", spent_usd: 9, cap_usd: 1, cap_from: "ledger" }] });
  // November holds only the settle of a call reserved in October, so it carries no cap of its own.
  const november = { ...line, at: "2026-11-01T00:00:00.000Z", period: "2026-11", key: key("b"), event: "settle" };
  writeLines(dir, [{ ...november, usd: 0.2 }]);
  assert.deepEqual(readBreaches({ dir }), { ok: false, periods: 2, breaches: [{ budget: "judge", period: "2026-10", spent_usd: 9, cap_usd: 1, cap_from: "ledger" }] }, "it is judged by the last cap the ledger names, not as a cap of 0");
  writeLines(dir, [{ ...november, usd: 0.9 }]);
  assert.deepEqual(readBreaches({ dir }), { ok: false, periods: 2, breaches: [{ budget: "judge", period: "2026-10", spent_usd: 9, cap_usd: 1, cap_from: "ledger" }, { budget: "judge", period: "2026-11", spent_usd: 1.1, cap_usd: 1, cap_from: "ledger" }] });
});

test("a reading writes nothing, and a state that cannot be saved stops the event before it is written", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(1) });
  reserve(dir, "a", 0.1);
  const files = () => readdirSync(path.join(dir, "judge")).sort().map((name) => [name, readFileSync(path.join(dir, "judge", name), "utf8")]);
  const before = files();
  readStatus({ dir, budget: "judge", period: "2026-10", at });
  readStatus({ dir, budget: "judge", period: "2027-01", at });
  readSpend({ dir, budget: "judge", since: at });
  readClosed({ dir, period: "2026-10" });
  readBreaches({ dir });
  assert.deepEqual(files(), before);
  mkdirSync(path.join(dir, "judge", "state.json.tmp"));
  assert.throws(() => reserve(dir, "b", 0.1), /EISDIR/);
  assert.deepEqual(ledgerLines(dir).map((line) => line.key), [key("a")], "a caller told of a fault has reserved nothing");
});

test("the same request key in two budgets is two reservations, and closing one leaves the other open", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(1), search: unpaced(1) });
  assert.equal(outcome(reserve(dir, "c", 0.1)), "allow");
  assert.equal(outcome(reserve(dir, "c", 0.1, at, "search")), "allow", "a key open in judge does not block search");
  assert.equal(outcome(settle(dir, "c", 0.1)), "allow");
  assert.equal(outcome(reserve(dir, "c", 0.1, at, "search")), "refuse:unsettled", "settling it in judge leaves it open in search");
});

test("with no budget for what it would spend, nothing is written and the event is refused", (t) => {
  const dir = ledgerFolder(t);
  assert.deepEqual(reserve(dir, "a", 0.01), { ok: false, reason: "no-budget" });
  assert.equal(readBudget(dir, "judge"), null);
  assert.equal(existsSync(path.join(dir, "judge")), false);
});

test("an open reservation from the month before still blocks the same key", (t) => {
  const dir = ledgerFolder(t, { judge: { period: "month", cap_usd: 1 } });
  assert.equal(outcome(reserve(dir, "b", 0.1, "2026-09-30T23:59:00.000Z")), "allow");
  assert.equal(outcome(reserve(dir, "b", 0.1, "2026-10-01T00:01:00.000Z")), "refuse:unsettled");
  assert.equal(outcome(settle(dir, "b", 0.1, "2026-10-01T00:02:00.000Z")), "allow");
});

test("a stale lock is removed, and a live one makes the writer wait and then give up", (t) => {
  const dir = ledgerFolder(t, { judge: { period: "month", cap_usd: 1 } });
  const held = path.join(dir, "judge", lock.lock);
  makeAged(held, 120);
  assert.equal(outcome(reserve(dir, "c", 0.1)), "allow");
  assert.equal(existsSync(held), false, "the lock is removed after the write");
  mkdirSync(held);
  const got = appendEvent({ dir, budget: "judge", tool: "a", event: "reserve", key: key("d"), usd: 0.1, now: () => at, lockWaitMs: 100 });
  assert.deepEqual(got, { ok: false, reason: "locked" });
  assert.equal(existsSync(held), true, "a live lock is not taken away from its holder");
});
