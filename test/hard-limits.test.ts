// Hard limits a file can break: no em dash in anything this repository wrote.
// What tend writes beside the map pages is tend's, so it is skipped, and so is the comment tend puts at
// the top of the two documents this repository fills in itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const emDash = String.fromCodePoint(0x2014);
const byTend = new Set(["components.html", "first.html", "index.html", "loop.css", "loop.js", "map.js", "overview.html"].map((name) => `docs/tend/${name}`));

function ownFiles(): string[] {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    encoding: "utf8",
  });
  return out.split("\0").filter((path) => path !== "" && !byTend.has(path) && existsSync(path));
}

test("no file this repository wrote carries an em dash", () => {
  const files = ownFiles();
  assert.ok(files.length > 0, "git listed no files");
  const offenders = files.filter((path) => readFileSync(path, "utf8").replace(/^<!--.*-->$/gm, "").includes(emDash));
  assert.deepEqual(offenders, []);
});
