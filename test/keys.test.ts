// Storing secrets: well key set and well key put. Every check runs against a throwaway keychain, and
// a made-up secret is searched for in everything well prints and every argument it passes.
// test/run.test.ts holds what happens to a secret once a call needs it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { putSecret, readSecret, setSecret, systemSecurity, type Security } from "../src/keychain.ts";
import { cli, well } from "./support/command.ts";
import { lookup, place } from "./support/keychain.ts";

test("key set stores a generated secret that reads back non-empty, prints it nowhere, and never replaces one", (t) => {
  const p = place(t);
  const set = well(["key", "set", "well-test/generated", "--keychain", p.kc]);
  assert.equal(set.exit, 0, set.stdout);
  assert.deepEqual(set.out, { ok: true, secret: "well-test/generated" });
  const stored = lookup(p.kc, "well-test/generated");
  assert.equal(stored.status, 0);
  assert.ok(stored.value.length >= 32, "the generated secret is at least 32 characters");
  assert.ok(!set.stdout.includes(stored.value), "the secret is not printed");
  const again = well(["key", "set", "well-test/generated", "--keychain", p.kc]);
  assert.equal(again.exit, 1);
  assert.deepEqual(again.out, { ok: false, reason: "exists" });
  assert.equal(lookup(p.kc, "well-test/generated").value, stored.value, "an existing secret is never replaced");
});

// A terminal for well: runs the command on a pseudo-terminal, waits for the prompt, types the line
// this helper reads on its own standard input, and prints everything the terminal showed.
const terminal = [
  "import os, pty, select, sys",
  "line = sys.stdin.buffer.read()",
  "pid, fd = pty.fork()",
  "if pid == 0:",
  "    os.execv(sys.argv[1], sys.argv[1:])",
  "shown, typed = b'', False",
  "while True:",
  "    ready, _, _ = select.select([fd], [], [], 20)",
  "    if not ready:",
  "        break",
  "    try:",
  "        chunk = os.read(fd, 4096)",
  "    except OSError:",
  "        break",
  "    if not chunk:",
  "        break",
  "    shown += chunk",
  "    if not typed and b'then press Return' in shown:",
  "        os.write(fd, line)",
  "        typed = True",
  "_, status = os.waitpid(pid, 0)",
  "sys.stdout.buffer.write(shown)",
  "sys.exit(os.waitstatus_to_exitcode(status))",
].join("\n");

test("key put stores the one line on standard input, reads it back equal, and prints it nowhere", (t) => {
  const p = place(t);
  const secret = `sk-made-up-${randomBytes(16).toString("hex")}`;
  const put = well(["key", "put", "api.example.com/judge", "--keychain", p.kc], `${secret}\n`);
  assert.equal(put.exit, 0, put.stdout);
  assert.deepEqual(put.out, { ok: true, secret: "api.example.com/judge" });
  assert.equal(lookup(p.kc, "api.example.com/judge").value, secret);
  assert.ok(!put.stdout.includes(secret), "the secret is not printed");
  const again = well(["key", "put", "api.example.com/judge", "--keychain", p.kc], "sk-other\n");
  assert.deepEqual([again.exit, again.out], [1, { ok: false, reason: "exists" }]);
  assert.equal(lookup(p.kc, "api.example.com/judge").value, secret, "an existing secret is never replaced");
});

test("key put on a terminal reads with echo off, so the terminal never shows the secret", (t) => {
  const p = place(t);
  const secret = `sk-typed-${randomBytes(16).toString("hex")}`;
  const ran = spawnSync("/usr/bin/python3", ["-c", terminal, process.execPath, cli, "key", "put", "api.example.com/typed", "--keychain", p.kc], { input: `${secret}\n`, encoding: "utf8" });
  assert.equal(ran.status, 0, ran.stdout + ran.stderr);
  assert.ok(ran.stdout.includes("then press Return"), "well asked for the secret");
  assert.ok(ran.stdout.includes('{"ok":true,"secret":"api.example.com/typed"}'), ran.stdout);
  assert.ok(!ran.stdout.includes(secret), "the terminal never showed the secret");
  assert.equal(lookup(p.kc, "api.example.com/typed").value, secret);
});

