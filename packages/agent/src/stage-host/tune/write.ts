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
 * writes in all of them or in none. A file an edit would break is left as
 * it stands, that edit refused (intact.ts).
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
import {
  isColorProperty,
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
  type TuneKeep,
  type TunePlan,
  type TunePlanned,
  type TuneProperty,
  type TuneRefusal,
  type TuneRemovePlan,
  type TuneRemoveSpan,
  type TuneSide,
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
  type TextEdit,
} from "@cawco/core/tune-edits";
import { tuneWords as words } from "@cawco/core/words/tune";
import { z } from "zod";
import { type Place, placeIn, readOnDisk } from "./generated";
import { brokenBy, readersOf } from "./intact";
import {
  declaredIn,
  isCustomProperty,
  longhandsOf,
  movedBeside,
} from "./shorthand";
import { lineRead, stretchSince, versionOf, writtenSince } from "./since";
import type { Parsers } from "./source";
import { stepCheck } from "./step-check";
import {
  classAs,
  reaches,
  rootSwapped,
  type Tailwind,
  tailwindAt,
  type Written,
  writtenAfter,
  writtenBy,
} from "./tailwind";
import { endedAs, sourceText, writeSource } from "./text";

/** How much text either side of a write its undo finds it again by. Ours: a class list's line, past any line a write sits in. */
const UNDO_ROOM = 160;

const STRETCH = z.object({
  end: z.number(),
  start: z.number(),
  text: z.string(),
});

