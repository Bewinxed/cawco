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
 * - `options`, a key pressed on an option (Space, a digit, an arrow), or a
 *   change to a radio, a checkbox or a select: which options are picked too;
 * - `option`, a click or tap on one option, or its digit pressed on its
 *   choice's Other: that option taken, let go or toggled, and nothing else;
 * - `value`, the text a field holds as he typed it, or the place the
 *   host's picker answered: that value alone.
 *
 * A Send stands apart ({@link SEND}): a press on a Send control, or
 * ⌘/Ctrl+Enter.
 *
 * What the person does to a comment in the overlay's own tools is an
 * {@link Act}: the words they typed and sent, a thread they resolved or
 * deleted, ink they rubbed out. The worker keeps a write of the person's words on a pin
 * only when one of them made it ({@link unsaid}).
 */
import type { ChoiceEntry } from "@cawco/core/choices";
import { entryPin } from "@cawco/core/comments/model";
import type { MapDoc } from "@cawco/core/doc-maps";
import type { WriteOp } from "./doc-wire";

/**
 * How long a press lets the page write, ms: Chromium's and Firefox's
 * transient user activation, 5 s, which the overlay asked before.
 */
const CREDIT_MS = 5000;

/** The key a Send's press is credited under: no state key is it (core choices `CHOICE_ID` refuses a control character). */
export const SEND = "\u0000send";

/** What one press lets the page write of one key. */
type Credit =
  | { kind: "free" }
  | { kind: "options" }
  | { kind: "option"; multiple: boolean; option: string }
  | { kind: "value"; value: unknown };

/** One press the witness saw, as it tells the worker: each key it stands in, and what it lets of each. */
export type Press = { credit: Credit; key: string }[];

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
    case "option":
      return "option" in said &&
        typeof said.option === "string" &&
        "multiple" in said &&
        typeof said.multiple === "boolean"
        ? { kind: "option", option: said.option, multiple: said.multiple }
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

/** The presses standing now, by key, each stamped with when it was heard. */
export type Credits = Map<string, { at: number; credit: Credit }[]>;

