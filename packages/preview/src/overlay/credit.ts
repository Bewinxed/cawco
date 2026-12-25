/**
 * What a press of the person's lets a page write (core page-writes.ts): the
 * one rule the overlay's witness reads before a write leaves the page
 * (witness.ts) and the doc's worker reads before it keeps one
 * (doc-worker.ts), which only the witness tells of presses.
 *
 * A press stands for {@link CREDIT_MS}, the few seconds a note typed is kept
 * once typing pauses or a setup's name once it rests, as the browser's own
 * user activation lasts. What it lets the page write of the key it stands
 * in ({@link Credit}):
 *
 * - `free`, a press anywhere in the element that names the key (a choice's
 *   card, a control that keeps a value): its note, its words or its value,
 *   never which options are picked, except that words of his own clear them;
 * - `options`, a key pressed on an option (Space, a digit, an arrow): which
 *   options are picked too;
 * - `held`, a change of theirs to a radio or a select: the options it holds
 *   then, and no others;
 * - `box`, a change of theirs to a checkbox: that one ticked or let go, the
 *   others of its name as they were kept ({@link boxed});
 * - `option`, a click or tap on one option, or its digit pressed on its
 *   choice's Other: that option taken, let go or toggled, and nothing else;
 * - `value`, the text a field holds as he typed it, or the place the
 *   host's picker answered: that value alone.
 *
 * On a decision page the house draws the cards, and a press in one gives
 * none of these. Its two are:
 *
 * - `press`, one click or tap on an option, or its digit, as the overlay
 *   takes it for a pick (pick.ts): that option taken, let go or toggled,
 *   once, spent by the write it lets;
 * - `typed`, the text the card's own field holds as he typed it: its note
 *   (`note`), or his answer in his own words on Other's line (`words`), and
 *   no other text. It stands until it is kept or he types on, however long
 *   he rests before he leaves the field. The words let a pick go, so one
 *   made after them ends it. Typed over a text that is neither what he typed
 *   before nor what the page keeps, it is a script's in part, and lets
 *   nothing ({@link Typed}).
 *
 * A Send stands apart ({@link SEND}): a press on a Send control, or
 * ⌘/Ctrl+Enter.
 *
 * The person's words are the dashboard's to write, on its own link, so the
 * worker keeps no write of them from the page: only a pin's deletion with the
 * ink it stood on, as they rubbed that ink out ({@link unsaid}).
 */
import { type ChoiceEntry, noteText } from "@cawco/core/choices";
import { entryPin } from "@cawco/core/comments/model";
import type { MapDoc } from "@cawco/core/doc-maps";
import type { WriteOp } from "./doc-wire";
import { keyIsOf } from "./field-key";

/**
 * How long a press lets the page write, ms: Chromium's and Firefox's
 * transient user activation, 5 s, which the overlay asked before.
 */
export const CREDIT_MS = 5000;

/** The key a Send's press is credited under: no state key is it (core choices `CHOICE_ID` refuses a control character). */
export const SEND = "\u0000send";

/** A card's own fields: its note, and Other's line. */
export type TypedField = "note" | "words";

/** A checkbox the person ticked or let go. */
export interface Box {
  /** The other boxes of its name ticked now that the page itself came with ticked. */
  given: string[];
  /** Whether it, or another of its value, is ticked. */
  on: boolean;
  option: string;
  /** The values of the boxes of its name, itself among them, in the page's order. */
  values: string[];
}

/**
 * What the boxes of one name keep once the person's change of `box` is in,
 * over what they kept `before`: theirs as they left it, and every other as
 * kept. One a script ticked or let go beside it is not in it: with nothing
 * kept yet, only those the page came with ticked are.
 */
export const boxed = (
  before: readonly string[] | undefined,
  { given, on, option, values }: Box
): string[] => {
  const kept = before ?? given;
  return [...new Set(values)].filter((one) =>
    one === option ? on : kept.includes(one)
  );
};

