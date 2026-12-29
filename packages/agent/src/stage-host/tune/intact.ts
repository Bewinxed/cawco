/**
 * Whether a keep's edits do to a file what each of them means, asked before
 * anything is written: the edited text is read by the file's own parser (the
 * project's Svelte, Vue or Astro compiler, Babel for a script, parse5 for
 * HTML, the project's PostCSS for a stylesheet, a style block and a `style`
 * attribute) and held to the text it was made from, part by part
 * (reading.ts):
 *
 * - every part no edit touches is read as it was, where it was, in what it
 *   was in: nothing is split, joined or lost round a write;
 * - the classes and declarations of the parts one touches are the ones that
 *   were there, without those the write takes out and with those it puts
 *   in ({@link Meant}), each by its name and value and no other;
 * - a part that comes or goes comes or goes for one of those.
 *
 * So a class list that ended where it had no quotes, a value that closed its
 * own rule, a class two others were cut to make room for: each is refused,
 * whichever writer made it, and the file stands as it did. A stylesheet's
 * rules are read too for what its parser lets by and its build does not: a
 * rule with no selector, an `@apply` with no class or with one Tailwind
 * doesn't make, an `@utility` with nothing in it. A problem the file had
 * before is not counted against an edit.
 */

import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { TextEdit } from "@cawco/core/tune-edits";
import { STYLESHEET } from "@cawco/core/tune-files";
import { tuneWords as words } from "@cawco/core/words/tune";
import { type CssParse, projectPostcss } from "./css-source";
import { parsersFrom } from "./parsers";
import {
  type Declared,
  type DeclaredRead,
  declaredText,
  type Fact,
  type FileRead,
  fileRead,
  type Part,
  type Readers,
  type Stretch,
  said,
} from "./reading";
import { codeOf } from "./source";
import { type Tailwind, writtenBy } from "./tailwind";

const SPACES = /\s+/u;
const IMPORTANT = "!important";

type CssNode = ReturnType<CssParse>;

/** The project's parsers and PostCSS, loaded once a root. */
const kept = new Map<string, Promise<Readers>>();
export const readersOf = (root: string): Promise<Readers> => {
  let had = kept.get(root);
  if (!had) {
    const { resolve } = createRequire(join(root, "package.json"));
    had = Promise.all([
      projectPostcss(root),
      parsersFrom({
        package: (name, subpath) =>
          pathToFileURL(resolve(subpath ? join(name, subpath) : name)),
      }),
    ]).then(([css, parsers]) => ({ css, parsers }));
    kept.set(root, had);
  }
  return had;
};

/** What a node of a stylesheet breaks its build by; null for one that stands. */
function nodeProblem(node: CssNode, tw: Tailwind | null): string | null {
  if (node.type === "rule" && !node.selector?.trim()) {
    return "a rule with no selector";
  }
  // Tailwind refuses a utility with nothing in it (`@utility row-corners` is empty): a removal of every declaration a utility holds left one, and the page kept its old styles until the keep was put back.
  if (
    node.type === "atrule" &&
    node.name === "utility" &&
    (node.nodes ?? []).every((one) => one.type === "comment")
  ) {
    return `an @utility ${node.params ?? ""} with nothing in it`;
  }
  if (node.type !== "atrule" || node.name !== "apply") {
    return null;
  }
  const classes = (node.params ?? "")
    .split(SPACES)
    .filter((one) => one && one !== IMPORTANT);
  if (classes.length === 0) {
    return "an @apply with no class";
  }
  const unmade = tw && classes.find((one) => writtenBy(tw, one) === null);
  return unmade
    ? `an @apply of ${unmade}, a class Tailwind doesn't make`
    : null;
}

/** Why a parser read no file: PostCSS says it apart from the path its message leads with. */
const unparsed = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return "reason" in error && typeof error.reason === "string"
    ? error.reason
    : error.message;
};

/** Every problem of a stylesheet's text: why it doesn't parse, or what its rules break. */
function sheetProblems(
  css: CssParse,
  file: string,
  text: string,
  tw: Tailwind | null
): string[] {
  const out: string[] = [];
  const walk = (node: CssNode): void => {
    const problem = nodeProblem(node, tw);
    if (problem) {
      out.push(problem);
    }
    node.nodes?.forEach(walk);
  };
  try {
    walk(css(text, { from: file }));
  } catch (error) {
    out.push(unparsed(error));
  }
  return out;
}

/** Every problem of a file's text its parser lets by. */
function problemsOf(
  { css, parsers }: Readers,
  file: string,
  text: string,
  tw: Tailwind | null
): string[] {
  if (STYLESHEET.test(file)) {
    return sheetProblems(css, file, text, tw);
  }
  return codeOf(file, text, parsers).styles.flatMap((block) =>
    sheetProblems(css, file, block.text, tw)
  );
}

