/**
 * Where a class's body goes past its own rule. Tailwind copies the body of
 * a utility into each rule that lists it in an `@apply`, in any stylesheet
 * or component style under the root, into each utility that lists it, and
 * so into what lists that one; and a utility's every variant (`desk:card`)
 * is a rule of its own with the same body. A write in the body moves what
 * all of those style, each of which the page has as a rule of its own.
 */

import { readFileSync } from "node:fs";
import { sep } from "node:path";
import type {
  TuneTaken,
  TuneTakenAt,
  TuneTakingRule,
  TuneTakingUtility,
} from "@cawco/core/stage-tune";
import { isWrittenBy, utilityName } from "@cawco/core/tailwind-class";
import { SKIPPED, walkFiles } from "./callers";
import {
  type Applying,
  applyingIn,
  type CssParse,
  sheetOrder,
} from "./css-source";
import type { StyleBlock } from "./source";
import { reaches, type Tailwind, writtenBy } from "./tailwind";

const STYLED = /\.(?:svelte|vue|astro|css|pcss|postcss|scss|less)$/u;
const SHEET = /\.(?:css|pcss|postcss)$/u;
const APPLY = /@apply\s+([^;{}]+)/gu;
const SPACES = /\s+/u;
const UTILITY_NAME = /^@utility\s+(\S+)/u;
const CLASS_NAME = /\.((?:\\.|[\w-])+)/gu;
const ESCAPED = /\\(.)/gu;
/** A layer whose classes Tailwind v3 makes variants of. */
const V3_LAYER = /^@layer\s+(?:components|utilities)$/u;

/** The classes a selector names. */
export const classesIn = (selector: string): string[] =>
  [...selector.matchAll(CLASS_NAME)].map((one) =>
    (one[1] ?? "").replace(ESCAPED, "$1")
  );

/** The classes each file under a root applies, by the root: read whole once, then a file at a time as each changes. */
const kept = new Map<string, Map<string, string[]>>();

/** The utilities file `file` lists in an `@apply`; none where it is gone. */
function appliedIn(file: string): string[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return [...text.matchAll(APPLY)].flatMap((one) =>
    (one[1] ?? "")
      .split(SPACES)
      .filter((name) => name && name !== "!important")
      .map(utilityName)
  );
}

/** What every style under `root` applies, by its file: read as the stage boots, so no trace reads them all. */
export function appliedUnder(root: string): ReadonlyMap<string, string[]> {
  let files = kept.get(root);
  if (!files) {
    files = new Map(
      walkFiles(root, STYLED).map((file) => [file, appliedIn(file)])
    );
    kept.set(root, files);
  }
  return files;
}

/** A style the dev server saw change, come or go: read again under each root it stands in. */
export function appliedMoved(file: string): void {
  if (!STYLED.test(file)) {
    return;
  }
  for (const [root, files] of kept) {
    const under = file.startsWith(`${root}${sep}`)
      ? file.slice(root.length + 1).split(sep)
      : null;
    if (under && !under.some((name) => SKIPPED.has(name))) {
      files.set(file, appliedIn(file));
    }
  }
}

/** The project's styles as a trace reads them: its parser, its reader, its Tailwind, and whether that is v3. */
export interface Styles {
  css: CssParse | null;
  read: (file: string) => { styles: readonly StyleBlock[]; text: string };
  root: string;
  tw: Tailwind | null;
  v3: boolean;
}

/** Every `@apply` of a file; null where its style doesn't parse (Sass's, Less's). */
function applyingOf({ css, read }: Styles, file: string): Applying[] | null {
  if (!css) {
    return null;
  }
  try {
    const { styles, text } = read(file);
    return SHEET.test(file)
      ? applyingIn(css, file, text, 0)
      : styles.flatMap((block) =>
          applyingIn(css, file, block.text, block.start)
        );
  } catch {
    return null;
  }
}

/** Every `@apply` under the root that lists utility `name`, by its file; null for a file whose style doesn't parse. */
const applyingOfName = (
  styles: Styles,
  name: string
): { applying: Applying[] | null; file: string }[] =>
  [...appliedUnder(styles.root)].flatMap(([file, applied]) =>
    applied.some((each) => isWrittenBy(each, name))
      ? [
          {
            file,
            applying:
              applyingOf(styles, file)?.filter((one) =>
                one.classes.some((each) => isWrittenBy(each, name))
              ) ?? null,
          },
        ]
      : []
  );

