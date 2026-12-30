/**
 * A keep, written by the stage host on Save's path (tsk-618, Decisions:
 * "Writing"; click-to-tune-mechanics.md §3): each kept change's plan, made
 * by the trace, spliced into its file at its span, nothing printed back
 * from a syntax tree; everything one file gets placed together (core
 * tune-edits.ts), so edits that touch each land as they were planned. A
 * step is written where its plan can write it, by the rule the trace
 * offered it by (step-check.ts). A removal deletes the class or declaration
 * its plan names, or, where some of its sides stay, writes the classes or
 * longhands the trace made for those; removals of one class on several
 * sides are taken together, and the sides a step writes of the same class
 * or declaration go with them. A change that writes in several places
 * writes in all of them or in none. Every edit says what it means (the
 * class or the declaration that goes, those that come), and the file it
 * would leave is read back and held to that before it is written: one that
 * reads as anything else is refused, the file left as it stands
 * (intact.ts). A value with no quotes round it is given them where what
 * goes in it can't stand without, or Tailwind doesn't read it without
 * ({@link quotedRound}).
 *
 * A file another writer changed keeps their edit (the 028d4bb1aa re-read):
 * the text the write was made from is read again just before writing, and
 * when it changed the writes are made again on the newer text. A plan's
 * offsets are of the text its trace read, and are followed from it to the
 * text as it stands (since.ts) before anything is joined or written; where
 * someone wrote in the literal, declaration or start tag round them, or
 * where they went can't be told, the change is refused, unwritten: the line
 * changed since the element was chosen.
 */

import { relative, resolve } from "node:path";
import { DIRECTIONS, type Flow } from "@cawco/core/flow";
import {
  isRemoveStep,
  longhandOf,
  planKeyOf,
  planOf,
  planWritesCssValue,
  removedSides,
  removePlanOf,
  sidesInOrder,
  spanAfter,
  spanKeyOf,
  spanLeft,
  type TuneCovers,
  type TuneKeep,
  type TunePlan,
  type TunePlanned,
  type TuneProperty,
  type TuneRefusal,
  type TuneRemovePlan,
  type TuneRemoveSpan,
  type TuneSide,
  type TuneWriteSaid,
  type TuneWritten,
  type TuneWrote,
  utilityRoot,
  writesAgain,
} from "@cawco/core/stage-tune";
import { baseOf } from "@cawco/core/tailwind-class";
import {
  type AskedEdit,
  editedText,
  placedEdits,
} from "@cawco/core/tune-edits";
import { tuneWords as words } from "@cawco/core/words/tune";
import { z } from "zod";
import type { CssParse } from "./css-source";
import { type Place, placeIn, readOnDisk } from "./generated";
import {
  brokenBy,
  heldIn,
  type Meaning,
  type Meant,
  type Restored,
  readersOf,
  readText,
} from "./intact";
import {
  type Declared,
  declaredIn,
  type FileRead,
  type Readers,
} from "./reading";
import { needsQuotesRead, unreadIn, wakesOf, wokenIn } from "./scanned";
import { givesLonghand, longhandsOf } from "./shorthand";
import {
  lineRead,
  stretchSince,
  versionOf,
  wordsPutIn,
  writtenSince,
} from "./since";
import type { Parsers } from "./source";
import { stepCheck } from "./step-check";
import {
  classAs,
  rootSwapped,
  type Tailwind,
  tailwindAt,
  type Written,
  writtenAfter,
  writtenBy,
} from "./tailwind";
import { endedAs, sourceText, writeSource } from "./text";
import { givenByEach, losesAt, movedElsewhere } from "./widths";

/** How much text either side of a write its undo finds it again by. Ours: a class list's line, past any line a write sits in. */
const UNDO_ROOM = 160;

const STRETCH = z.object({
  end: z.number(),
  start: z.number(),
  text: z.string(),
});

const DECLARED = z.object({
  important: z.boolean(),
  name: z.string(),
  value: z.string(),
  within: z.array(z.string()),
});

/** One edit as it is put back: its file, where its text stands, the text it replaced, and where that text stood before the keep (`at`), which orders the edits put back at one place; what that text held (intact.ts `Restored`), and, for a quote put round a value that had none ({@link quotedRound}), `quote`: the classes the value held then, and the stylesheet of the Tailwind that reads it, null in a project with none. */
const PUT_BACK = z.object({
  at: z.number(),
  classes: z.array(z.string()),
  declared: z.array(DECLARED),
  file: z.string(),
  into: z.boolean(),
  quote: z
    .object({ held: z.array(z.string()), tailwind: z.string().nullable() })
    .nullable(),
  spot: STRETCH.extend({ anchor: STRETCH, at: z.string() }),
  was: z.string(),
});
type PutBack = z.infer<typeof PUT_BACK>;
/** A change as it is put back (core stage-tune `TuneKeep.undo`): every edit that made it. */
const UNDO = z.array(PUT_BACK);

/** An undo read back; null for text that is none. */
function undoOf(text: string): PutBack[] | null {
  try {
    const read = UNDO.safeParse(JSON.parse(text));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

/** How many times the writes are made again on a file's newer text before they are refused. */
const WRITE_TRIES = 3;
const SPACES = /\s+/u;
/** What parts a declaration written after another from it. */
/** What parts a step's write from the declaration or the `style:` directive it goes beside. */
const PARTED = /^\s*;?\s*/u;

/** Why a kept change can't be written, with the pin the agent gets in its place. */
const refused = (
  code: string,
  said: string,
  pin: (said: string) => string = (one) => one
): TuneRefusal => ({ code, words: said, offers: ["pin"], pin: pin(said) });

/** A step's pin: the change's from → to and where. */
const stepPin =
  (plan: TunePlan, to: string) =>
  (said: string): string =>
    words.pin(plan.file, plan.property, plan.from, to, said);

/** A removal's pin: what to take away, and where. */
const removePin =
  (plan: TuneRemovePlan, span: TuneRemoveSpan) =>
  (said: string): string =>
    words.removePin(span.file, plan.property, span.text, said);

/** A stretch of a file a write replaces, in the text of version `at`, and the longer stretch round it by which it is followed. */
interface Spot {
  anchor: { end: number; start: number; text: string };
  at: string;
  end: number;
  start: number;
  text: string;
}

/** `value` with every stretch in it `by` further on. */
const shifted = <T>(value: T, by: number): T => {
  if (typeof value !== "object" || value === null || by === 0) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((one: unknown) => shifted(one, by)) as T;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, one]: [string, unknown]) => [
      key,
      typeof one === "number" && (key === "start" || key === "end")
        ? one + by
        : shifted(one, by),
    ])
  ) as T;
};

/** A place in file `abs`, its offsets those of version `at`, as `text` has it now (since.ts); null where that changed. */
function placedNow<T extends Pick<Spot, "anchor" | "at">>(
  abs: string,
  text: string,
  one: T,
  parsers: Parsers
): T | null {
  const now = stretchSince(
    abs,
    { stretch: one.anchor, version: one.at },
    text,
    parsers
  );
  return (
    now && {
      ...shifted(one, now.start - one.anchor.start),
      at: versionOf(text),
    }
  );
}

/**
 * A write among a tag's classes, or after a rule, as `text` has them now,
 * where someone else wrote in that tag or rule since: each stretch of it by
 * its own words (since.ts), which stand there still, not by the class list
 * or the rule round them, which was edited. Null where the edit wrote in one
 * of them.
 */
