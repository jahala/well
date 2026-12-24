#!/usr/bin/env node
// The command: a client in any language spends through the ledger by calling `well`, so the rule
// has one implementation (docs/architecture.md). A call prints one JSON line and exits 0 when
// allowed, 1 when refused, 2 on a usage error, and 3 on a fault: the ledger folder or the Keychain
// could not be read or written, or a read was locked out. Three commands print something else:
// `well run`, whose standard output is the child's, prints its line on standard error and exits with
// the child's code once the child has started; `well export` prints one line per event, and on standard error how many lines it skipped; and `well
// seat note` prints the plain line a session shows, and always exits 0.
//
// This file is the edge: it reads the arguments, the clock, the home folder and the environment, and
// hands them on.
import { readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { isatty } from "node:tty";
import { parse, type Command } from "./cli/arguments.ts";
import { seatNote } from "./cli/seat-note.ts";
import { readSecretLine } from "./cli/secret-line.ts";
import { putSecret, setSecret, systemSecurity } from "./keychain.ts";
import { appendEvent, readBreaches, readClosed, readSpend, readStatus } from "./ledger/ledger.ts";
import { runWithSecret } from "./run.ts";

const ALLOWED = 0;
const REFUSED = 1;
const USAGE = 2;
const FAULT = 3;

/**
 * How long a read waits for the ledger's lock. A writer holds it for milliseconds, and a read the
 * lock keeps out is a fault: it could not read, which is neither a breach nor a refusal.
 */
const READ_LOCK_WAIT_MS = 2_000;

interface Outcome {
  exit: number;
  /** What is printed, one line each: an object as JSON, a string as it is. */
  lines: readonly (object | string)[];
  /** One more JSON line, on standard error. */
  aside?: object;
}

const now = (): string => new Date().toISOString();

const written = (answer: { ok: boolean }): Outcome => ({ exit: answer.ok ? ALLOWED : REFUSED, lines: [answer] });
const read = (answer: { ok: boolean; reason?: string }): Outcome => ({ exit: answer.reason === "locked" ? FAULT : answer.ok ? ALLOWED : REFUSED, lines: [answer] });

function statusLineInput(): string {
  if (isatty(0)) throw new Error("no statusLine JSON on standard input");
  return readFileSync(0, "utf8");
}

/** Carries out a command against the ledger folder and the Keychain, and says how to exit. */
function carryOut(command: Command): Outcome {
  const lockWaitMs = READ_LOCK_WAIT_MS;
  switch (command.name) {
    case "reserve":
      return written(appendEvent({ ...command, event: command.name, now }));
    case "settle":
      return written(appendEvent({ ...command, event: command.name, now }));
    case "release":
      return written(appendEvent({ ...command, event: command.name, now }));
    case "status":
      return read(readStatus({ ...command, lockWaitMs }));
    case "spend":
      return read(readSpend({ ...command, lockWaitMs }));
    case "breaches":
      return read(readBreaches({ ...command, lockWaitMs }));
    case "export": {
      const answer = readClosed({ ...command, lockWaitMs });
      if (!answer.ok) return read(answer);
      // Standard output holds only ledger lines, so what is missing from them is said on standard error.
      return { exit: ALLOWED, lines: answer.lines, ...(answer.torn > 0 ? { aside: { torn_lines: answer.torn } } : {}) };
    }
    case "key set":
    case "key put": {
      const secret = `${command.item.service}/${command.item.account}`;
      const line = command.name === "key put" ? readSecretLine(secret) : null;
      if (line && !line.ok) return written(line);
      const stored = line ? putSecret(command.item, line.value, command.keychain, systemSecurity) : setSecret(command.item, command.keychain, systemSecurity);
      return stored.ok ? { exit: ALLOWED, lines: [{ ok: true, secret }] } : written(stored);
    }
    case "run": {
      const deps = { security: systemSecurity, now, scratch: tmpdir(), environment: process.env };
      const { exit, report } = runWithSecret(command.request, deps);
      return { exit, lines: [report] };
    }
    case "seat note": {
      const configFile = path.join(process.env.CLAUDE_CONFIG_DIR || homedir(), ".claude.json");
      return { exit: ALLOWED, lines: [seatNote({ ...command, configFile, input: statusLineInput })] };
    }
    default:
      return command satisfies never;
  }
}

function main(argv: readonly string[]): Outcome {
  const parsed = parse(argv, { now: now(), dir: path.join(homedir(), ".local", "share", "well") });
  if (!parsed.ok) return argv[0] === "seat" ? { exit: ALLOWED, lines: [`well: ${parsed.usage.replace(/\s+/g, " ")}`] } : { exit: USAGE, lines: [parsed] };
  try {
    return carryOut(parsed.command);
  } catch (error) {
    return { exit: FAULT, lines: [{ ok: false, error: (error as Error).message }] };
  }
}

const argv = process.argv.slice(2);
const { exit, lines, aside } = main(argv);
const out = argv[0] === "run" ? process.stderr : process.stdout;
out.write(lines.map((line) => `${typeof line === "string" ? line : JSON.stringify(line)}\n`).join(""));
if (aside) process.stderr.write(`${JSON.stringify(aside)}\n`);
process.exitCode = exit;
