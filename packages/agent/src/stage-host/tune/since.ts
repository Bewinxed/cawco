/**
 * Where a place of a file stands since the file was written again: the one
 * mapping the page follows a picked element by (core stage-tune
 * `TuneSinceAsk`) and a keep places its edits by (write.ts). A line number
 * is no place: a line added above it makes it a neighbour's, and an offset
 * with the same text at it may be another row of the same list.
 *
 * Every text a trace reads is kept by its version, a hash of it, and what a
 * trace hands out names the version it is of. From there each later text is
 * gone through in turn:
 *
 * - one a keep made has its edits, so where a place went is counted;
 * - one anyone else made is matched with the text before it, elements with
 *   elements ({@link sameOnes}) for a place in a tag, lines with lines for
 *   any other.
 *
 * A place that can't be told so is null, never a guess: the step on it is
 * let go and the write refused.
 */

import { createHash } from "node:crypto";
import type { TextEdit } from "@cawco/core/tune-edits";
import {
  attributesOf,
  type Code,
  childrenOf,
  codeOf,
  isTag,
  lineAt,
  type Node,
  nodeAt,
  offsetAt,
  type Parsers,
  tagNameOf,
} from "./source";
import { sourceText } from "./text";

/** A stretch of a text. */
interface Stretch {
  end: number;
  start: number;
}

/** One text a file has had, in the order it had them: what a keep's edits made it of the one before, null where someone else wrote it. */
interface Had {
  edits: readonly TextEdit[] | null;
  /** Its elements as written, once asked; null for a text that doesn't parse. */
  tags?: readonly Tag[] | null;
  text: string;
  version: string;
}

/** An element or a component's use as its file writes it: its start tag, and all of it. */
interface Tag extends Stretch {
  name: string;
  /** Its start tag's text. */
  open: string;
  openEnd: number;
  whole: string;
}

/** Each file's texts since Tune first read it, by its absolute path: a page holds a place of any of them until it is loaded again. */
const texts = new Map<string, Had[]>();

/** What a text is told from every other its file has had by. */
export const versionOf = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

/** `file`'s texts, `text` its newest from now on. */
function hadOf(file: string, text: string): { had: Had[]; version: string } {
  const version = versionOf(text);
  const had = texts.get(file) ?? [];
  if (had.at(-1)?.version !== version) {
    had.push({ edits: null, text, version });
  }
  texts.set(file, had);
  return { had, version };
}

/** The version of `text`, `file`'s as it was read, kept so a place in it can be followed. */
export const versionRead = (file: string, text: string): string =>
  hadOf(file, text).version;

/** The line offset `at` stood on in version `version` of `file`; null for one this process never read. */
export const lineRead = (
  file: string,
  version: string,
  at: number
): number | null => {
  const had = texts.get(file)?.findLast((one) => one.version === version);
  return had ? lineAt(had.text, at) : null;
};

/** `file` written by a keep: `was` with `edits` made in it. */
export function writtenSince(
  file: string,
  was: string,
  now: string,
  edits: readonly TextEdit[]
): void {
  const { had } = hadOf(file, was);
  if (now !== was) {
    had.push({ edits, text: now, version: versionOf(now) });
  }
}

/** Where `tag`'s start tag ends: after its last attribute, its `>` or `/>`. */
function openEndOf(code: Code, tag: Node): number {
  const opening =
    tag.type === "JSXOpeningElement" ? tag : nodeAt(tag, "openingElement");
  if (opening) {
    return opening.end;
  }
  const from = Math.max(
    tag.start + 1 + tagNameOf(tag).length,
    ...attributesOf(tag).map(({ end }) => end)
  );
  const close = code.text.indexOf(">", from);
  return close === -1 ? tag.end : close + 1;
}

/** The start tag of `tag`, an element as {@link elementAtOffset} finds it: what stands in it is the element's own, what it holds isn't. */
export const startTagOf = (code: Code, tag: Node): Stretch => ({
  start: tag.start,
  end: openEndOf(code, tag),
});

/** Every element and component use `code` writes, in the order they start. */
function tagsIn(code: Code): Tag[] {
  const out: Tag[] = [];
  const walk = (node: Node) => {
    if (isTag(node)) {
      const { end, start } = node;
      const openEnd = openEndOf(code, node);
      out.push({
        end,
        name: tagNameOf(nodeAt(node, "openingElement") ?? node),
        open: code.text.slice(start, openEnd),
        openEnd,
        start,
        whole: code.text.slice(start, end),
      });
    }
    childrenOf(node).forEach(walk);
  };
  (code.fragment ? [code.fragment] : code.programs).forEach(walk);
  return out;
}

