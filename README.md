# well

well is one door for every call that costs money or needs a key. A program reserves its estimate before it sends, and well refuses when everything spent and held would pass the budget. After the call the program settles what it was charged, and a call that may have been charged is never sent again blind.

It is a command over plain files. It runs no server and makes no network calls.

```
$ key=$(printf '%s' '{"model":"judge-1","question":"Is this the same request?"}' | shasum -a 256 | cut -d' ' -f1)

$ well reserve --budget judge --tool my-tool --key "$key" --usd 0.02
{"ok":true}

$ well reserve --budget judge --tool my-tool --key "$key" --usd 0.02
{"ok":false,"reason":"unsettled"}

$ well settle --budget judge --tool my-tool --key "$key" --usd 0.018
{"ok":true}

$ well status --budget judge
{"ok":true,"budget":"judge","period":"2026-11","spent_usd":0.018,"held_usd":0,"cap_usd":20,"day":{"spent_usd":0.018,"limit_usd":4},"week":{"spent_usd":0.018,"limit_usd":10}}
```

The second reserve is refused because the first is still open: its call may have been charged, so the same request waits until it settles. A call prints one line of JSON and exits 0 when allowed, so a caller sends only on exit 0.

## Why

Tools that spend money on their own each keep their own cap, so each stays under it while together they overspend. A call that timed out may already have been charged, and a plain retry pays twice. Keys sit in environment variables and files where any agent can read them.

well puts every spender of a budget on one ledger. One program's call in flight counts against the next program's reservation, the cap holds across all of them, and a request with an open reservation is refused until a person or a settle closes it.

## What it doesn't do

- It doesn't make the paid call. The calling program does, and well only allows or refuses.
- It doesn't decide what to spend on, or approve large spends.
- It doesn't store answers. Each program keeps its own recorded responses.
- It doesn't run as a server or a proxy. It is a command over files on one machine.

## Install

well needs Node 24 or later and runs with no build step. Clone it and link the command:

```sh
git clone https://github.com/jahala/well.git
cd well
npm install -g .
```

Node does not run TypeScript from inside `node_modules`, so installing a copy (from a tarball, or through npm from the git URL) does not work. Link a clone as above.

## Budgets

The owner sets each budget in `~/.local/share/well/budgets.json`:

```json
{"judge": {"period": "month", "cap_usd": 20, "day_usd": 4, "week_usd": 10}}
```

A reserve must fit the month, the week and the day. The day is the 1,440 minutes up to the reserve, and the week the 10,080 minutes, so no midnight lets two days of spending through at once. `day_usd` and `week_usd` are optional; without them a day is the cap times 3/30 and a week the cap times 1.5/4. A budgets file in any other shape stops every spender with a named error, because a limit that is silently ignored never holds. The file may name its shape, `"format": "well-budgets/2"`, so a copy of well that is older or newer than the file says which of the two to update.

```
$ well reserve --budget judge --tool my-tool --key "$other" --usd 4.5
{"ok":false,"reason":"cap-day","fits_usd":3.982,"frees_at":"2026-11-06T09:12:00.000Z"}
```

A reserve refused on a limit says how much would fit now, under the month, the week and the day together, and when the oldest charge leaves the day or the week it missed.

A budget with `cap_usd` 0 is for calls that cost nothing but still go through one door, such as a rate-limited free API.

## Spending through well

| Command | What it does |
|---|---|
| `well reserve --budget B --tool T --key K --usd N` | holds an estimate before a call |
| `well settle --budget B --tool T --key K --usd N` | records what the call was charged; with `--unpriced`, that nobody can tell the price, and `N` repeats the estimate |
| `well release --budget B --tool T --key K --why W` | frees a reservation: `not-sent`, `refused` by the provider without charge, or `reconciled` by a person who checked the bill |
| `well status --budget B [--period 2026-10]` | shows a month's spent, held and cap, and the day's and week's spent and limit |
| `well status --budget B --tool T --since M` | shows what one tool settled and still holds since a moment, and how many calls settled; either flag may be left out |
| `well export [--budget B] [--period 2026-10]` | prints every settle and release of a month as the ledger holds it, one JSON line each, for a total kept elsewhere. Lines it had to skip are counted on standard error |
| `well breaches` | lists every month whose settled spend passed its cap; it must stay empty |

`--key` is the sha256 of the request's canonical form, which the client computes. An amount is a plain decimal with at most six places, from 0 to 1,000,000. A reserve refused names the limit it missed: `cap`, `cap-week`, `cap-day`, or `unsettled` for a request still open. Only the tool that reserved a call may settle or release it; another is refused with `not-yours`, except a person's `reconciled`. When the bill shows that a call left open was charged, settle it at that amount under the name of the tool that reserved it. Exit codes are 0 allowed, 1 refused, 2 a usage error and 3 a fault, such as a ledger folder that cannot be read. `--dir` names another ledger folder.

## Secrets

`well run` gives one paid call its secret. It reserves the estimate, reads the secret from the macOS Keychain only if the reservation is allowed, and starts the command with the secret in one environment variable:

```sh
well run --budget judge --tool my-tool --key "$key" --estimate 0.02 \
  --secret api.example.com/judge --env EXAMPLE_API_KEY -- my-tool call
```

The command writes what it was charged, such as `0.018`, to the file named in `WELL_CHARGE`, and well settles. It writes `unpriced` when the call was charged and nobody can tell how much, and well settles it at the estimate and counts it apart. It writes `not-sent` or `refused` when nothing was charged, and well releases. A command that writes nothing leaves the reservation open, because the call may have been charged. On a budget with a cap of 0, a call estimated at 0 settles at 0 instead.

`well key set <service/account>` stores a generated secret, and `well key put <service/account>` stores one a provider issued, read from standard input with echo off. Neither ever takes a secret as an argument, prints one, or replaces one that exists. `--keychain` names another keychain file, for these and for `well run`.

This is a convention between cooperating programs, not a lock: any program running as the same user can read a Keychain item well stored.

## Subscription windows

`well seat note` keeps a log of how full a Claude subscription's usage windows are. Set it as the status line in Claude Code's `settings.json`:

```json
{"statusLine": {"type": "command", "command": "well seat note"}}
```

Each time a session's reading changes, it adds a line to `~/.local/share/well/seats/claude/<date>.jsonl`, and the session shows `5h 16% (resets 23:30) · 7d 14%`. well does not limit anything by these readings yet.

## Spend from a program

A program in any language calls the command around each paid call, and sends only on exit 0:

```sh
well reserve --budget judge --tool my-tool --key "$key" --usd 0.02
# make the call, then
well settle --budget judge --tool my-tool --key "$key" --usd 0.018
```

Do not copy `src/ledger/` into a client. A copy falls behind: one old copy applied no day or week limit at all. The command takes about 150 ms of processor time per step, less than that copy did.

The rule lives in a shared test vector, copied here as `test/fixtures/ledger-vector.json`.

## Develop

```sh
npm ci
npm run check
```

`docs/architecture.md` holds the design and every decision with the alternative turned down. `docs/engineering.md` holds the testing doctrine.

## Name

A well is the one place a village draws its water from. Every program that spends draws from the same one here.

## Support

[!["Buy Me A Coffee"](https://www.buymeacoffee.com/assets/img/custom_images/orange_img.png)](https://buymeacoffee.com/jahala)

## License

MIT