/** What one press lets the page write of one key. */
type Credit =
  | { kind: "free" }
  | { kind: "options" }
  | { kind: "held"; options: string[] }
  | ({ kind: "box" } & Box)
  | { kind: "option" | "press"; multiple: boolean; option: string }
  | { kind: "typed"; field: TypedField; over: string; text: string }
  | { kind: "value"; value: unknown };

/** One press the witness saw, as it tells the worker: each key it stands in, and what it lets of each. */
export type Press = { credit: Credit; key: string }[];

const texts = (said: unknown): said is string[] =>
  Array.isArray(said) && said.every((one) => typeof one === "string");

/** One credit as the witness wrote it, read; null for anything else. */
const creditOf = (said: unknown): Credit | null => {
  if (typeof said !== "object" || said === null || !("kind" in said)) {
    return null;
  }
  switch (said.kind) {
    case "free":
      return { kind: "free" };
    case "options":
      return { kind: "options" };
    case "held":
      return "options" in said && texts(said.options)
        ? { kind: "held", options: said.options }
        : null;
    case "box":
      return "option" in said &&
        typeof said.option === "string" &&
        "on" in said &&
        typeof said.on === "boolean" &&
        "values" in said &&
        texts(said.values) &&
        "given" in said &&
        texts(said.given)
        ? {
            kind: "box",
            given: said.given,
            on: said.on,
            option: said.option,
            values: said.values,
          }
        : null;
    case "option":
    case "press":
      return "option" in said &&
        typeof said.option === "string" &&
        "multiple" in said &&
        typeof said.multiple === "boolean"
        ? { kind: said.kind, option: said.option, multiple: said.multiple }
        : null;
    case "typed":
      return "field" in said &&
        (said.field === "note" || said.field === "words") &&
        "over" in said &&
        typeof said.over === "string" &&
        "text" in said &&
        typeof said.text === "string"
        ? {
            kind: "typed",
            field: said.field,
            over: said.over,
            text: said.text,
          }
        : null;
    case "value":
      return "value" in said ? { kind: "value", value: said.value } : null;
    default:
      return null;
  }
};

/** A press as the witness wrote it (its JSON parsed), read: each entry with a key and a credit; any other entry dropped. */
export const pressOf = (said: unknown): Press =>
  Array.isArray(said)
    ? said.flatMap((one: unknown) => {
        if (
          typeof one !== "object" ||
          one === null ||
          !("key" in one) ||
          typeof one.key !== "string" ||
          !("credit" in one)
        ) {
          return [];
        }
        const read = creditOf(one.credit);
        return read ? [{ key: one.key, credit: read }] : [];
      })
    : [];

/** What the person typed in one card's fields, not kept yet, and every note the page kept of the card: what a field may hold before he types on. */
interface Typed {
  kept: Set<string>;
  note: string | null;
  words: string | null;
}

/** What lets the page write now. */
export interface Credits {
  /** The presses standing, by key, each stamped with when it was heard. */
  pressed: Map<string, { at: number; credit: Credit }[]>;
  /** The cards typed in, or that keep a note, by key. */
  typed: Map<string, Typed>;
}
export const noCredits = (): Credits => ({
  pressed: new Map(),
  typed: new Map(),
});

const typedAt = (credits: Credits, key: string): Typed => {
  const held = credits.typed.get(key) ?? {
    kept: new Set(),
    note: null,
    words: null,
  };
  credits.typed.set(key, held);
  return held;
};

/** `press`, heard at `at` (`performance.now()`), kept among `credits`; those past {@link CREDIT_MS} let go. */
export const credit = (credits: Credits, press: Press, at: number): void => {
  const { pressed } = credits;
  for (const [key, held] of pressed) {
    const fresh = held.filter((one) => at - one.at < CREDIT_MS);
    if (fresh.length === 0) {
      pressed.delete(key);
    } else {
      pressed.set(key, fresh);
    }
  }
  for (const { key, credit: one } of press) {
    if (one.kind === "typed") {
      const held = typedAt(credits, key);
      const over = one.over.trim();
      const his =
        over === "" || one.over === held[one.field] || held.kept.has(over);
      held[one.field] = his ? one.text : null;
    } else {
      pressed.set(key, [...(pressed.get(key) ?? []), { at, credit: one }]);
    }
  }
};

