// well run: one paid call with its secret (docs/tend/keys.tend.html). It reserves the estimate,
// reads the secret only once the reservation is allowed, starts the child with the secret in one
// environment variable, and closes the reservation by what the child reports.
//
// The child reports through a file whose path is in WELL_CHARGE: dollars charged as a plain
// decimal, such as 0.018, to settle; `unpriced` to settle at the estimate a call that was charged at a
// price nobody can tell; `not-sent` or `refused` to release. Its standard output and error are the caller's, and an exit code cannot carry dollars, so a file any language or shell
// can write is the simplest channel that cannot mix with the child's own output. A child that
// reports nothing leaves the reservation open, because the call may already have been charged, unless
// the budget is free: the owner set its cap to 0 and the call was estimated at 0, so nothing can have
// been charged, and it settles at 0.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { constants } from "node:os";
import path from "node:path";
import { ignoringInterrupt } from "./interrupt.ts";
import { readSecret, type Item, type Security } from "./keychain.ts";
import { readBudget } from "./ledger/files.ts";
import { appendEvent } from "./ledger/ledger.ts";
import type { ReleaseWhy } from "./ledger/lines.ts";
import { parseDollars } from "./ledger/money.ts";

export const CHARGE_VARIABLE = "WELL_CHARGE";

export interface RunRequest {
  dir: string;
  keychain?: string;
  budget: string;
  tool: string;
  key: string;
  estimate: number;
  secret: Item;
  /** The environment variable the child finds the secret in. */
  env: string;
  command: string;
  args: readonly string[];
}

export interface RunDeps {
  security: Security;
  now: () => string;
  /** The folder well makes its own scratch folder in, for the charge file. */
  scratch: string;
  /** The environment the child starts from, before the secret and WELL_CHARGE are added. */
  environment: NodeJS.ProcessEnv;
  /** How long a write waits for the ledger's lock; the ledger's own default when absent. */
  lockWaitMs?: number;
}

export interface RunOutcome {
  exit: number;
  report: Record<string, unknown>;
}

type Closing = { event: "settle"; usd: number; unpriced?: true } | { event: "release"; why: ReleaseWhy };
type Report = Closing | { reason: "unreported" | "bad-charge" };

/** What the child wrote to its charge file, for a call estimated at so much. */
function readReport(file: string, estimate: number): Report {
  const text = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  if (text === "") return { reason: "unreported" };
  if (text === "not-sent" || text === "refused") return { event: "release", why: text };
  if (text === "unpriced") return { event: "settle", usd: estimate, unpriced: true };
  const usd = parseDollars(text);
  return usd === null ? { reason: "bad-charge" } : { event: "settle", usd };
}

export function runWithSecret(request: RunRequest, deps: RunDeps): RunOutcome {
  const { dir, budget, tool, key, estimate } = request;
  const write = (event: Closing | { event: "reserve"; usd: number }) => appendEvent({ dir, budget, tool, key, now: deps.now, lockWaitMs: deps.lockWaitMs, ...event });
  /**
   * Ends a call that never left the machine. A release that cannot be written leaves the reservation
   * open, and the report says so, so the caller knows the request stays blocked until a person
   * reconciles it.
   */
  const notSent = (report: Record<string, unknown>): RunOutcome => {
    const released = write({ event: "release", why: "not-sent" });
    return { exit: 1, report: released.ok ? report : { ...report, left_open: released.reason } };
  };

  const held = write({ event: "reserve", usd: estimate });
  if (!held.ok) return { exit: 1, report: held };
  const secret = readSecret(request.secret, request.keychain, deps.security);
  if (!secret.ok) return notSent(secret);

  // Read before the child starts: a cap set to 0 while a paid call runs does not make that call free.
  const free = estimate === 0 && readBudget(dir, budget)?.cap_usd === 0;
  const folder = mkdtempSync(path.join(deps.scratch, "well-run-"));
  const call = (): RunOutcome => {
    const charge = path.join(folder, "charge");
    const env = { ...deps.environment, [request.env]: secret.value, [CHARGE_VARIABLE]: charge };
    const ran = spawnSync(request.command, [...request.args], { stdio: "inherit", env });
    if (ran.error) return notSent({ ok: false, reason: "not-started", error: ran.error.message });
    const exit = ran.status ?? 128 + (ran.signal ? constants.signals[ran.signal] : 0);
    let report = readReport(charge, estimate);
    if (free && "reason" in report && report.reason === "unreported") report = { event: "settle", usd: 0 };
    if ("reason" in report) return { exit, report: { ok: false, exit, reason: report.reason } };
    const closed = write(report);
    return { exit, report: closed.ok ? { ok: true, exit, ...report } : { ok: false, exit, reason: closed.reason } };
  };
  try {
    // Until here Ctrl-C ends well, and nothing was sent. From here it is the child's to answer, and
    // well stays to settle what the child was charged.
    return ignoringInterrupt(call);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
