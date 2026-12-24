// Hard limits a file can break: no em dash in anything this repository wrote.
// What tend writes beside the map pages (its renderer, map.js, its rubric) is tend's, so it is skipped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const emDash = String.fromCodePoint(0x2014);
const byTend = (file: string): boolean => file.startsWith("docs/tend/") && !file.endsWith(".tend.html");

function ownFiles(): string[] {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    encoding: "utf8",
  });
  return out.split("\0").filter((path) => path !== "" && !byTend(path) && existsSync(path));
}

test("no file this repository wrote carries an em dash", () => {
  const files = ownFiles();
  assert.ok(files.length > 0, "git listed no files");
  const offenders = files.filter((path) => readFileSync(path, "utf8").includes(emDash));
  assert.deepEqual(offenders, []);
});
