// The command's arguments, checked without running it: parse() is pure, so a usage error is known to
// have touched nothing. test/command.test.ts holds that the command exits 2 on one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../src/cli/arguments.ts";
import { key } from "./support/ledger.ts";

const context = { now: "2026-10-27T09:30:00.000Z", dir: "/home/owner/ledger" };
const at = context.now;
const read = (args: string[]) => parse(args, context);

/** A run's flags, with some changed or, given as null, left out. */
function flags(all: Record<string, string>, changed: Record<string, string | null> = {}): string[] {
  return Object.entries({ ...all, ...changed }).flatMap(([flag, value]) => (value === null ? [] : [`--${flag}`, value]));
}
const event = { dir: "/d", budget: "judge", tool: "a", key: key("a") };
const run = { ...event, estimate: "0.02", secret: "well-test/judge", env: "JUDGE_KEY", keychain: "/tmp/k.keychain-db" };

test("every command reads into its own values, with the clock and the folder filled in", () => {
  const money = { dir: "/d", budget: "judge", tool: "a", key: key("a") };
  const item = { service: "api.example.com", account: "judge" };
  const cases: [string[], object][] = [
    [["reserve", ...flags(event, { usd: "0.25" })], { name: "reserve", ...money, usd: 0.25 }],
    [["settle", ...flags(event, { usd: "0", dir: null })], { name: "settle", ...money, dir: context.dir, usd: 0 }],
    [["settle", ...flags(event, { usd: "0.25" }), "--unpriced"], { name: "settle", ...money, usd: 0.25, unpriced: true }],
    [["release", ...flags(event, { why: "refused" })], { name: "release", ...money, why: "refused" }],
    [["status", "--budget", "judge"], { name: "status", dir: context.dir, budget: "judge", period: "2026-10", at }],
    [["status", "--budget", "judge", "--period", "2026-09", "--dir", "/d"], { name: "status", dir: "/d", budget: "judge", period: "2026-09", at }],
    [["status", "--budget", "judge", "--tool", "pollen", "--since", "2026-10-26T10:00:00Z"], { name: "spend", dir: context.dir, budget: "judge", tool: "pollen", since: "2026-10-26T10:00:00Z" }],
    [["status", "--budget", "judge", "--tool", "pollen"], { name: "spend", dir: context.dir, budget: "judge", tool: "pollen", since: "2026-10-01T00:00:00.000Z" }],
    [["export"], { name: "export", dir: context.dir, period: "2026-10" }],
    [["export", "--budget", "judge", "--period", "2026-09"], { name: "export", dir: context.dir, budget: "judge", period: "2026-09" }],
    [["breaches", "--dir", "/d"], { name: "breaches", dir: "/d" }],
    [["key", "set", "api.example.com/judge"], { name: "key set", item }],
    [["key", "put", "api.example.com/judge", "--keychain", "/tmp/k"], { name: "key put", item, keychain: "/tmp/k" }],
    [["seat", "note"], { name: "seat note", dir: context.dir, at }],
    [
      ["run", ...flags(run), "--", "node", "-e", "--flag"],
      { name: "run", request: { ...event, estimate: 0.02, secret: { service: "well-test", account: "judge" }, env: "JUDGE_KEY", keychain: "/tmp/k.keychain-db", command: "node", args: ["-e", "--flag"] } },
    ],
  ];
  for (const [args, command] of cases) {
    // Through JSON, so a flag that was not given and one that is undefined read the same.
    assert.deepEqual(JSON.parse(JSON.stringify(read(args))), { ok: true, command }, args.join(" "));
  }
});