/** The elements of one of `file`'s texts, read once; null where it doesn't parse. */
function tagsOf(file: string, one: Had, parsers: Parsers) {
  if (one.tags === undefined) {
    try {
      one.tags = tagsIn(codeOf(file, one.text, parsers));
    } catch {
      one.tags = null;
    }
  }
  return one.tags;
}

/** Each text that is alone among `keys`, by its place. */
function aloneIn(keys: readonly string[]): Map<string, number> {
  const places = new Map<string, number | null>();
  for (const [at, key] of keys.entries()) {
    places.set(key, places.has(key) ? null : at);
  }
  return new Map(
    [...places].flatMap(([key, at]) => (at === null ? [] : [[key, at]]))
  );
}

/** Those of `all` between `from` and `to` whose key of rank `rank` is `key`. */
const likeIn = (
  all: readonly (readonly string[])[],
  { key, rank }: { key: string; rank: number },
  from: number,
  to: number
): number[] =>
  all.flatMap((keys, at) =>
    at > from && at < to && keys[rank] === key ? [at] : []
  );

/**
 * Which of `now` each of `was` is, both in the order they stand, each by
 * its keys, the surest first: one whose first key is alone in both lists is
 * that one, wherever it went; one whose next key is, where it still stands
 * between those told before it. Any other is told by those round it, up to
 * the nearest told either side: by its place among those of its key, where
 * there are as many of it as there were (four skeletons alike, a heading put
 * in over them), else by its place among them all, where there are as many
 * of those. Where an edit put one like it in or took one out, which it was
 * can't be told.
 */
function sameOnes(
  was: readonly (readonly string[])[],
  now: readonly (readonly string[])[]
): (at: number) => number | null {
  const told = new Map<number, number>([
    [-1, -1],
    [was.length, now.length],
  ]);
  const taken = new Set<number>();
  /** The nearest told either side of `at`, and where each is now. */
  const round = (at: number) => {
    let [from, to] = [at - 1, at + 1];
    while (!told.has(from)) {
      from -= 1;
    }
    while (!told.has(to)) {
      to += 1;
    }
    return { end: told.get(to) ?? 0, from, start: told.get(from) ?? 0, to };
  };
  for (const rank of (was[0] ?? []).keys()) {
    const [before, after] = [was, now].map((all) =>
      aloneIn(all.map((keys) => keys[rank] ?? ""))
    ) as [Map<string, number>, Map<string, number>];
    const found = [...before].flatMap(([key, at]) => {
      const one = after.get(key);
      if (one === undefined || told.has(at) || taken.has(one)) {
        return [];
      }
      const { end, start } = round(at);
      return rank === 0 || (start < one && one < end) ? [[at, one]] : [];
    });
    for (const [at = 0, one = 0] of found) {
      told.set(at, one);
      taken.add(one);
    }
  }
  return (at) => {
    const known = told.get(at);
    if (known !== undefined) {
      return known;
    }
    const { end, from, start, to } = round(at);
    const free = (one: number | undefined) =>
      one === undefined || taken.has(one) ? null : one;
    for (const [rank, key] of (was[at] ?? []).entries()) {
      const [before, after] = [
        likeIn(was, { key, rank }, from, to),
        likeIn(now, { key, rank }, start, end),
      ];
      if (before.length === after.length) {
        return free(after[before.indexOf(at)]);
      }
    }
    return end - start === to - from ? free(start + at - from) : null;
  };
}

/** Where offset `at` stands once `edits` are made; what goes in right there goes in before it, or after where it is a stretch's end. */
const pastEdits = (
  at: number,
  edits: readonly TextEdit[],
  isEnd = false
): number =>
  edits.reduce(
    (to, { end, made, start }) =>
      end <= at && !(isEnd && start === at)
        ? to + made.length - (end - start)
        : to,
    at
  );

/** An element followed: where its start tag starts now, and whether someone else wrote in that tag since. */
interface Followed {
  at: number;
  touched: boolean;
}

/** Which element of a text each of the one before it is ({@link sameOnes}), by the two: one edit is asked of for every place a page holds. */
const sameTags = new WeakMap<Had, WeakMap<Had, ReturnType<typeof sameOnes>>>();

/** The element that starts at `at` in one of a file's texts, in the next. */
function tagAcross(
  file: string,
  [was, now]: readonly [Had, Had],
  { at, touched }: Followed,
  parsers: Parsers
): Followed | null {
  if (now.edits) {
    return { at: pastEdits(at, now.edits), touched };
  }
  const before = tagsOf(file, was, parsers) ?? [];
  const after = tagsOf(file, now, parsers) ?? [];
  const index = before.findIndex(({ start }) => start === at);
  const one = before[index];
  if (!one) {
    return null;
  }
  const kept = sameTags.get(was) ?? new WeakMap();
  sameTags.set(was, kept);
  const keys = ({ open, whole }: Tag) => [whole, open];
  const same = kept.get(now) ?? sameOnes(before.map(keys), after.map(keys));
  kept.set(now, same);
  const to = same(index);
  const found = to === null ? undefined : after[to];
  return found?.name === one.name
    ? { at: found.start, touched: touched || found.open !== one.open }
    : null;
}