/** Card `key` stands as `entry` in the page's doc now, whoever wrote it: its note may be typed on, and a pick ends the words he left on Other's line. */
export const stands = (
  credits: Credits,
  key: string,
  entry: ChoiceEntry
): void => {
  if (!(entry.note || credits.typed.has(key))) {
    return;
  }
  const held = typedAt(credits, key);
  if (entry.note) {
    held.kept.add(entry.note.trim());
  }
  if (entry.options.length > 0) {
    held.words = null;
  }
};

/** `value` as JSON whose objects' keys stand sorted, so two values that hold the same data read the same however they were put together. */
export const canonical = (value: unknown): string =>
  JSON.stringify(value ?? null, (_key, held: unknown) =>
    held && typeof held === "object" && !Array.isArray(held)
      ? Object.fromEntries(
          Object.entries(held).sort(([a], [b]) => (a < b ? -1 : 1))
        )
      : held
  );

const sameJson = (a: unknown, b: unknown): boolean =>
  a === b || canonical(a) === canonical(b);

/** The options `after` picks are `before`'s with `option` taken, let go or toggled. */
const toggled = (
  before: readonly string[],
  after: readonly string[],
  option: string,
  multiple: boolean
): boolean => {
  if (!multiple) {
    return (
      (after.length === 1 && after[0] === option) ||
      (after.length === 0 && before.length === 1 && before[0] === option)
    );
  }
  const was = new Set(before);
  const now = new Set(after);
  return (
    [...now].every((one) => was.has(one) || one === option) &&
    [...was].every((one) => now.has(one) || one === option)
  );
};

/** The options a radio, a select or a checkbox of theirs keeps, over `before`. */
const heldBy = (
  one: Extract<Credit, { kind: "box" | "held" }>,
  before: ChoiceEntry | undefined
): string[] =>
  one.kind === "held" ? one.options : boxed(before?.options, one);

/** Whether what he typed makes `after`: Other's line his answer, or, emptied, none any more; a note beside what stands (`moved`: it doesn't). */
const typedMakes = (
  { field, text }: Extract<Credit, { kind: "typed" }>,
  before: ChoiceEntry | undefined,
  after: ChoiceEntry,
  moved: boolean
): boolean => {
  if (field === "note") {
    return !(moved || after.ownWords) && after.note === noteText(text);
  }
  const words = noteText(text.trim());
  return (
    after.options.length === 0 &&
    after.note === words &&
    (words === null ? before?.ownWords === true : after.ownWords === true)
  );
};

/** Whether one press's `credit` lets `before` become `after`. */
const lets = (
  one: Credit,
  before: ChoiceEntry | undefined,
  after: ChoiceEntry
): boolean => {
  const was = before?.options ?? [];
  const options = !sameJson(was, after.options);
  const value = !sameJson(before?.value ?? null, after.value);
  if (one.kind === "typed") {
    return typedMakes(one, before, after, options || value);
  }
  // A pick lets his own words go (core `changedEntry`): only words given are a note's change.
  const note =
    (before?.note ?? null) !== after.note ||
    (!before?.ownWords && after.ownWords === true);
  switch (one.kind) {
    case "options":
      return true;
    case "held":
    case "box":
      return !(note || value) && sameJson(after.options, heldBy(one, before));
    case "free":
      return (
        !options || (after.ownWords === true && after.options.length === 0)
      );
    case "option":
    case "press":
      return (
        !(note || value) &&
        toggled(was, after.options, one.option, one.multiple)
      );
    case "value":
      return !(options || note) && sameJson(after.value, one.value);
    default:
      return false;
  }
};

/** Whether what he typed in card `key`, not kept yet, lets `before` become `after`; kept with it, it lets nothing more. */
const typedLets = (
  credits: Credits,
  key: string,
  before: ChoiceEntry | undefined,
  after: ChoiceEntry
): boolean => {
  const held = credits.typed.get(key);
  for (const field of ["note", "words"] as const) {
    const text = held?.[field] ?? null;
    if (
      held &&
      text !== null &&
      lets({ kind: "typed", field, over: "", text }, before, after)
    ) {
      held.kept.add(text.trim());
      held[field] = null;
      return true;
    }
  }
  return false;
};

