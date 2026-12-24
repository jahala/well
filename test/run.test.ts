// well run: one paid call with its secret. A made-up secret is searched for in everything well
// prints, every file it leaves, and the arguments of every process alive while the child runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { systemSecurity, type Security } from "../src/keychain.ts";
import { runWithSecret, type RunRequest } from "../src/run.ts";
import { cli } from "./support/command.ts";
import { place, store, type Place } from "./support/keychain.ts";
import { key, ledgerLines, setBudgets, unpaced } from "./support/ledger.ts";

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");

/** Every file under a folder, with its text. */
function texts(folder: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const name of readdirSync(folder, { recursive: true, encoding: "utf8" })) {
    const file = path.join(folder, name);
    try {
      found.set(file, readFileSync(file, "utf8"));
    } catch {
      // A folder, not a file.
    }
  }
  return found;
}

// The child: records the sha256 of the secret it was given, then every process's arguments, then
// reports its charge (or nothing, for "none") and exits with the code it is told.
const child = [
  "const fs = require('node:fs');",
  "const { createHash } = require('node:crypto');",
  "const { execFileSync } = require('node:child_process');",
  "const [out, charge, code] = process.argv.slice(1);",
  "fs.writeFileSync(out + '/seen', createHash('sha256').update(process.env.JUDGE_KEY ?? '').digest('hex'));",
  "fs.writeFileSync(out + '/ps', execFileSync('ps', ['-axww', '-o', 'args='], { encoding: 'utf8', maxBuffer: 1 << 28 }));",
  "if (charge !== 'none') fs.writeFileSync(process.env.WELL_CHARGE, charge);",
  "process.exit(Number(code));",
].join("\n");

interface Ran {
  exit: number | null;
  stdout: string;
  stderr: string;
  report: Record<string, unknown>;
}

/** The same call, for a check that runs it through the library with a Keychain of its own. */
const request = (p: Place, digit: string): RunRequest => ({
  dir: p.dir, keychain: p.kc, budget: "judge", tool: "test", key: key(digit), estimate: 0.02,
  secret: { service: "well-test", account: "judge" }, env: "JUDGE_KEY", command: process.execPath, args: ["-e", child, p.out, "0.01", "0"],
});

function wellRun(p: Place, opts: { key?: string; estimate?: string; secret?: string; charge?: string; code?: number } = {}): Ran {
  const args = [
    "run", "--dir", p.dir, "--keychain", p.kc, "--budget", "judge", "--tool", "test",
    "--key", opts.key ?? key("a"), "--estimate", opts.estimate ?? "0.02",
    "--secret", opts.secret ?? "well-test/judge", "--env", "JUDGE_KEY",
    "--", process.execPath, "-e", child, p.out, opts.charge ?? "0.018", String(opts.code ?? 0),
  ];
  const ran = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", env: { ...process.env, TMPDIR: p.tmp } });
  const lines = ran.stderr.split("\n").filter(Boolean);
  assert.equal(lines.length, 1, `well run writes one report line on stderr, not ${lines.length}`);
  return { exit: ran.status, stdout: ran.stdout, stderr: ran.stderr, report: JSON.parse(lines[0] ?? "") as Record<string, unknown> };
}

test("run hands the secret to the child in the named variable only, and it appears nowhere else", (t) => {
  const p = place(t);
  const secret = `made-up-${randomBytes(16).toString("hex")}`;
  store(p.kc, "well-test/judge", secret);
  const ran = wellRun(p);
  assert.equal(ran.exit, 0, ran.stderr);
  assert.deepEqual(ran.report, { ok: true, exit: 0, event: "settle", usd: 0.018 });
  assert.equal(readFileSync(path.join(p.out, "seen"), "utf8"), sha(secret), "the child saw the secret in JUDGE_KEY");
  assert.ok(readFileSync(path.join(p.out, "ps"), "utf8").includes("well-test/judge"), "the snapshot of arguments includes well's own");
  const everywhere = [ran.stdout, ran.stderr, ...texts(p.dir).values(), ...texts(p.out).values(), ...texts(p.tmp).values()];
  assert.ok(everywhere.every((text) => !text.includes(secret)), "the secret is in no output, file or process argument");
  assert.deepEqual(readdirSync(p.tmp), [], "well removes its own scratch folder");
  assert.deepEqual(
    ledgerLines(p.dir).map((l) => [l.event, l.usd, l.tool]),
    [["reserve", 0.02, "test"], ["settle", 0.018, "test"]],
  );
});