/** `press`, heard at `at` (`performance.now()`), kept among `credits`; those past {@link CREDIT_MS} let go. */
export const credit = (credits: Credits, press: Press, at: number): void => {
  for (const [key, held] of credits) {
    const fresh = held.filter((one) => at - one.at < CREDIT_MS);
    if (fresh.length === 0) {
      credits.delete(key);
    } else {
      credits.set(key, fresh);
    }
  }
  for (const { key, credit: one } of press) {
    credits.set(key, [...(credits.get(key) ?? []), { at, credit: one }]);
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

/** Whether one press's `credit` lets `before` become `after`. */
const lets = (
  one: Credit,
  before: ChoiceEntry | undefined,
  after: ChoiceEntry
): boolean => {
  const was = before?.options ?? [];
  const options = !sameJson(was, after.options);
  // A pick lets his own words go (core `changedEntry`): only words given are a note's change.
  const note =
    (before?.note ?? null) !== after.note ||
    (!before?.ownWords && after.ownWords === true);
  const value = !sameJson(before?.value ?? null, after.value);
  switch (one.kind) {
    case "options":
      return true;
    case "free":
      return (
        !options || (after.ownWords === true && after.options.length === 0)
      );
    case "option":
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

/**
 * Whether the presses standing now let the page write `after` over
 * `before` at `key`, at `at`: one of them does. A write that takes a key
 * out of `state` (`after` undefined) none lets: a page clears a pick by
 * writing it with no option.
 */
export const credited = (
  credits: Credits,
  key: string,
  before: ChoiceEntry | undefined,
  after: ChoiceEntry | undefined,
  at: number
): boolean =>
  after !== undefined &&
  (credits.get(key) ?? []).some(
    (one) => at - one.at < CREDIT_MS && lets(one.credit, before, after)
  );

/** Whether a Send's press stands now, at `at`; spent as it is read, so one press sends once. */
export const sendPressed = (credits: Credits, at: number): boolean => {
  const held = (credits.get(SEND) ?? []).filter(
    (one) => at - one.at < CREDIT_MS
  );
  credits.delete(SEND);
  return held.length > 0;
};

/** What the person did to a comment in the overlay's own tools, as the witness read it off their typing and their press. */
export type Act =
  /** They sent `text` as a new comment. */
  | { kind: "comment"; text: string }
  /** They sent `text` in pin `pin`'s thread. */
  | { kind: "reply"; pin: string; text: string }
  /** They resolved pin `pin`, or reopened it. */
  | { kind: "resolve"; pin: string; resolved: boolean }
  /** They deleted pin `pin`, its question answered. */
  | { kind: "delete"; pin: string }
  /** They rubbed ink out: with the pen's eraser, or by the ink's own menu. */
  | { kind: "erase" };

/** The acts standing now, each until it is written or another of its kind takes its place; rubbing out for {@link CREDIT_MS}. */
export type Acts = { act: Act; at: number }[];

/** An act as the witness wrote it (its JSON parsed), read; null for anything else. */
export const actOf = (said: unknown): Act | null => {
  if (typeof said !== "object" || said === null || !("kind" in said)) {
    return null;
  }
  const pin = "pin" in said && typeof said.pin === "string" ? said.pin : null;
  const text =
    "text" in said && typeof said.text === "string" ? said.text.trim() : null;
  switch (said.kind) {
    case "comment":
      return text === null ? null : { kind: "comment", text };
    case "reply":
      return pin === null || text === null
        ? null
        : { kind: "reply", pin, text };
    case "resolve":
      return pin !== null &&
        "resolved" in said &&
        typeof said.resolved === "boolean"
        ? { kind: "resolve", pin, resolved: said.resolved }
        : null;
    case "delete":
      return pin === null ? null : { kind: "delete", pin };
    case "erase":
      return { kind: "erase" };
    default:
      return null;
  }
};

/** `act`, heard at `at`, kept among `acts` in place of the last of its kind. */
export const heardAct = (acts: Acts, act: Act, at: number): void => {
  const had = acts.findIndex((one) => one.act.kind === act.kind);
  if (had >= 0) {
    acts.splice(had, 1);
  }
  acts.push({ act, at });
};

/** Whether `acts` holds one that is `act`, spent as it is read: one act writes once. Rubbing out crosses many strokes and stands for its time. */
export const spendAct = (acts: Acts, act: Act, at: number): boolean => {
  const held = acts.findIndex((one) => sameJson(one.act, act));
  if (held < 0) {
    return false;
  }
  if (act.kind === "erase") {
    return at - (acts[held]?.at ?? 0) < CREDIT_MS;
  }
  acts.splice(held, 1);
  return true;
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

/** What `op` writes, null for a deletion. */
const objectIn = (op: WriteOp): object | null =>
  "value" in op && typeof op.value === "object" ? op.value : null;

/** The words of `op`, an entry the person would have written now: theirs, unsent, held by nothing and carrying no file; null for any other. */
const wordsIn = (op: WriteOp): string | null => {
  const entry = objectIn(op);
  return entry &&
    "by" in entry &&
    entry.by === "person" &&
    "text" in entry &&
    typeof entry.text === "string" &&
    !("sentAt" in entry || "held" in entry || "attachments" in entry)
    ? entry.text
    : null;
};

/** Whether `acts` let one batch's writes of pin `pin` (`ops`) into `doc`, at `at`. */
const letsPin = (
  acts: Acts,
  pin: string,
  ops: readonly WriteOp[],
  doc: MapDoc,
  at: number
): boolean => {
  const of = (map: string) => ops.filter((op) => op.map === map);
  const deletes = (op: WriteOp) => "deleted" in op;
  if (of("gone").length > 0) {
    // Deleted by their Delete, or with the ink it stood on.
    const place = doc.getMap<{ ink?: string }>("places").get(pin);
    return (
      !doc.getMap("gone").has(pin) &&
      ops.every((op) => (op.map === "gone") !== deletes(op)) &&
      (spendAct(acts, { kind: "delete", pin }, at) ||
        (!!place?.ink && spendAct(acts, { kind: "erase" }, at)))
    );
  }
  if (
    of("deliveries").length > 0 ||
    ops.some((op) => op.map !== "resolves" && deletes(op))
  ) {
    return false;
  }
  const heads = of("pins");
  const entries = of("entries");
  const [resolve, ...moreResolves] = of("resolves");
  if (resolve) {
    const resolved = !deletes(resolve);
    const by = objectIn(resolve);
    return (
      moreResolves.length + heads.length + entries.length === 0 &&
      (!resolved || (!!by && "by" in by && by.by === "person")) &&
      spendAct(acts, { kind: "resolve", pin, resolved }, at)
    );
  }
  const [entry, ...moreEntries] = entries;
  if (!entry) {
    // Where it stands, or that it was looked at: the page's own reading.
    return heads.length === 0;
  }
  const text = wordsIn(entry);
  if (
    text === null ||
    moreEntries.length > 0 ||
    doc.getMap("entries").has(entry.key)
  ) {
    return false;
  }
  const stands = doc.getMap("pins").has(pin);
  if (heads.length === 0) {
    return stands && spendAct(acts, { kind: "reply", pin, text }, at);
  }
  const head = objectIn(heads[0] as WriteOp);
  return (
    heads.length === 1 &&
    !stands &&
    !!head &&
    "by" in head &&
    head.by === "person" &&
    "id" in head &&
    head.id === pin &&
    spendAct(acts, { kind: "comment", text }, at)
  );
};

/**
 * Of one batch of the page's writes (`ops`), those of the person's words
 * that none of `acts` made, `doc` as it stands before them: a pin written,
 * answered, resolved or deleted, what the hub stamped of one, Send all's
 * note, and a component's tuned timing, which the panel alone writes. A
 * pin's writes stand or fall together.
 */
export const unsaid = (
  acts: Acts,
  ops: readonly WriteOp[],
  doc: MapDoc,
  at: number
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
    if (!letsPin(acts, pin, group, doc, at)) {
      refused.push(...group);
    }
  }
  return refused;
};
