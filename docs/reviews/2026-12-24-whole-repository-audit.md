# Whole-repository audit, 2026-12-24

Every finding below was reproduced or read in the code before it was written down. The ledger comparison ran on a copy of the owner's real ledger, which was removed after; no amounts from it are in this file.

## Verdict

well is on track: the rule is right, it is tested against a contract other clients share, and nothing in the owner's ledger had gone wrong. But a single malformed line from another client could open a budget completely, and two reads would have crashed as the ledger grew, so the code was not yet as safe as its documents said.

## The state it was in

| | Before | After |
|---|---|---|
| Tests | 82, all passing, none skipped, none ever deleted | 99, all passing, none skipped; every earlier check kept, but those of the retired page |
| CI on master | green; the map job failed on every Dependabot pull request | green; that job is skipped where its key is not available |
| Largest source file | 600 lines holding the rule, files, lock, totals and operations | the rule is pure, in a module of its own, held by a test |
| Known vulnerable packages | 0 | 0 |
| Open issues | 13 | 4, each waiting on something outside this repository, listed below |

## Findings, most harmful first

All are CONFIRMED and fixed in the change that carries this report.

1. **A malformed line opened the cap.** `src/ledger.ts`, `parseLedger()` and `micro()`. A settle with no amount made the month's sum "not a number", and every comparison with that is false, so a $900 reserve was allowed on a $1 cap. An event of no known kind counted as a release and freed an open request to be sent again. Fix: a line is an event only when its kind, key, amount and moment can be read; anything else is skipped and counted as torn. A saved state holding a sum that is not a number, as an older copy leaves it, is rebuilt.
2. **A rebuild of the totals would refuse all spending.** `prune()` spread one argument per minute into `Math.max()`, which fails past roughly 125,000. A budget with that many busy minutes in its history would have failed on every call once its state file was lost. Fix: a loop.
3. **`well breaches`, the bed's metric, crashed on a large month.** The same mistake in `judgeMonth()`, past about 125,000 reserves in a month. Fix: a loop.
4. **A fault after the event was written.** `appendEvent()` saved the totals again after appending, so a failure there exited 3 for a reserve that stood. The caller would not send, and the request stayed blocked. Fix: the state is saved once, before the event.
5. **Ctrl-C lost a charge.** `well run` died with its child, so a call that had been charged was never settled, and well's scratch folder stayed behind. Fix: from the moment the child starts, well outlives it. Before that, Ctrl-C still cancels the call.
6. **A free call that got no answer blocked its request** (issue 13). Fix: it settles at 0 when the estimate is 0 and the cap was 0 before the call started.
7. **`well breaches` forgot a budget the owner removed.** It walked the budgets file, not the ledgers. Fix: it walks the ledgers, and judges a month that names no cap by the last one the ledger names.
8. **`well status` wrote the state file**, which the documents said no read does. Fix: only a writer saves it.
9. **A read of a large month held the lock while it parsed**, so writers waited. Fix: only the file's length is read under the lock.
10. **well could write lines its own contract refuses**: a tool or budget name with capitals or spaces. Fix: names, keys and moments are checked against the umbrella's schema's shapes on every write.
11. **The rule was written twice**, in `tally()` and in the running totals, and the test compared one with the other. Fix: one `addLines()`, and tests that sum the lines themselves.
12. **A secret given as an argument by mistake was printed back.** `well key put svc/acct <secret>` repeated its words in the usage message, so the secret reached the caller's log. Fix: no message repeats a word that is not a flag.
13. **Argument checks relied on their order** (issue 4), and a new command fell through to the ledger. Fix: one check per flag, one entry per command, and an unhandled command fails the type check.

A second review, of the change itself, found faults in its first version: the state file left a way around finding 1, Ctrl-C was ignored too early, a free call was judged by the cap after it ran, and two new reads were silent about skipped lines. Each got a failing test and a fix, and findings 1, 5, 6 and 7 describe the result.

## What is good, and to be protected

- The vector: a rule shared by three runtimes, written once, with the copy's sum checked offline and the original compared in CI.
- The lock and its breaker, with contention tested by real processes.
- Secrets: never in an argument, a file or a message, and tests that search for them everywhere.
- Refusals are values and faults are thrown, with one catch.
- `scripts/test.ts`, which fails a run that leaves anything behind.
- Decisions recorded with the alternative turned down.

## What is left

| What | Waits on | Done when |
|---|---|---|
| Issue 3: only the tool that reserved may settle or release, except `reconciled` | the umbrella's vector, which plotplot said it would change first | the copied vector carries the case and `decide()` passes it. The running totals must then hold each reservation's tool, a new state version, so every pinned copy should update together |
| Issue 15: a cost nobody can price is recorded as unknown | the umbrella's contract: `usd` must be a number there, and an older copy would count anything else as torn | the contract has a value for it, and status counts such calls beside the total |
| Issue 11: trust `budgets.json` only when the owner signed it | hedge's `hedge sign`, not built yet, and the umbrella's answer/2 contract | an unsigned edit stops every spender |
| Issue 6, its last part: the goal of the map's `well` page | the owner's own ruling | the owner approves or refuses it |
| The lock is one per month file, so in the first moments of a month a writer for each month can decide without seeing the other. CONFIRMED by reading; the overlap is at most what those two calls hold | the umbrella's contract, which names the lock | the contract names one lock per budget |
| An event's moment is read before the wait for the lock, so a writer that waited past a minute does not count charges written meanwhile in that later minute against its day and week. CONFIRMED by reading; small, because the month still counts them | the same contract change | the moment is taken under the lock |
| Issue 22: the copies of the ledger in pollen and graft are from before 0.9.0: they count malformed lines and fold them into the shared state, where an event of no known kind cannot be told apart afterwards. The judge skill's copy is older still: it keeps no state, compares only the month's cap, so a budget's day and week limits do not hold there, and throws on a malformed line. CONFIRMED by reading all three; the installed command moved to 0.9.0 the same day | each client: call the command, or copy `src/ledger/` whole | no client carries a copy from before 0.9.0. Only then may the owner add `format` to `budgets.json` |
| No command calls `src/conductor.ts`, and nothing reads the log `well seat note` keeps | the start gate on the map's seats page | the gate reads both, or they go |

## Refuted

- "The public repository still carries the private one's branches." It holds three; the rest were stale names in a local clone.
- "The owner's ledger may already hold malformed lines." Every line in it is whole and valid by the contract's schema.
- "Splitting the ledger will make old and new copies rebuild the totals in turns." They share the state file's format, and twenty turns on one folder caused no rebuild.
- "The contention test guards the breaker." On a loaded machine it can pass without it; the umbrella's lock cases are what catch its removal every time.