test("a refused reservation means the child never starts and the secret is never read", (t) => {
  const p = place(t, 0.01);
  store(p.kc, "well-test/judge", "made-up-refused");
  const ran = wellRun(p);
  assert.equal(ran.exit, 1);
  assert.deepEqual(ran.report, { ok: false, reason: "cap", fits_usd: 0.01 });
  assert.equal(existsSync(path.join(p.out, "seen")), false, "the child never started");
  assert.deepEqual(ledgerLines(p.dir), []);
  const calls: readonly string[][] = [];
  const counting: Security = (args, input) => {
    (calls as string[][]).push([...args]);
    return systemSecurity(args, input);
  };
  const outcome = runWithSecret(
    request(p, "b"),
    { security: counting, now: () => new Date().toISOString(), scratch: p.tmp, environment: process.env },
  );
  assert.deepEqual(outcome, { exit: 1, report: { ok: false, reason: "cap", fits_usd: 0.01 } });
  assert.deepEqual(calls, [], "the Keychain is never asked");
  assert.equal(existsSync(path.join(p.out, "seen")), false);
});

test("a call whose reservation is still open is never run again", (t) => {
  const p = place(t);
  store(p.kc, "well-test/judge", "made-up-open");
  const first = wellRun(p, { charge: "none" });
  assert.equal(first.exit, 0);
  assert.deepEqual(first.report, { ok: false, exit: 0, reason: "unreported" });
  rmSync(path.join(p.out, "seen"));
  const second = wellRun(p);
  assert.equal(second.exit, 1);
  assert.deepEqual(second.report, { ok: false, reason: "unsettled" });
  assert.equal(existsSync(path.join(p.out, "seen")), false, "the child never started");
  assert.deepEqual(ledgerLines(p.dir).map((l) => l.event), ["reserve"]);
});

test("run settles, releases or leaves open by what the child reports, and exits with the child's code", (t) => {
  const p = place(t);
  store(p.kc, "well-test/judge", "made-up-reports");
  const cases: [string, number, Record<string, unknown>, string[]][] = [
    ["not-sent", 7, { ok: true, exit: 7, event: "release", why: "not-sent" }, ["reserve", "release"]],
    ["refused", 1, { ok: true, exit: 1, event: "release", why: "refused" }, ["reserve", "release"]],
    ["0.05", 0, { ok: true, exit: 0, event: "settle", usd: 0.05 }, ["reserve", "settle"]],
    ["unpriced", 0, { ok: true, exit: 0, event: "settle", usd: 0.02, unpriced: true }, ["reserve", "settle"]],
    ["lots", 0, { ok: false, exit: 0, reason: "bad-charge" }, ["reserve"]],
    [`1${"0".repeat(400)}`, 0, { ok: false, exit: 0, reason: "bad-charge" }, ["reserve"]],
    ["0.0000004", 0, { ok: false, exit: 0, reason: "bad-charge" }, ["reserve"]],
  ];
  cases.forEach(([charge, code, report, events], i) => {
    const ran = wellRun(p, { key: key(String(i)), charge, code });
    assert.equal(ran.exit, code, `the child's exit code ${code} is well's`);
    assert.deepEqual(ran.report, report, `the child reported ${charge}`);
    assert.deepEqual(ledgerLines(p.dir).filter((l) => l.key === key(String(i))).map((l) => l.event), events);
    const release = ledgerLines(p.dir).find((l) => l.key === key(String(i)) && l.event === "release");
    if (release) assert.equal(release.why, charge);
  });
  assert.deepEqual(readdirSync(p.tmp), []);
});