test("a usage error names what is wrong", () => {
  const spend = (changed: Record<string, string | null>, verb = "reserve") => [verb, ...flags({ ...event, usd: "0.1" }, changed)];
  const release = (changed: Record<string, string | null>) => ["release", ...flags({ ...event, why: "not-sent" }, changed)];
  const child = (changed: Record<string, string | null>) => ["run", ...flags(run, changed), "--", "true"];
  const huge = `1${"0".repeat(400)}`;
  const cases: [string[], RegExp][] = [
    [[], /name a command: reserve, .*seat note/],
    [["spend"], /unknown command; use reserve/],
    [["constructor"], /unknown command;/],
    [["reserve", "settle", ...flags(event, { usd: "0.1" })], /flags only/],
    [["breaches", "--dir", "/d", "extra"], /flags only/],
    ...(["budget", "tool", "key", "usd"] as const).map((flag): [string[], RegExp] => [spend({ [flag]: null }), new RegExp(`needs --${flag}`)]),
    [spend({ usd: null }, "settle"), /needs --usd/],
    ...["abc", "-0.1", "1e-3", huge, "0.0000004", "1000000.000001", ".5"].map((usd): [string[], RegExp] => [["reserve", ...flags(event), `--usd=${usd}`], /--usd must be dollars/]),
    [["settle", ...flags(event), `--usd=${huge}`], /--usd must be dollars/],
    [[...spend({}), "--unpriced"], /reserve does not take --unpriced/],
    [[...spend({ usd: null }, "settle"), "--unpriced"], /needs --usd/],
    [spend({ unpriced: "yes" }, "settle"), /flags only/],
    [spend({ usd: "" }), /--usd must not be empty/],
    [spend({ dir: "" }), /--dir must not be empty/],
    [[...spend({ usd: null }), "--usd"], /--usd/],
    [spend({ why: "not-sent" }), /does not take --why/],
    [spend({ colour: "red" }), /--colour/],
    [spend({ key: "ABC" }), /--key must be the request's sha256/],
    [spend({ key: key("A") }), /--key must be the request's sha256/],
    [spend({ tool: "My Tool" }), /--tool must be lowercase/],
    [spend({ budget: "../judge" }), /--budget must be lowercase/],
    [spend({ period: "2026-10" }), /does not take --period/],
    // No caller may choose the month it spends in.
    [spend({ at: "2099-01-01T00:00:00.000Z" }), /does not take --at/],
    [spend({ at: "2099-01-01T00:00:00.000Z" }, "settle"), /does not take --at/],
    [release({ at: "2099-01-01T00:00:00.000Z" }), /does not take --at/],
    [release({ why: null }), /needs --why/],
    [release({ why: "forgot" }), /--why must be one of not-sent, refused, reconciled/],
    [release({ usd: "0" }), /does not take --usd/],
    [["status"], /needs --budget/],
    [["status", "--budget", "judge", "--period", "2026-13"], /--period must be a month/],
    [["status", "--budget", "judge", "--period", "202610"], /--period must be a month/],
    [["status", "--budget", "judge", "--since", "yesterday"], /--since must be a moment/],
    [["status", "--budget", "judge", "--since", "2026-02-31T00:00:00Z"], /--since must be a moment/],
    [["status", "--budget", "judge", "--period", "2026-10", "--tool", "a"], /--period, or --tool and --since/],
    [["breaches", "--budget", "judge"], /does not take --budget/],
    [["export", "--tool", "a"], /does not take --tool/],
    [["reserve", ...flags(event, { usd: "0.1" }), "--", "true"], /only well run takes a command/],
    [["run", ...flags(run)], /needs the command to run/],
    [["run", ...flags(run), "--"], /needs the command to run/],
    ...(["secret", "env", "estimate", "key"] as const).map((flag): [string[], RegExp] => [child({ [flag]: null }), new RegExp(`needs --${flag}`)]),
    [child({ usd: "0.1" }), /does not take --usd/],
    [child({ secret: "noslash" }), /--secret must be <service\/account>/],
    [child({ secret: "well test/judge" }), /--secret must be <service\/account>/],
    [child({ env: "judge_key" }), /--env must be an environment variable/],
    [child({ env: "WELL_CHARGE" }), /--env must be .* not WELL_CHARGE/],
    [["run", ...flags(run, { estimate: null }), "--estimate=-1", "--", "true"], /--estimate must be dollars/],
    [child({ keychain: "relative.keychain-db" }), /--keychain must be an absolute path/],
    [child({ keychain: "/tmp/a b.keychain-db" }), /--keychain must be an absolute path/],
    [["key"], /unknown command; use .*key set, key put/],
    [["key", "get", "well-test/judge"], /unknown command;/],
    ...["set", "put"].flatMap((verb): [string[], RegExp][] => [
      [["key", verb], /needs <service\/account>/],
      [["key", verb, "noslash"], /must be two names joined by one slash/],
      [["key", verb, "well-test/judge", "extra"], /takes one <service\/account>/],
      [["key", verb, "well-test/judge", "--budget", "judge"], /does not take --budget/],
    ]),
    [["seat"], /unknown command;/],
    [["seat", "note", "--at", "noon"], /--at must be a moment/],
  ];
  for (const [args, named] of cases) {
    const parsed = read(args);
    assert.ok(!parsed.ok, `well ${args.join(" ")} is refused`);
    assert.match(parsed.usage, named, `well ${args.join(" ")}`);
  }
});

test("a secret given as an argument by mistake is never repeated", () => {
  const secret = "sk-made-up-secret";
  for (const args of [["key", "put", "svc/acct", secret], ["key", "putt", "svc/acct", secret], ["key", "put", secret], ["reserve", secret], [secret], ["seat", "note", secret]]) {
    const parsed = read(args);
    assert.ok(!parsed.ok);
    assert.ok(!parsed.usage.includes(secret), parsed.usage);
  }
});
