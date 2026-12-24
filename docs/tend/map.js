window.tendMap = {
  "schema": "tend-export/4",
  "map": "docs/tend",
  "pages": [
    {
      "id": "command",
      "kind": "loop",
      "title": "Reserve, settle and release from any language",
      "dek": "A client in any language spends through the ledger by calling one command that prints one JSON line and answers by its exit code, so the rule has one implementation.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "`well reserve`, `well settle` and `well release` spend. `well status` shows what a budget, or one tool on it, spent and holds. `well export` prints a month's closed lines. `well breaches` counts the months whose spend passed the cap, which must stay zero. A client gates on the exit code: 0 allowed, 1 refused, 2 a usage error, 3 a fault.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "the command's answers equal the library's on every step of the vector, run as a child process against real files, and it writes the same ledger",
          "method": "code",
          "who": null,
          "evidence": "test/command-vector.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "c035a782515452",
          "principal": "cli"
        },
        {
          "id": "c2",
          "claim": "status sums match the ledger, and hold a reservation still open from the month before",
          "method": "code",
          "who": null,
          "evidence": "test/command.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "5513e71a8ed6f1",
          "principal": "cli"
        },
        {
          "id": "c3",
          "claim": "a usage error exits 2 and writes nothing; with no budget every command refuses with exit 1 and writes nothing",
          "method": "code",
          "who": null,
          "evidence": "test/command.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "ad6e903a8ed6f1",
          "principal": "cli"
        },
        {
          "id": "c4",
          "claim": "breaches names every month whose settled spend passed its cap, and is zero when none did",
          "method": "code",
          "who": null,
          "evidence": "test/command.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "ef5eaa2a8ed6f1",
          "principal": "cli"
        },
        {
          "id": "c5",
          "claim": "garden.json is a bed's manifest, valid against the umbrella's schema, and its command, metric and install pin are true of this tree",
          "method": "code",
          "who": null,
          "evidence": "test/manifest.test.ts",
          "reads": [
            "garden.json",
            "package.json",
            "test/fixtures/"
          ],
          "state": "pass",
          "stamp": "e3d44864ff7b17",
          "principal": "cli"
        },
        {
          "id": "c6",
          "claim": "every command's arguments read into its own values, and every usage error names what is wrong, without touching a file",
          "method": "code",
          "who": null,
          "evidence": "test/arguments.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "bc847803127382",
          "principal": "cli"
        },
        {
          "id": "c7",
          "claim": "status says what one tool settled and holds since a moment, and how many calls settled, in every month since",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "1b4384e1eb4ffc",
          "principal": "cli"
        },
        {
          "id": "c8",
          "claim": "export prints one line per settle and release of a month, each valid by the umbrella's ledger schema",
          "method": "code",
          "who": null,
          "evidence": "test/command.test.ts",
          "reads": [
            "test/fixtures/"
          ],
          "state": "pass",
          "stamp": "ac516e7875f75d",
          "principal": "cli"
        }
      ],
      "needs": [
        "ledger"
      ],
      "children": [],
      "for": [
        "the-owner"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-10-27 planned, not built",
        "2026-10-26 built on cape-town's order: the five checks were written first and failed for want of the command, then passed. The command matches the library on all 14 steps of the vector and writes a byte-identical ledger. Exit 3 was added for a ledger folder that cannot be read, so an I/O failure never reads as a refusal. `well run` moved to the keys loop. Installing a copy fails because Node will not strip types under node_modules, so well installs from a clone (docs/architecture.md)",
        "2026-12-24 the arguments became a pure module: one check per flag, one entry per command, `seat note` among them. Its 60 usage errors are now checked without starting a process, and an unhandled command fails the type check",
        "2026-12-24 `--tool`, `--since` and `well export` added, so no client reads the ledger's files itself. Budget and tool names are held to the umbrella's schema, which well could break before; every line of the owner's ledger already met it"
      ],
      "releases": null,
      "release": null,
      "state": "done",
      "proof": {
        "from": [
          "command"
        ],
        "pass": 8,
        "claimed": 0,
        "fail": 0,
        "human": 0,
        "open": 0
      },
      "capture": null
    },
    {
      "id": "keys",
      "kind": "loop",
      "title": "One door for the secrets of paid calls",
      "dek": "A secret is read from the Keychain at the moment of the call that needs it, handed only to that call, and never printed, logged, written or passed on a command line.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "`well run` reserves, reads the secret, starts the command with it in one environment variable, and settles or releases by what the command writes to the file `WELL_CHARGE` names. `well key set` stores a generated secret and `well key put` one a provider issued, read as one line with echo off. Both read it back to refuse an empty one.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "key set stores a generated secret that reads back non-empty, prints it nowhere and never replaces one; a store that reads back empty is refused and removed",
          "method": "code",
          "who": null,
          "evidence": "test/keys.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "7cea856286f95a",
          "principal": "cli"
        },
        {
          "id": "c2",
          "claim": "a made-up secret appears in no output of well, no file, and no process's arguments, and reaches the child only in the variable the caller names",
          "method": "code",
          "who": null,
          "evidence": "test/run.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "6a1be428386190",
          "principal": "cli"
        },
        {
          "id": "c3",
          "claim": "a refused reservation means the child never starts and the Keychain is never asked; a call whose reservation is still open is never run again",
          "method": "code",
          "who": null,
          "evidence": "test/run.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "08145a08386190",
          "principal": "cli"
        },
        {
          "id": "c4",
          "claim": "run settles, releases or leaves the reservation open by what the child reports, and exits with the child's code",
          "method": "code",
          "who": null,
          "evidence": "test/run.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "87cd0138386190",
          "principal": "cli"
        },
        {
          "id": "c5",
          "claim": "a missing or empty secret, or a command that cannot start, is refused before the child runs and its reservation released as not sent",
          "method": "code",
          "who": null,
          "evidence": "test/run.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "77bb2e98386190",
          "principal": "cli"
        },
        {
          "id": "c6",
          "claim": "a usage error in run or key set names what is wrong before anything is read",
          "method": "code",
          "who": null,
          "evidence": "test/arguments.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "65a812e3127382",
          "principal": "cli"
        },
        {
          "id": "c7",
          "claim": "key put stores the one line on standard input, read with echo off on a terminal, reads it back equal and never replaces one; an empty line, more than one line, or a character security -i could misread is refused and nothing stored",
          "method": "code",
          "who": null,
          "evidence": "test/keys.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "0e46e93286f95a",
          "principal": "cli"
        },
        {
          "id": "c8",
          "claim": "a call that reports nothing settles at 0 on a free budget when it was estimated at 0, and stays open everywhere else",
          "method": "code",
          "who": null,
          "evidence": "test/run.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "3deaf8e8386190",
          "principal": "cli"
        },
        {
          "id": "c9",
          "claim": "Ctrl-C ends the child, and well still settles what the child was charged",
          "method": "code",
          "who": null,
          "evidence": "test/run.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "2b4cbef8386190",
          "principal": "cli"
        }
      ],
      "needs": [
        "command"
      ],
      "children": [],
      "for": [
        "the-owner"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-10-27 planned, not built; mull found that piping a value into `security add-generic-password -w` stores an empty password",
        "2026-10-26 built on cape-town's order: the six checks were written first and failed for want of the code, then passed. Moving the secret into the child's arguments, or reading it before the reservation, each made a check fail. A keychain created through `security -i` stays off the owner's search list, `security -i` exits non-zero when its command fails, and `ps -E` shows no other process's environment on this macOS. The item is named with `--secret`, because `--key` is the request's sha256 everywhere else (docs/architecture.md)",
        "2026-10-27 `well key put` built on cape-town's order: its check was written first and failed. The echo check, run through a pseudo-terminal, caught the first draft asking before echo was off; removing echo-off made it fail again",
        "2026-11-04 a release `well run` cannot write is reported: the report says `left_open` with the reason, where before the key stayed blocked in silence. Dropping the report made the check fail",
        "2026-11-04 key put's terminal edges: the read runs in a shell that restores the terminal however it ends, asks only once echo is off, and drains a multi-line paste so nothing pending runs in the owner's shell. Tested through a pseudo-terminal; leaving out the drain made the paste check fail. A failing `stty -echo` cannot be made on a real terminal in the suite, so that refusal is untested",
        "2026-11-04 the docs now say plainly that the door holds for cooperating clients only (on plotplot's decision): any program running as the owner can read an item well stored, and enforcing more would need a signed program or a locked keychain",
        "2026-12-24 a free budget no longer stops its caller: an unreported call estimated at 0 under a cap of 0 settles at 0. Dropping the cap from that condition made the check fail",
        "2026-12-24 Ctrl-C killed well before it could settle a call its child had been charged for, and left its scratch folder behind. It now outlives the child from the moment the child starts; before that Ctrl-C still cancels the call, which the first version of this fix got wrong",
        "2026-12-24 `well key put` repeated a secret given as an argument by mistake in its usage message. No message repeats a word that is not a flag now"
      ],
      "releases": null,
      "release": null,
      "state": "done",
      "proof": {
        "from": [
          "keys"
        ],
        "pass": 9,
        "claimed": 0,
        "fail": 0,
        "human": 0,
        "open": 0
      },
      "capture": null
    },
    {
      "id": "ledger",
      "kind": "loop",
      "title": "Reserve before the call, settle after, never resend blind",
      "dek": "Every reserve, settle and release is decided by the umbrella's vector under one shared lock, so the owner's cap holds across programs and no call that may have been charged is sent again.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "Clients in several runtimes spend on one budget. The rule is written once, as a vector each of them passes, and the lock is a directory any runtime can make. Only a person's word clears a call that may have been charged.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "every step of the vector gets the decision the vector names, and a line is written exactly when the step is allowed",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "a80f7091eb4ffc",
          "principal": "cli"
        },
        {
          "id": "c2",
          "claim": "every file copied from the umbrella matches its pinned sum, and CI compares it with the original byte for byte",
          "method": "code",
          "who": null,
          "evidence": "test/umbrella.test.ts",
          "reads": [
            "test/fixtures/"
          ],
          "state": "pass",
          "stamp": "a0526df87935f5",
          "principal": "cli"
        },
        {
          "id": "c3",
          "claim": "with no budget, nothing is written and the event is refused",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "cecbe0e1eb4ffc",
          "principal": "cli"
        },
        {
          "id": "c4",
          "claim": "an open reservation from the month before still blocks the same key",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "1d6ea5b1eb4ffc",
          "principal": "cli"
        },
        {
          "id": "c5",
          "claim": "a stale lock is removed, and a live one makes the writer wait and then give up without taking it",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "3a430231eb4ffc",
          "principal": "cli"
        },
        {
          "id": "c6",
          "claim": "every across-months case of the vector and every lock case from the umbrella gets the outcome it names: a reservation stays open however old, and a stale lock is broken only under the breaker",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [
            "test/fixtures/"
          ],
          "state": "pass",
          "stamp": "9a1e2b8763f585",
          "principal": "cli"
        },
        {
          "id": "c7",
          "claim": "the running totals equal sums counted straight from the lines after every event of a random history, with writers that never touch them, torn lines, a lost state file and a line written to an older month, and a decision's cost stays flat from a thousand lines to two hundred thousand",
          "method": "code",
          "who": null,
          "evidence": "test/totals.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "213f15a01ade7a",
          "principal": "cli"
        },
        {
          "id": "c8",
          "claim": "every pacing case of the vector gets the decision it names, and a budget's own day and week limits win over those derived from its cap",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [
            "test/fixtures/"
          ],
          "state": "pass",
          "stamp": "af7dc6e763f585",
          "principal": "cli"
        },
        {
          "id": "c9",
          "claim": "every unpriced case of the vector gets the decision it names, and every total says how many of its calls nobody could price",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [
            "test/fixtures/"
          ],
          "state": "pass",
          "stamp": "1576bec763f585",
          "principal": "cli"
        },
        {
          "id": "c10",
          "claim": "one lock guards every month, and an event's moment is read under it, so a writer that waited counts what was charged meanwhile",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [
            "test/fixtures/"
          ],
          "state": "pass",
          "stamp": "bd863e8763f585",
          "principal": "cli"
        },
        {
          "id": "c11",
          "claim": "many writers meeting at a stale lock at the same instant never pass the cap, every allowed reserve is written, and none crashes after writing",
          "method": "code",
          "who": null,
          "evidence": "test/lock.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "88968deee5edb2",
          "principal": "cli"
        },
        {
          "id": "c12",
          "claim": "cape-town decides whether a reserve line carries the cap it was decided under, as a change to the umbrella's vector, so a breach is judged against the cap in force that month (proposal in Tried, 2026-10-26)",
          "method": "human",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "pass",
          "stamp": "322289b1ede316",
          "principal": "human:cape-town"
        },
        {
          "id": "c13",
          "claim": "an allowed reserve writes the cap it was decided under, and every month of the vector's breaches is judged as the vector names, from real files",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "09cbb441eb4ffc",
          "principal": "cli"
        },
        {
          "id": "c14",
          "claim": "a line that is not a whole event, such as a settle with no amount, is skipped and counted, and never opens the cap or frees an open request",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "288adc71eb4ffc",
          "principal": "cli"
        },
        {
          "id": "c15",
          "claim": "a reserve refused on a limit says how much fits under the month, the week and the day together, and when its window frees",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "01c30441eb4ffc",
          "principal": "cli"
        },
        {
          "id": "c16",
          "claim": "no read writes anything, and a state that cannot be saved stops the event before it is written",
          "method": "code",
          "who": null,
          "evidence": "test/ledger.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "93868fc1eb4ffc",
          "principal": "cli"
        },
        {
          "id": "c17",
          "claim": "a month of 150,000 calls and totals rebuilt from 150,000 busy minutes are read whole",
          "method": "code",
          "who": null,
          "evidence": "test/ledger-size.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "bcb04edc4dbc48",
          "principal": "cli"
        },
        {
          "id": "c18",
          "claim": "the owner's budgets file is read strictly, and one that names another format says which of the two to update",
          "method": "code",
          "who": null,
          "evidence": "test/budgets.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "ace0ac28ffd9c2",
          "principal": "cli"
        },
        {
          "id": "c19",
          "claim": "the core imports nothing that reads or writes, and each module imports only the modules it may",
          "method": "code",
          "who": null,
          "evidence": "test/layers.test.ts",
          "reads": [
            "src/"
          ],
          "state": "pass",
          "stamp": "dc34c230e85bf9",
          "principal": "cli"
        }
      ],
      "needs": [],
      "children": [],
      "for": [
        "the-owner"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-10-26 cultivate drafted the contract and the vector (jahala/cultivate PR 5); the umbrella landed them (jahala/plotplot PR 159); the owner's judge runner gained the ledger, all 14 steps passing, and the vector caught a cap check made strict at step 13",
        "2026-10-27 moved here as TypeScript; the judge runner carries a byte-identical copy",
        "2026-10-26 open, not built: `well breaches` judges every month against today's cap, because the ledger records no past caps. Proposal: every reserve line carries `cap_usd`, the cap it was decided under, and a month breaches when its settled spend passes the highest cap its reserves carry. Old lines without it are judged against today's cap and named as such. This is a vector change, so it starts in the umbrella; cape-town decides whether to take it",
        "2026-10-27 cape-town accepted the proposal; the umbrella landed it as drafted here (jahala/plotplot PR 170, a12dad3), and the vector is pinned at that commit. src/ledger.ts writes `cap_usd` on every allowed reserve and judges each month by the highest cap its reserves carry; stopping the write made three checks fail",
        "2026-10-27 budgets.json is read strictly: a period other than month, a cap that is not a number of dollars, or an unknown field exits 3 and names the fault, where before a year's budget was enforced per month and a mistyped cap read as a missing budget",
        "2026-10-27 the stale-lock race fixed: many writers meeting at a stale lock passed the cap in 5 of 20 synchronised trials, because a waiter could remove the fresh lock another had just taken. A stale lock is now broken by one waiter at a time under a second lock; 60 trials never passed the cap. The other clients still break stale locks the old way until the umbrella's contract adds the breaker",
        "2026-10-27 amounts checked once: a settle of 1 followed by 400 zeros was written as null and counted as nothing spent, and an amount under a millionth held nothing. The command, the charge file and the library now refuse an amount that is not a plain decimal of at most six places from 0 to 1,000,000; allowing a seventh place made two checks fail",
        "2026-10-27 `--at` removed from reserve, settle and release, on cape-town's decision: with it a caller could spend in an empty month or resend a key open in the real one. The command tests now write history through the library and act in the present",
        "2026-11-04 the vector pinned at b22982d, with the umbrella's lock cases: a reservation now stays open however old, read from every month up to this one, and every lock case holds. Reading only the month before made the across-months check fail again; pacing comes next",
        "2026-11-04 a torn last line no longer halts spending (found by cultivate in production): readers skip and count a line that is not a whole event, status shows torn_lines, and the next event starts a fresh line. Gluing the next event to the fragment made the check fail; the seat log got the same fix",
        "2026-11-04 a decision folds in only what is new: running totals in state.json. On a copy of the real 180,000-line ledger the first decision built the state in 135 ms and each after it took 2 to 3 ms. Folding an older month out of order, or skipping a trailing partial line, each made a check fail",
        "2026-11-04 pacing built: day and week limits inside the month, windows counted by the minute, `well status` shows the day and week. Building it found a fault in the umbrella vector b22982d, mine: under the full rule, the steps' week of 1.00 binds once step 15 raises the cap to 1.50, and the across-months cases get the derived $0.10 day. The correction, with the minute rule and two boundary cases, landed in the umbrella as 9bf3e32, byte for byte; well pins it and passes it whole, and removing the day check made the pacing checks fail",
        "2026-12-24 one malformed settle from another client opened the cap: its missing amount made every sum compare as within the limit, so $900 fitted a $1 cap. An event of no known kind freed an open request. Both are now torn lines, skipped and counted. The owner's real ledger held none",
        "2026-12-24 two crashes at real size, both from spreading a list into Math.max: `well breaches` failed past about 125,000 calls in one month, and a rebuild of the totals failed past as many busy minutes, which would have refused every call",
        "2026-12-24 the state was saved again after each event was written, so a failure there told the caller its reserve had failed while it stood. It is saved once, before; status no longer writes it at all",
        "2026-12-24 a review of the fix found a way around it: a copy of well from before 0.9.0 could fold the bad settle and save the sum as null, which read as nothing spent. A state with any number that cannot be counted is now rebuilt; copies already folding unknown events are only cured by updating them",
        "2026-12-24 split into modules with the sums in one place. On a copy of the real ledger 97 answers matched the old code's, old and new copies took turns on one folder without a rebuild, and breaches read it in 3.2 s instead of 5.6 s",
        "2026-12-24 open: the lock is one per month file, so at midnight on the first a writer for each month can decide at once. The lock's name is the umbrella's contract, so the change starts there",
        "2026-12-24 every page that told clients to copy src/ledger/ now says to call the command: all three copies found had fallen behind, and one step through the command costs less processor time (150 ms) than the judge runner's copy (199 ms)",
        "2026-12-24 the umbrella's contract (jahala/plotplot PRs 312 and 313) taken whole: one lock per budget, the moment read under it, only the reserving tool closes, and a call nobody can price settles at its estimate. The state file is version 4, so it goes live only once no client carries a copy",
        "2026-12-24 the last copies of the ledger are gone: graft, pollen and the judge skill call the command. Moving the judge skill showed that a client must write its own claim before it reserves, because a run stopped during the wait for well otherwise leaves a held call its own records do not know"
      ],
      "releases": null,
      "release": null,
      "state": "done",
      "proof": {
        "from": [
          "ledger"
        ],
        "pass": 19,
        "claimed": 0,
        "fail": 0,
        "human": 0,
        "open": 0
      },
      "capture": null
    },
    {
      "id": "seats",
      "kind": "loop",
      "title": "A gate on the shared subscription window",
      "dek": "A seat budget refuses the agent session that would exhaust a subscription's usage window, before it starts, by the provider's own reading and the sessions already running.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "Two sources of readings are built. The start gate waits until a measured week shows the readings would have refused the starts that used up a window.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "seat note writes the reading from the statusLine input, prints a short status line, appends only when a session's reading changes, and exits 0 on every error",
          "method": "code",
          "who": null,
          "evidence": "test/seat-note.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "bc06066c26ea93",
          "principal": "cli"
        },
        {
          "id": "c2",
          "claim": "the conductor source reads only the session, the time and the windows of each rate_limit_event, never writes the database, and names a change to its schema",
          "method": "code",
          "who": null,
          "evidence": "test/conductor.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "8140f7057738ed",
          "principal": "cli"
        },
        {
          "id": "c3",
          "claim": "every source's real sample parses to a reading with its window, percent and reset, and a reading past its reset reads as unknown",
          "method": "code",
          "who": null,
          "evidence": "test/seats.test.ts",
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        },
        {
          "id": "c4",
          "claim": "a start is refused when the live sessions reach the cap, or when the freshest valid reading plus the estimates held passes the stop line",
          "method": "code",
          "who": null,
          "evidence": "test/seats.test.ts",
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        }
      ],
      "needs": [
        "ledger"
      ],
      "children": [],
      "for": [
        "the-owner"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-11-05 the repository went public with a fresh history. The plan, its backtest and the coverage weeks measured one owner's own sessions, so they stay in that owner's private record; the start gate is built here once a week of readings clears the bar fixed there before it ran",
        "2026-12-24 an audit found that no command calls the conductor source, and that nothing reads the log `well seat note` keeps. Both wait for the start gate"
      ],
      "releases": null,
      "release": null,
      "state": "open",
      "proof": {
        "from": [
          "seats"
        ],
        "pass": 2,
        "claimed": 0,
        "fail": 0,
        "human": 0,
        "open": 2
      },
      "capture": null
    },
    {
      "id": "the-owner",
      "kind": "persona",
      "title": "The owner of tools that spend money",
      "dek": "A person who builds products alone with many agents that call paid services, and wants what a month may cost to hold without watching every run.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "Several of those agents call paid services in the same hour: a judge, a search, a model, later ads and domains.\n\nIt is a morning after an overnight run. Two tools both stayed under their own caps, and the bill is still higher than the owner agreed, because neither knew about the other. One call timed out and was sent again, and the provider charged both.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [
        {
          "text": "When several of my tools spend on one budget, I want them to share one cap, so together they never pass what I agreed.",
          "source": "the judge door proposal, jahala/cultivate PR 5",
          "id": null
        },
        {
          "text": "When a paid call fails after it may have been sent, I want it held and never sent again until someone checks the bill, so nothing is paid twice.",
          "source": "the umbrella's draft of well",
          "id": null
        },
        {
          "text": "When I set no budget for something, I want no money spent on it, so a missing setting never means unlimited.",
          "source": "the ledger contract, jahala/plotplot PR 159",
          "id": null
        }
      ],
      "signals": [],
      "checks": [],
      "needs": [],
      "children": [],
      "for": [],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [],
      "releases": null,
      "release": null,
      "state": "desc",
      "proof": {
        "from": [],
        "pass": 0,
        "claimed": 0,
        "fail": 0,
        "human": 0,
        "open": 0
      },
      "capture": null
    },
    {
      "id": "well",
      "kind": "loop",
      "title": "One door for every paid call and every key",
      "dek": "Every program the owner runs spends through one shared ledger that holds the owner's budget across all of them, and never sends again a call that may already have been charged.",
      "narrative": [
        {
          "heading": null,
          "text": "**Who.** [The owner](the-owner.tend.html), whose tools spend money on their own.\n\n**Pain.** Each tool keeps its own cap, so each stays under it while together they overspend. A call that timed out may have been charged, and a naive retry pays twice. Keys sit in environment variables and files where agents can read and print them.",
          "blocks": []
        },
        {
          "heading": "How well works",
          "text": "The [ledger](ledger.tend.html) is the first part: one append-only file per budget per month, a directory as the lock, and a rule written once as a test vector in the umbrella that every client passes. The [command](command.tend.html) is the second, so a client in any language calls well instead of carrying the library. [Keys](keys.tend.html) are the third, so well is the one door a cooperating client asks for a secret. [Seats](seats.tend.html), planned, would budget the shared agent window the way the ledger budgets money.\n\nwell is a command over files, never a proxy or a server.",
          "blocks": []
        },
        {
          "heading": "Why it exists",
          "text": "The bet holds if the clients that spend on one budget together never pass its cap over a month, and if the month's ledger matches the provider's bill within the size of one call.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "the goal above states the real bet, not a placeholder",
          "method": "human",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "pass",
          "stamp": "822bde21ede316",
          "principal": "chat"
        },
        {
          "id": "c2",
          "claim": "a run of the suite fails when it leaves a file behind, and names the file",
          "method": "code",
          "who": null,
          "evidence": "test/runner.test.ts",
          "reads": [
            "scripts/"
          ],
          "state": "pass",
          "stamp": "64f6d40bec8656",
          "principal": "cli"
        },
        {
          "id": "c3",
          "claim": "the core page holds at most 150 lines, the instruction file imports it, and every path the core page, architecture and engineering pages cite resolves",
          "method": "code",
          "who": null,
          "evidence": "test/references.test.ts",
          "reads": [
            "AGENTS.md",
            "CLAUDE.md",
            "docs/architecture.md",
            "docs/engineering.md"
          ],
          "state": "claimed",
          "stamp": "f047743a0a8055",
          "principal": "cli"
        },
        {
          "id": "c4",
          "claim": "no file this repository wrote carries an em dash",
          "method": "code",
          "who": null,
          "evidence": "test/hard-limits.test.ts",
          "reads": [],
          "state": "pass",
          "stamp": "af65ba8f04a2c1",
          "principal": "cli"
        }
      ],
      "needs": [],
      "children": [
        "ledger",
        "command",
        "keys",
        "seats"
      ],
      "for": [
        "the-owner"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-10-27 repository created by cape-town on the owner's word, set up like glean and mull; the ledger moved here from the owner's judge runner, where it had landed the night before in a folder with no history",
        "2026-10-27 garden.json declares a planted repository until well ships its first command (docs/architecture.md)",
        "2026-10-26 the command shipped and garden.json became a bed's manifest: a capability with the `well` command, installed from a clone at a pinned commit, with `well breaches` as its metric",
        "2026-10-26 keys shipped: `well run` and `well key set`; version 0.2.0",
        "2026-11-04 the test gaps closed: rounding to the millionth pinned, the same key in two budgets, the runner shown to fail a leftover, and every test refusing to start without WELL_TMP, so tend2 verify now runs through scripts/test.ts and its leftover check",
        "2026-11-04 the layer rules are held by a test: no clock, environment, home or temporary-folder read outside the command but the lock's named three, and each module imports only its layers. It failed first on `well run` reading the environment itself, which the command now passes in; an import the ledger may not have made it fail again",
        "2026-11-05 the bed page landed as index.html, from plotplot v1.11.0's reference, unpublished until the owner opens the repository; its lede and the README's lead are one text, held by test/page.test.ts, which failed first on the old README lead",
        "2026-12-24 the page moved to plotplot.ai/well/ on the owner's word, so index.html, its test and the brand pin are gone from here",
        "2026-12-24 audited whole (docs/reviews/2026-12-24-whole-repository-audit.md) and refactored; the map converted to tend's names",
        "2026-12-24 the references check read all of docs/, the map included, so a stamp earned on any other page made it stale; it now reads the two pages its claim names",
        "2026-12-24 human: approved c1 in chat: \"yes\"",
        "2026-12-24 the owner approved the goal in chat, answering 'yes' to: Is this still the goal of well: \"the clients that spend on one budget together never pass its cap\"?"
      ],
      "releases": null,
      "release": null,
      "state": "open",
      "proof": {
        "from": [
          "well"
        ],
        "pass": 3,
        "claimed": 1,
        "fail": 0,
        "human": 0,
        "open": 0
      },
      "capture": null
    }
  ],
  "gaps": [],
  "plan": {
    "period": "Who and why",
    "question": null,
    "fix": {
      "gap": {
        "rule": "job-no-id",
        "page": "the-owner",
        "line": 10,
        "message": "#the-owner's job \"When several of my tools spend on one budget, I want them to share one cap, so together they never pass what I agreed.\" has no id, so no feature can name it"
      },
      "recommend": "give the job an id as the story's last word, before its source (`… so I can … #<job-id> · from …`), and name it in the `## For #the-owner#<job-id>` of the feature that does it; or, to leave it as it is, say why: `tend tried docs/tend/the-owner.tend.html \"job-no-id: <why it waits>\"`",
      "why": "A feature names the job it serves by its id, so a job without one cannot be served on the record."
    },
    "open": 4,
    "fixes": 4
  }
};