/** Whether a declaration of `name` sets one of `longhands`. */
const setsOne = (name: string, longhands: readonly string[]): boolean =>
  longhands.some((longhand) => name === longhand || reaches(name, longhand));

/** Whether a block declares one of `longhands` again after its `@apply`: it keeps its own value. */
const keepsOwn = (one: Applying, longhands: readonly string[]): boolean =>
  one.after.some((declared) => setsOne(declared, longhands));

/** What a block declares of `longhands` beside utility `name`'s body (core `TuneTakenAt.beneath`): its own declaration before the `@apply`, or, untold, another class's it applies. */
function beneathOf(
  { tw }: Styles,
  one: Applying,
  name: string,
  longhands: readonly string[]
): TuneTakenAt["beneath"] {
  const others = one.beside.filter((each) => !isWrittenBy(each, name));
  if (
    tw &&
    others.some((each) =>
      (writtenBy(tw, each) ?? []).some(({ property }) =>
        setsOne(property, longhands)
      )
    )
  ) {
    return null;
  }
  return one.before.findLast(([declared]) => setsOne(declared, longhands));
}

/**
 * The utilities whose body an `@apply` stands in, with what stands round
 * it there: its `@utility`'s, or, in Tailwind v3, the classes of a rule in a
 * layer of utilities, which is a rule of the page too (`alone` false).
 */
const holdersOf = (
  { chain, conditions }: Applying,
  v3: boolean
): { alone: boolean; names: string[]; within: string[] } => {
  const [group = "", ...inner] = conditions;
  const utility = group.match(UTILITY_NAME)?.[1];
  if (utility) {
    return { alone: true, names: [utility], within: [...inner, ...chain] };
  }
  const [top = "", ...nested] = chain;
  return {
    alone: false,
    names: v3 && V3_LAYER.test(group) ? classesIn(top) : [],
    within: [...inner, ...nested],
  };
};

/**
 * The rules that have the body of `names` in them beside its own: every
 * utility that does, and every other rule, as the page finds it among its
 * own (core `TuneTaken`). A rule that declares one of `longhands` again
 * after its `@apply` is left out.
 */
export function bodyTakenBy(
  styles: Styles,
  names: readonly string[],
  longhands: readonly string[]
): TuneTaken {
  const { tw, v3 } = styles;
  const entry = tw?.entry;
  const inEntry = new Set(entry ? sheetOrder(entry) : []);
  const utilities = new Map<string, TuneTakingUtility>(
    names.map((name) => [name, { name, plain: true, within: [] }])
  );
  const rules = new Map<string, TuneTakingRule>();
  let unread = false;
  const take = (file: string, one: Applying, of: TuneTakingUtility) => {
    const plain = of.plain && one.classes.includes(of.name);
    // What stands beneath in the utility it came through comes after what stands beneath here.
    const beneath =
      of.beneath === undefined
        ? beneathOf(styles, one, of.name, longhands)
        : of.beneath;
    const said = beneath === undefined ? {} : { beneath };
    const holders = holdersOf(one, v3);
    for (const name of holders.names) {
      const within = [...holders.within, ...of.within];
      utilities.set([name, ...within].join("\0"), {
        ...said,
        name,
        plain,
        within,
      });
    }
    if (!holders.alone) {
      const { chain, conditions } = one;
      rules.set([file, ...chain, ...conditions, ...of.within].join("\0"), {
        ...said,
        chain,
        conditions,
        plain,
        sheets: entry && inEntry.has(file) ? [entry, file] : [file],
        within: of.within,
      });
    }
  };
  // A map's walk reaches what is added on the way: a utility that applies one takes its body on.
  for (const of of utilities.values()) {
    for (const { applying, file } of applyingOfName(styles, of.name)) {
      unread ||= applying === null;
      for (const one of applying ?? []) {
        if (!keepsOwn(one, longhands)) {
          take(file, one, of);
        }
      }
    }
  }
  return {
    rules: [...rules.values()],
    unread,
    utilities: [...utilities.values()],
  };
}
