// The command: a client in any language spends through the ledger by calling `well`. Each check
// runs src/cli.ts as a child process against real files in a folder under WELL_TMP.
// test/command-vector.test.ts holds its answers to the library's, step by step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { monthFile, monthsOf } from "../src/ledger/files.ts";
import { appendEvent } from "../src/ledger/ledger.ts";
import type { LedgerLine } from "../src/ledger/lines.ts";
import { cli, well } from "./support/command.ts";
import { fixtures, key, ledgerFolder, ledgerLines, ledgerText, unpaced } from "./support/ledger.ts";

// The money commands read the clock themselves, so history in another month is written
// through the library, which takes the moment as an argument, and the command acts in the present.
const now = (): string => new Date().toISOString();
const thisMonth = (): string => now().slice(0, 7);

/** What status shows of the day and the week when both hold the same amount under the same limit. */
const windows = (spentUsd: number, limitUsd: number) => ({ day: { spent_usd: spentUsd, limit_usd: limitUsd }, week: { spent_usd: spentUsd, limit_usd: limitUsd } });

/** Writes an event through the library at a chosen moment, and insists it was allowed. */
function history(dir: string, budget: string, event: "reserve" | "settle", digit: string, usd: number, at: string): void {
  assert.deepEqual(appendEvent({ dir, budget, tool: "a", event, key: key(digit), usd, now: () => at }), { ok: true });
}

const files = (dir: string): string[] => readdirSync(dir, { recursive: true, encoding: "utf8" }).sort();

test("status holds a reservation still open from the month before, and counts only this month as spent", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(5) });
  history(dir, "judge", "reserve", "a", 0.4, "2026-09-30T23:00:00.000Z");
  history(dir, "judge", "settle", "a", 0.4, "2026-09-30T23:01:00.000Z");
  history(dir, "judge", "reserve", "b", 0.25, "2026-09-30T23:02:00.000Z");
  const { out } = well(["status", "--dir", dir, "--budget", "judge", "--period", "2026-10"]);
  assert.deepEqual(out, { ok: true, budget: "judge", period: "2026-10", spent_usd: 0, held_usd: 0.25, cap_usd: 5, ...windows(0, 5) });
});

test("status says what one tool spent since a moment", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(5) });
  history(dir, "judge", "reserve", "a", 0.4, "2026-10-20T10:00:00.000Z");
  history(dir, "judge", "settle", "a", 0.3, "2026-10-20T10:00:00.000Z");
  history(dir, "judge", "reserve", "b", 0.25, "2026-10-20T11:00:00.000Z");
  const since = "2026-10-20T10:00:00Z";
  assert.deepEqual(well(["status", "--dir", dir, "--budget", "judge", "--tool", "a", "--since", since]).out, { ok: true, budget: "judge", tool: "a", since, spent_usd: 0.3, held_usd: 0.25, calls: 1 });
});

test("export prints one line per settle and release, each valid by the ledger's contract", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(5) });
  const args = (event: string, digit: string, ...rest: string[]) => [event, "--dir", dir, "--budget", "judge", "--tool", "a", "--key", key(digit), ...rest];
  for (const command of [args("reserve", "a", "--usd", "0.2"), args("settle", "a", "--usd", "0.1"), args("reserve", "b", "--usd", "0.2"), args("release", "b", "--why", "refused"), args("reserve", "c", "--usd", "0.3"), args("settle", "c", "--usd", "0.3", "--unpriced")]) assert.equal(well(command).exit, 0);
  const run = (...extra: string[]) => spawnSync(process.execPath, [cli, "export", "--dir", dir, ...extra], { encoding: "utf8" });
  const ran = run();
  assert.deepEqual([ran.status, ran.stderr], [0, ""]);
  const lines = ran.stdout.split("\n").filter(Boolean).map((line) => JSON.parse(line) as LedgerLine);
  assert.deepEqual(lines, ledgerLines(dir).filter((line) => line.event !== "reserve"));
  assert.deepEqual(lines.map((line) => [line.event, line.usd, line.why]), [["settle", 0.1, undefined], ["release", 0, "refused"], ["settle", 0.3, undefined]]);
  assert.deepEqual(lines.map((line) => line.unpriced), [undefined, undefined, true]);
  const schema = JSON.parse(readFileSync(path.join(fixtures, "ledger.schema.json"), "utf8")) as object;
  const valid = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
  for (const line of ledgerLines(dir)) assert.ok(valid(line), JSON.stringify(valid.errors));
  const empty = run("--period", "2026-01");
  assert.deepEqual([empty.status, empty.stdout, empty.stderr], [0, "", ""], "a month with nothing closed prints nothing");
  assert.deepEqual(well(["export", "--dir", dir, "--budget", "search"]), { exit: 1, out: { ok: false, reason: "no-budget" }, stdout: '{"ok":false,"reason":"no-budget"}\n' });
});

