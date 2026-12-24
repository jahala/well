// The layer rules in AGENTS.md, held by a test: the core is pure, only the command reads the clock,
// the environment, the home folder and the temporary folder, and each module imports only the
// modules it may depend on. A rule written only in prose drifts; this one fails the run that breaks it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const src = path.join(import.meta.dirname, "..", "src");
const modules = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ts")).sort();
const text = (name: string): string => readFileSync(path.join(src, name), "utf8");
const importsOf = (name: string): string[] => [...text(name).matchAll(/^import\b[^;]*? from "([^"]+)";/gm)].map((match) => match[1] ?? "");

/** The modules of this tree each module may import, from AGENTS.md's shape. */
const mayImport: Record<string, string[]> = {
  // core
  "ledger/money.ts": [],
  "ledger/lines.ts": ["ledger/money.ts"],
  "ledger/budgets.ts": ["ledger/money.ts"],
  "ledger/rule.ts": ["ledger/budgets.ts", "ledger/lines.ts", "ledger/money.ts"],
  // io
  "ledger/lock.ts": [],
  "ledger/files.ts": ["ledger/budgets.ts"],
  "ledger/totals.ts": ["ledger/files.ts", "ledger/lines.ts", "ledger/money.ts", "ledger/rule.ts"],
  "ledger/ledger.ts": ["ledger/budgets.ts", "ledger/files.ts", "ledger/lines.ts", "ledger/lock.ts", "ledger/money.ts", "ledger/rule.ts", "ledger/totals.ts"],
  // keys
  "keychain.ts": [],
  "interrupt.ts": [],
  "run.ts": ["interrupt.ts", "keychain.ts", "ledger/files.ts", "ledger/ledger.ts", "ledger/lines.ts", "ledger/money.ts"],
  // seats
  "seats.ts": ["ledger/files.ts", "ledger/lock.ts"],
  "conductor.ts": ["seats.ts"],
  // command
  "cli/arguments.ts": ["keychain.ts", "ledger/lines.ts", "ledger/money.ts", "run.ts"],
  "cli/secret-line.ts": ["interrupt.ts"],
  "cli/seat-note.ts": ["seats.ts"],
  "cli.ts": ["cli/arguments.ts", "cli/seat-note.ts", "cli/secret-line.ts", "keychain.ts", "ledger/ledger.ts", "run.ts"],
};

test("each module imports only the modules it may depend on, and every module has a place in the shape", () => {
  assert.deepEqual(modules, Object.keys(mayImport).sort(), "a new module gets its line in AGENTS.md's shape and here");
  for (const name of modules) {
    const own = importsOf(name).filter((from) => from.startsWith(".")).map((from) => path.join(path.dirname(name), from));
    assert.deepEqual(own.sort(), mayImport[name], `${name} imports`);
  }
});

/** The modules that decide and check, and so must give the same answer for the same arguments. */
const pure = ["ledger/money.ts", "ledger/lines.ts", "ledger/budgets.ts", "ledger/rule.ts", "cli/arguments.ts"];

test("the core and the argument parser do no input or output", () => {
  const outside = pure.flatMap((name) => importsOf(name).filter((from) => !from.startsWith(".") && from !== "node:util").map((from) => `${name} imports ${from}`));
  assert.deepEqual(outside, []);
});

/** Reads of the world a function would otherwise take as an argument. */
const edgeReads = /process\.env|Date\.now\(|new Date\(\)|homedir\(|tmpdir\(/g;

/**
 * The reads allowed outside src/cli.ts, each with its reason. The lock's age is the wall clock
 * against a directory's mtime, which only the moment of reading can give; nothing it decides is
 * about money.
 */
const allowed: Record<string, Record<string, number>> = {
  "ledger/lock.ts": { "Date.now(": 3 },
};

test("only the command reads the clock, the environment, the home folder and the temporary folder", () => {
  const found = modules
    .filter((name) => name !== "cli.ts")
    .map((name) => [name, Object.fromEntries([...Map.groupBy(text(name).matchAll(edgeReads), ([read]) => read)].map(([read, all]) => [read, all.length]))] as const)
    .filter(([, counts]) => Object.keys(counts).length > 0);
  assert.deepEqual(Object.fromEntries(found), allowed);
});
