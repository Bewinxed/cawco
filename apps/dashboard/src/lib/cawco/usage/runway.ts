import { MINUTE_MS } from "@cawco/core/time";
import { usageMeterWords } from "@cawco/core/words/usage-meter";
import { HARNESS_INK } from "../mark";
import { fmt, type RingAccount, type StopFigure } from "./rings";

/** An account on the runway. */
export interface RunwayAccount {
  name: string;
  ring: RingAccount;
  /** It is signed in on a machine: on none, nothing can start on it. */
  signedIn: boolean;
}

/**
 * Turns shorter than this, traded between accounts that stand about level,
 * are drawn as one stretch: two columns of the sidebar's dots, the least
 * the eye tells apart there. The figures keep the exact turns.
 */
export const TRADED_MS = 10 * MINUTE_MS;

/** Days with no hours over: "2d 0h" is "2d". */
const WHOLE_DAYS = / 0h$/u;
/** A moment as the time until it: "3h 20m". */
const timeTo = (at: number, now: number): string =>
  fmt(Math.max(0, at - now)).replace(WHOLE_DAYS, "");

/** One of an account's limits: what is left of it, percent, and how long until it starts again. */
interface ChargeLimit {
  left: number;
  name: string;
  resets: string | null;
}

/** An account as what it has left (the meter's bars, and their list). */
export interface Charge {
  /** Why no new session starts on it, naming the limit; null while one can. */
  blocked: string | null;
  /** New sessions go to it now. */
  carrying: boolean;
  color: string;
  id: string;
  /** Percent left on whichever of its limits is nearer. */
  left: number;
  limits: ChargeLimit[];
  name: string;
  /** Sessions run on it now, spending it. */
  running: boolean;
}

/**
 * Why no new session starts on an account now: signed out, or the limit the
 * hub's walk stops it at (`takesUntil`), reached or down to the reserve it
 * keeps of it. An account past its 5-hour reserve is one, though its state
 * reads as fine (`RingState` knows the week's reserve alone).
 */
function blockedBy(
  { ring, signedIn }: RunwayAccount,
  at: number
): string | null {
  if (!signedIn) {
    return usageMeterWords.signedOut;
  }
  const { takesUntil } = ring;
  if (takesUntil && takesUntil.at <= at) {
    const window = takesUntil.limit === "5-hour" ? ring.w5 : ring.week;
    return usageMeterWords.reached(
      takesUntil.limit,
      ring.state !== "limit" && (window?.left ?? 0) > 0
    );
  }
  return ring.state === "limit"
    ? usageMeterWords.reached(ring.limitOn === "5h" ? "5-hour" : "week", false)
    : null;
}

/** What an account has left, at `now`; `from`, the forecast's own moment. */
export function chargeOf(
  one: RunwayAccount,
  from: number,
  now: number,
  carrier: string | null
): Charge {
  const { name, ring, signedIn } = one;
  return {
    blocked: blockedBy(one, from),
    carrying: carrier === ring.id,
    running: ring.sessions.length > 0,
    color: HARNESS_INK.claude,
    id: ring.id,
    left: !signedIn || ring.state === "limit" ? 0 : (ring.binds?.left ?? 100),
    limits: limitsOf(ring, now),
    name,
  };
}

/** A plan beside Claude's accounts (opencode Go's, an Antigravity group's) as what it has left, in its harness's ink. */
export function planCharge(
  { name, ring }: { name: string; ring: RingAccount },
  ink: string,
  now: number
): Charge {
  const out = ring.state === "limit";
  return {
    carrying: false,
    running: ring.sessions.length > 0,
    blocked: out
      ? usageMeterWords.reached(
          ring.limitOn === "5h" ? "5-hour" : "week",
          false
        )
      : null,
    color: ink,
    id: ring.id,
    left: out ? 0 : (ring.binds?.left ?? 100),
    limits: limitsOf(ring, now),
    name,
  };
}

/** A ring's limits, each what is left and when it starts again. */
function limitsOf(ring: RingAccount, now: number): ChargeLimit[] {
  return [
    { name: usageMeterWords.fiveHours, of: ring.w5 },
    { name: usageMeterWords.week, of: ring.week },
    { name: usageMeterWords.month, of: ring.month },
  ].flatMap(({ name, of }) =>
    of
      ? [
          {
            left: of.left,
            name,
            resets: of.resetsAt === null ? null : timeTo(of.resetsAt, now),
          },
        ]
      : []
  );
}

/** An account's tip: why it takes no new session, whether it is in use now, then its limits, a line each, then `more`. */
export const chargeSaid = (
  { blocked, limits, running }: Charge,
  more: string | null = null
): string =>
  [
    ...(blocked ? [blocked] : []),
    ...(running ? [usageMeterWords.runningNow] : []),
    ...limits.map(({ left, name, resets }) =>
      usageMeterWords.limit(name, `${Math.round(left)}%`, resets)
    ),
    ...(more ? [more] : []),
  ].join("\n");

/** What an account says at its line's end, and whether it is out. */
export interface AccountFact {
  out: boolean;
  text: string;
}

/** What is left on the window that binds an account, or when it is back at its limit. */
export function leftFact(ring: RingAccount, now: number): AccountFact {
  if (ring.state === "limit") {
    return {
      out: true,
      text: usageMeterWords.back(
        ring.backAt === null ? null : timeTo(ring.backAt, now)
      ),
    };
  }
  const left = `${ring.stale ? "~" : ""}${Math.round(ring.binds?.left ?? 100)}%`;
  return { out: false, text: usageMeterWords.left(left) };
}

/** Whole hours with no minutes over: "2h 00m" is "2h". */
export const WHOLE_HOURS = / 00m$/u;

/**
 * What the meter's bars say on pointing, after each one's own limits: when
 * new sessions stop (`stop`, `lastsMs`), or come back, or with one account
 * what it has left.
 */
export function chargePhrase(
  all: Charge[],
  stop: StopFigure | null,
  lastsMs: number | null
): string {
  const [only, second] = all;
  const time = stop?.figure.replace(WHOLE_HOURS, "") ?? "";
  if (stop?.back) {
    return second
      ? usageMeterWords.firstBack(time)
      : usageMeterWords.back(time);
  }
  if (lastsMs !== null) {
    return usageMeterWords.runsOut(time, all.length > 7);
  }
  if (!second) {
    return usageMeterWords.left(`${Math.round(only?.left ?? 0)}%`);
  }
  return usageMeterWords.lasts5h;
}

/** A run of white space. */
const SPACES = /\s+/gu;

/**
 * Each name's tag of one or two letters, none alike: a name of several
 * words by their first letters ("opencode Go" OG), one word by its first
 * letter and its next ("Personal" Pe); where that is another's, its first
 * letter and the next of its own that tells them apart.
 */
export function shortNames(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const words = name.split(SPACES).filter(Boolean);
    const first = (words[0] ?? "?").charAt(0).toUpperCase();
    const tries =
      words.length > 1
        ? [first + (words[1]?.charAt(0).toUpperCase() ?? "")]
        : [];
    for (const letter of name.slice(1).replaceAll(SPACES, "")) {
      tries.push(first + letter.toLowerCase());
    }
    const tag = tries.find((one) => !taken.has(one)) ?? first;
    taken.add(tag);
    return tag;
  });
}
