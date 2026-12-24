// The command's arguments, read into one Command or a usage message. Each flag has one check,
// each command lists the flags it takes, and nothing here touches a file, so a usage error can never
// have written anything. Pure.
import { parseArgs } from "node:util";
import { parseItem, type Item } from "../keychain.ts";
import { isKey, isMoment, isName, isPeriod, periodOf, RELEASE_WHYS, type ReleaseWhy } from "../ledger/lines.ts";
import { MAX_USD, parseDollars } from "../ledger/money.ts";
import { CHARGE_VARIABLE, type RunRequest } from "../run.ts";

export type Command =
  | { name: "reserve"; dir: string; budget: string; tool: string; key: string; usd: number }
  | { name: "settle"; dir: string; budget: string; tool: string; key: string; usd: number; unpriced?: true }
  | { name: "release"; dir: string; budget: string; tool: string; key: string; why: ReleaseWhy }
  | { name: "status"; dir: string; budget: string; period: string; at: string }
  | { name: "spend"; dir: string; budget: string; tool?: string; since: string }
  | { name: "export"; dir: string; budget?: string; period: string }
  | { name: "breaches"; dir: string }
  | { name: "run"; request: RunRequest }
  | { name: "key set" | "key put"; item: Item; keychain?: string }
  | { name: "seat note"; dir: string; at: string };

export type Parsed = { ok: true; command: Command } | { ok: false; usage: string };

/** What the command knows before it reads its arguments. */
export interface Context {
  /** The moment of the call. */
  now: string;
  /** The ledger folder used when no --dir names another. */
  dir: string;
}

class Usage {
  readonly message: string;
  constructor(message: string) {
    this.message = message;
  }
}

/** What each flag's text becomes. */
interface Values {
  dir: string;
  budget: string;
  tool: string;
  key: string;
  usd: number;
  estimate: number;
  unpriced: true;
  why: ReleaseWhy;
  period: string;
  since: string;
  at: string;
  secret: Item;
  env: string;
  keychain: string;
}
type Flag = keyof Values;

const ITEM = "two names joined by one slash, each of letters, digits, dot, dash, underscore or @";
const AMOUNT = `dollars as a plain decimal with at most six places, from 0 to ${MAX_USD}, such as 0.25`;
const NAME = "lowercase letters, digits and dashes, starting with a letter";
const MOMENT = "a moment in UTC, such as 2026-10-27T09:00:00Z";

const test = (passes: (text: string) => boolean) => (text: string): string | null => (passes(text) ? text : null);

