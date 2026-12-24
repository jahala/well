// Runs the command as a client does: src/cli.ts as a child process.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

export const cli = path.join(import.meta.dirname, "..", "..", "src", "cli.ts");

export interface Ran {
  exit: number | null;
  out: Record<string, unknown>;
  stdout: string;
}

/** Runs the command and holds it to its one promise about output: one JSON line, nothing on stderr. */
export function well(args: readonly string[], input?: string): Ran {
  const ran = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", input });
  assert.equal(ran.stderr, "", `well ${args.join(" ")} wrote to stderr`);
  assert.match(ran.stdout, /^[^\n]+\n$/, `well ${args.join(" ")} printed one line`);
  return { exit: ran.status, out: JSON.parse(ran.stdout) as Record<string, unknown>, stdout: ran.stdout };
}
