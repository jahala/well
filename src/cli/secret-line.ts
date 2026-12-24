// Reads the one line of a secret from standard input, never from an argument
// (docs/architecture.md, "key put reads standard input, with echo off on a terminal").
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isatty } from "node:tty";
import { ignoringInterrupt } from "../interrupt.ts";

export type SecretLine = { ok: true; value: string } | { ok: false; reason: "more-than-one-line" | "interrupted" | "echo-not-off" };

const ECHO_NOT_OFF = 3;
const MORE_THAN_ONE_LINE = 4;
const INTERRUPTED = 130;

/**
 * The shell that reads a secret from a terminal. It saves the terminal's settings and restores them
 * however it ends: Return, Ctrl-C, a hang-up or a kill. It turns echo off before it asks, and asks
 * only if echo did go off. After the line, it drains whatever else was pasted, so no further line can
 * run in the owner's shell, and says so by its exit code. The secret leaves it only on standard
 * output, by printf, a builtin, never in an argument.
 */
const READ_SECRET = `
saved=$(/bin/stty -g) || exit ${ECHO_NOT_OFF}
trap '/bin/stty "$saved"' EXIT
trap 'exit ${INTERRUPTED}' HUP INT TERM QUIT
/bin/stty -echo || exit ${ECHO_NOT_OFF}
printf "%s" "$1" >&2
IFS= read -r line || exit 1
/bin/stty -icanon min 0 time 1
extra=$(/bin/dd bs=65536 count=1 2>/dev/null | /usr/bin/wc -c)
printf "\\n" >&2
[ "$extra" -gt 0 ] && exit ${MORE_THAN_ONE_LINE}
printf "%s" "$line"`;

/** On a terminal a shell reads the line with echo off; from a pipe it is everything up to the end. */
export function readSecretLine(name: string): SecretLine {
  if (!isatty(0)) {
    const line = /^([^\r\n]*)(\r?\n)?$/.exec(readFileSync(0, "utf8"));
    return line ? { ok: true, value: line[1] ?? "" } : { ok: false, reason: "more-than-one-line" };
  }
  const prompt = `Paste the secret for ${name}, then press Return: `;
  const read = ignoringInterrupt(() => spawnSync("/bin/sh", ["-c", READ_SECRET, "well", prompt], { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" }));
  if (read.signal || read.status === INTERRUPTED) return { ok: false, reason: "interrupted" };
  if (read.status === ECHO_NOT_OFF) return { ok: false, reason: "echo-not-off" };
  if (read.status === MORE_THAN_ONE_LINE) return { ok: false, reason: "more-than-one-line" };
  return { ok: true, value: read.status === 0 ? read.stdout : "" };
}