test("status of a budget nobody has spent on yet is zero and writes nothing", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(5) });
  const { exit, out } = well(["status", "--dir", dir, "--budget", "judge", "--period", "2026-10"]);
  assert.equal(exit, 0);
  assert.deepEqual(out, { ok: true, budget: "judge", period: "2026-10", spent_usd: 0, held_usd: 0, cap_usd: 5, ...windows(0, 5) });
  assert.deepEqual(files(dir), ["budgets.json"]);
});

test("with no budget, every command refuses with exit 1 and writes nothing", (t) => {
  const dir = ledgerFolder(t);
  const event = ["--dir", dir, "--budget", "judge", "--tool", "a", "--key", key("a")];
  for (const args of [
    ["reserve", ...event, "--usd", "0.1"],
    ["settle", ...event, "--usd", "0.1"],
    ["release", ...event, "--why", "not-sent"],
    ["status", "--dir", dir, "--budget", "judge"],
  ]) {
    const { exit, out } = well(args);
    assert.deepEqual([exit, out], [1, { ok: false, reason: "no-budget" }], `well ${args[0]}`);
  }
  assert.deepEqual(files(dir), []);
});

test("a budgets file in the wrong shape exits 3, names the fault, and writes nothing", (t) => {
  const dir = ledgerFolder(t, { judge: { period: "month", cap_usd: 5, hour_usd: 1 } });
  for (const args of [
    ["reserve", "--dir", dir, "--budget", "judge", "--tool", "a", "--key", key("a"), "--usd", "0.1"],
    ["status", "--dir", dir, "--budget", "judge"],
    ["breaches", "--dir", dir],
  ]) {
    const { exit, out } = well(args);
    assert.equal(exit, 3, `well ${args[0]} exits 3`);
    assert.equal(out.ok, false);
    assert.match(String(out.error), /budgets\.json judge has an unknown field hour_usd/, `well ${args[0]} names the fault`);
  }
  assert.deepEqual(files(dir), ["budgets.json"]);
});

test("an amount is allowed down to a millionth and up to the ceiling", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(2_000_000) });
  const reserve = (digit: string, usd: string) => well(["reserve", "--dir", dir, "--budget", "judge", "--tool", "a", "--key", key(digit), "--usd", usd]);
  assert.deepEqual(reserve("a", "0.000001").out, { ok: true });
  assert.deepEqual(reserve("b", "1000000").out, { ok: true });
  assert.equal(well(["status", "--dir", dir, "--budget", "judge"]).out.held_usd, 1000000.000001);
});

test("a last line torn by a writer that died is skipped, counted, and never glued to the next event", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(5) });
  const month = thisMonth();
  const at = now();
  history(dir, "judge", "reserve", "a", 0.4, at);
  history(dir, "judge", "settle", "a", 0.4, at);
  history(dir, "judge", "reserve", "b", 0.25, at);
  writeFileSync(monthFile(dir, "judge", month), `{"at":"${at}","budget":"judge","period":"${month}","tool":"a","key":"${key("c")}","event":"rese`, { flag: "a" });
  const status = ["status", "--dir", dir, "--budget", "judge", "--period", month];
  const reserve = (digit: string) => well(["reserve", "--dir", dir, "--budget", "judge", "--tool", "a", "--key", key(digit), "--usd", "0.1"]);
  const shown = { ok: true, budget: "judge", period: month, spent_usd: 0.4, cap_usd: 5, ...windows(0.4, 5), torn_lines: 1 };
  assert.deepEqual(well(status).out, { ...shown, held_usd: 0.25 });
  assert.deepEqual(reserve("d").out, { ok: true });
  assert.deepEqual(reserve("e").out, { ok: true });
  const lines = ledgerText(dir, month).split("\n");
  assert.ok(lines.at(-2)?.endsWith('"usd":0.1,"cap_usd":5}') && lines.at(-3)?.endsWith('"usd":0.1,"cap_usd":5}'), "each new event is a whole line of its own");
  assert.ok(lines.some((l) => l.endsWith('"event":"rese')), "the torn fragment is kept as it was, never rewritten");
  assert.deepEqual(well(status).out, { ...shown, held_usd: 0.45 });
  assert.deepEqual(well(["breaches", "--dir", dir]).out, { ok: true, periods: 1, breaches: [] });
});