function placedByWords<T extends Spot>(
  abs: string,
  text: string,
  one: T,
  parsers: Parsers
): T | null {
  let lost = false;
  const placed = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(placed);
    }
    if (typeof value !== "object" || value === null) {
      return value;
    }
    const { anchor: _, ...own } = value as Record<string, unknown>;
    const { start, text: held = "" } = own;
    // A declaration's value (core `TunePlanned.declared`) is told by where it starts.
    const { end = Number(start) + String(held).length } = own;
    const now =
      typeof start === "number" && typeof end === "number"
        ? stretchSince(
            abs,
            { stretch: { start, end, text: String(held) }, version: one.at },
            text,
            parsers
          )
        : {};
    lost ||= now === null;
    const moved = { ...own, ...now };
    return Object.fromEntries(
      Object.keys(own).map((key) => [
        key,
        placed(moved[key as keyof typeof moved]),
      ])
    );
  };
  const now = placed(one) as Omit<T, "anchor">;
  return lost
    ? null
    : ({
        ...now,
        anchor: { start: now.start, end: now.end, text: one.text },
        at: versionOf(text),
      } as unknown as T);
}

/** What the session is told of one change a write makes, but where (its file and lines, once written). */
type Told = Omit<TuneWrote, "file" | "lines">;

/** The classes a step's write puts in a class list, by the plan's text round them (`{step}` for the classes: ` class="{step}"`, `, "{step}"`, ` {step}`), and the design system that reads them. */
interface ClassList {
  classes: ListedClass[];
  tw: Tailwind | null;
  write: string;
}

/** A class a write puts in a list: the property and the sides of it it is for, and the classes standing there it wins over by Tailwind's order alone (the ones it is written beside, and after). */
interface ListedClass {
  name: string;
  past: string[];
  property: TuneProperty;
  sides: TuneSide[];
}

/** One stretch of a file a write replaces, what it puts there and what that means; `list` for a class it takes out whole (core `TuneRemoveSpan`). */
interface Edit {
  list?: TuneRemoveSpan["list"];
  made: string;
  /** What it is to change (intact.ts), or, for an edit put back, what it gives back. */
  means: Meant | (Restored & Pick<PutBack, "quote">);
  spot: Spot;
}

/** One write into a file, checked: every edit it makes there, and the keep's changes it answers for, each with what the session is told and the pin it gets refused. */
interface Checked {
  changes: Change[];
  /** The widths its classes are for: what the list they go in gives at every other stands as it was ({@link misplaced}). Empty for a CSS value. */
  covers: TuneCovers[];
  edits: Edit[];
  /** The classes its first edit writes into a class list, where its plan writes classes; null for a CSS value or a removal. */
  listed: ClassList | null;
  /** The design system its plans' classes are of; null for a project with none. */
  tw: Tailwind | null;
}

/** One change of the keep a write answers for. */
interface Change {
  index: number;
  /** What its own plan puts in the file, as it was drawn and proven: the text a write that joins several is held to ({@link sameGiven}). */
  made: string;
  pin: (said: string) => string;
  told: Told;
}

/** A refused change of a keep, by its place in it. */
type Refusal = TuneWritten["refused"][number];

/** Every change a write answers for, refused alike. */
const refusedAll = (one: Checked, code: string, said: string): Refusal[] =>
  one.changes.map((change) => ({
    change: change.index,
    refusal: refused(code, said, change.pin),
  }));

