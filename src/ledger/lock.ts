// The lock: a directory beside the file it guards, shared by clients in any runtime
// (jahala/plotplot:contracts/ledger.md, "The lock"; its cases are test/fixtures/ledger-lock.json).
// Its age is the wall clock against the directory's mtime, which only the moment of reading can
// give, so this file reads the clock itself; nothing that clock decides is about money.
import { mkdirSync, rmdirSync, statSync } from "node:fs";
import path from "node:path";

const STALE_LOCK_MS = 60_000;
const pause = new Int32Array(new SharedArrayBuffer(4));

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

/** True when a lock directory is old enough that its holder must have died. */
function isStale(dir: string): boolean {
  const made = statSync(dir, { throwIfNoEntry: false });
  return made !== undefined && Date.now() - made.mtimeMs > STALE_LOCK_MS;
}

/** Makes a directory; false when it is already there. */
function claim(dir: string): boolean {
  try {
    mkdirSync(dir);
    return true;
  } catch (error) {
    if (codeOf(error) !== "EEXIST") throw error;
    return false;
  }
}

/** Removes a directory; false when another process removed it first. */
function removed(dir: string): boolean {
  try {
    rmdirSync(dir);
    return true;
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw error;
    return false;
  }
}

/**
 * Removes a lock older than a minute, which belongs to a writer that died. Only one waiter may break
 * it at a time: it must first take a second lock, the breaker, and checks the lock's age again under
 * it. Without the breaker, a waiter that saw the old lock could remove the fresh one another writer
 * had just taken, and two writers would decide at once. False when another waiter is breaking.
 */
function breakStale(lock: string): boolean {
  const breaker = `${lock}.break`;
  if (!claim(breaker)) {
    if (isStale(breaker)) removed(breaker);
    return false;
  }
  try {
    if (isStale(lock)) removed(lock);
    return true;
  } finally {
    rmdirSync(breaker);
  }
}

/** Takes the lock, breaking a stale one. False after waitMs. */
function takeLock(lock: string, waitMs: number): boolean {
  const until = Date.now() + waitMs;
  for (;;) {
    if (claim(lock)) return true;
    const stale = isStale(lock);
    if (stale && breakStale(lock)) continue;
    if (Date.now() >= until) return false;
    Atomics.wait(pause, 0, 0, stale ? 2 : 25);
  }
}

/**
 * Runs work while holding the lock beside a file, or returns null after waitMs. A lock that is gone
 * when the work is done was broken by another writer, so another decision may have been made at the
 * same time; that is a named fault, never a silent success.
 */
export function underLock<T>(file: string, waitMs: number, work: () => T): T | null {
  const lock = `${file}.lock`;
  if (!takeLock(lock, waitMs)) return null;
  try {
    return work();
  } finally {
    if (!removed(lock)) throw new Error(`the lock on ${path.basename(file)} was broken while this writer held it; what it wrote stands, but another writer may have decided at the same time`);
  }
}
