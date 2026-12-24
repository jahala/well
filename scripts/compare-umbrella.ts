// Compares every file copied from the umbrella with the umbrella's own at the pinned commit, byte
// for byte (test/fixtures/umbrella.json). It needs the network, so CI runs it and the suite does not;
// test/umbrella.test.ts holds the copies to the sums in the pin offline.
import { readFileSync } from "node:fs";
import path from "node:path";

interface Pin {
  repository: string;
  commit: string;
  files: Record<string, { path: string; sha256: string }>;
}

const fixtures = path.join(import.meta.dirname, "..", "test", "fixtures");
const pin = JSON.parse(readFileSync(path.join(fixtures, "umbrella.json"), "utf8")) as Pin;

const differing = await Promise.all(
  Object.entries(pin.files).map(async ([name, { path: source }]) => {
    const answer = await fetch(`https://raw.githubusercontent.com/${pin.repository}/${pin.commit}/${source}`, { signal: AbortSignal.timeout(30_000) });
    if (!answer.ok) return `${source} could not be read: HTTP ${answer.status}`;
    const same = readFileSync(path.join(fixtures, name)).equals(Buffer.from(await answer.arrayBuffer()));
    return same ? null : `test/fixtures/${name} differs from ${source} at ${pin.commit}`;
  }),
);
const problems = differing.filter((problem) => problem !== null);
for (const problem of problems) process.stderr.write(`${problem}\n`);
if (problems.length > 0) process.exitCode = 1;
else process.stdout.write(`${Object.keys(pin.files).length} files match ${pin.repository} at ${pin.commit}\n`);
