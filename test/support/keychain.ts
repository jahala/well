// What the keys tests share: a throwaway keychain in a folder under WELL_TMP, created through
// `security -i` so it never joins the owner's search list, and deleted after.
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { setBudgets, unpaced } from "./ledger.ts";
import { scratchRoot } from "./scratch.ts";

export interface Place {
  /** The ledger folder, with a judge budget of the given cap. */
  dir: string;
  /** A throwaway keychain, unlocked. */
  kc: string;
  /** What the child writes: the sha256 of the secret it saw, and every process's arguments. */
  out: string;
  /** The temporary folder well's own scratch files go to. */
  tmp: string;
}

export function place(t: TestContext, capUsd = 1): Place {
  const root = mkdtempSync(path.join(scratchRoot(), "keys-"));
  const [dir, out, tmp] = ["ledger", "out", "tmp"].map((name) => path.join(root, name)) as [string, string, string];
  for (const folder of [dir, out, tmp]) mkdirSync(folder);
  setBudgets(dir, { judge: unpaced(capUsd) });
  const kc = path.join(root, "test.keychain-db");
  const made = spawnSync("/usr/bin/security", ["-i"], { input: `create-keychain -p ${randomBytes(16).toString("hex")} ${kc}\n`, encoding: "utf8" });
  assert.equal(made.status, 0, "a throwaway keychain is created");
  t.after(() => {
    spawnSync("/usr/bin/security", ["delete-keychain", kc]);
    rmSync(root, { recursive: true, force: true });
  });
  return { dir, kc, out, tmp };
}

/** Stores a value the test chose, through standard input, so it never sits in an argument. */
export function store(kc: string, item: string, value: string): void {
  const [service, account] = item.split("/");
  const stored = spawnSync("/usr/bin/security", ["-i"], { input: `add-generic-password -s ${service} -a ${account} -w "${value}" ${kc}\n`, encoding: "utf8" });
  assert.equal(stored.status, 0, stored.stdout + stored.stderr);
}

export function lookup(kc: string, item: string): { status: number | null; value: string } {
  const [service, account] = item.split("/");
  const found = spawnSync("/usr/bin/security", ["find-generic-password", "-s", service ?? "", "-a", account ?? "", "-w", kc], { encoding: "utf8" });
  return { status: found.status, value: found.stdout.replace(/\n$/, "") };
}
