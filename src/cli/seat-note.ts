// `well seat note`, run by a Claude Code statusLine setting: it logs the reading in the statusLine
// JSON and answers the line the session shows. It never fails the session, so every outcome, an
// error included, is one plain line (docs/architecture.md, "seat note never fails the session").
import { noteReading, readAccount, readingOf, statusText } from "../seats.ts";

export interface SeatNote {
  dir: string;
  at: string;
  /** The Claude Code login config the session uses. */
  configFile: string;
  /** Reads the statusLine JSON. */
  input: () => string;
}

/** Runs one read, or null when it fails; its error may quote a file that holds a key, so it is dropped. */
function quietly<T>(read: () => T): { value: T } | null {
  try {
    return { value: read() };
  } catch {
    return null;
  }
}

export function seatNote({ dir, at, configFile, input }: SeatNote): string {
  const body = quietly((): unknown => JSON.parse(input()));
  if (!body) return "well: standard input holds no statusLine JSON";
  const account = quietly(() => readAccount(configFile));
  if (!account) return "well: the login config could not be read";
  const read = readingOf(body.value, at, account.value);
  if (!read.ok) return `well: ${read.reason}`;
  try {
    noteReading(dir, read.reading);
  } catch (error) {
    // Only the fault's code is shown, never its message.
    return `well: seat note failed (${(error as NodeJS.ErrnoException).code ?? (error as Error).name})`;
  }
  return statusText(read.reading);
}