test("a secret that is missing or empty is refused, the child never starts, and the reservation is released", (t) => {
  const p = place(t);
  store(p.kc, "well-test/empty", "");
  for (const [secret, reason, digit] of [["well-test/empty", "empty-secret", "c"], ["well-test/missing", "no-secret", "d"]] as const) {
    const ran = wellRun(p, { secret, key: key(digit) });
    assert.equal(ran.exit, 1);
    assert.deepEqual(ran.report, { ok: false, reason });
    assert.equal(existsSync(path.join(p.out, "seen")), false, "the child never started");
    const lines = ledgerLines(p.dir).filter((l) => l.key === key(digit));
    assert.deepEqual(lines.map((l) => [l.event, l.why]), [["reserve", undefined], ["release", "not-sent"]]);
  }
});

test("a release that cannot be written is reported, so the caller knows the reservation stays open", (t) => {
  const p = place(t);
  // The Keychain is asked between the reserve and the release; another writer holds the ledger's
  // lock meanwhile, so the release as not sent cannot be written.
  const lock = path.join(p.dir, "judge", "ledger.lock");
  const busy: Security = () => {
    mkdirSync(lock);
    return { status: 44, stdout: "" };
  };
  t.after(() => rmSync(lock, { recursive: true, force: true }));
  const outcome = runWithSecret(
    request(p, "9"),
    { security: busy, now: () => new Date().toISOString(), scratch: p.tmp, environment: process.env, lockWaitMs: 100 },
  );
  assert.deepEqual(outcome, { exit: 1, report: { ok: false, reason: "no-secret", left_open: "locked" } });
  assert.deepEqual(ledgerLines(p.dir).map((l) => l.event), ["reserve"], "the reservation is still open, as the report says");
});

test("a Keychain that cannot be asked refuses the call, and the reservation is released as not sent", (t) => {
  const p = place(t);
  const unreachable: Security = () => ({ status: null, stdout: "" });
  const outcome = runWithSecret(
    request(p, "f"),
    { security: unreachable, now: () => new Date().toISOString(), scratch: p.tmp, environment: process.env },
  );
  assert.deepEqual(outcome, { exit: 1, report: { ok: false, reason: "keychain" } });
  assert.equal(existsSync(path.join(p.out, "seen")), false, "the child never started");
  assert.deepEqual(ledgerLines(p.dir).map((l) => [l.event, l.why]), [["reserve", undefined], ["release", "not-sent"]]);
});

test("a command that cannot start releases its reservation as not sent", (t) => {
  const p = place(t);
  store(p.kc, "well-test/judge", "made-up-nostart");
  const args = ["run", "--dir", p.dir, "--keychain", p.kc, "--budget", "judge", "--tool", "test", "--key", key("e"), "--estimate", "0.02", "--secret", "well-test/judge", "--env", "JUDGE_KEY", "--", path.join(p.out, "no-such-command")];
  const ran = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", env: { ...process.env, TMPDIR: p.tmp } });
  assert.equal(ran.status, 1);
  assert.equal(ran.stdout, "");
  const report = JSON.parse(ran.stderr) as Record<string, unknown>;
  assert.equal(report.ok, false);
  assert.equal(report.reason, "not-started");
  assert.deepEqual(ledgerLines(p.dir).map((l) => [l.event, l.why]), [["reserve", undefined], ["release", "not-sent"]]);
  assert.deepEqual(readdirSync(p.tmp), []);
});