/** What stands for a step's text while what is written round it is read. */
const STEP_HELD = "cawco-step";
/** A `style:` directive's declaration, and a `class:` directive's class, as a write puts one on a tag. */
const STYLE_DIRECTIVE = /\bstyle:([\w-]+)(\|important)?="([^"]*)"/gu;
const CLASS_DIRECTIVE = /(?:^|\s)class:([^\s={]+)/gu;

/** The declarations CSS or `style:` directives `text` writes. */
const declaredBy = (css: CssParse, text: string): Declared[] => {
  const directives = [...text.matchAll(STYLE_DIRECTIVE)];
  return directives.length > 0
    ? directives.map(([, name = "", important, value = ""]) => ({
        name,
        value,
        important: important !== undefined,
        within: [],
      }))
    : (declaredIn(css, text) ?? []);
};

/** The classes a class plan's text writes beside its step's: the old one kept from the next breakpoint up (`{step} sm:px-4`); none where the step stands inside quotes of its own (`, "{step}"`). */
const besideStep = (write: string): string[] => {
  const [before = "", after = ""] = write.split("{step}");
  return before.trim() === "" && !after.startsWith('"')
    ? after.split(SPACES).filter(Boolean)
    : [];
};

/** What a step's write at `at` means: the class it stands in for gone, its own come; the declarations its text writes, each with the step's value; or nothing of its own, where it goes into a declaration's value or opens round an expression. */
function stepMeans(
  plan: TunePlan,
  at: TunePlanned,
  key: string,
  css: CssParse
): Meant {
  const isFilled = at.end > at.start;
  const gone = isFilled ? { start: at.start, end: at.end } : null;
  if (!at.write.includes("{step}")) {
    return { classes: [], declared: [], gone };
  }
  if (!planWritesCssValue(plan)) {
    return {
      classes: [...key.split(SPACES).filter(Boolean), ...besideStep(at.write)],
      declared: [],
      gone,
    };
  }
  return {
    classes: [],
    declared: isFilled
      ? []
      : declaredBy(css, at.write.replaceAll("{step}", STEP_HELD)).map(
          (one) => ({ ...one, value: one.value.replaceAll(STEP_HELD, key) })
        ),
    gone: null,
  };
}

/** What a removal means, `made` what it leaves in the place of what goes. */
function removalMeans(
  { end, list, start, text }: TuneRemoveSpan,
  made: string,
  css: CssParse
): Meant {
  const gone = { start, end };
  if (list) {
    const { wipe } = list;
    return {
      classes: made.split(SPACES).filter(Boolean),
      declared: [],
      gone,
      ...(wipe
        ? {
            last: {
              list: { start: list.start, end: list.end },
              wipe: { start: wipe.start, end: wipe.end },
            },
          }
        : {}),
    };
  }
  return text.startsWith("class:")
    ? {
        classes: [...made.matchAll(CLASS_DIRECTIVE)].map(
          ([, name = ""]) => name
        ),
        declared: [],
        gone,
      }
    : { classes: [], declared: declaredBy(css, made), gone };
}

/** A file of the project a plan names, read on disk: or why it is no place to write, by the rule the trace offered it by (generated.ts `placeIn`). */
const fileIn = (root: string, file: string): Place =>
  placeIn(root, file, readOnDisk);

/** What a write among a tag's classes, or after a rule, is held to where someone wrote in that tag or rule since. */
interface Among {
  /** Whether what they wrote there is of what the write is, as `text` has it. */
  edited?: (abs: string, text: string, parsers: Parsers) => Promise<boolean>;
}

/** A place a plan names, as its file stands: the file by its path, and the place in its text now, or, for one among a tag's classes, where its own words stand once someone wrote beside them; or why nothing is written there. */
async function standing<T extends Spot>(
  root: string,
  file: string,
  one: T,
  among: Among | null
): Promise<{ abs: string; now: T } | { code: string; said: string }> {
  const place = fileIn(root, file);
  if (place.abs === undefined) {
    return place;
  }
  const { abs } = place;
  const { parsers } = await readersOf(root);
  const text = sourceText(abs);
  const now = (await among?.edited?.(abs, text, parsers))
    ? null
    : (placedNow(abs, text, one, parsers) ??
      (among && placedByWords(abs, text, one, parsers)));
  return now
    ? { abs, now }
    : { code: "changed", said: words.changed(placeAt(abs, file, one)) };
}

/** A place that changed as its trace named it, `file:line`. */
const placeAt = (
  abs: string,
  file: string,
  { at, start }: { at: string; start: number }
): string => {
  const line = lineRead(abs, at, start);
  return line === null ? file : `${file}:${line}`;
};

/** The stretch of `plan`'s rule a step written after it stands over: the declaration it is of, its name and its value; null for one that names none. */
function declaredStretch({
  anchor,
  declared,
}: TunePlan): Spot["anchor"] | null {
  if (!declared) {
    return null;
  }
  const value = declared.start - anchor.start;
  const head = anchor.text.slice(0, value);
  const opens = Math.max(head.lastIndexOf(";"), head.lastIndexOf("{")) + 1;
  const start =
    opens + (head.slice(opens).length - head.slice(opens).trimStart().length);
  const end = value + declared.text.length;
  return {
    start: anchor.start + start,
    end: anchor.start + end,
    text: anchor.text.slice(start, end),
  };
}

/** A step written after a rule held to what someone wrote in the rule since: its selector and the declaration the step stands over are what the change is of, and the rule's others are not. Null for one written elsewhere, or that names no declaration, which is followed whole. */
function afterRule(plan: TunePlan): Among | null {
  const { anchor, at } = plan;
  const opens = anchor.text.indexOf("{");
  const over = declaredStretch(plan);
  if (
    opens === -1 ||
    !over ||
    anchor.text.startsWith("<") ||
    plan.start !== anchor.end
  ) {
    return null;
  }
  const selector = {
    start: anchor.start,
    end: anchor.start + opens,
    text: anchor.text.slice(0, opens),
  };
  return {
    edited: async (abs, text, parsers) =>
      [selector, over].some(
        (stretch) =>
          stretchSince(abs, { stretch, version: at }, text, parsers) === null
      ),
  };
}

/** A change that writes a class held to what someone put in its tag since: a class that sets what it does is an edit of what the change is of; one that writes a declaration, to what stands in its rule ({@link afterRule}). */
const amongOthers = (root: string, plan: TunePlan): Among | null =>
  planWritesCssValue(plan)
    ? afterRule(plan)
    : {
        edited: async (abs, text, parsers) => {
          const put = wordsPutIn(
            abs,
            { at: plan.start, version: plan.at },
            text,
            parsers
          );
          if (!(put && put.length > 0 && plan.tailwind)) {
            return false;
          }
          const tw = await tailwindAt(root, resolve(root, plan.tailwind)).catch(
            () => null
          );
          const longhands = plan.sides.map((side) =>
            longhandOf(plan.property, side)
          );
          return (
            tw !== null &&
            put.some((name) =>
              (writtenBy(tw, name) ?? []).some((one) =>
                longhands.some((longhand) =>
                  givesLonghand(one.property, longhand, plan.flow)
                )
              )
            )
          );
        },
      };

/** One kept step read and checked against the host's own reading: its file and what it writes, or why it can't be written. */
async function checkedStep(
  root: string,
  index: number,
  change: TuneKeep["changes"][number]
): Promise<{ abs: string; checked: Checked } | Refusal> {
  const traced = planOf(change.plan);
  if (!traced) {
    return {
      change: index,
      refusal: refused(
        "unreadable",
        words.unreadable("the change", "its plan isn't the host's")
      ),
    };
  }
  const place = await standing(
    root,
    traced.file,
    traced,
    amongOthers(root, traced)
  );
  if ("code" in place) {
    return {
      change: index,
      refusal: refused(
        place.code,
        place.said,
        stepPin(traced, planKeyOf(traced, change.step) ?? change.step)
      ),
    };
  }
  const { abs, now: plan } = place;
  const tw = plan.tailwind
    ? await tailwindAt(root, resolve(root, plan.tailwind)).catch(() => null)
    : null;
  const { css } = await readersOf(root);
  const read = stepCheck({ css, root }, plan, change.step, tw);
  const pin = stepPin(plan, read.key ?? change.step);
  if ("code" in read) {
    return { change: index, refusal: refused(read.code, read.said, pin) };
  }
  const { key } = read;
  const places: TunePlanned[] = [plan, ...(plan.also ?? [])];
  const edits = places.map((at) => ({
    at,
    made: at.write.replaceAll("{step}", key),
  }));
  return {
    abs,
    checked: {
      edits: edits.map(({ at, made }) => ({
        made,
        means: stepMeans(plan, at, key, css),
        spot: {
          start: at.start,
          end: at.end,
          text: at.text,
          anchor: plan.anchor,
          at: plan.at,
        },
      })),
      covers: plan.covers ? [plan.covers] : [],
      listed: planWritesCssValue(plan)
        ? null
        : {
            classes: key
              .split(SPACES)
              .filter(Boolean)
              .map((name) => ({
                name,
                past:
                  tw && writtenAfter(tw, name, plan.from) ? [plan.from] : [],
                property: plan.property,
                sides: plan.sides,
              })),
            tw,
            write: plan.write,
          },
      tw,
      changes: [
        {
          index,
          made: edits.map(({ made }) => made).join(" "),
          pin,
          told: {
            property: plan.property,
            sides: plan.sides,
            from: plan.from,
            to: key,
            scope: plan.scope,
          },
        },
      ],
    },
  };
}

/** One place a keep's removals delete, and each removal of it: the sides it takes away. */
interface Removing {
  abs: string;
  plan: TuneRemovePlan;
  span: TuneRemoveSpan;
  takes: { goes: TuneSide[]; index: number }[];
}

/** A keep's removals read and checked, each place they delete once (two removals of one class, on padding across and down, are one delete); or why each can't be. */
async function removings(
  root: string,
  changes: { change: TuneKeep["changes"][number]; index: number }[]
): Promise<{ refusals: Refusal[]; removing: Removing[] }> {
  const refusals: Refusal[] = [];
  const byPlace = new Map<string, Removing>();
  for (const { change, index } of changes) {
    const plan = removePlanOf(change.plan);
    const goes = plan ? removedSides(change.step, plan.sides) : null;
    if (!(plan && goes)) {
      refusals.push({
        change: index,
        refusal: refused(
          "unreadable",
          words.unreadable("the change", "its plan isn't the host's")
        ),
      });
      continue;
    }
    const [first] = plan.spans;
    if (!first) {
      const said = words.outside("");
      refusals.push({ change: index, refusal: refused("outside", said) });
      continue;
    }
    const places = await Promise.all(
      plan.spans.map((span) =>
        standing(root, span.file, span, span.list ? {} : null)
      )
    );
    const unplaced = places.findIndex((place) => "code" in place);
    const why = places[unplaced];
    if (why && "code" in why) {
      const pin = removePin(plan, plan.spans[unplaced] ?? first);
      refusals.push({
        change: index,
        refusal: refused(why.code, why.said, pin),
      });
      continue;
    }
    for (const place of places) {
      if ("code" in place) {
        continue;
      }
      const { abs, now: span } = place;
      const key = spanKeyOf(span);
      const taking = byPlace.get(key) ?? { abs, plan, span, takes: [] };
      taking.takes.push({
        index,
        goes: goes.filter((side) => span.sides.includes(side)),
      });
      byPlace.set(key, taking);
    }
  }
  return { refusals, removing: [...byPlace.values()] };
}

/** What a removal takes out it takes out at every width. */
const EVERY_WIDTH: TuneCovers = { from: null, to: null };

/** The design system the classes a keep removes are of; null where it removes none, or the project has none. */
async function removedWith(
  root: string,
  removing: readonly Removing[]
): Promise<Tailwind | null> {
  const entry = removing.find(({ plan }) => plan.tailwind)?.plan.tailwind;
  return entry
    ? await tailwindAt(root, resolve(root, entry)).catch(() => null)
    : null;
}

/** Whether a step's write adds right after the class or declaration a removal deletes, for sides of it (core `writesAgain`). */
const addsAfter = (
  one: Checked,
  span: TuneRemoveSpan,
  property: TuneProperty
): boolean => {
  const [edit, more] = one.edits;
  return (
    edit !== undefined &&
    more === undefined &&
    one.changes.every(({ told }) =>
      writesAgain(span, property, {
        css: one.listed === null,
        end: edit.spot.end,
        made: edit.made,
        property: told.property,
        sides: told.sides,
        start: edit.spot.start,
      })
    )
  );
};

/** Whether a step's write goes into the value of the declaration a removal deletes sides of (`12px` of `padding: 8px 12px`). */
const writesInto = (
  one: Checked,
  span: TuneRemoveSpan,
  property: TuneProperty
): boolean => {
  const [edit, more] = one.edits;
  return (
    edit !== undefined &&
    more === undefined &&
    span.start <= edit.spot.start &&
    edit.spot.end <= span.end &&
    edit.spot.start < edit.spot.end &&
    one.changes.every(
      ({ told }) =>
        told.property === property &&
        told.sides.every((side) => span.sides.includes(side))
    )
  );
};

/** `kept`, the declarations of the sides of `span` that stay, with each side step `one` writes at its value: the side's own declaration, read off what the span is written as once every other goes. Null where one can't be told apart. */
function withStep(
  kept: string,
  span: TuneRemoveSpan,
  property: TuneProperty,
  one: Checked
): string | null {
  const [edit] = one.edits;
  let out = kept;
  for (const side of one.changes.flatMap(({ told }) => told.sides)) {
    const own = spanAfter(
      span,
      property,
      span.sides.filter((each) => each !== side)
    );
    const at = own && edit ? own.lastIndexOf(edit.spot.text) : -1;
    if (!(own && edit && at !== -1 && out.includes(own))) {
      return null;
    }
    out = out.replace(
      own,
      () =>
        `${own.slice(0, at)}${edit.made}${own.slice(at + edit.spot.text.length)}`
    );
  }
  return out;
}

/** What a place a keep's removals delete becomes: its edit, the changes it answers for, and the steps' writes taken into it. */
interface Removed {
  absorbed: Checked[];
  changes: Change[];
  edit: Edit;
}

/** A place's removals as one edit: the class or declaration gone, or the classes or longhands of the sides that stay, with what a step writes of the same one. Its refusal where the sides that go can't go apart. */
function removalEdit(
  place: Removing,
  steps: Checked[],
  css: CssParse
): Refusal[] | Removed {
  const { plan, span } = place;
  const { property } = plan;
  const taken = place.takes.flatMap((take) => take.goes);
  const after = steps.filter((one) => addsAfter(one, span, property));
  const left = spanLeft(
    span,
    property,
    taken,
    after.flatMap((one) => one.changes.flatMap(({ told }) => told.sides))
  );
  const added = left?.again ? after : [];
  const into = steps.filter((one) => writesInto(one, span, property));
  const stays = into.reduce<string | null>(
    (was, one) => (was === null ? null : withStep(was, span, property, one)),
    left?.kept ?? null
  );
  const pin = removePin(plan, span);
  if (stays === null) {
    const said = words.removeApart(
      span.text,
      sidesInOrder(property, taken).join(", ")
    );
    return place.takes.map((take) => ({
      change: take.index,
      refusal: refused("apart", said, pin),
    }));
  }
  const texts = added.map((one) => one.edits[0]?.made ?? "");
  const made = added.some((one) => one.listed)
    ? [stays, ...texts.map((one) => one.trim())].filter(Boolean).join(" ")
    : `${stays}${texts.join("")}`.replace(stays ? "" : PARTED, "");
  const { anchor, at, end, list, start, text, wipe } = span;
  const means = removalMeans(span, made, css);
  return {
    absorbed: [...added, ...into],
    edit:
      made === ""
        ? {
            made,
            means,
            spot: { ...wipe, anchor, at },
            ...(list ? { list } : {}),
          }
        : { made, means, spot: { start, end, text, anchor, at } },
    changes: [
      ...place.takes.map((take) => ({
        index: take.index,
        made: stays,
        pin,
        told: {
          property,
          sides: take.goes,
          from: span.text,
          to: stays,
          scope: plan.scope,
          removed: true,
        },
      })),
      ...[...added, ...into].flatMap((one) => one.changes),
    ],
  };
}

/** A keep's removals of one file as writes, with the steps' writes left beside them: a removal that deletes in several places is one write, with every other that shares one of them, and is refused whole where one of its places can't be written. */
function withRemovals(
  steps: Checked[],
  removing: Removing[],
  { css, tw }: { css: CssParse; tw: Tailwind | null }
): { refusals: Refusal[]; writes: Checked[] } {
  const refusals = new Map<number, Refusal>();
  let places = removing;
  let done: Removed[] = [];
  for (let settled = false; !settled;) {
    const made = places.map((place) => removalEdit(place, steps, css));
    const no = made.flatMap((one) => (Array.isArray(one) ? one : []));
    for (const one of no) {
      refusals.set(one.change, one);
    }
    settled = no.length === 0;
    done = made.flatMap((one) => (Array.isArray(one) ? [] : [one]));
    places = places
      .map((place) => ({
        ...place,
        takes: place.takes.filter((take) => !refusals.has(take.index)),
      }))
      .filter((place) => place.takes.length > 0);
  }
  let writes: Checked[] = [];
  for (const { absorbed, changes, edit } of done) {
    const mine = new Set(changes.map(({ index }) => index));
    const sharing = writes.filter((one) =>
      one.changes.some(({ index }) => mine.has(index))
    );
    writes = [
      ...writes.filter((one) => !sharing.includes(one)),
      {
        changes: [...sharing.flatMap((one) => one.changes), ...changes],
        edits: [...sharing.flatMap((one) => one.edits), edit],
        covers: [EVERY_WIDTH],
        listed: null,
        tw: [...sharing, ...absorbed].find((one) => one.tw)?.tw ?? tw,
      },
    ];
  }
  const taken = new Set(done.flatMap((one) => one.absorbed));
  return {
    refusals: [...refusals.values()],
    writes: [...steps.filter((one) => !taken.has(one)), ...writes],
  };
}

/** An edit for placing it with a file's others in `text`, which its offsets are of. */
const editIn = (text: string, { list, made, spot }: Edit): AskedEdit => {
  const wipe = list?.wipe;
  return {
    end: spot.end,
    made: endedAs(text, spot.start, made),
    start: spot.start,
    ...(list
      ? {
          list: {
            end: list.end,
            start: list.start,
            wipe:
              wipe && text.slice(wipe.start, wipe.end) === wipe.text
                ? wipe
                : null,
          },
        }
      : {}),
  };
};

/** `writes`, of an earlier text of file `abs`, as `text` has their places now ({@link placedNow}), and those whose place changed. */
function writesNow(
  abs: string,
  text: string,
  writes: readonly Checked[],
  parsers: Parsers
): { stale: Checked[]; writes: Checked[] } {
  const stale: Checked[] = [];
  const now: Checked[] = [];
  for (const one of writes) {
    const edits = one.edits.map((edit): Edit | null => {
      const spot = placedNow(abs, text, edit.spot, parsers);
      return spot && text.slice(spot.start, spot.end) === spot.text
        ? { ...shifted(edit, spot.start - edit.spot.start), spot }
        : null;
    });
    if (edits.every((edit) => edit !== null)) {
      now.push({ ...one, edits });
    } else {
      stale.push(one);
    }
  }
  return { stale, writes: now };
}

/** A file's writes placed on `text` together (core tune-edits.ts `placedEdits`): the edits that make them, and those that can't be written with one asked before them. */
function placedOn(text: string, writes: readonly Checked[]) {
  const { clash, edits } = placedEdits(
    text,
    writes.flatMap((by) =>
      by.edits.map((edit) => ({ ...editIn(text, edit), by }))
    )
  );
  return { clash: new Set(clash.map(({ by }) => by)), edits };
}

/** An edit as it is placed with a file's others, `quote` for one that puts a quote round a value: the value as it stood. */
type Placed = ReturnType<typeof placedOn>["edits"][number] & {
  quote?: string;
};

/** What a value with no quotes round it can't hold: white space, a quote, `=`, `<`, `>`, a backtick (HTML's own rule for one, which Vue's, Svelte's and Astro's templates keep); and a `/` at its end, which closes the tag with the `>` after it. */
const NEEDS_QUOTES = /[\s"'=<>`]|\/$/u;
/** As much of a tag as may close it right after a value (`/>`), chars. */
const TAG_END = 2;

/**
 * `edits`, in order, with quotes put round each value of `read` written
 * with none (`class=px-4`) that one of them writes what it can't hold in,
 * or leaves empty: `class=px-4 xl:px-6` is the class `px-4` and an attribute
 * named `xl:px-6`. And round one a class goes in that the project's Tailwind
 * reads only in quotes, which would have no style (scanned.ts). The one
 * place every write goes through, so no writer asks what stands round its
 * value.
 */
function quotedRound(
  file: string,
  { text, unquoted }: FileRead,
  edits: readonly Placed[]
): Placed[] {
  /** Whether a class `inside` puts in a value that comes to read `now`, `next` after it, is one Tailwind reads in quotes only. */
  const isUnread = (inside: readonly Placed[], now: string, next: string) =>
    inside
      .flatMap((one) => one.of)
      .some(
        ({ by: { edits: own, tw } }) =>
          tw !== null &&
          needsQuotesRead(tw, file, now, {
            names: own.flatMap(({ means }) => means.classes),
            next,
          })
      );
  let out = [...edits];
  for (const { end, start, text: own, whole } of unquoted) {
    const inside = edits.filter(
      (one) =>
        start <= one.start && one.end <= end && !(whole && one.start === end)
    );
    const [first] = inside;
    const last = inside.at(-1);
    const now = editedText(
      text.slice(start, end),
      inside.map((one) => ({
        start: one.start - start,
        end: one.end - start,
        made: one.made,
      }))
    ).out;
    if (!(
      first &&
      last &&
      (now === "" ||
        inside.some((one) => NEEDS_QUOTES.test(one.made)) ||
        isUnread(inside, now, text.slice(end, end + TAG_END)))
    )) {
      continue;
    }
    const written = [own, ...inside.map((one) => one.made)].join("");
    const mark = written.includes('"') ? "'" : '"';
    const of = inside.flatMap((one) => one.of);
    out = [
      ...out.slice(0, out.indexOf(first)),
      { start, end: start, made: mark, of, quote: own },
      ...inside,
      { start: end, end, made: mark, of, quote: own },
      ...out.slice(out.indexOf(last) + 1),
    ];
  }
  return out;
}

/** A file's writes made on its text as `read`, which their places are of: the new text, the edits that make it and what they mean, what each change wrote at its lines, and the writes that can't stand with another of them. */
function spliced(
  file: string,
  read: FileRead,
  writes: readonly Checked[]
): {
  clash: Checked[];
  edits: ReturnType<typeof editedText<Placed>>["made"];
  meaning: Meaning;
  out: string;
  wrote: TuneWrote[];
} {
  const { text } = read;
  const clash: Checked[] = [];
  let placed = placedOn(text, writes);
  while (placed.clash.size > 0) {
    clash.push(...placed.clash);
    placed = placedOn(
      text,
      writes.filter((one) => !clash.includes(one))
    );
  }
  const { made, out } = editedText(text, quotedRound(file, read, placed.edits));
  const byChange = new Map<number, { edits: typeof made; told: Told }>();
  for (const one of made) {
    for (const { by } of one.edit.of) {
      for (const { index, told } of by.changes) {
        const had = byChange.get(index)?.edits ?? [];
        byChange.set(index, {
          edits: had.includes(one) ? had : [...had, one],
          told,
        });
      }
    }
  }
  const lineOf = (at: number): number => out.slice(0, at).split("\n").length;
  const tailwindFor = ({ of }: Placed): string | null =>
    of.find(({ by }) => by.tw)?.by.tw?.entry ?? null;
  const wrote = [...byChange].map(([change, { edits, told }]): TuneWrote => {
    // Each edit's own stretch with the text round it, found again as a plan's span is; the text it replaced put back.
    const undo = edits.map(({ edit, end, start }): PutBack => {
      const from = Math.max(0, start - UNDO_ROOM);
      const to = Math.min(out.length, end + UNDO_ROOM);
      return {
        ...heldIn(read, edit),
        at: edit.start,
        file,
        quote:
          edit.quote === undefined
            ? null
            : {
                held: edit.quote.split(SPACES).filter(Boolean),
                tailwind: tailwindFor(edit),
              },
        was: text.slice(edit.start, edit.end),
        spot: {
          at: versionOf(out),
          start,
          end,
          text: out.slice(start, end),
          anchor: { start: from, end: to, text: out.slice(from, to) },
        },
      };
    });
    return {
      ...told,
      change,
      file,
      lines: {
        from: lineOf(Math.min(...edits.map(({ start }) => start))),
        to: lineOf(Math.max(...edits.map(({ end }) => end))),
      },
      undo: JSON.stringify(undo),
    };
  });
  return {
    clash,
    edits: made,
    meaning: meaningOf(writes.filter((one) => !clash.includes(one))),
    out,
    wrote,
  };
}

/** What `writes`, all a keep's or all put back, mean together. */
function meaningOf(writes: readonly Checked[]): Meaning {
  const edits = writes.flatMap((one) => one.edits);
  const back = edits.flatMap(({ means, spot: { end, start } }) =>
    "into" in means ? [{ ...means, end, start }] : []
  );
  return back.length > 0
    ? { kind: "back", of: back }
    : {
        kind: "keep",
        of: edits.flatMap(({ means }) => ("into" in means ? [] : [means])),
      };
}

/** The writes of `writes` that leave `file`, as `read`, other than they mean ({@link brokenBy}), with why: each that does so alone, else all of them, which do it together; none where the file is what they mean. */
function breaking(
  readers: Readers,
  abs: string,
  file: string,
  read: FileRead,
  writes: readonly Checked[]
): Map<Checked, string> {
  const tw = writes.find((one) => one.tw)?.tw ?? null;
  const why = (list: readonly Checked[]) =>
    brokenBy(readers, abs, read, spliced(file, read, list), tw);
  const together = why(writes);
  if (together === null) {
    return new Map();
  }
  const alone = new Map<Checked, string>();
  for (const one of writes) {
    const said = why([one]);
    if (said !== null) {
      alone.set(one, said);
    }
  }
  return alone.size > 0
    ? alone
    : new Map(writes.map((one) => [one, together] as const));
}

/** A write's place as its text had it, `file:line`. */
const placeOfWrite = (
  abs: string,
  file: string,
  { edits: [edit] }: Checked
): string => (edit ? placeAt(abs, file, edit.spot) : file);

/** A file's writes on its text as it stands: the text, read (null where its own parser doesn't), what they make of it, and those refused, with why. */
interface Landing {
  made: ReturnType<typeof spliced> | null;
  read: FileRead | null;
  refused: Refusal[];
  text: string;
  /** Those that stand. */
  writes: Checked[];
}

/** The writes `asked` of file `abs` as they would land on it now, nothing written: each refused whose place has changed, that would leave the file other than it means, or that can't stand with one asked before it. */
function landing(
  readers: Readers,
  abs: string,
  file: string,
  asked: readonly Checked[]
): Landing {
  const text = sourceText(abs);
  const breaks = (one: Checked, said: string): Refusal[] =>
    refusedAll(one, "breaks", words.breaks(file, said));
  const now = writesNow(abs, text, asked, readers.parsers);
  const stale = now.stale.flatMap((one) =>
    refusedAll(one, "changed", words.changed(placeOfWrite(abs, file, one)))
  );
  const read = readText(readers, abs, text);
  if ("why" in read) {
    // Nothing written in a file its own parser doesn't read can be read back.
    return {
      made: null,
      read: null,
      refused: [
        ...stale,
        ...now.writes.flatMap((one) => breaks(one, read.why)),
      ],
      text,
      writes: [],
    };
  }
  const broken = breaking(readers, abs, file, read, now.writes);
  const writes = now.writes.filter((one) => !broken.has(one));
  const made = spliced(file, read, writes);
  return {
    made,
    read,
    refused: [
      ...stale,
      ...[...broken].flatMap(([one, said]) => breaks(one, said)),
      ...made.clash.flatMap((one) =>
        refusedAll(
          one,
          "clash",
          words.removeClash(placeOfWrite(abs, file, one))
        )
      ),
    ],
    text,
    writes,
  };
}

/** A file's writes made, on its text as it stands when it lands (made again on another writer's newer text), each refused that would leave it other than it means ({@link landing}). */
async function writtenFile(
  root: string,
  abs: string,
  asked: readonly Checked[]
): Promise<{ refused: Refusal[]; tuned: TuneWrote[] }> {
  const file = relative(root, abs);
  const readers = await readersOf(root);
  for (let tries = 1; ; tries += 1) {
    const {
      made,
      refused: no,
      text,
      writes,
    } = landing(readers, abs, file, asked);
    if (!made) {
      return { tuned: [], refused: no };
    }
    const { edits, out, wrote } = made;
    // Before the file changes: a dev server stamps its update no earlier.
    const at = Date.now();
    if (writeSource(abs, text, out)) {
      writtenSince(
        abs,
        text,
        out,
        edits.map(({ edit }) => edit)
      );
      return { tuned: wrote.map((one) => ({ ...one, at })), refused: no };
    }
    if (tries === WRITE_TRIES) {
      return {
        tuned: [],
        refused: [
          ...no,
          ...writes.flatMap((one) =>
            refusedAll(one, "kept-changing", words.keptChanging(file))
          ),
        ],
      };
    }
  }
}

/** Where a write to put back stands, as its file is followed from there: the text it wrote alone, as a later keep may have written beside it; in a text this process never read, by the text round it too, which names one place. */
const undoSpot = (abs: string, spot: PutBack["spot"]): PutBack["spot"] => {
  const { at, end, start, text } = spot;
  return lineRead(abs, at, start) === null
    ? spot
    : { ...spot, anchor: { end, start, text } };
};

/**
 * Writes put back (plan 3.5, "Added"): each one's text as it stood before,
 * spliced where the written text still stands, the file read again just
 * before writing as a write is; one whose written text changed since is
 * left as it stands, with why.
 */
async function undone(
  root: string,
  undo: string[]
): Promise<TuneWritten["undone"]> {
  const byFile = new Map<string, { abs: string; puts: Checked[] }>();
  const out: NonNullable<TuneWritten["undone"]> = [];
  const read = [...new Set(undo)].map(undoOf);
  for (const _ of read.filter((one) => one === null)) {
    out.push({ file: "", done: false, why: words.undoUnread });
  }
  // Two changes one edit made (a class's sides) each carry it: it goes back once. Those that left one place (a rule's declarations each removed) go back there in the order they stood.
  const edits = new Map(
    read
      .flatMap((one) => one ?? [])
      .map((one) => [JSON.stringify(one), one] as const)
  );
  for (const one of [...edits.values()].sort((a, b) => a.at - b.at)) {
    const { abs } = fileIn(root, one.file);
    if (abs === undefined) {
      out.push({ file: one.file, done: false, why: words.undoUnread });
      continue;
    }
    const entry = byFile.get(one.file) ?? { abs, puts: [] };
    const { classes, declared, into, quote } = one;
    entry.puts.push({
      changes: [],
      edits: [
        {
          made: one.was,
          means: { classes, declared, into, quote },
          spot: undoSpot(abs, one.spot),
        },
      ],
      covers: [],
      listed: null,
      tw: null,
    });
    byFile.set(one.file, entry);
  }
  for (const [file, { abs, puts }] of byFile) {
    const { at, back } = await putBack(root, abs, file, puts);
    // A quote that stays, for what a later keep wrote inside it, is no part of a change that failed to go back.
    for (const put of puts.filter((one) => !isQuote(one))) {
      out.push(
        back.has(put)
          ? { at, file, done: true, why: null }
          : { file, done: false, why: words.undoChanged(file) }
      );
    }
  }
  return out;
}

/** Whether a write puts back a quote round a value alone. */
const isQuote = ({ edits: [edit] }: Checked): boolean =>
  edit !== undefined && "quote" in edit.means && edit.means.quote !== null;

/** Whether `puts` made on file `abs`, as `read`, take the quotes from round a class that came since, which Tailwind reads there in quotes only: one that stood there with none goes back to how it stood. */
async function leftUnread(
  root: string,
  abs: string,
  read: FileRead,
  puts: readonly Checked[]
): Promise<boolean> {
  const quotes = puts.flatMap(({ edits }) =>
    edits.flatMap(({ means }) => ("quote" in means && means.quote) || [])
  );
  const entry = quotes.find(({ tailwind }) => tailwind)?.tailwind;
  const tw = entry
    ? await tailwindAt(root, resolve(root, entry)).catch(() => null)
    : null;
  if (!tw) {
    return false;
  }
  const file = relative(root, abs);
  const stood = new Set(quotes.flatMap(({ held }) => held));
  return wokenIn(tw, file, {
    now: spliced(
      file,
      read,
      puts.filter((one) => !isQuote(one))
    ).out,
    was: spliced(file, read, puts).out,
  }).some((name) => !stood.has(name));
}

/** One file's writes put back in one splice, on its text as it stands when it lands: those put back, all but one whose written text changed since or whose text the file no longer reads as it did, and when it was written. A value's quotes go with the write that put them there, unless what stands inside them now needs them, or has no style without ({@link leftUnread}). */
async function putBack(
  root: string,
  abs: string,
  file: string,
  puts: Checked[]
): Promise<{ at: number; back: ReadonlySet<Checked> }> {
  const readers = await readersOf(root);
  for (let tries = 0; tries < WRITE_TRIES; tries += 1) {
    const text = sourceText(abs);
    const read = readText(readers, abs, text);
    if ("why" in read) {
      break;
    }
    // Each is told by its undo, its place moved with the text.
    let placed = puts.flatMap((put) =>
      writesNow(abs, text, [put], readers.parsers).writes.map((now) => ({
        now,
        put,
      }))
    );
    const breaks = () =>
      breaking(
        readers,
        abs,
        file,
        read,
        placed.map(({ now }) => now)
      );
    if (
      breaks().size > 0 ||
      (await leftUnread(
        root,
        abs,
        read,
        placed.map(({ now }) => now)
      ))
    ) {
      placed = placed.filter(({ put }) => !isQuote(put));
      const broke = breaks();
      placed = placed.filter(({ now }) => !broke.has(now));
    }
    const { clash, edits, out } = spliced(
      file,
      read,
      placed.map(({ now }) => now)
    );
    // Before the file changes, as a write's is.
    const at = Date.now();
    if (!writeSource(abs, text, out)) {
      continue;
    }
    writtenSince(
      abs,
      text,
      out,
      edits.map(({ edit }) => edit)
    );
    return {
      at,
      back: new Set(
        placed.flatMap(({ now, put }) => (clash.includes(now) ? [] : [put]))
      ),
    };
  }
  return { at: 0, back: new Set() };
}

/** Whether two writes stand at one span: the same stretch, or an insertion at the same offset. */
const sameSpan = (a: Spot, b: Spot): boolean =>
  a.start === b.start && a.end === b.end && a.text === b.text;

/**
 * `classes` as the fewest classes that write the same: where two of them
 * carry the same variants and their declarations together are exactly
 * what one class of the utility for both their sides writes (`desk:pl-space-3`
 * and `desk:pr-space-3` are `desk:px-space-3`), that one class; the rest
 * as they are. Tailwind reads each class, so a pair whose values differ,
 * that writes two properties, or whose shorthand writes anything more or
 * less than the pair, stays two. A class made of two
 * keeps both their sides, so it joins with the next in turn (four margins
 * are `desk:m-space-1`).
 */
function fewestClasses(
  tw: Tailwind | null,
  classes: ListedClass[]
): ListedClass[] {
  const byName = new Map<string, ListedClass>();
  for (const one of classes) {
    const had = byName.get(one.name);
    byName.set(one.name, had ? joinedOf(one.name, had, one) : one);
  }
  let out = [...byName.values()];
  for (let joined = tw !== null; joined;) {
    joined = false;
    for (const [i, a] of out.entries()) {
      const made = out
        .slice(i + 1)
        .map((b) => ({
          b,
          one: tw ? joinedClass(tw, a, b) : null,
        }))
        .find((each) => each.one !== null);
      if (made?.one) {
        out = [...out.filter((one) => one !== a && one !== made.b), made.one];
        joined = true;
        break;
      }
    }
  }
  return out;
}

/** Class `name` as it stands for both `a` and `b`. */
const joinedOf = (
  name: string,
  a: ListedClass,
  b: ListedClass
): ListedClass => ({
  name,
  past: [...new Set([...a.past, ...b.past])],
  property: a.property,
  sides: [...new Set([...a.sides, ...b.sides])],
});

/** The one class that writes what classes `a` and `b`, of one property, write together on their sides together; null where none does. */
function joinedClass(
  tw: Tailwind,
  a: ListedClass,
  b: ListedClass
): ListedClass | null {
  const { property } = a;
  if (b.property !== property) {
    return null;
  }
  const sides = sidesInOrder(property, [...a.sides, ...b.sides]);
  const root = utilityRoot(property, sides);
  const wa = writtenBy(tw, a.name);
  const wb = writtenBy(tw, b.name);
  if (!(
    root &&
    wa &&
    wb &&
    baseOf(a.name).variants === baseOf(b.name).variants
  )) {
    return null;
  }
  const made = rootSwapped(
    tw,
    a.name,
    root,
    { flow: "lt", longhands: [] },
    null
  );
  const wm = made ? writtenBy(tw, made) : null;
  // A class the trace proved wins by Tailwind's order over the class that set its side (written later in the sheet) is joined only into one that still does.
  if (!(
    made &&
    wm &&
    [...a.past, ...b.past].every((one) => writtenAfter(tw, made, one))
  )) {
    return null;
  }
  // Each longhand of the two sides, as the pair writes it and as the one class does, whichever way text runs: the same value under the same conditions, and nothing else from either.
  const longhands = sides.map((side) => longhandOf(property, side));
  const isAlike = (flow: Flow): boolean => {
    const gives = (name: string, longhand: string) =>
      givesLonghand(name, longhand, flow);
    const valuesAt = (list: Written[]): string[] =>
      longhands
        .flatMap((longhand) =>
          list
            .filter((one) => gives(one.property, longhand))
            .map(
              (one) => `${longhand}\0${one.conditions.join("\0")}\0${one.value}`
            )
        )
        .sort();
    const pair = valuesAt([...wa, ...wb]);
    return (
      pair.length === longhands.length &&
      pair.join("\n") === valuesAt(wm).join("\n") &&
      [...wa, ...wb, ...wm].every(({ property: name }) =>
        longhands.some((longhand) => gives(name, longhand))
      )
    );
  };
  return DIRECTIONS.every(isAlike) ? joinedOf(made, a, b) : null;
}

/** Whether two writes make the same edits. */
const sameEdits = (a: Checked, b: Checked): boolean =>
  a.edits.length === b.edits.length &&
  a.edits.every((one, at) => {
    const other = b.edits[at];
    return (
      other !== undefined &&
      one.made === other.made &&
      sameSpan(one.spot, other.spot)
    );
  });

/**
 * A file's writes with `one` taken in:
 *
 * - one that makes the same edits as a write already there (two parts one
 *   class sets, as `space-y-4` sets a margin's start and end) is that
 *   write, answering for both changes;
 * - one that adds classes at the same place as another by the same text
 *   (two sides' ` class="{step}"` on a tag with no class attribute, two
 *   arguments added to one call) joins it: one attribute, key or argument
 *   holding both classes, or the one class that writes both
 *   ({@link fewestClasses});
 * - any other stands beside them, placed with them once every write is
 *   known ({@link placedOn}).
 */
function withWrite(writes: Checked[], one: Checked): Checked[] {
  const same = writes.find((each) => sameEdits(each, one));
  if (same) {
    same.changes.push(...one.changes);
    return writes;
  }
  const [edit] = one.edits;
  const beside = writes.find(
    (each) =>
      each.edits[0] !== undefined &&
      edit !== undefined &&
      sameSpan(each.edits[0].spot, edit.spot) &&
      each.listed !== null &&
      one.listed !== null &&
      each.listed.write === one.listed.write
  );
  if (!(beside?.listed && one.listed)) {
    return [...writes, one];
  }
  const { listed } = beside;
  const classes = fewestClasses(listed.tw ?? one.listed.tw, [
    ...listed.classes,
    ...one.listed.classes,
  ]);
  const made = listed.write.replaceAll(
    "{step}",
    classes.map((each) => each.name).join(" ")
  );
  const joined: Checked = {
    ...beside,
    changes: [...beside.changes, ...one.changes],
    edits: beside.edits.map((each, at) =>
      at === 0
        ? {
            ...each,
            made,
            means: {
              ...(each.means as Meant),
              classes: [
                ...classes.map(({ name }) => name),
                ...besideStep(listed.write),
              ],
            },
          }
        : each
    ),
    listed: { ...listed, classes },
    covers: [...beside.covers, ...one.covers],
  };
  return writes.map((each) => (each === beside ? joined : each));
}

/** What parts the classes in a text a write makes: white space, and the quotes and braces round them. */
const CLASS_BOUNDS = /[\s"'`{}]+/u;

/** What the classes in `text` give, at every width, in every state and whichever way text runs: each longhand they set, its value, and the rules and group rules it stands in. */
const givenIn = (tw: Tailwind, text: string): Set<string> =>
  new Set(
    text
      .split(CLASS_BOUNDS)
      .flatMap((name) =>
        (writtenBy(tw, name) ?? []).flatMap(
          ({ conditions, property, selector, value }) =>
            DIRECTIONS.flatMap((flow) =>
              longhandsOf(property, flow).map((longhand) =>
                [
                  flow,
                  classAs(selector ?? "", name, ":scope"),
                  ...conditions,
                  longhand,
                  value,
                ].join("\0")
              )
            )
        )
      )
  );

/** Whether a write's classes give what each of its changes was drawn with, and nothing else, whatever the width: the page shows a keep at one width, where a class that lost its variant (`py-8` for `md:py-8`) gives the same. Of a change written alone it says nothing, the two being one text: {@link misplaced} reads what it leaves of its list. */
function sameGiven({ changes, edits, tw }: Checked): boolean {
  if (!tw) {
    return true;
  }
  const written = givenIn(tw, edits.map(({ made }) => made).join(" "));
  const drawn = givenIn(tw, changes.map(({ made }) => made).join(" "));
  return (
    written.size === drawn.size && [...written].every((one) => drawn.has(one))
  );
}

/** What parts the classes a stretch of code holds: an `@apply`'s `;` too, which no class has in it. */
const LISTED_BOUNDS = /[\s"'`{};]+/u;
/** The classes in a stretch of code. */
const classesIn = (text: string): string[] =>
  text.split(LISTED_BOUNDS).filter(Boolean);

/** The class lists a write's edits go in, each as it stands and as they leave it. */
const listsOf = ({
  edits,
}: Checked): { after: string[]; before: string[]; text: string }[] =>
  edits.map(({ spot: { anchor } }) => ({
    text: anchor.text,
    before: classesIn(anchor.text),
    after: classesIn(
      editedText(
        anchor.text,
        edits
          .filter(
            ({ spot }) => anchor.start <= spot.start && spot.end <= anchor.end
          )
          .map(({ made, spot }) => ({
            start: spot.start - anchor.start,
            end: spot.end - anchor.start,
            made,
          }))
      ).out
    ),
  }));

/** A tag, whose text holds the classes of every branch of its list: which of them stand together isn't told by it. */
const TAG = /^</u;

/**
 * Why a class write can't stand among the classes round it (widths.ts): it
 * moves what they give at a width none of its changes is for, or what those
 * of the sides a removal keeps give at any; or a class it writes shows at no
 * width it is for. Null where it does what it is for and nothing else.
 */
function misplaced(one: Checked): { code: string; said: string } | null {
  const { changes, covers, listed, tw } = one;
  if (!tw || covers.length === 0) {
    return null;
  }
  const madeBy = (isRemoval: boolean): string[] =>
    changes.flatMap(({ made, told }) =>
      Boolean(told.removed) === isRemoval ? classesIn(made) : []
    );
  const steps = new Set(madeBy(false));
  const keeps = madeBy(true).filter((name) => !steps.has(name));
  for (const { after, before, text } of listsOf(one)) {
    const given = givenByEach(tw, [...before, ...after]);
    for (const flow of DIRECTIONS) {
      const write = { after, before, covers, flow, keeps };
      const moved = movedElsewhere(given, write);
      if (moved) {
        return { code: "moves-widths", said: words.movesWidths(moved.by) };
      }
      const over = (TAG.test(text) ? [] : (listed?.classes ?? []))
        .map(({ name, property, sides }) =>
          losesAt(given, after, name, {
            covers,
            flow,
            longhands: sides.map((side) => longhandOf(property, side)),
          })
        )
        .find((by) => by !== null);
      if (over) {
        return { code: "beaten", said: words.beaten(over) };
      }
    }
  }
  return null;
}

/** A keep's changes read and checked, each file's writes with every one that can't be made refused: what a keep writes, before it writes. */
async function checkedWrites(
  root: string,
  changes: TuneKeep["changes"]
): Promise<{ byFile: Map<string, Checked[]>; refusals: Refusal[] }> {
  const refusals: Refusal[] = [];
  const steps = new Map<string, Checked[]>();
  const removes: { change: TuneKeep["changes"][number]; index: number }[] = [];
  for (const [index, change] of changes.entries()) {
    if (isRemoveStep(change.step)) {
      removes.push({ change, index });
      continue;
    }
    const read = await checkedStep(root, index, change);
    if ("refusal" in read) {
      refusals.push(read);
      continue;
    }
    steps.set(read.abs, withWrite(steps.get(read.abs) ?? [], read.checked));
  }
  const { refusals: unread, removing } = await removings(root, removes);
  refusals.push(...unread);
  const { css } = await readersOf(root);
  const byFile = new Map<string, Checked[]>();
  for (const abs of new Set([
    ...steps.keys(),
    ...removing.map((one) => one.abs),
  ])) {
    const { refusals: apart, writes } = withRemovals(
      steps.get(abs) ?? [],
      removing.filter((one) => one.abs === abs),
      { css, tw: await removedWith(root, removing) }
    );
    refusals.push(...apart);
    const other = writes.filter((one) => !sameGiven(one));
    for (const one of other) {
      const made = one.edits.map((edit) => edit.made.trim()).join(" ");
      refusals.push(...refusedAll(one, "gives-other", words.givesOther(made)));
    }
    const held = writes.filter((one) => {
      const why = other.includes(one) ? null : misplaced(one);
      if (why) {
        refusals.push(...refusedAll(one, why.code, why.said));
      }
      return !(why || other.includes(one));
    });
    byFile.set(abs, held);
  }
  return { byFile, refusals };
}

/** What each file a keep of `changes` writes would say (its text, and as it stands), by its path, nothing written. */
export async function textsAfter(
  root: string,
  changes: TuneKeep["changes"]
): Promise<Map<string, { now: string; was: string }>> {
  const { byFile } = await checkedWrites(root, changes);
  const readers = await readersOf(root);
  return new Map(
    [...byFile].flatMap(([abs, writes]) => {
      const was = sourceText(abs);
      const read = readText(readers, abs, was);
      return "why" in read
        ? []
        : [
            [
              abs,
              { now: spliced(relative(root, abs), read, writes).out, was },
            ] as const,
          ];
    })
  );
}

/** A keep written (core stage-tune `TuneKeep`): each change, or why it was refused; each write it asks to put back, put back. */
export async function tuneWritten(
  root: string,
  keep: TuneKeep
): Promise<TuneWritten> {
  if (keep.undo && keep.undo.length > 0) {
    return { tuned: [], refused: [], undone: await undone(root, keep.undo) };
  }
  const { byFile, refusals } = await checkedWrites(root, keep.changes);
  const tuned: TuneWrote[] = [];
  for (const [abs, writes] of byFile) {
    const done = await writtenFile(root, abs, writes);
    tuned.push(...done.tuned);
    refusals.push(...done.refused);
  }
  return { tuned, refused: refusals.sort((a, b) => a.change - b.change) };
}

/** What Tailwind reads of a file's classes once each of `writes` that stand is made (scanned.ts), by the change: what they do only together is said of each. */
function scannedOf(
  root: string,
  file: string,
  { made, read, writes }: Landing
): Map<number, Omit<TuneWriteSaid, "refused">> {
  const tw = writes.find((one) => one.tw)?.tw;
  if (!(tw && made && read)) {
    return new Map();
  }
  const was = read.text;
  const alone = writes.map((one) => ({
    names: wokenIn(tw, file, { now: spliced(file, read, [one]).out, was }),
    one,
  }));
  const each = new Set(alone.flatMap(({ names }) => names));
  const together = wokenIn(tw, file, { now: made.out, was }).filter(
    (name) => !each.has(name)
  );
  const wakes = new Map(
    wakesOf(root, tw, [...each, ...together]).map((one) => [one.name, one])
  );
  return new Map(
    alone.flatMap(({ names, one }) => {
      const said = {
        unread: unreadIn(
          tw,
          file,
          made.out,
          one.edits.flatMap(({ means }) => means.classes)
        ),
        wakes: [...names, ...together].flatMap((name) => wakes.get(name) ?? []),
      };
      return one.changes.map(({ index }) => [index, said] as const);
    })
  );
}

/** What a keep of `changes` would do with each of them, asked by the keep's own steps with nothing written. So the page says before Keep what Keep will do. */
export async function writesSaid(
  root: string,
  changes: TuneKeep["changes"]
): Promise<TuneWriteSaid[]> {
  const { byFile, refusals } = await checkedWrites(root, changes);
  const readers = await readersOf(root);
  const no = [...refusals];
  const scans = new Map<number, Omit<TuneWriteSaid, "refused">>();
  for (const [abs, writes] of byFile) {
    const file = relative(root, abs);
    const landed = landing(readers, abs, file, writes);
    no.push(...landed.refused);
    for (const [change, said] of scannedOf(root, file, landed)) {
      scans.set(change, said);
    }
  }
  return changes.map((_, at) => ({
    unread: [],
    wakes: [],
    ...scans.get(at),
    refused: no.find(({ change }) => change === at)?.refusal.words ?? null,
  }));
}