/**
 * Whether the presses standing now let the page write `after` over
 * `before` at `key`, at `at`: one of them does. A write that takes a key
 * out of `state` (`after` undefined) none lets: a page clears a pick by
 * writing it with no option. A press on a field is credited by its name
 * alone, so it lets its own key among several of that name (field-key.ts).
 * A card's `press` and what he typed there are spent by the write they let,
 * unless only `asked`.
 */
export const credited = (
  credits: Credits,
  key: string,
  before: ChoiceEntry | undefined,
  after: ChoiceEntry | undefined,
  at: number,
  asked = false
): boolean => {
  if (after === undefined) {
    return false;
  }
  for (const [name, held] of credits.pressed) {
    const one = keyIsOf(key, name)
      ? held.find(
          ({ at: heard, credit: given }) =>
            at - heard < CREDIT_MS && lets(given, before, after)
        )
      : undefined;
    if (one) {
      if (one.credit.kind === "press" && !asked) {
        held.splice(held.indexOf(one), 1);
      }
      return true;
    }
  }
  return !asked && typedLets(credits, key, before, after);
};

/** Whether a Send's press stands now, at `at`; spent as it is read, so one press sends once. */
export const sendPressed = (credits: Credits, at: number): boolean => {
  const held = (credits.pressed.get(SEND) ?? []).filter(
    (one) => at - one.at < CREDIT_MS
  );
  credits.pressed.delete(SEND);
  return held.length > 0;
};

/** The maps a write of which speaks of one pin, by its id (an entry's by its pin's). */
const PIN_KEYED = new Set([
  "pins",
  "places",
  "resolves",
  "looks",
  "deliveries",
  "entries",
  "gone",
]);

/** The maps of a pin the page itself reads: where it stands, and that it was looked at. */
const PAGE_READ = new Set(["places", "looks"]);

/** Whether one batch's writes of pin `pin` (`ops`) go into `doc`, the person rubbing ink out as they came or not (`rubbed`). */
const letsPin = (
  rubbed: boolean,
  pin: string,
  ops: readonly WriteOp[],
  doc: MapDoc
): boolean => {
  const deletes = (op: WriteOp) => "deleted" in op;
  if (!ops.some((op) => op.map === "gone")) {
    return ops.every((op) => PAGE_READ.has(op.map) && !deletes(op));
  }
  // Deleted with the ink it stood on.
  const place = doc.getMap<{ ink?: string }>("places").get(pin);
  return (
    rubbed &&
    !!place?.ink &&
    !doc.getMap("gone").has(pin) &&
    ops.every((op) => (op.map === "gone") !== deletes(op))
  );
};

/**
 * Of one batch of the page's writes (`ops`), those of the person's words,
 * `doc` as it stands before them: a pin written, answered, resolved or
 * deleted (but with ink they rub out, `rubbed`), what the hub stamped of
 * one, Send all's note, and a component's tuned timing, which the panel
 * alone writes. A pin's writes stand or fall together.
 */
export const unsaid = (
  rubbed: boolean,
  ops: readonly WriteOp[],
  doc: MapDoc
): WriteOp[] => {
  const pins = new Map<string, WriteOp[]>();
  const refused: WriteOp[] = [];
  for (const op of ops) {
    if (PIN_KEYED.has(op.map)) {
      const pin = op.map === "entries" ? entryPin(op.key) : op.key;
      pins.set(pin, [...(pins.get(pin) ?? []), op]);
    } else if (
      op.map === "tuned" ||
      (op.map === "meta" && op.key === "heldNote")
    ) {
      refused.push(op);
    }
  }
  for (const [pin, group] of pins) {
    if (!letsPin(rubbed, pin, group, doc)) {
      refused.push(...group);
    }
  }
  return refused;
};
