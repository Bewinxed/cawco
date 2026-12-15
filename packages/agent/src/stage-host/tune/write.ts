/**
 * A keep, written by the stage host on Save's path (tsk-618, Decisions:
 * "Writing"; click-to-tune-mechanics.md §3): each kept change's plan, made
 * by the trace, spliced into its file at its span, nothing printed back
 * from a syntax tree. A step is written only where the step's token is on
 * the property's scale as the host reads it now, and its text is the
 * class that reads that token (Tailwind compiles it and it reads the
 * token's variable) or the token's own `var()`. A removal deletes the class
 * or declaration its plan names, or, where some of its sides stay, writes
 * the classes or longhands the trace made for those; removals of one class
 * on several sides are taken together, and the sides a step's class added
 * beside it writes again go with them.
 *
 * A file another writer changed keeps their edit (the 028d4bb1aa re-read):
 * the text the write was made from is read again just before writing, and
 * when it changed the writes are made again on the newer text. A span is
 * found where the trace saw it, else by the whole literal or declaration
 * round it, wherever an edit elsewhere moved it; where that stretch itself
 * changed, the change is refused, unwritten: the line changed since the
 * element was chosen.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import {
  isColorProperty,
  isManualStep,
  isRemoveStep,
  longhandOf,
  manualValueOf,
  planKeyOf,
  plannedText,
  planOf,
  planWritesCssValue,
  removedSides,
  removePlanOf,
  SCALE_OF,
  sidesInOrder,
  sidesKey,
  type TuneKeep,
  type TunePlan,
  type TuneRefusal,
  type TuneRemovePlan,
  type TuneRemoveSpan,
  type TuneScale,
  type TuneSide,
  type TuneWritten,
  type TuneWrote,
  validManualValue,
} from "@cawco/core/stage-tune";
import { tuneWords as words } from "@cawco/core/words/tune";
import { z } from "zod";
import { utilityRoot } from "./roots";
import { type Step, stepCss, stepsOf } from "./scale";
import {
  baseOf,
  reaches,
  readsStep,
  rootSwapped,
  type Tailwind,
  tailwindAt,
  type Written,
  writtenAfter,
  writtenBy,
} from "./tailwind";

/** How much text either side of a write its undo finds it again by. Ours: a class list's line, past any line a write sits in. */
const UNDO_ROOM = 160;

const STRETCH = z.object({
  end: z.number(),
  start: z.number(),
  text: z.string(),
});

/** A write as it is put back (core stage-tune `TuneKeep.undo`): its file, where its text stands, and the text it replaced. */
const UNDO = z.object({
  file: z.string(),
  spot: STRETCH.extend({ anchor: STRETCH }),
  was: z.string(),
});
type TuneUndo = z.infer<typeof UNDO>;