test("a call that reports nothing settles at zero on a free budget, and nowhere else", (t) => {
  const p = place(t, 0);
  store(p.kc, "well-test/judge", "made-up-free");
  const free = wellRun(p, { charge: "none", estimate: "0", code: 1 });
  assert.deepEqual([free.exit, free.report], [1, { ok: true, exit: 1, event: "settle", usd: 0 }]);
  assert.equal(wellRun(p, { charge: "none", estimate: "0", code: 0 }).report.ok, true, "the same request runs again");
  const unreadable = wellRun(p, { key: key("b"), charge: "lots", estimate: "0" });
  assert.deepEqual(unreadable.report, { ok: false, exit: 0, reason: "bad-charge" }, "a charge that was reported but cannot be read is still a person's to check");
  setBudgets(p.dir, { judge: unpaced(1) });
  const paid = wellRun(p, { key: key("c"), charge: "none", estimate: "0" });
  assert.deepEqual(paid.report, { ok: false, exit: 0, reason: "unreported" }, "an estimate of zero on a paid budget is not proof that nothing was charged");
  setBudgets(p.dir, { judge: unpaced(1) });
  const stopping = `require('node:fs').writeFileSync(${JSON.stringify(path.join(p.dir, "budgets.json"))}, ${JSON.stringify(JSON.stringify({ judge: unpaced(0) }))})`;
  const stopped = runWithSecret({ ...request(p, "d"), estimate: 0, args: ["-e", stopping] }, { security: systemSecurity, now: () => new Date().toISOString(), scratch: p.tmp, environment: process.env });
  assert.deepEqual(stopped.report, { ok: false, exit: 0, reason: "unreported" }, "a cap set to zero while a paid call runs does not make that call free");
  assert.deepEqual(ledgerLines(p.dir).filter((l) => l.key !== key("d")).map((l) => [l.key[0], l.event, l.usd]), [["a", "reserve", 0], ["a", "settle", 0], ["a", "reserve", 0], ["a", "settle", 0], ["b", "reserve", 0], ["c", "reserve", 0]]);
});

test("Ctrl-C ends the child, and well still settles what the child was charged", { timeout: 60_000 }, async (t) => {
  const p = place(t);
  store(p.kc, "well-test/judge", "made-up-interrupted");
  const charged = "process.on('SIGINT', () => { require('node:fs').writeFileSync(process.env.WELL_CHARGE, '0.018'); process.exit(130); }); setInterval(() => {}, 1000); console.log('sent');";
  const args = ["run", "--dir", p.dir, "--keychain", p.kc, "--budget", "judge", "--tool", "test", "--key", key("a"), "--estimate", "0.02", "--secret", "well-test/judge", "--env", "JUDGE_KEY", "--", process.execPath, "-e", charged];
  // A group of its own, so the signal reaches well and its child together, as a terminal sends it.
  const ran = spawn(process.execPath, [cli, ...args], { detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TMPDIR: p.tmp } });
  let said = "";
  ran.stderr.on("data", (chunk) => (said += chunk));
  ran.stdout.once("data", () => process.kill(-(ran.pid ?? 0), "SIGINT"));
  const [code] = (await once(ran, "close")) as [number | null];
  assert.equal(code, 130, said);
  assert.deepEqual(JSON.parse(said), { ok: true, exit: 130, event: "settle", usd: 0.018 });
  assert.deepEqual(ledgerLines(p.dir).map((l) => l.event), ["reserve", "settle"]);
  assert.deepEqual(readdirSync(p.tmp), [], "well removes its own scratch folder");
});

test("Ctrl-C before the child starts cancels the call, and nothing is sent or reserved", { timeout: 60_000 }, async (t) => {
  const p = place(t);
  store(p.kc, "well-test/judge", "made-up-cancelled");
  // The budgets file is a pipe: opening it to write returns once well has opened it to read, so the
  // signal arrives while well is certainly running and has not yet reserved.
  const budgets = path.join(p.dir, "budgets.json");
  rmSync(budgets);
  assert.equal(spawnSync("/usr/bin/mkfifo", [budgets]).status, 0);
  const args = ["run", "--dir", p.dir, "--keychain", p.kc, "--budget", "judge", "--tool", "test", "--key", key("a"), "--estimate", "0.02", "--secret", "well-test/judge", "--env", "JUDGE_KEY", "--", process.execPath, "-e", child, p.out, "0.018", "0"];
  const ran = spawn(process.execPath, [cli, ...args], { stdio: "ignore", env: { ...process.env, TMPDIR: p.tmp } });
  t.after(() => ran.kill("SIGKILL"));
  const ended = once(ran, "close", { signal: AbortSignal.timeout(30_000) });
  const pipe = await open(budgets, "w");
  ran.kill("SIGINT");
  // Were the signal ignored, well would go on waiting for the budget.
  assert.deepEqual(await ended, [null, "SIGINT"], "well ends by the signal");
  await pipe.close();
  assert.equal(existsSync(path.join(p.out, "seen")), false, "the child never started");
  assert.deepEqual(ledgerLines(p.dir), []);
});