/** The offset each of `text`'s lines starts at, and the lines. */
function linesIn(text: string): { lines: string[]; starts: number[] } {
  const lines = text.split("\n");
  let at = 0;
  const starts = lines.map((line) => {
    const start = at;
    at += line.length + 1;
    return start;
  });
  return { lines, starts };
}

/** What parts the words of a start tag: white space, and what quotes or holds a value. */
const TAG_BREAKS = /[\s"'`{}<>=,[\]()]/u;

/** Where `text` stands in `tag`, a start tag, as whole words of it; null where it does nowhere, or more than once. */
function wordsAt(tag: string, text: string): number | null {
  const isEdge = (at: number): boolean =>
    at < 0 || at >= tag.length || TAG_BREAKS.test(tag[at] ?? "");
  const found: number[] = [];
  for (let at = tag.indexOf(text); at !== -1; at = tag.indexOf(text, at + 1)) {
    if (
      (isEdge(at - 1) || TAG_BREAKS.test(text[0] ?? "")) &&
      (isEdge(at + text.length) || TAG_BREAKS.test(text.at(-1) ?? ""))
    ) {
      found.push(at);
    }
  }
  return found.length === 1 ? (found[0] ?? null) : null;
}

/**
 * A stretch of a start tag someone else wrote in, `one` from the tag's own
 * start, in the tag as it is now: its own words where they stand there still
 * (`px-4` where `gap-y-6` beside it was changed); a place between two, by
 * the word before it, or by all of the tag up to it. Null where the edit
 * wrote in it, or which it is now can't be told.
 */
function withinTag(was: string, now: string, one: Stretch): Stretch | null {
  const text = was.slice(one.start, one.end);
  if (text !== "") {
    const [before, after] = [wordsAt(was, text), wordsAt(now, text)];
    return before === one.start && after !== null
      ? { start: after, end: after + text.length }
      : null;
  }
  const head = was.slice(0, one.start);
  if (now.startsWith(head) && now[head.length] === was[head.length]) {
    return one;
  }
  let from = one.start;
  while (from > 0 && !TAG_BREAKS.test(was[from - 1] ?? "")) {
    from -= 1;
  }
  const word = from < one.start ? { start: from, end: one.start } : null;
  const to = word && withinTag(was, now, word);
  return to && { start: to.end, end: to.end };
}

/** A stretch of one of a file's texts in the next, its text as it was; null where someone wrote in it, or where it went can't be told. */
function stretchAcross(
  file: string,
  [was, now]: readonly [Had, Had],
  one: Stretch,
  parsers: Parsers
): Stretch | null {
  if (now.edits) {
    const reached = now.edits.some(
      (edit) => edit.start < one.end && edit.end > one.start
    );
    return reached
      ? null
      : {
          start: pastEdits(one.start, now.edits),
          end: pastEdits(one.end, now.edits, true),
        };
  }
  const text = was.text.slice(one.start, one.end);
  const stands = (at: number): Stretch | null =>
    now.text.startsWith(text, at) ? { start: at, end: at + text.length } : null;
  const holder = tagsOf(file, was, parsers)?.find(
    (tag) => tag.start <= one.start && one.end <= tag.openEnd
  );
  if (holder) {
    const to = tagAcross(
      file,
      [was, now],
      { at: holder.start, touched: false },
      parsers
    );
    if (!to?.touched) {
      return to && stands(to.at + one.start - holder.start);
    }
    const tag = tagsOf(file, now, parsers)?.find(
      (each) => each.start === to.at
    );
    const inside =
      tag &&
      withinTag(holder.open, tag.open, {
        start: one.start - holder.start,
        end: one.end - holder.start,
      });
    return inside
      ? { start: to.at + inside.start, end: to.at + inside.end }
      : null;
  }
  const alone = [was, now].map(({ text: whole }) => {
    const first = whole.indexOf(text);
    return first !== -1 && whole.indexOf(text, first + 1) === -1 ? first : null;
  });
  if (text !== "" && typeof alone[0] === "number" && alone[1] !== null) {
    return stands(alone[1] ?? 0);
  }
  const before = linesIn(was.text);
  const after = linesIn(now.text);
  const line = lineAt(was.text, one.start) - 1;
  const to = sameOnes(
    before.lines.map((each) => [each]),
    after.lines.map((each) => [each])
  )(line);
  const start = to === null ? undefined : after.starts[to];
  return start === undefined
    ? null
    : stands(start + one.start - (before.starts[line] ?? 0));
}

/** `file`'s texts from version `version` on, each with the next, `text` the newest; null for a version this process never read. A text half typed, which names no element, is passed over. */
function pairsSince(
  file: string,
  version: string,
  text: string,
  parsers: Parsers
): (readonly [Had, Had])[] | null {
  const { had } = hadOf(file, text);
  const from = had.findLastIndex((one) => one.version === version);
  if (from === -1) {
    return null;
  }
  const since = had
    .slice(from)
    .filter(
      (one, at, all) =>
        at === 0 || at === all.length - 1 || tagsOf(file, one, parsers)
    );
  return since
    .slice(1)
    .map((now, index) => [since[index] as Had, now] as const);
}

/** Whether `file`'s text isn't the one `version` names. */
const isWrittenSince = (file: string, version: string): boolean => {
  try {
    return versionOf(sourceText(file)) !== version;
  } catch {
    return true;
  }
};

/** Of `read`, each file by its path with the version a trace read, those written since. */
export const filesSince = (read: Readonly<Record<string, string>>): string[] =>
  Object.entries(read).flatMap(([file, version]) =>
    isWrittenSince(file, version) ? [file] : []
  );

/** Whether someone but a keep wrote in `file` since version `version` of it, or it can't be told. */
export function isEditedSince(file: string, version: string): boolean {
  try {
    const { had } = hadOf(file, sourceText(file));
    const from = had.findLastIndex((one) => one.version === version);
    return from === -1 || had.slice(from + 1).some(({ edits }) => !edits);
  } catch {
    return true;
  }
}

/** The element that started at `line` and `column` of `file` as version `version` had it, as the file stands; null where it can't be told, "unread" while the file doesn't parse (someone is typing in it). */
export function elementSince(
  file: string,
  version: string,
  { column, line }: { column: number; line: number },
  parsers: Parsers
): { column: number; line: number; touched: boolean } | "unread" | null {
  let text: string;
  try {
    text = sourceText(file);
  } catch {
    return null;
  }
  const pairs = pairsSince(file, version, text, parsers);
  const had = texts.get(file) ?? [];
  const newest = had.at(-1);
  if (newest && !tagsOf(file, newest, parsers)) {
    return "unread";
  }
  const from = had.findLast((each) => each.version === version);
  if (!(pairs && from)) {
    return null;
  }
  let one: Followed | null = {
    at: offsetAt(from.text, line, column),
    touched: false,
  };
  for (const pair of pairs) {
    one = one && tagAcross(file, pair, one, parsers);
  }
  return (
    one && {
      column: one.at - text.lastIndexOf("\n", one.at - 1),
      line: lineAt(text, one.at),
      touched: one.touched,
    }
  );
}

/**
 * The words in the start tag that holds offset `at` of `file` as version
 * `version` had it that someone else put there since: a class beside the
 * one a write is for may set what the write does. Null where it can't be
 * told.
 */
export function wordsPutIn(
  file: string,
  { at, version }: { at: number; version: string },
  text: string,
  parsers: Parsers
): string[] | null {
  const pairs = pairsSince(file, version, text, parsers);
  const [first] = pairs?.[0] ?? [];
  const last = pairs?.at(-1)?.[1];
  const holder =
    first &&
    tagsOf(file, first, parsers)?.find(
      ({ openEnd, start }) => start <= at && at <= openEnd
    );
  if (!(pairs && last && holder)) {
    return pairs?.length === 0 ? [] : null;
  }
  let one: Followed | null = { at: holder.start, touched: false };
  for (const pair of pairs) {
    one = one && tagAcross(file, pair, one, parsers);
  }
  const now = tagsOf(file, last, parsers)?.find((tag) => tag.start === one?.at);
  const had = new Set(holder.open.split(TAG_BREAKS));
  return now
    ? now.open.split(TAG_BREAKS).filter((word) => word && !had.has(word))
    : null;
}

/**
 * Where a stretch of `file` as version `version` had it stands in `text`,
 * the file's newest; null where someone wrote in it since, or where it went
 * can't be told. Of a version this process never read (it was started
 * again), the one place its text stands at.
 */
export function stretchSince(
  file: string,
  {
    stretch,
    version,
  }: { stretch: Stretch & { text: string }; version: string },
  text: string,
  parsers: Parsers
): Stretch | null {
  const pairs = pairsSince(file, version, text, parsers);
  if (!pairs) {
    const at = text.indexOf(stretch.text);
    return at === -1 || text.indexOf(stretch.text, at + 1) !== -1
      ? null
      : { start: at, end: at + stretch.text.length };
  }
  let one: Stretch | null = { start: stretch.start, end: stretch.end };
  for (const pair of pairs) {
    one = one && stretchAcross(file, pair, one, parsers);
  }
  return one;
}