/** An undo read back; null for text that is none. */
function undoOf(text: string): TuneUndo | null {
  try {
    const read = UNDO.safeParse(JSON.parse(text));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

/** How many times the writes are made again on a file's newer text before they are refused. */
const WRITE_TRIES = 3;
/** A file a written change may span lines in: a stylesheet's rule under a band, a component's style block (Svelte's, Vue's, Astro's). */
const MULTILINE = /\.(?:css|svelte|vue|astro)$/u;
const NODE_MODULES = "/node_modules/";
const SPACES = /\s+/u;
const WHITESPACE = /\s/u;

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

/** Step `token` of `scale` as the project lists it now: the manifest's list, the theme's namespaces, or the family's custom properties; undefined off the scale. */
const onScale = (
  root: string,
  scale: TuneScale,
  token: string,
  tw: Tailwind | null
): Step | undefined =>
  stepsOf(root, scale, token, tw, [token]).find((one) => one.token === token);

/** Whether a step's text writes `step` and nothing else: its CSS ({@link stepCss}), or classes Tailwind makes of which one reads its token. */
function writesStep(text: string, step: Step, tw: Tailwind | null): boolean {
  const { token } = step;
  if (text === stepCss(step)) {
    return true;
  }
  if (!tw) {
    return false;
  }
  const classes = text.split(SPACES).filter(Boolean);
  // A class reads the token as its design system says (tailwind.ts `readsStep`): by name, by an `@theme inline` value, an inlined shadow, a v3 theme key.
  return (
    classes.length > 0 &&
    classes.every((one) => writtenBy(tw, one) !== null) &&
    classes.some((one) => readsStep(tw, one, token))
  );
}

/** A stretch of a file a write replaces as the trace saw it, and the longer stretch round it by which it is found again. */
interface Spot {
  anchor: { end: number; start: number; text: string };
  end: number;
  start: number;
  text: string;
}

/** Where a spot stands in `text` now: where the trace saw it, else where its anchor moved to; null where either changed. */
function spanIn(
  text: string,
  spot: Spot
): { end: number; start: number } | null {
  const { anchor } = spot;
  if (
    text.slice(anchor.start, anchor.end) === anchor.text &&
    text.slice(spot.start, spot.end) === spot.text
  ) {
    return { start: spot.start, end: spot.end };
  }
  const at = text.indexOf(anchor.text);
  if (at === -1 || text.indexOf(anchor.text, at + 1) !== -1) {
    return null;
  }
  const shift = at - anchor.start;
  const start = spot.start + shift;
  const end = spot.end + shift;
  return text.slice(start, end) === spot.text ? { start, end } : null;
}

/** What the session is told of one change a write makes, but where (its file and lines, once written). */
type Told = Omit<TuneWrote, "file" | "lines">;

/** The classes a step's write puts in a class list, by the plan's text round them (`{step}` for the classes: ` class="{step}"`, `, "{step}"`, ` {step}`), and the design system that reads them. */
interface ClassList {
  classes: string[];
  tw: Tailwind | null;
  write: string;
}

/** One write into a file, checked: where it goes, what it puts there, and the keep's changes it answers for, each with what the session is told and the pin it gets refused. */
interface Checked {
  changes: { index: number; pin: (said: string) => string; told: Told }[];
  /** The classes it writes into a class list, where its plan writes classes; null for a CSS value or a removal. */
  list: ClassList | null;
  made: string;
  /** It deletes a class or declaration (or splits one): another write inside its span can't stand with it. */
  removes: boolean;
  spot: Spot;
  /** The class or declaration a removal wipes whole, its separating space left out; null for any other write. */
  wiped: { end: number; start: number } | null;
}

/** A refused change of a keep, by its place in it. */
type Refusal = TuneWritten["refused"][number];

/** Every change a write answers for, refused alike. */
const refusedAll = (one: Checked, code: string, said: string): Refusal[] =>
  one.changes.map((change) => ({
    change: change.index,
    refusal: refused(code, said, change.pin),
  }));

/** Why a step the plan has no text for can't be written: a value typed by hand that isn't the property's, else a token off its steps. */
const unplanned = (
  plan: TunePlan,
  step: string
): { code: string; said: string } =>
  isManualStep(step)
    ? {
        code: "not-a-value",
        said: words.notAValue(manualValueOf(step) ?? step, plan.property),
      }
    : { code: "off-step", said: words.offStep(step, plan.property) };

/**
 * Why `step`'s text (`key`, written as `made` into file `abs`) can't be
 * written for `plan`, each cause named: the plan has no place for the
 * step; the text spans lines in a file that takes one-line changes only;
 * the step is off the scale, or its text doesn't give it; a value typed
 * by hand isn't the property's, or names no class Tailwind makes. Null
 * where it can.
 */
function stepProblem(
  root: string,
  plan: TunePlan,
  step: string,
  { abs, key, made }: { abs: string; key: string; made: string },
  tw: Tailwind | null
): { code: string; said: string } | null {
  if (!made.includes(key)) {
    return {
      code: "unreadable",
      said: words.unreadable(plan.file, "its plan isn't the host's"),
    };
  }
  if (made.includes("\n") && !MULTILINE.test(abs)) {
    return { code: "one-line", said: words.oneLine(plan.file) };
  }
  if (!isManualStep(step)) {
    const onStep = onScale(root, SCALE_OF[plan.property], step, tw);
    if (onStep === undefined) {
      return { code: "off-step", said: words.offStep(step, plan.property) };
    }
    return writesStep(key, onStep, tw)
      ? null
      : { code: "not-the-step", said: words.notTheStep(key, step) };
  }
  const raw = manualValueOf(step);
  if (raw === null || validManualValue(plan.property, raw) === null) {
    return {
      code: "not-a-value",
      said: words.notAValue(raw ?? step, plan.property),
    };
  }
  return planWritesCssValue(plan) ||
    (tw !== null && writtenBy(tw, key) !== null)
    ? null
    : { code: "no-class", said: words.noClass(key) };
}

/** A value of the property's own kind, read in place of a step's `var()` when the write's declaration is read by its grammar: the step's token is on the property's scale, so it stands for one such value. */
const probeOf = (plan: TunePlan): string =>
  isColorProperty(plan.property) ? "#010203" : "1px";

/**
 * Why a write in or beside a declaration (the plan's `declared`) can't be
 * kept: every longhand of every declaration it touches is read before and
 * after, and one it wasn't offered for moves; or the value it lands in
 * can't be read part by part. Null where only what it was offered moves,
 * and for a write that lands in no declaration (a class).
 */
function movesUnoffered(
  plan: TunePlan,
  made: string,
  key: string
): { code: string; said: string } | null {
  const inside = plan.declared;
  if (!inside) {
    return null;
  }
  // A variable is what a write at it is for (`--card-pad`), whole; else the sides' longhands.
  const offered = isCustomProperty(inside.name)
    ? [inside.name]
    : plan.sides.map((side) => longhandOf(plan.property, side));
  const value = inside.text.replace(IMPORTANT_TAIL, "");
  const code = `${inside.name}: ${value.trim()}`;
  const from = plan.start - inside.start;
  const to = plan.end - inside.start;
  if (plan.end > plan.start) {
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

/** A file a plan names: absolute, or why it is no place to write. */
type Place = { abs: string } | { abs?: undefined; code: string; said: string };

/** A file of the project a plan names: or why it is no place to write, outside the project (or missing), or generated (generated.ts), whose next build undoes the write. */
function fileIn(root: string, file: string): Place {
  const abs = isAbsolute(file) ? file : resolve(root, file);
  if (
    relative(root, abs).startsWith("..") ||
    abs.includes(NODE_MODULES) ||
    !existsSync(abs)
  ) {
    return { code: "outside", said: words.outside(file) };
  }
  const built = builtOf(root, abs, readFileSync(abs, "utf8"));
  return built
    ? { code: "built", said: builtWords(root, abs, built) }
    : { abs };
}

/** One kept step read and checked against the host's own reading: its file and what it writes, or why it can't be written. */
async function checkedStep(
  root: string,
  index: number,
  change: TuneKeep["changes"][number]
): Promise<{ abs: string; checked: Checked } | Refusal> {
  const plan = planOf(change.plan);
  if (!plan) {
    return {
      change: index,
      refusal: refused(
        "unreadable",
        words.unreadable("the change", "its plan isn't the host's")
      ),
    };
  }
  const place = fileIn(root, plan.file);
  if (place.abs === undefined) {
    return { change: index, refusal: refused(place.code, place.said) };
  }
  const { abs } = place;
  const tw = plan.tailwind
    ? await tailwindAt(root, resolve(root, plan.tailwind)).catch(() => null)
    : null;
  const made = plannedText(plan, change.step);
  const key = planKeyOf(plan, change.step);
  const pin = stepPin(plan, key ?? change.step);
  const problem =
    made === null || key === null
      ? unplanned(plan, change.step)
      : stepProblem(root, plan, change.step, { abs, key, made }, tw);
  if (problem || made === null || key === null) {
    const { code, said } = problem ?? {
      code: "off-step",
      said: words.offStep(change.step, plan.property),
    };
    return { change: index, refusal: refused(code, said, pin) };
  }
  const moves = movesUnoffered(plan, made, key);
  if (moves) {
    return { change: index, refusal: refused(moves.code, moves.said, pin) };
  }
  return {
    abs,
    checked: {
      spot: plan,
      made,
      list: planWritesCssValue(plan)
        ? null
        : { classes: key.split(SPACES).filter(Boolean), tw, write: plan.write },
      removes: false,
      wiped: null,
      changes: [
        {
          index,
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
function removings(
  root: string,
  changes: { change: TuneKeep["changes"][number]; index: number }[]
): { refusals: Refusal[]; removing: Removing[] } {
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
    const places = plan.spans.map((span) => fileIn(root, span.file));
    const unplaced = places.find((place) => place.abs === undefined);
    if (unplaced || plan.spans.length === 0) {
      const why = unplaced ?? { code: "outside", said: words.outside("") };
      refusals.push({ change: index, refusal: refused(why.code, why.said) });
      continue;
    }
    for (const [at, span] of plan.spans.entries()) {
      const { abs } = places[at] as { abs: string };
      const key = `${abs}\0${span.start}\0${span.end}\0${span.text}`;
      const place = byPlace.get(key) ?? { abs, plan, span, takes: [] };
      place.takes.push({
        index,
        goes: goes.filter((side) => span.sides.includes(side)),
      });
      byPlace.set(key, place);
    }
  }
  return { refusals, removing: [...byPlace.values()] };
}

/** Whether a step's write adds a class right after a removal's class, for sides of it, in the same states: the sides it writes again go with the removal, and its class takes the removed one's place. */
const addsAfter = (one: Checked, span: TuneRemoveSpan): boolean =>
  one.spot.start === span.end &&
  one.spot.end === span.end &&
  one.spot.text === "" &&
  !one.removes &&
  baseOf(one.made.trim()).variants === baseOf(span.text).variants &&
  one.changes.every((change) =>
    change.told.sides.every((side) => span.sides.includes(side))
  );

/** A place's removals as one write: the class or declaration gone, or the classes or longhands of the sides that stay; a step's class added right after it taken in. Its refusal where the sides that go can't go apart. */
function removalWrite(
  place: Removing,
  steps: Checked[]
): { absorbed: Checked[]; checked: Checked } | Refusal[] {
  const { plan, span } = place;
  const { property } = plan;
  const absorbed = steps.filter((one) => addsAfter(one, span));
  const goes = new Set<TuneSide>([
    ...place.takes.flatMap((take) => take.goes),
    ...absorbed.flatMap((one) => one.changes.flatMap((c) => c.told.sides)),
  ]);
  const all = span.sides.every((side) => goes.has(side));
  const key = sidesKey(property, [...goes]);
  const kept = all ? "" : span.keeps[key];
  const pin = removePin(plan, span);
  if (kept === undefined) {
    const said = words.removeApart(
      span.text,
      sidesInOrder(property, [...goes]).join(", ")
    );
    return place.takes.map((take) => ({
      change: take.index,
      refusal: refused("apart", said, pin),
    }));
  }
  const added = absorbed.map((one) => one.made.trim());
  const made = [kept, ...added].filter(Boolean).join(" ");
  const wipe = made === "";
  return {
    absorbed,
    checked: {
      spot: wipe ? { ...span.wipe, anchor: span.anchor } : span,
      made,
      list: null,
      removes: true,
      wiped: wipe ? { start: span.start, end: span.end } : null,
      changes: [
        ...place.takes.map((take) => ({
          index: take.index,
          pin,
          told: {
            property,
            sides: take.goes,
            from: span.text,
            to: kept,
            scope: plan.scope,
            removed: true,
          },
        })),
        ...absorbed.flatMap((one) => one.changes),
      ],
    },
  };
}

/** Whether two writes into one file meet: one inside the other's span (an insertion at its edge is beside it). */
const meets = (a: Spot, b: Spot): boolean => {
  if (a.start === a.end) {
    return b.start < a.start && a.start < b.end;
  }
  if (b.start === b.end) {
    return a.start < b.start && b.start < a.end;
  }
  return a.start < b.end && b.start < a.end;
};

/** A file's writes made on `text`: the new text, what each change wrote at its lines, and the writes whose span changed. */
function spliced(
  file: string,
  text: string,
  writes: Checked[]
): { out: string; stale: Checked[]; wrote: TuneWrote[] } {
  const placed: { end: number; start: number; write: Checked }[] = [];
  const stale: Checked[] = [];
  for (const write of writes) {
    const span = spanIn(text, write.spot);
    if (span) {
      placed.push({ write, ...span });
    } else {
      stale.push(write);
    }
  }
  // Later spans first, so each offset still stands when it is written.
  placed.sort((a, b) => b.start - a.start);
  let out = text;
  for (const one of placed) {
    out = out.slice(0, one.start) + one.write.made + out.slice(one.end);
  }
  // Each write's lines in the written text: the earlier writes' lengths moved it.
  const wrote = placed.flatMap((one): TuneWrote[] => {
    const moved = placed
      .filter((other) => other.start < one.start)
      .reduce(
        (by, other) => by + other.write.made.length - (other.end - other.start),
        0
      );
    const start = one.start + moved;
    const end = start + one.write.made.length;
    const lines = {
      from: out.slice(0, start).split("\n").length,
      to: out.slice(0, end).split("\n").length,
    };
    // The write's own stretch with the text round it, found again as a plan's span is; the text it replaced put back.
    const from = Math.max(0, start - UNDO_ROOM);
    const to = Math.min(out.length, end + UNDO_ROOM);
    const undo: TuneUndo = {
      file,
      was: text.slice(one.start, one.end),
      spot: {
        start,
        end,
        text: out.slice(start, end),
        anchor: { start: from, end: to, text: out.slice(from, to) },
      },
    };
    return one.write.changes.map((change) => ({
      ...change.told,
      file,
      lines,
      undo: JSON.stringify(undo),
    }));
  });
  return { out: placed.length > 0 ? out : text, stale, wrote };
}

/** A file's writes made, on its text as it stands when it lands (made again on another writer's newer text), or each refused. */
function writtenFile(
  abs: string,
  file: string,
  writes: Checked[]
): { refused: Refusal[]; tuned: TuneWrote[] } {
  for (let tries = 0; tries < WRITE_TRIES; tries += 1) {
    const text = readFileSync(abs, "utf8");
    const { out, stale, wrote } = spliced(file, text, writes);
    if (readFileSync(abs, "utf8") !== text) {
      continue;
    }
    if (out !== text) {
      writeFileSync(abs, out);
    }
    return {
      tuned: wrote,
      refused: stale.flatMap((one) =>
        refusedAll(
          one,
          "changed",
          words.changed(
            `${file}:${text.slice(0, one.spot.start).split("\n").length}`
          )
        )
      ),
    };
  }
  return {
    tuned: [],
    refused: writes.flatMap((one) =>
      refusedAll(one, "kept-changing", words.keptChanging(file))
    ),
  };
}

/**
 * Removals that wipe classes side by side in one literal, as one wipe:
 * each wipe takes its class with the space that parts it from its
 * neighbours (the space before it, or after it where it is first), so two
 * neighbours, the first of a literal and the one after it, each take the
 * one space between them. Taken together they go as one stretch, the
 * classes and the spaces between them, with one space more round them:
 * the space after them where nothing stands before them, so each class
 * takes only its own.
 */
function joinedWipes(text: string, removals: Checked[]): Checked[] {
  const out: Checked[] = [];
  const standing = (one: Checked): boolean =>
    text.slice(one.spot.start, one.spot.end) === one.spot.text;
  for (const removal of removals) {
    const at = out.findIndex(
      (each) =>
        each.wiped !== null &&
        removal.wiped !== null &&
        each.spot.anchor.start === removal.spot.anchor.start &&
        each.spot.anchor.text === removal.spot.anchor.text &&
        meets(each.spot, removal.spot) &&
        standing(each) &&
        standing(removal)
    );
    const other = at === -1 ? undefined : out[at];
    if (!(other?.wiped && removal.wiped)) {
      out.push(removal);
      continue;
    }
    const tokens = {
      start: Math.min(other.wiped.start, removal.wiped.start),
      end: Math.max(other.wiped.end, removal.wiped.end),
    };
    const start = Math.min(other.spot.start, removal.spot.start);
    let { end } = tokens;
    if (start === tokens.start) {
      while (end < text.length && WHITESPACE.test(text[end] ?? "")) {
        end += 1;
      }
    }
    out[at] = {
      ...other,
      changes: [...other.changes, ...removal.changes],
      spot: {
        start,
        end,
        text: text.slice(start, end),
        anchor: other.spot.anchor,
      },
      wiped: tokens,
    };
  }
  return out;
}

/** A file's writes with each removal's taken in: a removal that meets another write is refused, and that write stands alone. */
function withRemovals(
  abs: string,
  file: string,
  steps: Checked[],
  removing: Removing[]
): { refusals: Refusal[]; writes: Checked[] } {
  const refusals: Refusal[] = [];
  let left = [...steps];
  const removals: Checked[] = [];
  for (const place of removing) {
    const done = removalWrite(place, left);
    if (Array.isArray(done)) {
      refusals.push(...done);
      continue;
    }
    left = left.filter((one) => !done.absorbed.includes(one));
    removals.push(done.checked);
  }
  const writes: Checked[] = [...left];
  const text = removals.length > 0 ? readFileSync(abs, "utf8") : "";
  for (const removal of joinedWipes(text, removals)) {
    if (writes.some((one) => meets(one.spot, removal.spot))) {
      const line = text.slice(0, removal.spot.start).split("\n").length;
      refusals.push(
        ...refusedAll(removal, "clash", words.removeClash(`${file}:${line}`))
      );
      continue;
    }
    writes.push(removal);
  }
  return { refusals, writes };
}

/**
 * Writes put back (plan 3.5, "Added"): each one's text as it stood before,
 * spliced where the written text still stands, the file read again just
 * before writing as a write is; one whose written text changed since is
 * left as it stands, with why.
 */
function undone(root: string, undo: string[]): TuneWritten["undone"] {
  const byFile = new Map<string, { abs: string; puts: Checked[] }>();
  const out: NonNullable<TuneWritten["undone"]> = [];
  // Two changes one write made (a removal's sides) carry the same write to put back: it goes back once.
  for (const text of new Set(undo)) {
    const one = undoOf(text);
    const abs = one ? fileIn(root, one.file) : null;
    if (!(one && abs)) {
      out.push({ file: one?.file ?? "", done: false, why: words.undoUnread });
      continue;
    }
    const entry = byFile.get(one.file) ?? { abs, puts: [] };
    entry.puts.push({
      changes: [],
      list: null,
      made: one.was,
      removes: false,
      wiped: null,
      spot: one.spot,
    });
    byFile.set(one.file, entry);
  }
  for (const [file, { abs, puts }] of byFile) {
    const stale = putBack(abs, file, puts);
    for (const put of puts) {
      const kept = stale.includes(put);
      out.push({
        file,
        done: !kept,
        why: kept ? words.changed(file) : null,
      });
    }
  }
  return out;
}

/** One file's writes put back in one splice, on its text as it stands when it lands; those whose written text changed since. */
function putBack(abs: string, file: string, puts: Checked[]): Checked[] {
  for (let tries = 0; tries < WRITE_TRIES; tries += 1) {
    const text = readFileSync(abs, "utf8");
    const made = spliced(file, text, puts);
    if (readFileSync(abs, "utf8") !== text) {
      continue;
    }
    if (made.out !== text) {
      writeFileSync(abs, made.out);
    }
    return made.stale;
  }
  return puts;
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
 * or whose shorthand writes anything more, stays two.
 */
function fewestClasses(
  tw: Tailwind | null,
  changes: Checked["changes"],
  classes: string[]
): string[] {
  if (!tw) {
    return classes;
  }
  const sidesOf = new Map<string, TuneSide[]>();
  for (const change of changes) {
    const key = change.told.to;
    sidesOf.set(key, [...(sidesOf.get(key) ?? []), ...change.told.sides]);
  }
  let out = [...classes];
  for (let joined = true; joined;) {
    joined = false;
    for (const [i, a] of out.entries()) {
      for (const b of out.slice(i + 1)) {
        const made = joinedClass(tw, changes, [a, b], sidesOf);
        if (made) {
          sidesOf.set(made, [
            ...(sidesOf.get(a) ?? []),
            ...(sidesOf.get(b) ?? []),
          ]);
          out = [...out.filter((one) => one !== a && one !== b), made];
          joined = true;
          break;
        }
      }
      if (joined) {
        break;
      }
    }
  }
  return out;
}

/** The one class that writes what classes `a` and `b` write together, for `property` on their sides together; null where none does. */
function joinedClass(
  tw: Tailwind,
  changes: Checked["changes"],
  [a, b]: [string, string],
  sidesOf: Map<string, TuneSide[]>
): string | null {
  const property = changes[0]?.told.property;
  if (!property) {
    return null;
  }
  const sides = [...(sidesOf.get(a) ?? []), ...(sidesOf.get(b) ?? [])];
  const root = utilityRoot(property, sides);
  const wa = writtenBy(tw, a);
  const wb = writtenBy(tw, b);
  if (!(root && wa && wb && baseOf(a).variants === baseOf(b).variants)) {
    return null;
  }
  const made = rootSwapped(tw, a, root, [], null);
  const wm = made ? writtenBy(tw, made) : null;
  // A class the trace proved wins by Tailwind's order over the class that set its side (written later in the sheet) is joined only into one that still does.
  const losesOrder = changes.some(
    (change) =>
      (change.told.to === a || change.told.to === b) &&
      made !== null &&
      writtenAfter(tw, change.told.to, change.told.from) &&
      !writtenAfter(tw, made, change.told.from)
  );
  if (!(made && wm) || losesOrder) {
    return null;
  }
  // Each longhand of the two sides, as the pair writes it and as the one class does: the same value under the same conditions, and nothing more.
  const longhands = sides.map((side) => longhandOf(property, side));
  const valuesAt = (list: Written[]): string[] =>
    longhands.flatMap((longhand) =>
      list
        .filter((one) => reaches(one.property, longhand))
        .map((one) => `${longhand}\0${one.conditions.join("\0")}\0${one.value}`)
    );
  const pair = valuesAt([...wa, ...wb]).sort();
  const single = valuesAt(wm).sort();
  const writesMore = wm.some(
    (each) => !longhands.some((longhand) => reaches(each.property, longhand))
  );
  return !writesMore &&
    pair.length === longhands.length &&
    pair.join("\n") === single.join("\n")
    ? made
    : null;
}

/**
 * A file's writes with `one` taken in, or why it can't be:
 *
 * - one that makes the same text at the same span as a write already
 *   there (two parts one class sets, as `space-y-4` sets a margin's start
 *   and end) is that write, answering for both changes;
 * - one that adds classes at the same place as another by the same text
 *   (two sides' ` class="{step}"` on a tag with no class attribute, two
 *   arguments added to one call) joins it: one attribute, key or argument
 *   holding both classes, or the one class that writes both
 *   ({@link fewestClasses});
 * - one whose span meets another's can't stand with it, and is refused.
 */
function withWrite(
  file: string,
  text: () => string,
  writes: Checked[],
  one: Checked
): { refusals: Refusal[]; writes: Checked[] } {
  const same = writes.find(
    (each) => each.made === one.made && sameSpan(each.spot, one.spot)
  );
  if (same) {
    same.changes.push(...one.changes);
    return { refusals: [], writes };
  }
  const beside = writes.find(
    (each) =>
      sameSpan(each.spot, one.spot) &&
      each.list !== null &&
      one.list !== null &&
      each.list.write === one.list.write
  );
  if (beside?.list && one.list) {
    const changes = [...beside.changes, ...one.changes];
    const classes = fewestClasses(beside.list.tw ?? one.list.tw, changes, [
      ...new Set([...beside.list.classes, ...one.list.classes]),
    ]);
    const joined: Checked = {
      ...beside,
      changes,
      list: { ...beside.list, classes },
      made: beside.list.write.replaceAll("{step}", classes.join(" ")),
    };
    return {
      refusals: [],
      writes: writes.map((each) => (each === beside ? joined : each)),
    };
  }
  if (
    writes.some(
      (each) =>
        meets(each.spot, one.spot) ||
        (sameSpan(each.spot, one.spot) && each.spot.start !== each.spot.end)
    )
  ) {
    const line = text().slice(0, one.spot.start).split("\n").length;
    return {
      refusals: refusedAll(one, "clash", words.removeClash(`${file}:${line}`)),
      writes,
    };
  }
  return { refusals: [], writes: [...writes, one] };
}

/** A keep written (core stage-tune `TuneKeep`): each change, or why it was refused; each write it asks to put back, put back. */
export async function tuneWritten(
  root: string,
  keep: TuneKeep
): Promise<TuneWritten> {
  if (keep.undo && keep.undo.length > 0) {
    return { tuned: [], refused: [], undone: undone(root, keep.undo) };
  }
  const tuned: TuneWrote[] = [];
  const refusals: Refusal[] = [];
  const byFile = new Map<string, Checked[]>();
  const removes: { change: TuneKeep["changes"][number]; index: number }[] = [];
  for (const [index, change] of keep.changes.entries()) {
    if (isRemoveStep(change.step)) {
      removes.push({ change, index });
      continue;
    }
    const read = await checkedStep(root, index, change);
    if ("refusal" in read) {
      refusals.push(read);
      continue;
    }
    const taken = withWrite(
      relative(root, read.abs),
      () => readFileSync(read.abs, "utf8"),
      byFile.get(read.abs) ?? [],
      read.checked
    );
    refusals.push(...taken.refusals);
    byFile.set(read.abs, taken.writes);
  }
  const { refusals: unread, removing } = removings(root, removes);
  refusals.push(...unread);
  const files = new Set([...byFile.keys(), ...removing.map((one) => one.abs)]);
  for (const abs of files) {
    const { refusals: clashes, writes } = withRemovals(
      abs,
      relative(root, abs),
      byFile.get(abs) ?? [],
      removing.filter((one) => one.abs === abs)
    );
    refusals.push(...clashes);
    const done = writtenFile(abs, relative(root, abs), writes);
    tuned.push(...done.tuned);
    refusals.push(...done.refused);
  }
  return { tuned, refused: refusals.sort((a, b) => a.change - b.change) };
}
