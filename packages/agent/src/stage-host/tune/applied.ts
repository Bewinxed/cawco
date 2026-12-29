/**
 * Where a class's body goes past its own rule. Tailwind copies the body of
 * a utility into each rule that lists it in an `@apply`, in any stylesheet
 * or component style under the root, into each utility that lists it, and
 * so into what lists that one; and a utility's every variant (`desk:card`)
 * is a rule of its own with the same body. A write in the body moves what
 * all of those style, each of which the page has as a rule of its own.
 */

import { sep } from "node:path";
import type { Flow } from "@cawco/core/flow";
import type {
  TuneTaken,
  TuneTakenAt,
  TuneTakingRule,
  TuneTakingUtility,
} from "@cawco/core/stage-tune";
import { isWrittenBy, utilityName } from "@cawco/core/tailwind-class";
import { COMPONENT_FILE, STYLESHEET } from "@cawco/core/tune-files";
import { SKIPPED, walkFiles } from "./callers";
import {
  type Applying,
  applyingIn,
  type CssParse,
  sheetOrder,
} from "./css-source";
import { givesLonghand } from "./shorthand";
import type { StyleBlock } from "./source";
import { type Tailwind, writtenPlainly } from "./tailwind";
import { fileStamp, sourceText } from "./text";

/** A file that may hold an `@apply`: a stylesheet, one Sass or Less reads first, a component's style blocks. */
const STYLED = new RegExp(
  `${STYLESHEET.source}|${COMPONENT_FILE.source}|\\.(?:scss|less)$`,
  "u"
);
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

/** What a file applies, as it stood when it was read ({@link fileStamp}): null where it was gone, or isn't read yet. */
interface Read {
  applied: string[];
  stamp: string | null;
}

/** Every style under a root, by the root and its file: the folders walked once, then the dev server says which come. */
const kept = new Map<string, Map<string, Read>>();
const UNREAD: Read = { applied: [], stamp: null };

/** The utilities file `file` lists in an `@apply`; none where it is gone. */
function appliedIn(file: string): string[] {
  let text: string;
  try {
    text = sourceText(file);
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

/**
 * What every style under `root` applies, by its file, as the files stand:
 * each is read again once its stamp moved, by the file and never by the
 * watcher's word. A file saved in two writes is told of once, at the first
 * (Vite's chokidar drops an event within 5 ms of the one before, and a
 * change within 50), so what is read as it is told may be an empty file.
 * Read as the stage boots, so no trace reads them all; the stamps of the
 * dashboard's 1,211 styles take 2 ms.
 */
export function appliedUnder(root: string): ReadonlyMap<string, string[]> {
  let files = kept.get(root);
  if (!files) {
    files = new Map(walkFiles(root, STYLED).map((file) => [file, UNREAD]));
    kept.set(root, files);
  }
  const applied = new Map<string, string[]>();
  for (const [file, had] of files) {
    const stamp = fileStamp(file);
    let read = had;
    if (stamp !== had.stamp) {
      read = { applied: appliedIn(file), stamp };
      files.set(file, read);
    }
    applied.set(file, read.applied);
  }
  return applied;
}

/** A style the dev server saw come: one of each root it stands under from now on. */
export function appliedMoved(file: string): void {
  if (!STYLED.test(file)) {
    return;
  }
  for (const [root, files] of kept) {
    const under = file.startsWith(`${root}${sep}`)
      ? file.slice(root.length + 1).split(sep)
      : null;
    if (under && !files.has(file) && !under.some((name) => SKIPPED.has(name))) {
      files.set(file, UNREAD);
    }
  }
}

/** The project's styles as a trace reads them: its parser, its reader, its Tailwind, and whether that is v3. */
export interface Styles {
  /** What each style under the root applies ({@link appliedUnder}). */
  applied: ReadonlyMap<string, string[]>;
  css: CssParse | null;
  read: (file: string) => { styles: readonly StyleBlock[]; text: string };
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
    return STYLESHEET.test(file)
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
  [...styles.applied].flatMap(([file, applied]) =>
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

/** The longhands asked of, and the flow of the element they are asked for. */
interface Sides {
  flow: Flow;
  longhands: readonly string[];
}

/** Whether a declaration of `name` sets one of the longhands. */
const setsOne = (name: string, { flow, longhands }: Sides): boolean =>
  longhands.some((longhand) => givesLonghand(name, longhand, flow));

/** Whether a block declares one of the longhands again after its `@apply`: it keeps its own value. */
const keepsOwn = (one: Applying, sides: Sides): boolean =>
  one.after.some((declared) => setsOne(declared, sides));

/** What a block declares of the longhands beside utility `name`'s body (core `TuneTakenAt.beneath`): its own declaration before the `@apply`, or, untold, another class's it applies. */
function beneathOf(
  { tw }: Styles,
  one: Applying,
  name: string,
  sides: Sides
): TuneTakenAt["beneath"] {
  const others = one.beside.filter((each) => !isWrittenBy(each, name));
  if (
    tw &&
    others.some((each) =>
      writtenPlainly(tw, each).some(({ property }) => setsOne(property, sides))
    )
  ) {
    return null;
  }
  return one.before.findLast(([declared]) => setsOne(declared, sides));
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
 * own (core `TuneTaken`). A rule that declares one of the longhands again
 * after its `@apply` is left out.
 */
export function bodyTakenBy(
  styles: Styles,
  names: readonly string[],
  sides: Sides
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
        ? beneathOf(styles, one, of.name, sides)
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
        if (!keepsOwn(one, sides)) {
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