/** Each flag's one check: its value, or null when the text is not one; and what the flag must be. */
const checks: { [F in Flag]: { read: (text: string) => Values[F] | null; must: string } } = {
  dir: { read: (text) => text, must: "a folder" },
  budget: { read: test(isName), must: NAME },
  tool: { read: test(isName), must: NAME },
  key: { read: test(isKey), must: "the request's sha256 as 64 lowercase hex digits" },
  usd: { read: parseDollars, must: AMOUNT },
  estimate: { read: parseDollars, must: AMOUNT },
  unpriced: { read: () => true, must: "given alone" },
  why: { read: (text) => RELEASE_WHYS.find((why) => why === text) ?? null, must: `one of ${RELEASE_WHYS.join(", ")}` },
  period: { read: test(isPeriod), must: "a month such as 2026-10" },
  since: { read: test(isMoment), must: MOMENT },
  at: { read: test(isMoment), must: MOMENT },
  secret: { read: parseItem, must: `<service/account>: ${ITEM}` },
  env: { read: test((text) => /^[A-Z_][A-Z0-9_]*$/.test(text) && text !== CHARGE_VARIABLE), must: `an environment variable name in capitals, such as ANTHROPIC_API_KEY, and not ${CHARGE_VARIABLE}, which names the charge file` },
  keychain: { read: test((text) => /^\/[^\s"'\\]+$/.test(text)), must: "an absolute path with no space, quote or backslash" },
};
const flags = Object.keys(checks) as Flag[];

/** The flags that are given alone, with no value after them. */
const switches: readonly Flag[] = ["unpriced"];

/** What a command is given beside its flags. */
interface Rest extends Context {
  /** Words after the command's own name. */
  words: readonly string[];
  /** The command after `--`, or null when there is no `--`. */
  child: readonly string[] | null;
}

interface Shape {
  required: readonly Flag[];
  optional: readonly Flag[];
  build: (given: Partial<Values>, rest: Rest) => Command | Usage;
}

/** A command's flags, and how it is built from their checked values. */
function shape<R extends Flag, O extends Flag>(required: readonly R[], optional: readonly O[], build: (given: Pick<Values, R> & Partial<Pick<Values, O>>, rest: Rest) => Command | Usage): Shape {
  // parse() has checked that every required flag is there and that no other flag is.
  return { required, optional, build: (given, rest) => build(given as Pick<Values, R> & Partial<Pick<Values, O>>, rest) };
}

const storeKey = (name: "key set" | "key put"): Shape =>
  shape([], ["keychain"], ({ keychain }, { words }) => {
    const [text, ...more] = words;
    if (text === undefined) return new Usage(`well ${name} needs <service/account>`);
    if (more.length > 0) return new Usage(`well ${name} takes one <service/account> and nothing after it: a secret is never an argument`);
    const item = parseItem(text);
    return item ? { name, item, keychain } : new Usage(`<service/account> must be ${ITEM}`);
  });

/**
 * Every command. The money commands take no --at, so no caller can choose the month it spends in: the
 * clock is read once the ledger's lock is held. A test passes the moment through the library instead.
 */
const shapes: Record<string, Shape> = {
  reserve: shape(["budget", "tool", "key", "usd"], ["dir"], (given, { dir }) => ({ name: "reserve", dir, ...given })),
  settle: shape(["budget", "tool", "key", "usd"], ["dir", "unpriced"], (given, { dir }) => ({ name: "settle", dir, ...given })),
  release: shape(["budget", "tool", "key", "why"], ["dir"], (given, { dir }) => ({ name: "release", dir, ...given })),
  run: shape(["budget", "tool", "key", "estimate", "secret", "env"], ["dir", "keychain"], (given, { dir, child }) => {
    const [command, ...args] = child ?? [];
    return command === undefined ? new Usage("well run needs the command to run after --") : { name: "run", request: { dir, ...given, command, args } };
  }),
  status: shape(["budget"], ["dir", "period", "tool", "since"], ({ budget, period, tool, since, dir: named }, { dir: usual, now }) => {
    const dir = named ?? usual;
    if (tool === undefined && since === undefined) return { name: "status", dir, budget, period: period ?? periodOf(now), at: now };
    if (period !== undefined) return new Usage("well status takes --period, or --tool and --since, not both");
    return { name: "spend", dir, budget, tool, since: since ?? `${periodOf(now)}-01T00:00:00.000Z` };
  }),
  export: shape([], ["dir", "budget", "period"], ({ period, ...given }, { dir, now }) => ({ name: "export", dir, ...given, period: period ?? periodOf(now) })),
  breaches: shape([], ["dir"], (given, { dir }) => ({ name: "breaches", dir, ...given })),
  "key set": storeKey("key set"),
  "key put": storeKey("key put"),
  "seat note": shape([], ["dir", "at"], (given, { dir, now }) => ({ name: "seat note", dir, at: now, ...given })),
};
const names = Object.keys(shapes);

/** The command the first words name, and the words after it. */
function find(words: readonly string[]): { name: string; shape: Shape; rest: readonly string[] } | null {
  for (const length of [1, 2]) {
    const name = words.slice(0, length).join(" ");
    const found = Object.hasOwn(shapes, name) ? shapes[name] : undefined;
    if (found) return { name, shape: found, rest: words.slice(length) };
  }
  return null;
}

/** Checks each flag that was given, by its own check. */
function readFlags(name: string, { required, optional }: Shape, texts: Partial<Record<Flag, string | boolean>>): Partial<Values> | Usage {
  const given: Partial<Values> = {};
  const read = <F extends Flag>(flag: F, text: string): Usage | null => {
    const value = text === "" ? null : checks[flag].read(text);
    if (value === null) return new Usage(text === "" ? `--${flag} must not be empty` : `--${flag} must be ${checks[flag].must}`);
    given[flag] = value;
    return null;
  };
  for (const flag of flags) {
    const text = texts[flag];
    if (text === undefined) {
      if (required.includes(flag)) return new Usage(`well ${name} needs --${flag}`);
      continue;
    }
    if (!required.includes(flag) && !optional.includes(flag)) return new Usage(`well ${name} does not take --${flag}`);
    const wrong = read(flag, String(text));
    if (wrong) return wrong;
  }
  return given;
}

/**
 * Reads the arguments into a command, or names what is wrong with them. A word that is not a flag is
 * never repeated in a message, because it may be a secret given in the wrong place.
 */
export function parse(argv: readonly string[], context: Context): Parsed {
  const wrong = (message: string): Parsed => ({ ok: false, usage: message });
  const cut = argv.indexOf("--");
  const child = cut < 0 ? null : argv.slice(cut + 1);
  let values: Partial<Record<Flag, string | boolean>>;
  let words: string[];
  try {
    const options = Object.fromEntries(flags.map((flag) => [flag, { type: switches.includes(flag) ? ("boolean" as const) : ("string" as const) }]));
    ({ values, positionals: words } = parseArgs({ args: cut < 0 ? [...argv] : argv.slice(0, cut), options, strict: true, allowPositionals: true }));
  } catch (error) {
    return wrong((error as Error).message);
  }
  if (words.length === 0) return wrong(`name a command: ${names.join(", ")}`);
  const found = find(words);
  if (!found) return wrong(`unknown command; use ${names.join(", ")}`);
  const { name, shape: wanted, rest } = found;
  if (rest.length > 0 && !name.startsWith("key ")) return wrong(`well ${name} takes flags only`);
  if (child !== null && name !== "run") return wrong("only well run takes a command after --");
  const given = readFlags(name, wanted, values);
  if (given instanceof Usage) return wrong(given.message);
  const command = wanted.build(given, { ...context, words: rest, child });
  return command instanceof Usage ? wrong(command.message) : { ok: true, command };
}