/* --- What a write means ------------------------------------------------ */

/** What one edit means to change: the stretch whose classes and declarations go, and the classes and declarations that come. A value written into a declaration is its own meaning: the declaration as it stands with the value in it. */
export interface Meant {
  classes: string[];
  declared: Declared[];
  gone: Stretch | null;
  /** Of a class that may be its list's last: the list, and what goes with it then (an attribute, a class object's property and the condition it holds). */
  last?: { list: Stretch; wipe: Stretch };
}

/** What one edit put back means: `into` one that stood inside a class list, whose classes are its text's as it stood; else the classes and declarations it had taken out. */
export interface Restored {
  classes: string[];
  declared: Declared[];
  into: boolean;
}

/** An edit as it was made: what it replaced, and where what it put there stands in the new text. */
export interface MadeEdit extends Stretch {
  edit: TextEdit;
}

/** What the edits of one text mean, all of one kind: a keep's, or a keep's put back. */
export type Meaning =
  { kind: "back"; of: (Restored & Stretch)[] } | { kind: "keep"; of: Meant[] };

const isWithin = (one: Stretch, round: Stretch): boolean =>
  round.start <= one.start && one.end <= round.end;

/** A stretch of the text an edit replaced, rather than a place it put text in. */
const isFilled = ({ end, start }: Stretch): boolean => end > start;

/** Where offset `at` of the text before stands after `edits`: one place, or, where one touches it, anywhere in what that put there. */
function imageOf(
  at: number,
  edits: readonly MadeEdit[]
): { from: number; to: number } {
  let by = 0;
  const met: number[] = [];
  for (const { edit, end, start } of edits) {
    if (edit.start > at) {
      break;
    }
    if (edit.end >= at) {
      met.push(start, end);
    }
    by = end - edit.end;
  }
  return met.length > 0
    ? { from: Math.min(...met), to: Math.max(...met) }
    : { from: at + by, to: at + by };
}

/** A fact as one text, by which two are one: a class as written, a declaration by its name and value under the rules `within` names. */
const factText = (fact: Fact, within: readonly string[] = []): string =>
  fact.kind === "class"
    ? fact.text
    : [...within, declaredText({ ...fact, value: fact.value.text })].join(
        " { "
      );
const meantText = (one: Declared): string =>
  [...one.within, declaredText(one)].join(" { ");

/** The nearest part `one` stands in that `known` holds; null for none. */
const nearest = ({ up }: Part, known: (part: Part) => boolean): Part | null => {
  let at = up;
  while (at && !known(at)) {
    at = at.up;
  }
  return at;
};

/** Two readings of one file, before and after edits: each part of the first with the same part of the second. */
class Pairs {
  readonly #edits: readonly MadeEdit[];
  readonly now: FileRead;
  readonly #of = new Map<Part, Part>();
  readonly #taken = new Set<Part>();
  readonly was: FileRead;

  constructor(was: FileRead, now: FileRead, edits: readonly MadeEdit[]) {
    this.#edits = edits;
    this.now = now;
    this.was = was;
    const starting = new Map<number, Part[]>();
    for (const part of now.parts) {
      const had = starting.get(part.start);
      if (had) {
        had.push(part);
      } else {
        starting.set(part.start, [part]);
      }
    }
    for (const part of was.parts) {
      const same = this.#sameOf(part, starting);
      if (same) {
        this.#of.set(part, same);
        this.#taken.add(same);
      }
    }
  }

