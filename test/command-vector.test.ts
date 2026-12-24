// The command against the umbrella's vector: every step gets the library's answer, writes the same
// line, and leaves a status that matches sums counted straight from the ledger.
import { test } from "node:test";
import assert from "node:assert/strict";
import { well } from "./support/command.ts";
import { ledgerFolder, ledgerLines, outcome, send, setBudgets, stepsBudget, sums, vector, type Step } from "./support/ledger.ts";

const now = (): string => new Date().toISOString();

function eventArgs(dir: string, step: Step): string[] {
  const args = [step.event, "--dir", dir, "--budget", vector.budget, "--tool", step.tool, "--key", step.key];
  return step.event === "release" ? [...args, "--why", step.why ?? "reconciled"] : [...args, "--usd", String(step.usd), ...(step.unpriced ? ["--unpriced"] : [])];
}

test("the command answers every step of the vector as the library does, writes the same ledger, and status sums it", (t) => {
  const byLibrary = ledgerFolder(t, stepsBudget(vector.cap_usd));
  const byCommand = ledgerFolder(t, stepsBudget(vector.cap_usd));
  const period = now().slice(0, 7);
  let cap = vector.cap_usd;
  vector.steps.forEach((step, i) => {
    cap = step.owner_sets_cap_usd ?? cap;
    for (const dir of [byLibrary, byCommand]) setBudgets(dir, stepsBudget(cap));
    const library = send({ dir: byLibrary, at: now() }, step);
    const { exit, out } = well(eventArgs(byCommand, step));
    // The moment a window frees depends on the minute each was asked in.
    assert.deepEqual({ ...out, frees_at: null }, { ...library, frees_at: null }, `step ${i + 1} (${step.because})`);
    assert.equal(exit, library.ok ? 0 : 1, `step ${i + 1} exits 0 when allowed and 1 when refused`);
    assert.equal(outcome(library), step.expect, `step ${i + 1} (${step.because})`);
    const status = well(["status", "--dir", byCommand, "--budget", vector.budget, "--period", period]);
    const { spent, held } = sums(ledgerLines(byCommand), period);
    const spent_usd = spent / 1e6;
    assert.deepEqual(
      [status.exit, status.out],
      [0, { ok: true, budget: vector.budget, period, spent_usd, held_usd: held / 1e6, cap_usd: cap, day: { spent_usd, limit_usd: vector.day_usd }, week: { spent_usd, limit_usd: vector.week_usd } }],
      `status after step ${i + 1}`,
    );
  });
  const bare = (dir: string) => ledgerLines(dir).map(({ at: _at, period: _period, ...rest }) => rest);
  assert.deepEqual(bare(byCommand), bare(byLibrary));
  assert.deepEqual(sums(ledgerLines(byCommand), period), { spent: 1_380_000, held: 0, open: [] });
  assert.deepEqual(well(["breaches", "--dir", byCommand]), { exit: 0, out: { ok: true, periods: 1, breaches: [] }, stdout: '{"ok":true,"periods":1,"breaches":[]}\n' });
});
