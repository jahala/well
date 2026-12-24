// The files copied whole from the umbrella are the ones their pin names, so an edit here is caught
// without the network. CI compares them with the umbrella itself (scripts/compare-umbrella.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fixtures } from "./support/ledger.ts";

test("every file copied from the umbrella matches its pinned sum", () => {
  const pin = JSON.parse(readFileSync(path.join(fixtures, "umbrella.json"), "utf8")) as { files: Record<string, { sha256: string }> };
  assert.ok(Object.keys(pin.files).length > 0);
  for (const [name, { sha256 }] of Object.entries(pin.files)) {
    const sum = createHash("sha256").update(readFileSync(path.join(fixtures, name))).digest("hex");
    assert.equal(sum, sha256, `${name} differs from its sum in umbrella.json`);
  }
});