test("key put on a terminal refuses a paste of more than one line, and leaves nothing pending to run", { timeout: 60_000 }, (t) => {
  const p = place(t);
  const secret = `sk-pasted-${randomBytes(8).toString("hex")}`;
  // After well exits, whatever is still pending on the terminal would run in the owner's shell. Here
  // the shell reads the terminal raw, waiting half a second at most, and shows what it found.
  const after = `${process.execPath} ${cli} key put api.example.com/pasted --keychain ${p.kc}; /bin/stty -icanon min 0 time 5; printf 'pending:[%s]\\n' "$(dd bs=4096 count=1 2>/dev/null)"`;
  const ran = spawnSync("/usr/bin/python3", ["-c", terminal, "/bin/sh", "-c", after], { input: `${secret}\necho second-line-ran\n`, encoding: "utf8", timeout: 50_000 });
  assert.ok(ran.stdout.includes('{"ok":false,"reason":"more-than-one-line"}'), ran.stdout);
  assert.ok(ran.stdout.includes("pending:[]"), `nothing was left pending: ${ran.stdout}`);
  assert.ok(!ran.stdout.includes(secret), "the terminal never showed the secret");
  assert.notEqual(lookup(p.kc, "api.example.com/pasted").status, 0, "nothing is stored");
});

test("key put on a terminal turns echo back on when the read is interrupted", { timeout: 60_000 }, (t) => {
  const p = place(t);
  const after = `${process.execPath} ${cli} key put api.example.com/cancelled --keychain ${p.kc}; /bin/stty -a`;
  const ran = spawnSync("/usr/bin/python3", ["-c", terminal, "/bin/sh", "-c", after], { input: "\u0003", encoding: "utf8", timeout: 50_000 });
  assert.ok(ran.stdout.includes('{"ok":false,"reason":"interrupted"}'), ran.stdout);
  const flags = ran.stdout.split("\n").find((line) => line.includes("lflags")) ?? "";
  assert.match(flags, /(^|\s)echo(\s|$)/, `echo is on again: ${flags}`);
  assert.notEqual(lookup(p.kc, "api.example.com/cancelled").status, 0);
});

test("key put refuses an empty line, more than one line, and a secret it cannot store safely, and stores nothing", (t) => {
  const p = place(t);
  const cases: [string, string, string][] = [
    ["empty", "\n", "empty-secret"],
    ["nothing", "", "empty-secret"],
    ["two", "sk-one\nsk-two\n", "more-than-one-line"],
    ["space", "sk-has space\n", "unstorable"],
    ["quote", 'sk-has"quote\n', "unstorable"],
    ["backslash", "sk-has\\slash\n", "unstorable"],
  ];
  for (const [account, input, reason] of cases) {
    const put = well(["key", "put", `well-test/${account}`, "--keychain", p.kc], input);
    assert.deepEqual([put.exit, put.out], [1, { ok: false, reason }], `input ${JSON.stringify(input)}`);
    assert.notEqual(lookup(p.kc, `well-test/${account}`).status, 0, `nothing is stored for ${JSON.stringify(input)}`);
  }
  assert.deepEqual(putSecret({ service: "well-test", account: "newline" }, "sk-a\nadd-generic-password -s x -a y -w z", p.kc, systemSecurity), { ok: false, reason: "unstorable" });
  assert.notEqual(lookup(p.kc, "x/y").status, 0, "a newline cannot smuggle a second command into security -i");
});

test("key set refuses a store that reads back empty, and removes the empty item", (t) => {
  const p = place(t);
  // The store goes through the real Keychain, but its value is emptied on the way, as piping a
  // value into `security add-generic-password -w` does.
  const emptying: Security = (args, input) => systemSecurity(args, input?.replace(/ -w \S+ /, ' -w "" '));
  assert.deepEqual(setSecret({ service: "well-test", account: "emptied" }, p.kc, emptying), { ok: false, reason: "empty-secret" });
  assert.notEqual(lookup(p.kc, "well-test/emptied").status, 0, "the empty item is removed");
});

test("the secret passes to security only on standard input, never in an argument", (t) => {
  const p = place(t);
  const calls: { args: readonly string[]; input: string | undefined }[] = [];
  const recording: Security = (args, input) => {
    calls.push({ args, input });
    return systemSecurity(args, input);
  };
  assert.deepEqual(setSecret({ service: "well-test", account: "recorded" }, p.kc, recording), { ok: true });
  const value = lookup(p.kc, "well-test/recorded").value;
  assert.ok(calls.some((call) => call.input?.includes(value)), "the store sends the secret on standard input");
  assert.ok(calls.every((call) => !call.args.some((arg) => arg.includes(value))), "no argument carries the secret");
  const read = readSecret({ service: "well-test", account: "recorded" }, p.kc, recording);
  assert.deepEqual(read, { ok: true, value });
  const given = `sk-given-${randomBytes(8).toString("hex")}`;
  assert.deepEqual(putSecret({ service: "well-test", account: "given" }, given, p.kc, recording), { ok: true });
  assert.ok(calls.some((call) => call.input?.includes(given)), "the put sends the secret on standard input");
  assert.ok(calls.every((call) => !call.args.some((arg) => arg.includes(value) || arg.includes(given))), "no argument carries either secret");
});
