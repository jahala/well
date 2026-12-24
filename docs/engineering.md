# Engineering in well: how it is tested, and the recipes

## Testing doctrine

- The failing test comes first. A change to the rule starts as a change to the umbrella's vector.
- Tests write real files in a folder under `WELL_TMP`, never a mock of the file system, and never the owner's real ledger folder.
- Tests that touch the Keychain create a throwaway keychain under `WELL_TMP` through `security -i` and delete it after; they never touch the owner's login keychain. A check that a secret stays hidden stores a made-up value and searches every output, file and process argument for it. The check that `well key put` reads with echo off runs well on a pseudo-terminal through an inline Python helper in `test/keys.test.ts`; nothing type-checks that helper yet. These tests need macOS, for `/usr/bin/security` and `/usr/bin/python3`: on a Linux machine they fail.
- What is pure is tested without a process: every usage error in `test/arguments.test.ts`, every wrong budgets file in `test/budgets.test.ts`. Tests that start the command hold what only a process can show: its output, its exit code, and that it wrote nothing.
- `test/support/` holds what several tests share. Its `sums()` counts a ledger without well's own code, so an answer is never compared with itself.
- Time, the folder and the tool are passed in. No test waits on a fixed sleep longer than the lock's own pause.
- `scripts/test.ts` runs the suite, or the test files it is given, then fails if anything is left under `WELL_TMP` or the working tree changed; `test/runner.test.ts` holds that it does. A test that removes its own temporary folder is the one allowed removal. A test refuses to start without `WELL_TMP` (`test/support/scratch.ts`), so no run writes to the system's temporary folder unchecked. Run one file the same way, `node scripts/test.ts test/ledger.test.ts`, and stamp checks with `tend verify <page> --runner "node scripts/test.ts --test-reporter=tap {evidence}"`.
- Output is clean: a passing run prints only the test runner's lines.

## Which tests run when

| When | Command | Time |
|---|---|---|
| after each edit | `npm run typecheck` | 2 s |
| while working on a part | `node scripts/test.ts test/<part>.test.ts` | the slowest single test, on the lock, takes 16 s |
| before a pull request, and in CI on every one | `npm run check` | 41 s |
| in CI only, because it needs the network | `node scripts/compare-umbrella.ts` | under 1 s |

The times are from CI on 2026-12-24, on GitHub's macOS runner with 99 tests; a busy Mac takes several times longer. Test files run at the same time, so a slow file is split by subject before a check is cut.

## Where CI runs

The check and map jobs run on GitHub's macOS runners, because the keys tests need `/usr/bin/security` and `/usr/bin/python3`, so pointing them at a Linux runner fails them. Self-hosted runners are opt-in only, through the repository variable `CI_RUNS_ON` (such as `["self-hosted", "macOS", "well"]`). It stays unset while the repository is public, so no stranger's pull request runs on a maintainer's machine. The map lint reads jahala/tend, which is private, through a read-only deploy key stored as the `TEND_DEPLOY_KEY` secret; neither a pull request from a fork nor one from Dependabot can see it, so the map lint runs on pushes and on this repository's own branches. The check job also runs `scripts/compare-umbrella.ts`, which compares every file copied from the umbrella with the original at the commit `test/fixtures/umbrella.json` names, byte for byte. A third job, on Linux, lints the workflow file and its shell steps with actionlint. The check job fetches the whole history, because `test/manifest.test.ts` reads the commit `garden.json` pins.

## Recipes

### Add a command or a flag

1. A flag gets one entry in `checks` in `src/cli/arguments.ts`: how its text is read, and what it must be. Every command that takes the flag shares it.
2. A command gets one entry in `shapes` there, listing its flags, and one case in `carryOut` in `src/cli.ts`; the type checker names the missing case.
3. Its usage errors go in `test/arguments.test.ts`, and what it does in `test/command.test.ts`.
4. The README's table names it.

### Take a change to the rule

1. The change lands in the umbrella first: `jahala/plotplot:contracts/fixtures/ledger/vector.json`, with its page.
2. Copy the vector whole to `test/fixtures/ledger-vector.json`, and the lock cases (`jahala/plotplot:contracts/fixtures/ledger/lock.json`) to `test/fixtures/ledger-lock.json`.
3. Write the new commit and each changed file's sha256 into `test/fixtures/umbrella.json`, and run `node scripts/compare-umbrella.ts`.
4. Run `npm run check`; change `src/ledger/rule.ts` until every step passes.
5. If the change alters the lock or the state file, first check for yourself that no client carries a copy of the ledger, by searching every project's main branch and the owner's skills for `underLock`. Then move the installed command only while no `well` command runs, because one under way still holds the old code: a `well run` keeps the old lock until it settles.

### Give a client the ledger

A client in any language calls the command and sends only on exit 0:

```sh
well reserve --budget judge --tool my-tool --key "$key" --usd 0.02
# make the call, then
well settle --budget judge --tool my-tool --key "$key" --usd 0.018
# or, if the call never left
well release --budget judge --tool my-tool --key "$key" --why not-sent
```

A client that needs a secret lets well hold it, and reports its charge in the file `WELL_CHARGE` names:

```sh
well run --budget judge --tool my-tool --key "$key" --estimate 0.02 \
  --secret api.example.com/judge --env EXAMPLE_API_KEY -- my-tool call
# inside my-tool, after the call: echo 0.018 > "$WELL_CHARGE"
# or, if it was charged and nobody can tell how much: echo unpriced > "$WELL_CHARGE"
```

Never give a client a copy of `src/ledger/`; `docs/architecture.md` says why.
