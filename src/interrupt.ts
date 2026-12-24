/**
 * Runs work that waits on a child while Ctrl-C reaches only the child. A terminal sends Ctrl-C to
 * both; the child decides how to end, and well outlives it to finish what depends on that: restoring
 * a terminal, or settling a call that was charged.
 */
export function ignoringInterrupt<T>(work: () => T): T {
  const ignore = (): void => {};
  process.on("SIGINT", ignore);
  try {
    return work();
  } finally {
    process.removeListener("SIGINT", ignore);
  }
}
