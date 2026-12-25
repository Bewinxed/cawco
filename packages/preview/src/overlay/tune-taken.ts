/**
 * The page's rules that have the body a write stands in: the winner's own,
 * and each one Tailwind copied that body into (core stage-tune
 * `TuneTaken`): another variant of its utility, a utility or a rule that
 * lists it in an `@apply`. Each holds the declaration written, at the same
 * place in the body, so a write there moves every element one of them wins
 * on.
 */

import { sameCondition, wholeSelector } from "@cawco/core/css-compare";
import type {
  TuneTaken,
  TuneTakenAt,
  TuneTakingRule,
} from "@cawco/core/stage-tune";
import { isWrittenBy } from "@cawco/core/tailwind-class";
import type { Built, Declaration, Entry } from "./tune-cascade";

const CLASS = /\.((?:\\[\da-f]{1,6}\s?|\\.|[^\s.:[\]>+~(){},#\\])+)/giu;
const ESCAPE = /\\(?:([\da-f]{1,6})\s?|(.))/giu;
const QUERY = /[?#].*$/u;
const STYLESHEET = /\.(?:css|pcss|postcss)$/u;
/** A layer's own block, which a build may take off. */
const LAYER = /^@layer\b/u;
/** A variable read with a fallback, up to the fallback. */
const VAR_FALLBACK = /(var\(\s*--[\w-]+)\s*,/gu;
const NAME_GOES_ON = /^[\w-]/u;
/** What a selector nested in nothing more is: its parent's own. */
const ITSELF = "&";

/** A class as an element carries it, of one as a selector escapes it. */
const unescaped = (name: string): string =>
  name.replace(ESCAPE, (_, code: string | undefined, char: string) =>
    code ? String.fromCodePoint(Number.parseInt(code, 16)) : char
  );

/** What stands round a declaration past a class or a rule: the selector it is nested under, that one standing as `&`, and the group rules, as compared. */
interface Round {
  groups: string[];
  under: string;
}

/** A rule's selectors, outermost first. */
const chainOf = (entry: Entry): string[] => [...entry.nested, entry.selector];
/** Group rules as compared, their layers left out. */
const groupsIn = (conditions: readonly string[]): string[] =>
  conditions.filter((one) => !LAYER.test(one)).map(sameCondition);
const groupsOf = (entry: Entry): string[] => groupsIn(entry.conditions);

/**
 * A value as compared: what each `var()` falls back to left out, which a
 * component's style sheet has of a theme it only references
 * (`var(--radius-md, 0.375rem)`), and the stylesheet that declares the theme
 * doesn't.
 */
function comparedValue(value: string): string {
  let out = "";
  let at = 0;
  for (const read of value.matchAll(VAR_FALLBACK)) {
    if (read.index < at) {
      continue;
    }
    out += `${value.slice(at, read.index)}${read[1] ?? ""})`;
    at = read.index + read[0].length;
    for (let depth = 1; depth > 0 && at < value.length; at += 1) {
      if (value[at] === "(") {
        depth += 1;
      } else if (value[at] === ")") {
        depth -= 1;
      }
    }
  }
  return out + value.slice(at);
}

/** `list` without one of each of `taken`; null where it lacks one. */
function without(
  list: readonly string[],
  taken: readonly string[]
): string[] | null {
  const left = [...list];
  for (const one of taken) {
    const at = left.indexOf(one);
    if (at === -1) {
      return null;
    }
    left.splice(at, 1);
  }
  return left;
}

/** Selectors nested in a class or a rule, outermost first, as one, `&` the class or the rule. */
const nestedIn = (nested: readonly string[]): string =>
  wholeSelector([ITSELF, ...nested]);

/** A rule Tailwind writes for a class: the class, and what stands round its declarations past it (its variants', then its body's). */
interface Written {
  round: Round;
  token: string;
}

/**
 * The class of utility `name` a rule is written for; null for any other
 * rule. Its selector opens with the class, or names it under a variant,
 * which no rule of the project's does.
 */
function writtenFor(entry: Entry, name: string): Written | null {
  const [top = "", ...nested] = chainOf(entry);
  for (const [whole, escaped] of top.matchAll(CLASS)) {
    const token = unescaped(escaped ?? "");
    if (
      isWrittenBy(token, name) &&
      (top.startsWith(whole) || token.includes(":"))
    ) {
      const under = nestedIn([top.replace(whole, ITSELF), ...nested]);
      return { token, round: { groups: groupsOf(entry), under } };
    }
  }
  return null;
}

/** The file a sheet's name gives: an absolute path, as Vite's dev id is; null for an address, which a build's chunk has and which names no file. */
const fileOf = (sheet: string | null): string | null =>
  sheet?.startsWith("/") ? sheet.replace(QUERY, "") : null;

/** Whether a page's sheet may be one of `files`: named as one, or named by no file, or a stylesheet where one of them is (its build inlines what it imports). */
const isSheetOf = (sheet: string | null, files: readonly string[]): boolean => {
  const file = fileOf(sheet);
  return (
    file === null ||
    files.includes(file) ||
    (STYLESHEET.test(file) && files.some((one) => STYLESHEET.test(one)))
  );
};

/** What stands round a page rule's declarations past `rule`, where it is that rule or one nested in it, its nesting kept or taken out by the build; null where it is neither. */
function roundIn(entry: Entry, rule: TuneTakingRule): Round | null {
  const groups = without(groupsOf(entry), groupsIn(rule.conditions));
  if (!(groups && isSheetOf(entry.sheet, rule.sheets))) {
    return null;
  }
  const chain = chainOf(entry);
  const base = wholeSelector(rule.chain);
  for (let at = 1; at <= chain.length; at += 1) {
    if (wholeSelector(chain.slice(0, at)) === base) {
      return { groups, under: nestedIn(chain.slice(at)) };
    }
  }
  const whole = wholeSelector(chain);
  const past = whole.slice(base.length);
  return whole.startsWith(base) && !NAME_GOES_ON.test(past)
    ? { groups, under: `${ITSELF}${past}` }
    : null;
}

/** A declaration like the one written, and what stands round it in what took the body. */
interface Like {
  declaration: Declaration;
  round: Round;
}

/** What stands round a declaration past `round`, the body's; null where that isn't all there. A variant's selector stands before the body's, its group rules anywhere. */
function pastBody(one: Round, round: Round): Round | null {
  const groups = without(one.groups, round.groups);
  const tail = round.under.startsWith(ITSELF) ? round.under.slice(1) : null;
  if (!groups) {
    return null;
  }
  if (tail === null) {
    return one.under === round.under ? { groups, under: ITSELF } : null;
  }
  return one.under.endsWith(tail)
    ? { groups, under: one.under.slice(0, one.under.length - tail.length) }
    : null;
}

/** Whether all that stands round in `a` stands in `b`, whose own nesting may come before it (`.dark &`) or after. */
const isWithin = (a: Round, b: Round): boolean =>
  (b.under.startsWith(a.under) ||
    b.under.endsWith(a.under.slice(ITSELF.length))) &&
  without(b.groups, a.groups) !== null;

/**
 * Of `likes`, all of one class or one rule, those at the body's place: what
 * stands round each is what stands round the written one in its own body
 * (`body`), in what `at` says is round the body there, and, where the body
 * was taken under a variant (`exact` false), in that variant's besides and
 * nothing past it. A variant may be printed as several rules, each with the
 * body whole (`not-hover:` as `:not(:hover)`, and under a media query for a
 * pointer that never hovers). `alike` where two stand at one place.
 */
function placedIn(
  likes: readonly Like[],
  body: Round,
  at: TuneTakenAt,
  exact: boolean
): { alike: boolean; found: Declaration[] } {
  const there = roundOf(at);
  const round = {
    groups: [...there.groups, ...body.groups],
    under: nestedIn([there.under, body.under]),
  };
  const placed = likes.flatMap(({ declaration, round: one }) => {
    const past = pastBody(one, round);
    const itself = past?.groups.length === 0 && past.under === ITSELF;
    return past && (!exact || itself) ? [{ declaration, past }] : [];
  });
  // One that stands in all another stands in, and more, is another of the body's, nested in the same print of it.
  const outermost = placed.filter(
    (one) =>
      !placed.some(
        (other) =>
          isWithin(other.past, one.past) && !isWithin(one.past, other.past)
      )
  );
  const alike = outermost.some((one, n) =>
    outermost.some((other, m) => m > n && isWithin(other.past, one.past))
  );
  return {
    alike,
    found: alike ? [] : outermost.map(({ declaration }) => declaration),
  };
}

/** Past `at`: what stands round a declaration with what `at` says is round the body there taken off; null where it isn't there. */
function peeled(one: Round, at: TuneTakenAt): Round | null {
  const { groups, under } = roundOf(at);
  const left = without(one.groups, groups);
  return left && one.under.startsWith(under)
    ? { groups: left, under: `${ITSELF}${one.under.slice(under.length)}` }
    : null;
}

/** What `at` says stands round a body. */
const roundOf = ({ within }: TuneTakenAt): Round => {
  const isGroup = (one: string) => one.startsWith("@");
  return {
    groups: groupsIn(within.filter(isGroup)),
    under: nestedIn(within.filter((one) => !isGroup(one))),
  };
};

/** What every one of `lists` begins with, how many. */
const sharedStart = (
  lists: readonly (readonly string[] | string)[]
): number => {
  const [first = ""] = lists;
  for (let at = 0; at < first.length; at += 1) {
    if (lists.some((each) => each[at] !== first[at])) {
      return at;
    }
  }
  return first.length;
};

/** The one written, as a copy of the body: where it stands, and what says so; null where it is none of those named. */
function ownCopy(
  own: Declaration,
  taken: TuneTaken
): { at: TuneTakenAt; round: Round; token?: string } | null {
  for (const at of taken.utilities) {
    const written = writtenFor(own.entry, at.name);
    if (written) {
      return { at, ...written };
    }
  }
  for (const at of taken.rules) {
    const round = roundIn(own.entry, at);
    if (round) {
      return { at, round };
    }
  }
  return null;
}

/**
 * What stands round `own` in the body, and whether that is all known. Read
 * off the copy it is, where the body is taken there under no variant, or
 * off its own rule where it is no copy. Else a variant's frames stand round
 * it too (`desk:card`, `@apply desk:card`): what stands round the fullest
 * one like it that a class under none has (`likes`) and that is all round
 * this one, or, with none on the page, what is past what every rule of its
 * class has.
 */
function bodyOf(
  built: Built,
  own: Declaration,
  copy: ReturnType<typeof ownCopy>,
  likes: readonly Round[]
): { body: Round; known: boolean } {
  if (!copy) {
    const [, ...nested] = chainOf(own.entry);
    return {
      body: { groups: groupsOf(own.entry), under: nestedIn(nested) },
      known: true,
    };
  }
  const { at, round, token } = copy;
  const body = peeled(round, at) ?? round;
  if (at.plain && !token?.includes(":")) {
    return { body, known: true };
  }
  const [fullest] = likes
    .filter((one) => pastBody(body, one) !== null)
    .sort(
      (a, b) =>
        b.groups.length - a.groups.length || b.under.length - a.under.length
    );
  if (fullest) {
    return { body: fullest, known: true };
  }
  const rounds = [...new Set(built.declarations.map(({ entry }) => entry))]
    .map((entry) => writtenFor(entry, "name" in at ? String(at.name) : ""))
    .flatMap((one) => (one && one.token === token ? [one.round] : []));
  const groups = sharedStart(rounds.map((one) => one.groups));
  const under = sharedStart(rounds.map((one) => one.under));
  return {
    body: {
      groups: body.groups.slice(groups),
      under: `${ITSELF}${body.under.slice(under)}`,
    },
    known: false,
  };
}

/** A declaration a write in a body moves, and what its block has of the value besides (core `TuneTakenAt.beneath`). */
export interface Body {
  beneath?: TuneTakenAt["beneath"];
  declaration: Declaration;
}

/** The declarations a write in the body of `own`'s rule moves: `own` first. */
export interface Bodies {
  all: Body[];
  /** A rule that has the body may be on the page untold: one that couldn't be read, one the page's sheets hold otherwise than it is written, or one with two declarations alike at the place. */
  unsure: boolean;
}

/** {@link Bodies} of `own` among the page's rules: each that has the body, by `taken`, and still declares as it does at that place. */
export function bodiesOf(
  built: Built,
  own: Declaration,
  taken: TuneTaken
): Bodies {
  const named = built.declarations.filter(
    (one) => one.name === own.name && one.slot === null
  );
  const value = comparedValue(own.value);
  const same = named.filter((one) => comparedValue(one.value) === value);
  const copy = ownCopy(own, taken);
  const [utility] = taken.utilities;
  const { body, known } = bodyOf(
    built,
    own,
    copy,
    same.flatMap((one) => {
      const written =
        utility?.within.length === 0
          ? writtenFor(one.entry, utility.name)
          : null;
      return written && !written.token.includes(":") ? [written.round] : [];
    })
  );
  const found = new Map<Declaration, Body>([
    [own, { beneath: copy?.at.beneath, declaration: own }],
  ]);
  let unsure = taken.unread;
  const take = (
    placed: ReturnType<typeof placedIn>,
    { beneath }: TuneTakenAt
  ) => {
    unsure ||= placed.alike;
    for (const declaration of placed.found) {
      if (!found.has(declaration)) {
        found.set(declaration, { beneath, declaration });
      }
    }
  };
  for (const at of taken.utilities) {
    const byToken = new Map<string, Like[]>();
    for (const declaration of same) {
      const written = writtenFor(declaration.entry, at.name);
      if (written) {
        const { round, token } = written;
        byToken.set(token, [
          ...(byToken.get(token) ?? []),
          { declaration, round },
        ]);
      }
    }
    for (const [token, likes] of byToken) {
      // The written one's own class, or rule, has it at one place: its own.
      if (!likes.some(({ declaration }) => declaration === own)) {
        take(
          placedIn(likes, body, at, known && at.plain && !token.includes(":")),
          at
        );
      }
    }
  }
  for (const rule of taken.rules) {
    const likes = same.flatMap((declaration): Like[] => {
      const round = roundIn(declaration.entry, rule);
      return round ? [{ declaration, round }] : [];
    });
    if (!likes.some(({ declaration }) => declaration === own)) {
      take(placedIn(likes, body, rule, known && rule.plain), rule);
    }
    unsure ||=
      !named.some(({ entry }) => roundIn(entry, rule)) &&
      built.version.sheets.some(
        ({ file }) => file !== null && isSheetOf(file, rule.sheets)
      );
  }
  return { all: [...found.values()], unsure };
}