  /** The part of the second reading that is `part`: at its place, of its kind, saying the same, in the same part; its classes and declarations its own to change only where an edit touches it. */
  #sameOf(
    part: Part,
    starting: ReadonlyMap<number, readonly Part[]>
  ): Part | undefined {
    const start = imageOf(part.start, this.#edits);
    const end = imageOf(part.end, this.#edits);
    const above = nearest(part, (one) => this.#of.has(one));
    const up = above ? this.#of.get(above) : null;
    const isFree = part.facts !== null && this.touched(part);
    const holds = (one: Part): boolean =>
      isFree ||
      (one.facts?.length === part.facts?.length &&
        (one.facts ?? []).every(
          (fact, at) =>
            factText(fact) === factText((part.facts ?? [])[at] as Fact)
        ));
    for (let at = start.from; at <= start.to; at += 1) {
      const same = starting
        .get(at)
        ?.find(
          (one) =>
            !this.#taken.has(one) &&
            one.kind === part.kind &&
            one.says === part.says &&
            end.from <= one.end &&
            one.end <= end.to &&
            nearest(one, (each) => this.#taken.has(each)) === up &&
            holds(one)
        );
      if (same) {
        return same;
      }
    }
  }

  /** Whether an edit reaches `part`, or stands at its edge. */
  touched(part: Stretch): boolean {
    return this.#edits.some(
      ({ edit }) => edit.start <= part.end && part.start <= edit.end
    );
  }

  /** The parts that went, and those that came. */
  get gone(): Part[] {
    return this.was.parts.filter((part) => !this.#of.has(part));
  }
  get come(): Part[] {
    return this.now.parts.filter((part) => !this.#taken.has(part));
  }

  /** The parts whose classes and declarations the edits may have changed: those touched, and those that went. */
  get before(): Part[] {
    return this.was.parts.filter(
      (part) => part.facts && (!this.#of.has(part) || this.touched(part))
    );
  }
  /** The same after: those touched, and those that came. */
  get after(): Part[] {
    const touched = [...this.#of].flatMap(([part, same]) =>
      this.touched(part) ? [same] : []
    );
    return [...touched, ...this.come].filter((part) => part.facts);
  }

  /** The rules a part that came stands in that came with it, outermost first. */
  withinOf(part: Part): string[] {
    const out: string[] = [];
    for (let at = part.up; at && !this.#taken.has(at); at = at.up) {
      if (at.says !== "") {
        out.unshift(at.says);
      }
    }
    return out;
  }

  /** Whether each of `parts` that stands in no other of them is in what an edit took out, or put in (`side`), and holds one of `facts`. */
  answered(
    parts: readonly Part[],
    side: "came" | "went",
    facts: ReadonlySet<Fact>
  ): boolean {
    const all = new Set(parts);
    const inEdit = (at: number): boolean =>
      this.#edits.some(({ edit, end, start }) =>
        side === "went"
          ? edit.start <= at && at <= edit.end
          : start <= at && at <= end
      );
    const holding = new Set<Part>();
    for (const part of parts) {
      if ((part.facts ?? []).some((fact) => facts.has(fact))) {
        for (let at: Part | null = part; at; at = at.up) {
          holding.add(at);
        }
      }
    }
    return parts.every(
      (part) =>
        inEdit(part.start) &&
        inEdit(part.end) &&
        (holding.has(part) || nearest(part, (one) => all.has(one)) !== null)
    );
  }
}

/** The text of `at` in `text` with those of `edits` made that stand inside it. */
function editedIn(
  text: string,
  at: Stretch,
  edits: readonly TextEdit[]
): string {
  let out = "";
  let from = at.start;
  for (const edit of edits) {
    out += `${text.slice(from, edit.start)}${edit.made}`;
    from = edit.end;
  }
  return out + text.slice(from, at.end);
}

/** What stands where the edits reached before them, each as it is to read after: what goes (`dropped`), and the texts of what stays or comes. */
interface Expected {
  dropped: Set<Fact>;
  texts: string[];
}

/** A declaration as it reads with the values written into it. */
const declaredAfter = (
  fact: DeclaredRead,
  text: string,
  edits: readonly TextEdit[]
): string =>
  declaredText({
    ...fact,
    value: editedIn(
      text,
      fact.value,
      edits.filter((one) => isFilled(one) && isWithin(one, fact.value))
    ),
  });

/** Whether an edit that takes out what `meant` names takes `fact` with it: it stands in the stretch that goes, or in what goes with the last class of a list, outside the list. */
const takesOut = (
  { gone, last }: Meant,
  fact: Fact,
  edits: readonly TextEdit[]
): boolean =>
  (gone !== null && isWithin(fact, gone)) ||
  (last !== undefined &&
    isWithin(fact, last.wipe) &&
    !isWithin(fact, last.list) &&
    edits.some((edit) => isWithin(last.wipe, edit)));

/** What a keep's edits are to leave ({@link Expected}). */
function expectedOf(
  before: readonly Part[],
  text: string,
  edits: readonly TextEdit[],
  meant: readonly Meant[]
): Expected {
  const dropped = new Set<Fact>();
  const texts: string[] = [];
  for (const fact of before.flatMap(({ facts }) => facts ?? [])) {
    if (meant.some((one) => takesOut(one, fact, edits))) {
      dropped.add(fact);
    } else {
      texts.push(
        fact.kind === "class" ? fact.text : declaredAfter(fact, text, edits)
      );
    }
  }
  texts.push(
    ...meant.flatMap(({ classes, declared }) => [
      ...classes,
      ...declared.map(meantText),
    ])
  );
  return { dropped, texts };
}

/** What edits put back are to leave: a class list's own as its text stands with them, and what each had taken out. */
function expectedBack(
  before: readonly Part[],
  text: string,
  edits: readonly TextEdit[],
  back: readonly (Restored & Stretch)[]
): Expected {
  const dropped = new Set<Fact>();
  const isInto = (edit: TextEdit): boolean =>
    back.some(
      (one) => one.into && one.start === edit.start && one.end === edit.end
    );
  const stays = (fact: Fact): string[] => {
    if (edits.some((one) => isFilled(one) && isWithin(fact, one))) {
      dropped.add(fact);
      return [];
    }
    return [
      fact.kind === "class" ? fact.text : declaredAfter(fact, text, edits),
    ];
  };
  const texts = before.flatMap(({ facts, inner }) => {
    const own = inner
      ? edits.filter((edit) => isWithin(edit, inner) && isInto(edit))
      : [];
    if (!inner || own.length === 0) {
      return (facts ?? []).flatMap(stays);
    }
    for (const fact of facts ?? []) {
      dropped.add(fact);
    }
    return editedIn(text, inner, own).split(SPACES).filter(Boolean);
  });
  const given = back
    .filter(({ into }) => !into)
    .flatMap(({ classes, declared }) => [
      ...classes,
      ...declared.map(meantText),
    ]);
  return { dropped, texts: [...texts, ...given] };
}

/** `these` without one of each of `those`. */
const without = (
  these: readonly string[],
  those: readonly string[]
): string[] => {
  const left = [...these];
  for (const one of those) {
    const at = left.indexOf(one);
    if (at !== -1) {
      left.splice(at, 1);
    }
  }
  return left;
};

/** Why the file, read after `edits`, isn't the one before with what they mean done to it and nothing else; null where it is. */
function misread(
  was: FileRead,
  now: FileRead,
  edits: readonly MadeEdit[],
  meaning: Meaning
): string | null {
  const pairs = new Pairs(was, now, edits);
  const texts = edits.map(({ edit }) => edit);
  const { before } = pairs;
  const expected =
    meaning.kind === "keep"
      ? expectedOf(before, was.text, texts, meaning.of)
      : expectedBack(before, was.text, texts, meaning.of);
  const found = pairs.after.flatMap((part) =>
    (part.facts ?? []).map((fact) => ({
      fact,
      text: factText(fact, pairs.withinOf(part)),
    }))
  );
  const read = found.map(({ text }) => text);
  const [lost] = without(expected.texts.map(said), read.map(said));
  if (lost !== undefined) {
    return words.notReadAs(lost);
  }
  const [more] = without(read.map(said), expected.texts.map(said));
  if (more !== undefined) {
    return words.readsAsMore(more);
  }
  // A class is what its parser makes of it: an escape or a character's name in it undone.
  const names = new Set(
    found.flatMap(({ fact }) => (fact.kind === "class" ? [fact.read] : []))
  );
  const unmade =
    meaning.kind === "keep" &&
    meaning.of.flatMap(({ classes }) => classes).find((one) => !names.has(one));
  if (unmade) {
    return words.notReadAs(unmade);
  }
  const came = new Set(found.map(({ fact }) => fact));
  return pairs.answered(pairs.gone, "went", expected.dropped) &&
    pairs.answered(pairs.come, "came", came)
    ? null
    : words.readsRound;
}

/** What a stretch of `read` holds whole, for putting it back: its classes, its declarations; and whether it stands inside a class list. */
export function heldIn({ parts }: FileRead, at: Stretch): Restored {
  const facts = parts.flatMap((part) =>
    (part.facts ?? []).filter((fact) => isFilled(at) && isWithin(fact, at))
  );
  return {
    into: parts.some(({ inner }) => inner !== undefined && isWithin(at, inner)),
    classes: facts.flatMap((one) => (one.kind === "class" ? [one.text] : [])),
    declared: facts.flatMap((one) =>
      one.kind === "declaration"
        ? [
            {
              important: one.important,
              name: one.name,
              value: one.value.text,
              within: [],
            },
          ]
        : []
    ),
  };
}

/** File `file` (absolute) read from `text`; or why its parser doesn't read it. */
export function readText(
  readers: Readers,
  file: string,
  text: string
): FileRead | { why: string } {
  try {
    return fileRead(readers, file, text);
  } catch (error) {
    return { why: unparsed(error) };
  }
}

/** What file `file` (absolute) breaks by once `was` is read as `out`, `edits` made in it: its parser doesn't read it, its build stops at what it does, or it reads as other than they mean; null where it is what they mean. */
export function brokenBy(
  readers: Readers,
  file: string,
  was: FileRead,
  { edits, meaning, out }: { edits: MadeEdit[]; meaning: Meaning; out: string },
  tw: Tailwind | null
): string | null {
  const now = readText(readers, file, out);
  if ("why" in now) {
    return now.why;
  }
  const brought = problemsOf(readers, file, out, tw);
  const [problem] =
    brought.length > 0
      ? without(brought, problemsOf(readers, file, was.text, tw))
      : [];
  return problem ?? misread(was, now, edits, meaning);
}