test("a budget's own day and week limits are read, and win over the ones derived from its cap", (t) => {
  // A budget with limits of its own: judge $20 a month, $4 a day, $10 a week.
  const dir = ledgerFolder(t, { judge: { period: "month", cap_usd: 20, day_usd: 4, week_usd: 10 }, search: { period: "month", cap_usd: 5 } });
  const reserve = (budget: string, digit: string, usd: string) => {
    const { exit, out } = well(["reserve", "--dir", dir, "--budget", budget, "--tool", "a", "--key", key(digit), "--usd", usd]);
    return [exit, out];
  };
  assert.deepEqual(reserve("judge", "a", "3.5"), [0, { ok: true }], "3.50 fits the $4 day, though a derived day would be $2");
  assert.deepEqual(reserve("judge", "b", "0.6"), [1, { ok: false, reason: "cap-day", fits_usd: 0.5 }], "3.50 held + 0.60 passes the $4 day");
  assert.deepEqual(reserve("search", "c", "0.5"), [0, { ok: true }], "search has no limits of its own: a day is $5 times 3/30, $0.50");
  assert.deepEqual(reserve("search", "d", "0.000001"), [1, { ok: false, reason: "cap-day", fits_usd: 0 }]);
  const limits = (budget: string) => {
    const { out } = well(["status", "--dir", dir, "--budget", budget]);
    return [out.day, out.week];
  };
  assert.deepEqual(limits("judge"), [{ spent_usd: 0, limit_usd: 4 }, { spent_usd: 0, limit_usd: 10 }]);
  assert.deepEqual(limits("search"), [{ spent_usd: 0, limit_usd: 0.5 }, { spent_usd: 0, limit_usd: 1.875 }]);
});

test("a read the lock keeps out exits 3, locked, so it is never mistaken for a breach or a refusal", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(5) });
  history(dir, "judge", "reserve", "a", 0.1, now());
  mkdirSync(path.join(dir, "judge", "ledger.lock"));
  for (const args of [["status", "--budget", "judge"], ["status", "--budget", "judge", "--tool", "a"], ["export"], ["breaches"]]) {
    const started = Date.now();
    const { exit, out } = well([...args, "--dir", dir]);
    assert.deepEqual([exit, out], [3, { ok: false, reason: "locked" }], `well ${args.join(" ")}`);
    assert.ok(Date.now() - started < 20_000, `well ${args[0]} gave up waiting within the read's wait`);
  }
});

test("a usage error exits 2 with one line that names it, and writes nothing", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(5) });
  const event = ["--dir", dir, "--budget", "judge", "--tool", "a", "--key", key("a")];
  for (const [args, named] of [
    [["reserve", ...event, "--usd", "abc"], /--usd must be dollars/],
    [["settle", ...event, "--usd", "0.5", "--at", "2099-01-01T00:00:00.000Z"], /does not take --at/],
    [["key", "set", "noslash"], /two names joined by one slash/],
  ] as const) {
    const { exit, out } = well(args);
    assert.equal(exit, 2, `well ${args.join(" ")} exits 2`);
    assert.equal(out.ok, false);
    assert.match(String(out.usage), named);
  }
  assert.deepEqual(files(dir), ["budgets.json"]);
});

test("the moment written is the system clock at the call", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(5) });
  const before = Date.now();
  assert.equal(well(["reserve", "--dir", dir, "--budget", "judge", "--tool", "a", "--key", key("a"), "--usd", "0.1"]).exit, 0);
  const after = Date.now();
  const [line] = ledgerLines(dir);
  const at = Date.parse(line?.at ?? "");
  assert.ok(at >= before && at <= after, `${line?.at} lies between the call's start and end`);
  assert.deepEqual(monthsOf(dir, "judge"), [line?.period]);
});

test("breaches names every month whose settled spend passed its cap, and exits 1 when there is one", (t) => {
  const dir = ledgerFolder(t, { judge: unpaced(1), search: unpaced(2) });
  history(dir, "judge", "reserve", "a", 0.9, "2026-09-10T00:00:00.000Z");
  history(dir, "judge", "settle", "a", 0.9, "2026-09-10T00:01:00.000Z");
  history(dir, "judge", "reserve", "b", 0.9, "2026-10-10T00:00:00.000Z");
  history(dir, "judge", "settle", "b", 1.2, "2026-10-10T00:01:00.000Z");
  history(dir, "search", "reserve", "c", 2, "2026-10-11T00:00:00.000Z");
  history(dir, "search", "settle", "c", 2, "2026-10-11T00:01:00.000Z");
  const { exit, out } = well(["breaches", "--dir", dir]);
  assert.equal(exit, 1);
  assert.deepEqual(out, { ok: false, periods: 3, breaches: [{ budget: "judge", period: "2026-10", spent_usd: 1.2, cap_usd: 1, cap_from: "ledger" }] });
});