/** One edit as it is put back: its file, where its text stands, the text it replaced, and where that text stood before the keep (`at`), which orders the edits put back at one place. */
const PUT_BACK = z.object({
  at: z.number(),
  file: z.string(),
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
const LEADING_SEMI = /^\s*;\s*/u;
const IMPORTANT_TAIL = /\s*!\s*important\s*$/iu;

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

/** One stretch of a file a write replaces, and what it puts there; `list` for a class it takes out whole (core `TuneRemoveSpan`). */
interface Edit {
  list?: TuneRemoveSpan["list"];
  made: string;
  spot: Spot;
}

/** One write into a file, checked: every edit it makes there, and the keep's changes it answers for, each with what the session is told and the pin it gets refused. */
interface Checked {
  changes: Change[];
  edits: Edit[];
  /** The classes its first edit writes into a class list, where its plan writes classes; null for a CSS value or a removal. */
  listed: ClassList | null;
  /** The design system its plans' classes are of; null for removals alone or a project with none. */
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

/** A value of the property's own kind, read in place of a step's `var()` when the write's declaration is read by its grammar: the step's token is on the property's scale, so it stands for one such value. */
const probeOf = (plan: TunePlan): string =>
  isColorProperty(plan.property) ? "#010203" : "1px";

/**
 * Why a write in or beside a declaration (`at`'s `declared`, one of the
 * places `plan` writes) can't be kept: every longhand of every declaration
 * it touches is read before and after, and one it wasn't offered for moves;
 * or the value it lands in can't be read part by part. Null where only what
 * it was offered moves, and for a write that lands in no declaration (a
 * class).
 */
function movesUnoffered(
  plan: TunePlan,
  at: TunePlanned,
  made: string,
  key: string
): { code: string; said: string } | null {
  const inside = at.declared;
  if (!inside) {
    return null;
  }
  // A variable is what a write at it is for (`--card-pad`), whole; else the sides' longhands.
  const offered = isCustomProperty(inside.name)
    ? [inside.name]
    : plan.sides.map((side) => longhandOf(plan.property, side));
  const value = inside.text.replace(IMPORTANT_TAIL, "");
  const code = `${inside.name}: ${value.trim()}`;
  const from = at.start - inside.start;
  const to = at.end - inside.start;
  if (at.end > at.start) {
    // Into the declaration's value: its longhands read before and after.
    if (from < 0 || to > value.length) {
      return { code: "unread-value", said: words.unreadValue(code) };
    }
    const step = key.startsWith("var(")
      ? made.replaceAll(key, probeOf(plan))
      : made;
    const after = `${value.slice(0, from)}${step}${value.slice(to)}`;
    const moved = movedBeside(inside.name, value, after, offered);
    if (moved === null) {
      return { code: "unread-value", said: words.unreadValue(code) };
    }
    return moved.length > 0
      ? { code: "moves", said: words.movesBeside(code, moved) }
      : null;
  }
  // Beside it, or a rule after it: each declaration written sets only what was offered.
  const names = declaredIn(made);
  if (!names || names.length === 0) {
    return { code: "unread-value", said: words.unreadValue(made.trim()) };
  }
  const want = new Set(offered);
  const moved = [
    ...new Set(
      names.flatMap((name) => longhandsOf(name).filter((one) => !want.has(one)))
    ),
  ];
  return moved.length > 0
    ? { code: "moves", said: words.movesBeside(made.trim(), moved) }
    : null;
}

/** A file of the project a plan names, read on disk: or why it is no place to write, by the rule the trace offered it by (generated.ts `placeIn`). */
const fileIn = (root: string, file: string): Place =>
  placeIn(root, file, readOnDisk);

/** A place a plan names, as its file stands: the file by its path, and the place in its text now; or why nothing is written there. */
async function standing<T extends Pick<Spot, "anchor" | "at">>(
  root: string,
  file: string,
  one: T & { start: number }
): Promise<{ abs: string; now: T } | { code: string; said: string }> {
  const place = fileIn(root, file);
  if (place.abs === undefined) {
    return place;
  }
  const { abs } = place;
  const { parsers } = await readersOf(root);
  const now = placedNow(abs, sourceText(abs), one, parsers);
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
  const place = await standing(root, traced.file, traced);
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
  const read = stepCheck(root, plan, change.step, tw);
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
  for (const { at, made } of edits) {
    const moves = movesUnoffered(plan, at, made, key);
    if (moves) {
      return { change: index, refusal: refused(moves.code, moves.said, pin) };
    }
  }
  return {
    abs,
    checked: {
      edits: edits.map(({ at: { end, start, text }, made }) => ({
        made,
        spot: { start, end, text, anchor: plan.anchor, at: plan.at },
      })),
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
      plan.spans.map((span) => standing(root, span.file, span))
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
function removalEdit(place: Removing, steps: Checked[]): Refusal[] | Removed {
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
    : `${stays}${texts.join("")}`.replace(stays ? "" : LEADING_SEMI, "");
  const { anchor, at, end, list, start, text, wipe } = span;
  return {
    absorbed: [...added, ...into],
    edit:
      made === ""
        ? { made, spot: { ...wipe, anchor, at }, ...(list ? { list } : {}) }
        : { made, spot: { start, end, text, anchor, at } },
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
  removing: Removing[]
): { refusals: Refusal[]; writes: Checked[] } {
  const refusals = new Map<number, Refusal>();
  let places = removing;
  let done: Removed[] = [];
  for (let settled = false; !settled;) {
    const made = places.map((place) => removalEdit(place, steps));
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
        listed: null,
        tw: [...sharing, ...absorbed].find((one) => one.tw)?.tw ?? null,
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

/** A file's writes made on `text`, which their places are of: the new text, the edits that make it, what each change wrote at its lines, and the writes that can't stand with another of them. */
function spliced(
  file: string,
  text: string,
  writes: readonly Checked[]
): {
  clash: Checked[];
  edits: TextEdit[];
  out: string;
  wrote: TuneWrote[];
} {
  const clash: Checked[] = [];
  let placed = placedOn(text, writes);
  while (placed.clash.size > 0) {
    clash.push(...placed.clash);
    placed = placedOn(
      text,
      writes.filter((one) => !clash.includes(one))
    );
  }
  const { made, out } = editedText(text, placed.edits);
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
  const wrote = [...byChange].map(([change, { edits, told }]): TuneWrote => {
    // Each edit's own stretch with the text round it, found again as a plan's span is; the text it replaced put back.
    const undo = edits.map(({ edit, end, start }): PutBack => {
      const from = Math.max(0, start - UNDO_ROOM);
      const to = Math.min(out.length, end + UNDO_ROOM);
      return {
        at: edit.start,
        file,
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
  return { clash, edits: placed.edits, out, wrote };
}

/** The writes of `writes` that break `file`'s `text`, with why: each that does so alone, else all of them, which break it together; none where the file stands. */
async function breaking(
  root: string,
  abs: string,
  file: string,
  text: string,
  writes: Checked[]
): Promise<Map<Checked, string>> {
  const tw = writes.find((one) => one.tw)?.tw ?? null;
  const why = (list: Checked[]) =>
    brokenBy(root, abs, text, spliced(file, text, list).out, tw);
  const together = await why(writes);
  if (together === null) {
    return new Map();
  }
  const alone = new Map<Checked, string>();
  for (const one of writes) {
    const said = await why([one]);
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

/** A file's writes made, on its text as it stands when it lands (made again on another writer's newer text), each refused that would break it. */
async function writtenFile(
  root: string,
  abs: string,
  asked: Checked[]
): Promise<{ refused: Refusal[]; tuned: TuneWrote[] }> {
  const file = relative(root, abs);
  const broke: Refusal[] = [];
  const { parsers } = await readersOf(root);
  let writes = asked;
  for (let tries = 0; tries < WRITE_TRIES; tries += 1) {
    const text = sourceText(abs);
    const now = writesNow(abs, text, writes, parsers);
    broke.push(
      ...now.stale.flatMap((one) =>
        refusedAll(one, "changed", words.changed(placeOfWrite(abs, file, one)))
      )
    );
    ({ writes } = now);
    const breaks = await breaking(root, abs, file, text, writes);
    for (const [one, said] of breaks) {
      broke.push(...refusedAll(one, "breaks", words.breaks(file, said)));
    }
    writes = writes.filter((one) => !breaks.has(one));
    const { clash, edits, out, wrote } = spliced(file, text, writes);
    // Before the file changes: a dev server stamps its update no earlier.
    const at = Date.now();
    if (!writeSource(abs, text, out)) {
      continue;
    }
    writtenSince(abs, text, out, edits);
    return {
      tuned: wrote.map((one) => ({ ...one, at })),
      refused: [
        ...broke,
        ...clash.flatMap((one) =>
          refusedAll(
            one,
            "clash",
            words.removeClash(placeOfWrite(abs, file, one))
          )
        ),
      ],
    };
  }
  return {
    tuned: [],
    refused: [
      ...broke,
      ...writes.flatMap((one) =>
        refusedAll(one, "kept-changing", words.keptChanging(file))
      ),
    ],
  };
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
    entry.puts.push({
      changes: [],
      edits: [{ made: one.was, spot: undoSpot(abs, one.spot) }],
      listed: null,
      tw: null,
    });
    byFile.set(one.file, entry);
  }
  for (const [file, { abs, puts }] of byFile) {
    const { at, back } = await putBack(root, abs, file, puts);
    for (const put of puts) {
      out.push(
        back.has(put)
          ? { at, file, done: true, why: null }
          : { file, done: false, why: words.undoChanged(file) }
      );
    }
  }
  return out;
}

/** One file's writes put back in one splice, on its text as it stands when it lands: those put back, all but one whose written text changed since, and when it was written. */
async function putBack(
  root: string,
  abs: string,
  file: string,
  puts: Checked[]
): Promise<{ at: number; back: ReadonlySet<Checked> }> {
  const { parsers } = await readersOf(root);
  for (let tries = 0; tries < WRITE_TRIES; tries += 1) {
    const text = sourceText(abs);
    // Each is told by its undo, its place moved with the text.
    const placed = puts.flatMap((put) =>
      writesNow(abs, text, [put], parsers).writes.map((now) => ({ now, put }))
    );
    const { clash, edits, out } = spliced(
      file,
      text,
      placed.map(({ now }) => now)
    );
    // Before the file changes, as a write's is.
    const at = Date.now();
    if (!writeSource(abs, text, out)) {
      continue;
    }
    writtenSince(abs, text, out, edits);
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
  const made = rootSwapped(tw, a.name, root, [], null);
  const wm = made ? writtenBy(tw, made) : null;
  // A class the trace proved wins by Tailwind's order over the class that set its side (written later in the sheet) is joined only into one that still does.
  if (!(
    made &&
    wm &&
    [...a.past, ...b.past].every((one) => writtenAfter(tw, made, one))
  )) {
    return null;
  }
  // Each longhand of the two sides, as the pair writes it and as the one class does: the same value under the same conditions, and nothing else from either.
  const longhands = sides.map((side) => longhandOf(property, side));
  const valuesAt = (list: Written[]): string[] =>
    longhands.flatMap((longhand) =>
      list
        .filter((one) => reaches(one.property, longhand))
        .map((one) => `${longhand}\0${one.conditions.join("\0")}\0${one.value}`)
    );
  const pair = valuesAt([...wa, ...wb]).sort();
  const single = valuesAt(wm).sort();
  const writesElse = [...wa, ...wb, ...wm].some(
    (each) => !longhands.some((longhand) => reaches(each.property, longhand))
  );
  return !writesElse &&
    pair.length === longhands.length &&
    pair.join("\n") === single.join("\n")
    ? joinedOf(made, a, b)
    : null;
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
      at === 0 ? { ...each, made } : each
    ),
    listed: { ...listed, classes },
  };
  return writes.map((each) => (each === beside ? joined : each));
}

/** What parts the classes in a text a write makes: white space, and the quotes and braces round them. */
const CLASS_BOUNDS = /[\s"'`{}]+/u;

/** What the classes in `text` give, at every width and in every state: each longhand they set, its value, and the rules and group rules it stands in. */
const givenIn = (tw: Tailwind, text: string): Set<string> =>
  new Set(
    text
      .split(CLASS_BOUNDS)
      .flatMap((name) =>
        (writtenBy(tw, name) ?? []).flatMap(
          ({ conditions, property, selector, value }) =>
            longhandsOf(property).map((longhand) =>
              [
                classAs(selector ?? "", name, ":scope"),
                ...conditions,
                longhand,
                value,
              ].join("\0")
            )
        )
      )
  );

/** Whether a write's classes give what each of its changes was drawn with, and nothing else, whatever the width: the page shows a keep at one width, where a class that lost its variant (`py-8` for `md:py-8`) gives the same. */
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
  const byFile = new Map<string, Checked[]>();
  for (const abs of new Set([
    ...steps.keys(),
    ...removing.map((one) => one.abs),
  ])) {
    const { refusals: apart, writes } = withRemovals(
      steps.get(abs) ?? [],
      removing.filter((one) => one.abs === abs)
    );
    refusals.push(...apart);
    const other = writes.filter((one) => !sameGiven(one));
    for (const one of other) {
      const made = one.edits.map((edit) => edit.made.trim()).join(" ");
      refusals.push(...refusedAll(one, "gives-other", words.givesOther(made)));
    }
    byFile.set(
      abs,
      writes.filter((one) => !other.includes(one))
    );
  }
  return { byFile, refusals };
}

/** What each file a keep of `changes` writes would say (its text, and as it stands), by its path, nothing written. */
export async function textsAfter(
  root: string,
  changes: TuneKeep["changes"]
): Promise<Map<string, { now: string; was: string }>> {
  const { byFile } = await checkedWrites(root, changes);
  return new Map(
    [...byFile].map(([abs, writes]) => {
      const was = sourceText(abs);
      const { out } = spliced(relative(root, abs), was, writes);
      return [abs, { now: out, was }];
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
