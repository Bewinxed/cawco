/**
 * Tune in the panel (core stage-tune.ts, the pitch's Solution): the tool on
 * or off, every element he chose and the changes waiting on each, what a
 * change moves on each element, and the one Keep that writes them all.
 *
 * The page chooses, reads, traces and draws; this holds what the person
 * chose and says it back. Each element is held by the line that draws it
 * (its `at`), so a change survives choosing another element and choosing
 * this one again (the page gives a new id each time it reads an element).
 * A change is held per field (padding across, padding down, margin, gap,
 * radius, size, colour), as the face shows it, and said to the page as one
 * change per part of that field at the element's scope and source.
 *
 * A keep goes the way Save goes (the hub's sheet route, `tune`), the page
 * is told what was written so it reads the written files once they land,
 * and its answer comes back as `cawco:tune-checked`: a change that didn't
 * show on every element it should move, or that the page hasn't yet, is
 * said on the face and told to the session (`tell`).
 */

import {
  blankGripState,
  emptiedUtilities,
  GRIP_FIELD,
  goneTogether,
  isColorProperty,
  isNothing,
  isRemoveStep,
  manualStep,
  manualValueOf,
  planOf,
  removedSides,
  removePlanOf,
  removeStep,
  sidesInOrder,
  spanKeyOf,
  TUNE_CHECKED,
  TUNE_CHECKING,
  TUNE_CLEAR,
  TUNE_FIELDS,
  TUNE_GRIP,
  TUNE_GRIPS,
  TUNE_KEPT,
  TUNE_MARK,
  TUNE_PICK,
  TUNE_PREVIEW,
  TUNE_PREVIEWED,
  TUNE_READING,
  TUNE_SELECT,
  TUNE_SELECTED,
  TUNE_WRITTEN,
  type TuneBeaten,
  type TuneChange,
  type TuneChecked,
  type TuneCovers,
  type TuneFallback,
  type TuneGripOffer,
  type TuneGripped,
  type TuneGripState,
  type TuneHeld,
  type TuneKeep,
  type TuneKeptMessage,
  type TuneMark,
  type TuneMoves,
  type TuneOffer,
  type TunePart,
  type TunePlan,
  type TunePreviewed,
  type TuneProperty,
  type TuneReached,
  type TuneRebuild,
  type TuneRemoveReached,
  type TuneScope,
  type TuneSelected,
  type TuneSelection,
  type TuneSide,
  type TuneStep,
  type TuneTaking,
  type TuneTold,
  type TuneUnread,
  type TuneWritten,
  type TuneWrittenMessage,
  type TuneWrote,
  tuneCheckedOf,
  tuneCheckingOf,
  tuneGrippedOf,
  tunePreviewedOf,
  tuneReadingOf,
  tuneSelectedOf,
  validManualValue,
} from "@cawco/core/stage-tune";
import { tuneFaceWords, tuneWords } from "@cawco/core/words/tune";
import { failureWords } from "#lib/platform/hub-read.js";

/** What the session reaches: the page (on its own origin), and the hub's keep and word to the session. */
export interface TuneSessionDeps {
  /** The hub's write of a keep on Save's path; throws its sentence when it refuses. */
  keep: (keep: TuneKeep) => Promise<TuneWritten>;
  post: (message: { type: string } & Record<string, unknown>) => void;
  /** The session told, as a save is; throws its sentence when the hub refuses. */
  tell: (told: TuneTold[]) => Promise<void>;
}

/** A field of a property, as {@link TUNE_FIELDS} names it: `padding:x`. */
export type FieldKey = `${TuneProperty}:${string}`;
export const fieldKey = (property: TuneProperty, field: string): FieldKey =>
  `${property}:${field}`;

/** One element he chose, and what waits on it. */
interface Held {
  /** Each field let go because the element shows its step already ({@link TunePreviewed.still}), by that step: its line says it is unchanged until the field is moved again. */
  alike: Partial<Record<FieldKey, string>>;
  /** Each field's step he moved it to, by token. */
  fields: Partial<Record<FieldKey, string>>;
  /** What a keep of the changes `of` names moves ({@link movedBy}), as the page said once they were drawn; null before its first answer. */
  moved: { moves: TuneMoves | null; of: string } | null;
  /** Each field handed to the agent, by the change it waits on: in progress until the page reads the edit. */
  pending: Partial<Record<FieldKey, string>>;
  /** Why a keep of the changes that wait wouldn't write one of them, by {@link stillKey}, as the host said once they were drawn: the agent's, whatever its offer. */
  refused: ReadonlyMap<string, string>;
  scope: TuneScope;
  selection: TuneSelection;
  /** The place each part writes where its offer lists several (`places`), by {@link partKey}. */
  sources: Record<string, number>;
  /** The steps and typed values the page found it shows already as it drew them, by {@link stillKey}: no change, so nothing is written or asked for them. */
  still: ReadonlySet<string>;
}

/** A step or a typed value of a field's part, as the page says it shows already ({@link TunePreviewed.still}). */
const stillKey = (
  key: FieldKey,
  change: Pick<TuneChange, "sides" | "step">
): string => [key, change.sides.join(","), change.step].join("\u0000");

/** A part at a scope, as its chosen source is held. */
const partKey = (part: TunePart, scope: TuneScope): string =>
  `${part.field}:${part.sides.join(",")}:${scope}`;

/** What the waiting changes move at a scope: nothing to say while none waits. */
export interface TuneReachSum {
  /** Files that use what they write which draw nothing on this page. */
  beyond: string[];
  /** Every file that uses what they write. */
  files: string[];
  /** How many elements of the chosen one's frame they move, or why that isn't known; `counting` until the page answers. Null at the scope they aren't drawn at, and where a keep writes none of them. */
  moves: TuneMoves | { kind: "counting" } | null;
}

/** The number of `moves`; null for one that has none. */
export const countOf = (moves: TuneReachSum["moves"] | undefined) =>
  moves?.kind === "counted" ? moves.count : null;

/** What changes write over, whatever the step each stands on: a number for one step stands while the page counts the next, a frame later. */
const movedBy = (changes: TuneChange[]): string =>
  changes
    .map(({ property, scope, sides, source, step }) =>
      [property, sides, scope, source, isRemoveStep(step) ? step : ""].join(":")
    )
    .join("|");

/** The widths a change on the face covers, and a wider class of the element's that wins inside them. */
export interface TuneWidths {
  beaten: TuneBeaten | null;
  covers: TuneCovers;
}

/** What the face says under its foot after a keep or an ask. */
export type TuneStatus =
  | { kind: "kept" | "asked" | "reached"; words: string }
  | { kind: "missed" | "unseen" | "failed"; words: string };

/** The statuses that say a keep's change isn't on the page. */
const LOST_STATUS: ReadonlySet<TuneStatus["kind"]> = new Set([
  "failed",
  "missed",
]);

/** The statuses of a keep that wrote files, each saying the agent was told. */
const KEPT_STATUS: ReadonlySet<TuneStatus["kind"]> = new Set([
  "kept",
  "missed",
  "unseen",
]);

/** A field as the face draws it. */
export interface TuneFieldView {
  /** Let go because the element shows its step already: {@link lines} says it is unchanged until it is moved again. */
  alike: boolean;
  /** Its sides show values of their own, so no one value stands for it: each is said apart, in {@link lines} too. */
  apart: boolean;
  /** He moved it: the step it stands on is his, or a Remove waits on it. */
  changed: boolean;
  /** The step it stands on: his, else as written on every side (ignoring hover preview); null off the steps, and where its sides stand on steps of their own. */
  committed: TuneStep | null;
  /** What it falls back to once removed, each side's apart where they differ; null where nothing on the element sets it. */
  fallback: TuneFallback | null;
  field: string;
  key: FieldKey;
  /** What is wrong, read before Keep ({@link TuneGripState}): of the change its controls make, or of the Remove waiting on it; before it, each side's value where they differ. */
  lines: string[];
  /** The CSS value it stands on where that is typed and no step (e.g. `13px`, `#e65d46`): the one pointed at, else {@link typed}; null on a step or untouched. */
  manual: string | null;
  /** Off the steps, and unmoved: the class or value as written, and whether a class of its own writes it (`px-2`) rather than nothing or the page's reset. */
  off: { code: string; value: string; written: boolean } | null;
  /** What its controls do at the element's scope: a change's offer (its places, where it lists several), and Remove's sides; nothing else decides. */
  offer: TuneGripOffer;
  /** A change handed to the agent, waiting on its edit. */
  pending: boolean;
  property: TuneProperty;
  /** The sides a Remove waiting on it takes away; none while none waits. */
  removed: TuneSide[];
  /** The step it stands on: hovered preview, else committed; null off the steps. */
  step: TuneStep | null;
  /** The steps it can move to at this scope and source, each with what it gives there as the page computes it ({@link TuneReached.gives}), each side's apart where they differ. */
  steps: TuneStep[];
  /** The CSS value he set that is no step, as {@link committed} is the step he set: hover preview ignored; null on a step or untouched. */
  typed: string | null;
  /** What it computes now on the element, as a person reads it ({@link valueSaid}), each side's apart where they differ. */
  value: string;
  /** Said back when its undo glyph puts it back: what it was. */
  was: string;
}

/** `items` added to `set`. */
const addAll = (set: Set<string>, items: readonly string[]): void => {
  for (const one of items) {
    set.add(one);
  }
};

/** A kept change the page found not holding, not put back: what the session is told, and what the person reads (the longhands it moved beside it, else how many elements don't show it). */
const missedOf = (
  one: TuneHeld,
  wrote: TuneWrote
): { told: TuneTold; words: string } => {
  const moved = one.moved ?? [];
  const missed = Math.max(1, one.missed);
  const what = `${wrote.property} ${wrote.from} → ${wrote.to}`;
  return {
    told: {
      kind: "missed",
      missed,
      ...(moved.length > 0 ? { moved } : {}),
      wrote,
    },
    words:
      moved.length > 0
        ? tuneFaceWords.movedBeside(what, moved)
        : tuneFaceWords.missed(what, missed),
  };
};

/** A change made for a keep: the element, the field, the change said to the page, and what writes it (the plan the hub writes, or the agent's brief). */
interface Keeping {
  at: string;
  /** The agent's brief, `{to}` standing for the step: Keep hands the change to the agent where its offer is `agent`, or the hub refuses its write. */
  brief: string;
  change: TuneChange;
  key: FieldKey;
  kind: TuneOffer<unknown>["kind"];
  plan: string;
  /** Where its write is shown only once a generator runs (core `TuneRebuild`); null for any other. */
  rebuild: TuneRebuild | null;
  step: string;
  /** The field's step the keep took: a newer one, pressed while it writes, waits on. */
  took: string | undefined;
  /** What is wrong, as the face shows it before Keep; none for a write. */
  why: string;
  /** The step a keep writes where it isn't the change's own: a Remove that adds the runner-up's class. */
  writes?: string;
}

/** The changes that wait on `element` past a keep of `kept`: each field's but the step the keep took. */
const waitingPast = (
  kept: readonly Keeping[],
  { fields }: Pick<Held, "fields">
): Held["fields"] =>
  Object.fromEntries(
    Object.entries(fields).filter(
      ([key, step]) => !kept.some((one) => one.key === key && one.took === step)
    )
  );

/** Whether change `now` sets a side of what `was` set. */
const writesOver = (now: TuneChange, was: TuneChange): boolean =>
  now.property === was.property &&
  now.sides.some((side) => was.sides.includes(side));

const PX_FRACTION = /(-?\d*\.\d+)px/gu;
const PX_END = /px$/u;

/** A computed value as a person reads it: each px to the hundredth (`16.39px` of an engine's `16.389999px`). */
const valueSaid = (value: string): string =>
  value.replace(
    PX_FRACTION,
    (_, px: string) => `${Math.round(Number(px) * 100) / 100}px`
  );

/** A step as a person reads it: `items (8px)`. */
export const stepSaid = (step: TuneStep): string =>
  tuneFaceWords.named(step.name, step.value && valueSaid(step.value));

/** A value some of a field's sides have. */
interface SideValue {
  sides: readonly TuneSide[];
  value: string;
}

/** What each side of a field's parts computes: a part's sides by value, one rule may give them several (`border-radius: 6px 6px 0 0`). */
const sidesOfParts = (parts: readonly TunePart[]): SideValue[] =>
  parts.flatMap((part) => part.each);

/** Whether a field's sides have values of their own. */
const isApart = (each: readonly SideValue[]): boolean =>
  new Set(each.map(({ value }) => value)).size > 1;

/** One value for all of a field's sides: theirs where they have the same, else each group's after its own, so what is shown is true of every side it stands for. */
function valueOfSides(property: TuneProperty, each: SideValue[]): string {
  const groups = new Map<string, TuneSide[]>();
  for (const { sides, value } of each) {
    groups.set(value, [...(groups.get(value) ?? []), ...sides]);
  }
  const [only = ""] = groups.keys();
  return groups.size < 2
    ? only
    : tuneFaceWords.apart(
        [...groups].map(([value, sides]) => ({
          sides: sidesInOrder(property, sides).map(
            (side) => tuneFaceWords.sideNames[side]
          ),
          value: valueSaid(value),
        }))
      );
}

/** The step every side of a field stands on as written; null where one stands off the steps, or on another. */
const standingOf = (parts: TunePart[]): string | null => {
  const [first] = parts;
  return first && parts.every((part) => part.step === first.step)
    ? first.step
    : null;
};

/** What a field's removed sides fall back to, as one ({@link valueOfSides}): where it comes from said where every side's is the same. */
function fallbackOf(
  property: TuneProperty,
  parts: TunePart[],
  removed: readonly TuneSide[]
): TuneFallback | null {
  const each = parts.flatMap((part) =>
    part.fallbacks.flatMap((one) => {
      const sides =
        removed.length > 0
          ? one.sides.filter((side) => removed.includes(side))
          : one.sides;
      return sides.length > 0 ? [{ ...one, sides }] : [];
    })
  );
  const [first] = each;
  if (!first) {
    return null;
  }
  const alike = each.every(
    (one) => one.from === first.from && one.kind === first.kind
  );
  return {
    from: alike ? first.from : null,
    kind: alike ? first.kind : "rule",
    value: valueOfSides(property, each),
  };
}

/** The sides a Remove waiting on a field (`mine`) takes away; none where none waits. */
const removedOf = (
  property: TuneProperty,
  parts: TunePart[],
  mine: string | undefined
): TuneSide[] =>
  mine !== undefined && isRemoveStep(mine)
    ? (removedSides(
        mine,
        sidesInOrder(
          property,
          parts.flatMap((part) => part.sides)
        )
      ) ?? [])
    : [];

/** The removals a Remove of `removed` of a field's `parts` writes at a scope, each part's with the sides it takes. */
const takingsOf = (
  scope: TuneScope,
  parts: readonly TunePart[],
  removed: readonly TuneSide[]
): TuneTaking[] =>
  parts.flatMap((part) => {
    const offer = part.offers.remove[scope];
    const goes = part.sides.filter((side) => removed.includes(side));
    const plan =
      offer?.kind === "write" && goes.length > 0
        ? removePlanOf(offer.sources[0]?.plan ?? "")
        : null;
    return plan ? [{ goes, plan }] : [];
  });

/** Off-step notice when untouched and written off the scale: what writes it, said where it is the same on every side. */
function offOf(
  property: TuneProperty,
  parts: TunePart[]
): TuneFieldView["off"] {
  const [first] = parts;
  if (!first || standingOf(parts) !== null) {
    return null;
  }
  const codeOf = (part: TunePart) => part.off ?? part.set;
  const alike = parts.every((part) => codeOf(part) === codeOf(first));
  return {
    code: alike ? codeOf(first) : "",
    value: valueSaid(valueOfSides(property, sidesOfParts(parts))),
    written: alike && first.off !== null && first.off === first.set,
  };
}

/** What a field falls back to once removed, as the face says it: the value, and where it comes from where that isn't nothing. */
export const fallbackSaid = (fallback: TuneFallback | null): string => {
  if (!fallback) {
    return "";
  }
  const value = valueSaid(fallback.value);
  return isNothing(fallback.value)
    ? value
    : tuneFaceWords.fallback(value, fallback.from, fallback.kind);
};

/** Compact px figure for a grip's floating readout pill. */
const shortOf = (view: TuneFieldView | null): string => {
  if (!view) {
    return "";
  }
  const raw =
    (view.removed.length > 0 ? view.fallback?.value : undefined) ??
    view.manual ??
    view.step?.value ??
    view.off?.value ??
    view.value;
  const num = Number(raw.replace(PX_END, ""));
  if (Number.isFinite(num)) {
    return String(Math.round(num * 100) / 100);
  }
  return (view.manual ?? view.step?.name ?? view.off?.code) || raw;
};

/** Full grip state sent to the on-canvas overlay for handles and click popovers: what he picked (its marks, and the value its field starts from), but for the words, which say what is drawn as the pointer is on a step. */
const gripStateOf = (view: TuneFieldView | null): TuneGripState => {
  if (!view) {
    return blankGripState();
  }
  const zero = Number.parseFloat(view.off?.value ?? "") === 0;
  const off =
    view.typed ??
    (!view.committed && view.off?.written && !zero ? view.off.code : null);
  let said = view.value;
  if (view.removed.length > 0) {
    said = fallbackSaid(view.fallback) || tuneFaceWords.removed;
  } else if (view.manual) {
    said = view.manual;
  } else if (view.step) {
    said = stepSaid(view.step);
  } else if (view.off) {
    said = tuneFaceWords.named(view.off.code, view.off.value);
  }
  return {
    short: shortOf(view),
    said,
    token: view.committed?.token ?? null,
    manual: view.typed,
    // Sides with values of their own have no one value to start from.
    value: view.apart
      ? ""
      : (view.typed ?? view.committed?.value ?? view.off?.value ?? view.value),
    changed: view.changed,
    lines: view.lines,
    was: view.was,
    off,
    steps: view.steps,
    offer: view.offer,
    pending: view.pending,
    removed: view.removed,
  };
};

const FILE_DIR = /^.*\//u;

/** What shows a write the page reads from a generated file (core `TuneRebuild`), as a person reads it; null for none. */
const rebuildSaid = (rebuild: TuneRebuild | null | undefined): string | null =>
  rebuild ? tuneWords.rebuild(rebuild.by, rebuild.built) : null;

/**
 * What a check says plainly of a change the page read, where nothing is put
 * back for it: the agent's edit, whether it reached the element; a source
 * write that waits on its generator (`rebuild`), kept once it shows, else
 * what shows it. Null for any other.
 */
function saidPlainly(
  check: Check,
  kept: Check["kept"][number],
  held: boolean,
  what: string
): TuneStatus | null {
  if (kept.kind === "agent") {
    return held
      ? { kind: "reached", words: tuneFaceWords.reached(what) }
      : { kind: "missed", words: tuneFaceWords.notReached(what) };
  }
  if (check.by !== "rebuild" || !kept.wrote) {
    return null;
  }
  return held
    ? { kind: "kept", words: tuneFaceWords.kept([kept.wrote.file]) }
    : {
        kind: "missed",
        words: rebuildSaid(kept.rebuild) ?? tuneFaceWords.notReached(what),
      };
}

/** What a check read of a keep's changes, those the hub refused left out: it wrote nothing of them, so the page has nothing to show, and the keep's line says they went to the agent. */
const readOf = (check: Check, held: TuneHeld[]): TuneHeld[] =>
  held.filter(
    (one) =>
      check.by !== "tune" ||
      one.held ||
      Boolean(keptFor(check, one.change)?.wrote)
  );

/** What a write put back is said of: its field, or, where the write of the field's other sides stands, the sides that went back. */
const undoneSaid = (
  check: Check,
  held: readonly TuneHeld[],
  change: TuneChange,
  key: FieldKey
): string =>
  held.some(
    (each) => each.held !== false && keptFor(check, each.change)?.key === key
  )
    ? sidesWords(change)
    : propertyWords(change.property);

/** Why a check read none of an agent's change's elements, where the element stands all the same: nothing is said of it ({@link TuneSession}'s `#unchecked`). */
const QUIET_UNREAD: ReadonlySet<TuneUnread> = new Set([
  "width",
  "state",
  "anew",
]);

/** What one of a field's parts does on Keep: its sides, its offer (`still` where the waiting step gives it what it shows now, so nothing is written or asked for it), and where a write goes. */
interface PartDoes {
  at: string;
  kind: TuneOffer<unknown>["kind"] | "still";
  /** Where a write the page shows only once a generator runs: what shows it (core words `rebuild`); null for any other. */
  rebuild: string | null;
  sides: readonly TuneSide[];
  why: string;
}

/**
 * What a field's controls do, as the lines read before Keep: nothing where
 * every side is written; what is wrong, once, where every side has the same;
 * else a line for each group of sides, saying where theirs is written or
 * that it goes to the agent, and why.
 */
function linesOf(property: TuneProperty, parts: PartDoes[]): string[] {
  const groups = new Map<string, PartDoes[]>();
  for (const part of parts) {
    const key = part.kind === "write" ? "" : `${part.kind}:${part.why}`;
    groups.set(key, [...(groups.get(key) ?? []), part]);
  }
  // A write the page shows only once its generator runs says so before Keep: the person sees it waits on that.
  const rebuilds = [
    ...new Set(
      parts.flatMap((part) =>
        part.kind === "write" && part.rebuild ? [part.rebuild] : []
      )
    ),
  ];
  if (groups.size === 1) {
    const [first] = parts;
    if (first?.kind === "still") {
      return [tuneFaceWords.unchanged];
    }
    return first && first.kind !== "write" ? [first.why] : rebuilds;
  }
  return [...groups.values()].map((group) => {
    const [first] = group;
    const sides = sidesInOrder(
      property,
      group.flatMap((part) => part.sides)
    ).map((side) => tuneFaceWords.sideNames[side]);
    const places = [
      ...new Set(group.map((part) => part.at.replace(FILE_DIR, ""))),
    ];
    let what = first?.why ?? "";
    if (first?.kind === "write") {
      what = [
        tuneFaceWords.writtenAt(places.join(", ")),
        ...new Set(group.flatMap((part) => part.rebuild ?? [])),
      ].join(" ");
    } else if (first?.kind === "still") {
      what = `${tuneFaceWords.unchanged.charAt(0).toLowerCase()}${tuneFaceWords.unchanged.slice(1)}`;
    } else if (first?.kind === "agent") {
      what = tuneFaceWords.toAgent(what);
    }
    return tuneFaceWords.sidesDo(sides, what);
  });
}

/** What a field was, said back when its undo glyph puts it back: its step, else what wrote it and its value. */
const wasOf = (step: TuneStep | null, off: TuneFieldView["off"]): string =>
  step
    ? stepSaid(step)
    : tuneFaceWords.setTo(off?.code ?? "", off?.value ?? "");

/** What the page read of a keep's changes ({@link TUNE_CHECKED}). */
type Answer = Pick<TuneChecked, "held" | "unseen">;

/** A keep's changes the page is told to read once their files land. */
interface Check {
  /** What the page answered before the hub did, which says what was written: read once it has. */
  answer?: Answer;
  at: string;
  /** Who writes the files: Tune's keep, or the agent handed the changes; `rebuild` Tune's keep of a source the page shows once the agent has run its generator. */
  by: "tune" | "agent" | "rebuild";
  kept: {
    change: TuneChange;
    key: FieldKey;
    kind: Keeping["kind"];
    /** Where the page shows its write only once a generator runs ({@link Keeping.rebuild}). */
    rebuild: TuneRebuild | null;
    /** What the keep writes or the agent was asked for ({@link Keeping.step}). */
    step: string;
    wrote: TuneWrote | null;
  }[];
  /** The press that made it: what the check finds is said of that press alone ({@link TuneSession.status}). */
  press: number;
  /** What the page was told of it, said again to one that loads in its place. */
  told: TuneKeptMessage;
  /** Whether the hub's answer, which says what of it is written, is still to come. */
  writing: boolean;
}

/** Of the checks `asks` a page was told of, by their ask, the changes that weren't written, by `not`. */
const unwrittenOf = (
  asks: ReadonlyMap<number, readonly Keeping[]>,
  not: (one: Keeping) => boolean
): TuneWrittenMessage["unwritten"] =>
  [...asks].flatMap(([ask, group]) => {
    const changes = group.filter(not).map(({ change }) => change);
    return changes.length > 0 ? [{ ask, changes }] : [];
  });

/** A keep's changes as a check holds them, before its files are written. */
const keptOf = (group: readonly Keeping[]): Check["kept"] =>
  group.map((one) => ({
    change: one.change,
    key: one.key,
    kind: one.kind,
    rebuild: one.rebuild,
    step: one.step,
    wrote: null,
  }));

/** A property as the panel names it. */
const propertyWords = (property: TuneProperty): string =>
  tuneFaceWords.properties[property] ?? property;

/** Sides as words: `top and bottom`. */
const AND = new Intl.ListFormat("en", { type: "conjunction" });

/** A change as the panel names it, by the sides it is of: `Padding top and bottom`. */
const sidesWords = ({ property, sides }: TuneChange): string =>
  [
    propertyWords(property),
    AND.format(
      sidesInOrder(property, sides)
        .filter((side) => side !== "all")
        .map((side) => tuneFaceWords.sideNames[side].toLowerCase())
    ),
  ]
    .filter(Boolean)
    .join(" ");

/** The changes that go to the agent as a keep's status says them, each in `words`: each field with its sides, and why; the parts of one that go for one reason said once. */
const handedSaid = (
  why: ReadonlyMap<Keeping, string>,
  words: (what: string, why: string) => string
): string[] => {
  const groups = new Map<string, { of: TuneChange[]; said: string }>();
  for (const [{ at, change, key }, said] of why) {
    const id = [at, key, said].join("\0");
    const { of } = groups.get(id) ?? { of: [] };
    groups.set(id, { of: [...of, change], said });
  }
  return [...groups.values()].flatMap(({ of, said }) => {
    const [first] = of;
    return first
      ? [
          words(
            sidesWords({ ...first, sides: of.flatMap(({ sides }) => sides) }),
            said
          ),
        ]
      : [];
  });
};

/** The kept change of `check` a page's answer is of: its property, step and sides. */
const keptFor = (
  check: Check,
  change: TuneChange
): Check["kept"][number] | undefined =>
  check.kept.find(
    (each) =>
      each.change.property === change.property &&
      each.change.step === change.step &&
      each.change.sides.join() === change.sides.join()
  );

/** The places a change that waits is written at, each as the write it makes there but for its step: the declaration or the literal, the sides it sets and the widths it is under, or what it takes away. None for one the agent makes. */
function writtenAt({ plan: text }: Pick<Keeping, "plan">): string[] {
  const change = planOf(text);
  const removal = change ? null : removePlanOf(text);
  const { property, sides } = change ?? removal ?? {};
  return (change ? [change] : (removal?.spans ?? [])).map(({ anchor, file }) =>
    [file, anchor.start, property, sides, change?.write].join("\0")
  );
}

/** The step nearest a figure in px; the first for a list of no figures. */
const nearestStep = (steps: TuneStep[], value: string): TuneStep | null => {
  const figure = Number.parseFloat(value);
  if (!Number.isFinite(figure)) {
    return steps[0] ?? null;
  }
  let best: TuneStep | null = null;
  let gap = Number.POSITIVE_INFINITY;
  for (const one of steps) {
    const at = Number.parseFloat(one.value);
    if (Number.isFinite(at) && Math.abs(at - figure) < gap) {
      gap = Math.abs(at - figure);
      best = one;
    }
  }
  return best ?? steps[0] ?? null;
};

/** How long the page may take to draw a change before its field says it is being checked. Ours: a drawing answers within a few frames, and a line that came and went with each would flicker. */
const CHECKED_SOON_MS = 300;
/** How long a keep waits for the page to read an element again before it hands a change over with the brief of its pick. Ours: a trace answers within a second on a large page. */
const READ_AGAIN_MS = 3000;
/** How long a keep waits for the page to have read what its check compares with, before it writes all the same (a page loading again, or gone). Ours: the 181 elements a colour moves at every use take WebKit under a second. */
const CHECKING_MS = 5000;

export class TuneSession {
  readonly #deps: TuneSessionDeps;
  #ask = 1;
  /** Each keep the page was told of, by its ask: the writes it answers for. */
  readonly #checks = new Map<number, Check>();
  /** The element each read again after a keep is of, by its ask: its answer keeps the element chosen. */
  readonly #rereads = new Map<number, string>();
  /** The elements the page read again on its own account while a keep was writing: read once more after it. */
  readonly #overlooked = new Set<string>();
  /** The elements a keep wrote on, their offers read before it: the page's next read of one takes it out ({@link #caughtUp}). */
  readonly #behind = new Set<string>();
  /** Each element's read again under way. */
  readonly #reads = new Map<string, Promise<TuneSelection | null>>();
  /** The element of each check whose writes are being put back, by its ask. */
  readonly #undoing = new Map<number, string>();
  /** Reads again a keep waits on, by their ask: each answered with the element's selection as the page reads it now, or null. */
  readonly #awaited = new Map<
    number,
    (selection: TuneSelection | null) => void
  >();

  /** The Tune tool is on: a click on the page chooses an element. */
  on = $state(false);
  /** Every element he chose, by the id the page first said it under: an edit moves the lines of several at once, so none is filed by its line. */
  held = $state<Record<string, Held>>({});
  /** The element on the face, by its key in {@link held}; null before a click. */
  current = $state<string | null>(null);
  /** Why the last click chose nothing (the page's words); null after one that did. */
  refusal = $state<string | null>(null);
  /** The element a click chose, by name, while the page reads and traces it; null once its selection or refusal comes. */
  reading = $state<string | null>(null);
  /** A step pointed at in a field's menu, by its field, with each other field's that pressing it sets too: drawn until the pointing ends. */
  pointing = $state<Partial<Record<FieldKey, string>> | null>(null);
  /** The elements whose newest drawing the page still hasn't answered {@link CHECKED_SOON_MS} on: what else a change moves is being read, and nothing of it is drawn yet. */
  checking = $state<ReadonlySet<string>>(new Set());
  /** A keep under way: from the press of Keep, through the page's answer to every drawing it waits on, to its writes. */
  keeping = $state(false);
  /** What a keep writes while it writes, once every answer it waited on came; null while none does. */
  #writing: readonly Keeping[] | null = null;
  /** The ask of each element's newest drawing the page has answered ({@link #previewed}). */
  readonly #answered = new Map<string, number>();
  /** Each wait for the page's answers ({@link #answersIn}), told whenever one may have come. */
  readonly #hearing = new Set<() => void>();
  /** The checks a keep waits for the page to make before it writes, by their ask ({@link TUNE_CHECKING}). */
  readonly #making = new Map<number, () => void>();
  /** What the last press came to; null while it has come to nothing yet. */
  status = $state<TuneStatus | null>(null);
  /** What a keep before the last press lost, as its check found since then: said beside {@link status} till the next keep, as nothing else on the face says so. */
  lost = $state<TuneStatus | null>(null);
  /** Each press that changes what waits or keeps it, counted ({@link #pressed}). */
  #press = 0;
  /** What he chose for the elements let go since the last edit, by line: the scope, and the place where several are listed. An edit moves lines, so none outlives one. */
  readonly #chose = new Map<string, Pick<Held, "scope" | "sources">>();
  /** The artifact whose page stands in the frame. */
  #artifact: string | null = null;
  /** The last files written on Tune's word, as the page was told of them: said again to one that loads after. */
  #wrote: TuneWrittenMessage | null = null;

  constructor(deps: TuneSessionDeps) {
    this.#deps = deps;
  }

  #post(type: string, body: Record<string, unknown>) {
    this.#deps.post({ type, ...body });
  }

  #next(): number {
    this.#ask += 1;
    return this.#ask;
  }

  /** A press begun: what the one before it came to is said no more, and a check of its that answers later says nothing ({@link #say}). */
  #pressed(): number {
    this.status = null;
    this.#press += 1;
    return this.#press;
  }

  /** What `check` found, said while its press is the last one: an agent's edit lands long after the ask, when the foot may speak of another press. A write of Tune's that didn't take is said whatever was pressed since ({@link lost}). */
  #say(check: Check, status: TuneStatus) {
    if (check.press === this.#press) {
      this.status = status;
    } else if (check.by !== "agent" && LOST_STATUS.has(status.kind)) {
      this.lost = {
        kind: status.kind,
        words: [...(this.lost ? [this.lost.words] : []), status.words].join(
          " "
        ),
      };
    }
  }

  /** The element on the face. */
  readonly element = $derived<Held | null>(
    this.current ? (this.held[this.current] ?? null) : null
  );

  /** Every change waiting, on every element. */
  readonly pending = $derived(
    Object.values(this.held).reduce(
      (sum, one) => sum + Object.keys(one.fields).length,
      0
    )
  );

  /** The changes a keep writes now: every waiting field its scope and source can write. */
  readonly writable = $derived(
    new Set(this.#keepings().map((one) => `${one.at}|${one.key}`)).size
  );

  /** The widths a change on the face covers, as the source it writes says: the first moved field's, else the element's first value's. */
  readonly widths = $derived.by((): TuneWidths | null => {
    const one = this.element;
    if (!one) {
      return null;
    }
    const parts = one.selection.properties.flatMap((read) => read.parts);
    const moved = parts.find((part) =>
      one.selection.properties.some(
        (read) =>
          read.parts.includes(part) &&
          one.fields[fieldKey(read.property, part.field)] !== undefined
      )
    );
    const shown = moved ?? parts[0];
    const shownRead = one.selection.properties.find(
      (each) => shown && each.parts.includes(shown)
    );
    const waiting =
      shown && shownRead
        ? one.fields[fieldKey(shownRead.property, shown.field)]
        : undefined;
    const [removal] = shown?.offers.remove[one.scope]?.sources ?? [];
    if (waiting !== undefined && isRemoveStep(waiting) && removal) {
      return { covers: removal.covers, beaten: null };
    }
    const found = shown ? this.#sourceOf(one, shown) : null;
    return found
      ? { covers: found.source.covers, beaten: found.source.beaten }
      : null;
  });

  /* The tool ------------------------------------------------------------ */

  /** The tool turned on or off: on, a click chooses and his changes are drawn; off, the drawing is as written. */
  setOn(on: boolean) {
    if (on === this.on) {
      return;
    }
    this.on = on;
    this.#post(TUNE_PICK, { on });
    if (on) {
      for (const at of Object.keys(this.held)) {
        this.#preview(at);
      }
    } else {
      this.pointing = null;
      this.#post(TUNE_CLEAR, { ask: this.#next(), id: null });
      // Nothing is drawn now, and no answer comes for what was.
      this.#told();
    }
    this.#mark();
  }

  /** Clears the active selection highlight without discarding pending edits so the element can be judged cleanly. */
  deselect() {
    if (
      this.current === null &&
      this.refusal === null &&
      this.reading === null
    ) {
      return;
    }
    this.current = null;
    this.refusal = null;
    this.reading = null;
    this.pointing = null;
    this.#mark();
  }

  /** A new page stands in the frame, of artifact `artifact`. Where it is the last one's loaded again, what waits is drawn again there: the page finds each element where it stood, or says that it doesn't, and it is let go with why ({@link #loses}); and each keep with no answer yet, the agent's too, is asked of it again, with what the last one wrote. All else the last page chose is gone with it. */
  loaded(artifact: string | null) {
    const again = artifact === this.#artifact;
    this.#artifact = artifact;
    const before = Object.entries(this.held);
    const waits = ({ fields }: Held) => Object.keys(fields).length > 0;
    this.held = Object.fromEntries(
      before.flatMap(([at, one]) =>
        again && waits(one)
          ? [[at, { ...one, moved: null, refused: new Map() }]]
          : []
      )
    );
    if (again) {
      // The page looks for each it was left with till it is told.
      for (const [, one] of before) {
        if (!waits(one)) {
          this.#letsGo(one.selection.id);
        }
      }
    }
    if (this.current !== null && !this.held[this.current]) {
      this.current = null;
    }
    this.refusal = null;
    this.reading = null;
    this.pointing = null;
    if (!again) {
      this.#checks.clear();
      this.#behind.clear();
      this.#wrote = null;
      this.lost = null;
    }
    this.#chose.clear();
    this.#rereads.clear();
    this.#overlooked.clear();
    this.#reads.clear();
    for (const done of this.#awaited.values()) {
      done(null);
    }
    this.#awaited.clear();
    this.#answered.clear();
    this.checking = new Set();
    this.#told();
    for (const { told } of this.#checks.values()) {
      this.#post(TUNE_KEPT, { ...told });
    }
    if (this.#wrote) {
      this.#post(TUNE_WRITTEN, { ...this.#wrote });
    }
    if (this.on) {
      this.#post(TUNE_PICK, { on: true });
      for (const at of Object.keys(this.held)) {
        this.#preview(at);
      }
      this.#mark();
    }
  }

  /* The page's words ---------------------------------------------------- */

  /** A message from the page; true when it was Tune's. */
  heard(message: { type: string } & Record<string, unknown>): boolean {
    switch (message.type) {
      case TUNE_READING: {
        const said = tuneReadingOf(message);
        if (said) {
          this.reading = said.name;
          this.refusal = null;
        }
        return true;
      }
      case TUNE_SELECTED: {
        const said = tuneSelectedOf(message);
        if (said) {
          this.#selected(said);
        }
        return true;
      }
      case TUNE_PREVIEWED: {
        const said = tunePreviewedOf(message);
        if (said) {
          this.#previewed(said);
          this.#told();
        }
        return true;
      }
      case TUNE_CHECKING: {
        const said = tuneCheckingOf(message);
        if (said) {
          this.#made(said.ask);
        }
        return true;
      }
      case TUNE_CHECKED: {
        const said = tuneCheckedOf(message);
        if (said) {
          this.#checked(said.ask, said);
        }
        return true;
      }
      case TUNE_GRIP: {
        const said = tuneGrippedOf(message);
        if (said) {
          this.#gripped(said);
        }
        return true;
      }
      default:
        return false;
    }
  }

  /** Whether a keep is writing, or its write waits on the check of element `at`: what it writes was offered of the element as it was read then. */
  #written(at: string): boolean {
    return (
      this.#writing !== null ||
      [...this.#checks.values()].some(
        (check) => check.at === at && check.by !== "agent"
      )
    );
  }

  /** The element the page says anew on its own account (`own`), where that is taken: not of one let go since, and one read anew while a keep writes on it is read once more after that. */
  #takes(own: string, { id }: TuneSelection): string | undefined {
    const at = this.#keyOf(own);
    if (at === undefined) {
      this.#letsGo(own);
      return undefined;
    }
    if (own !== id && this.#written(at)) {
      this.#overlooked.add(at);
      return undefined;
    }
    return at;
  }

  /** The element the page says as `id`. */
  #keyOf(id: string): string | undefined {
    return Object.keys(this.held).find(
      (each) => this.held[each]?.selection.id === id
    );
  }

  /** The page told that what it read as `id` is held no more. */
  #letsGo(id: string) {
    this.#post(TUNE_CLEAR, { ask: this.#next(), gone: true, id });
  }

  /** Each element's line put where the page says it stands now (`lines`, by the page's id for it), all at once: two that change places never stand on one. */
  #stands(lines: Record<string, string>) {
    const moved = Object.entries(this.held).flatMap(([key, one]) => {
      const at = lines[one.selection.id];
      return at === undefined || at === one.selection.at
        ? []
        : [[key, { ...one, selection: { ...one.selection, at } }] as const];
    });
    if (moved.length > 0) {
      this.#chose.clear();
      this.held = { ...this.held, ...Object.fromEntries(moved) };
    }
  }

  /** The elements the page says stand on line `at` now (`lines`, by its id for each). */
  #onLine(at: string, lines: Record<string, string>): string[] {
    return Object.entries(this.held).flatMap(([key, { selection }]) =>
      lines[selection.id] === at ? [key] : []
    );
  }

  /** The element held as `from` held as one with `to`, whose line it is written on too: what waits on either waits, `to`'s own over the other's. */
  #joins(from: string, to: string) {
    const { [from]: one, ...rest } = this.held;
    const onto = rest[to];
    if (!(one && onto)) {
      return;
    }
    const { scope, sources } = Object.keys(onto.fields).length > 0 ? onto : one;
    this.held = {
      ...rest,
      [to]: {
        ...onto,
        alike: { ...one.alike, ...onto.alike },
        fields: { ...one.fields, ...onto.fields },
        pending: { ...one.pending, ...onto.pending },
        scope,
        sources,
      },
    };
    if (this.current === from) {
      this.current = to;
    }
    this.#forgets(from);
    if (this.#behind.delete(from)) {
      this.#behind.add(to);
    }
    for (const [ask, check] of this.#checks) {
      if (check.at === from) {
        this.#checks.set(ask, { ...check, at: to });
      }
    }
    for (const asks of [this.#rereads, this.#undoing]) {
      for (const [ask, at] of asks) {
        if (at === from) {
          asks.set(ask, to);
        }
      }
    }
    this.#letsGo(one.selection.id);
  }

  /** What was asked of the page of element `at`'s drawing, waited on no more. */
  #forgets(at: string) {
    this.#drawn.delete(at);
    this.#answered.delete(at);
    this.#isChecking(at, false);
  }

  /** Whether element `at` is held for nothing: off the face, with no change that waits, and none a keep or the agent has in hand. */
  #isIdle(at: string, { fields, pending }: Held): boolean {
    return !(
      at === this.current ||
      Object.keys(fields).length > 0 ||
      Object.keys(pending).length > 0 ||
      this.#writing !== null ||
      this.#reads.has(at) ||
      [...this.#checks.values()].some((check) => check.at === at) ||
      [...this.#undoing.values(), ...this.#rereads.values()].includes(at)
    );
  }

  /** Every element held for nothing let go, here and on the page, but what he chose for its line. */
  #letsIdleGo() {
    const idle = Object.entries(this.held).filter(([at, one]) =>
      this.#isIdle(at, one)
    );
    if (idle.length === 0) {
      return;
    }
    const gone = new Set(idle.map(([at]) => at));
    this.held = Object.fromEntries(
      Object.entries(this.held).filter(([at]) => !gone.has(at))
    );
    for (const [at, { scope, selection, sources }] of idle) {
      this.#chose.set(selection.at, { scope, sources });
      this.#behind.delete(at);
      this.#overlooked.delete(at);
      this.#forgets(at);
      this.#letsGo(selection.id);
    }
  }

  /** Each element the page read again on its own account while a keep was writing ({@link #written}) read once more, but where the keep's own check does. */
  #lookAgain() {
    const overlooked = [...this.#overlooked];
    this.#overlooked.clear();
    for (const at of overlooked) {
      if (!this.#written(at)) {
        this.#readAgain(at);
      }
    }
  }

  #selected(said: TuneSelected) {
    const selection = "selection" in said ? said.selection : null;
    const own = "own" in said ? said.own : undefined;
    const reread = this.#rereads.get(said.ask);
    this.#rereads.delete(said.ask);
    const waiting = this.#awaited.get(said.ask);
    this.#awaited.delete(said.ask);
    waiting?.(selection);
    if (!own) {
      this.reading = null;
    }
    if (own && "refusal" in said) {
      this.#loses(own, said.refusal.words);
    } else if (selection) {
      this.#holds(selection, {
        lines: "lines" in said ? said.lines : {},
        own,
        reread,
      });
    } else if (reread === undefined) {
      // A read again that found nothing leaves the element as it was.
      if ("refusal" in said) {
        this.refusal = said.refusal.words;
      } else {
        this.deselect();
      }
    }
  }

  /** Element `own` let go with every step that waits on it: an edit took its line away, or wrote in it, so none of them is known to be its own. */
  #loses(own: string, why: string) {
    const { held } = this;
    const at = Object.keys(held).find(
      (each) => held[each]?.selection.id === own
    );
    if (at === undefined) {
      return;
    }
    const { [at]: _, ...rest } = held;
    this.held = rest;
    if (this.current === at) {
      this.deselect();
    }
    this.refusal = why;
    // A keep waits for no drawing of it.
    this.#told();
  }

  /** What the page read of an element: chosen by a press; or read again, on its own account (`own`, the id it had) or as asked of the one held as `reread`, and then held as that one was, on the face where it was. `lines`: where the others it holds stand now. */
  #holds(
    selection: TuneSelection,
    {
      lines,
      own,
      reread,
    }: {
      lines: Record<string, string>;
      own: string | undefined;
      reread: string | undefined;
    }
  ) {
    const from = own ? this.#takes(own, selection) : reread;
    if (own && from === undefined) {
      if (own !== selection.id) {
        this.#letsGo(selection.id);
      }
      return;
    }
    const chosen = from === undefined || this.current === from;
    this.#stands(lines);
    const at = from ?? this.#onLine(selection.at, lines)[0] ?? selection.id;
    this.#behind.delete(at);
    this.held = { ...this.held, [at]: this.#heldAs(at, selection) };
    if (!own && chosen) {
      this.current = at;
    }
    this.#preview(this.#asOne(at, lines));
    if (this.reading === null) {
      this.refusal = null;
      this.#mark();
    }
  }

  /** Element `at` as it is held once read as `selection`: what waited on it waits, at the scope and the places he chose; what the page read of it before let go. */
  #heldAs(at: string, selection: TuneSelection): Held {
    const was = this.held[at];
    if (was && was.selection.id !== selection.id) {
      this.#letsGo(was.selection.id);
    }
    if (was && was.selection.at !== selection.at) {
      this.#chose.clear();
    }
    const chose = was ?? this.#chose.get(selection.at);
    // A change waiting on the agent is in progress until the page reads its edit, whatever this read says.
    return {
      selection,
      scope: chose?.scope ?? "line",
      fields: was?.fields ?? {},
      sources: chose?.sources ?? {},
      moved: null,
      refused: new Map(),
      pending: was?.pending ?? {},
      still: new Set(),
      alike: {},
    };
  }

  /** Element `at` and every other held on its line held as one, the one on the face where one of them is ({@link #joins}); which that is. */
  #asOne(at: string, lines: Record<string, string>): string {
    const line = this.held[at]?.selection.at ?? "";
    return this.#onLine(line, lines)
      .filter((other) => other !== at)
      .reduce((one, other) => {
        const [to, from] = other === this.current ? [other, one] : [one, other];
        this.#joins(from, to);
        return to;
      }, at);
  }

  /** What the page drew of an element's newest preview: what it couldn't, and how many the changes move. Said again whenever it draws them again. */
  #previewed({ ask, id, moves, refused, still }: TunePreviewed) {
    const entry = Object.entries(this.held).find(
      ([, each]) => each.selection.id === id
    );
    const drawn = entry ? this.#drawn.get(entry[0]) : undefined;
    if (!entry || drawn?.ask !== ask) {
      return;
    }
    const [at, one] = entry;
    this.#answered.set(at, ask);
    this.#isChecking(at, false);
    const agents = new Map(
      refused.flatMap(({ change, words: why }) => {
        const key = drawn.keys[change];
        const made = drawn.changes[change];
        return key && made ? [[stillKey(key, made), why] as const] : [];
      })
    );
    // A step only pointed at in another field is drawn too: what waits moves what it did.
    const counts = drawn.of === this.#waiting(one);
    const moved = counts ? { moves, of: drawn.of } : one.moved;
    // A value the element shows already is no change: it waits no longer, and the next preview draws without it.
    const shown = still.flatMap((change) => {
      const key = drawn.keys[change];
      const made = drawn.changes[change];
      return key && made ? [stillKey(key, made)] : [];
    });
    // A field every side of which shows its change already has none waiting: it stands as written.
    const alike = new Set(shown.length > 0 ? [...one.still, ...shown] : []);
    const fields = Object.fromEntries(
      Object.entries(one.fields).filter(([name, step]) => {
        const key = name as FieldKey;
        return !(
          step !== undefined &&
          shown.length > 0 &&
          this.#partsOf(one, key).every((part) =>
            alike.has(stillKey(key, { sides: part.sides, step }))
          )
        );
      })
    );
    // Each field let go so says why, as a field of several parts says it of a part that shows its step already.
    const letGo = Object.fromEntries(
      Object.entries(one.fields).filter(([name]) => !(name in fields))
    );
    this.held = {
      ...this.held,
      [at]: {
        ...one,
        fields,
        moved,
        refused: agents,
        still: shown.length > 0 ? alike : one.still,
        alike: { ...one.alike, ...letGo },
      },
    };
    if (shown.length > 0) {
      this.#preview(at);
      this.#mark();
      return;
    }
    if (
      at === this.current &&
      (moved?.of !== one.moved?.of ||
        countOf(moved?.moves) !== countOf(one.moved?.moves))
    ) {
      this.#mark();
    }
  }

  #gripped(action: TuneGripped) {
    const at = Object.keys(this.held).find(
      (entryKey) => this.held[entryKey]?.selection.id === action.id
    );
    if (!at) {
      return;
    }
    const { property, field } = GRIP_FIELD[action.grip];
    const key = fieldKey(property, field);
    if (action.by !== undefined) {
      this.stepBy(key, action.by, at);
    }
    if (action.step !== undefined) {
      this.set(key, action.step);
    }
    if (action.point !== undefined) {
      this.point(key, action.point);
    }
    if (action.reset) {
      this.reset(key);
    }
    if (action.remove !== undefined) {
      this.remove(key, action.remove);
    }
    if (action.source !== undefined) {
      this.setSource(key, action.source);
    }
  }

  /** The face's element's parent chosen, or its child toward where the click that chose it landed. */
  step(to: "parent" | "child") {
    const one = this.element;
    if (one?.selection.ladder[to]) {
      this.#post(TUNE_SELECT, {
        ask: this.#next(),
        id: one.selection.id,
        step: to,
      });
    }
  }

  /* Fields --------------------------------------------------------------- */

  /** The parts of a field on an element. */
  #partsOf(one: Held, key: FieldKey): TunePart[] {
    const [property, field] = key.split(":") as [TuneProperty, string];
    return (
      one.selection.properties
        .find((read) => read.property === property)
        ?.parts.filter((part) => part.field === field) ?? []
    );
  }

  /** A part's offer at the element's scope, and its source a change writes: the place he chose where it lists several, else its one. */
  #sourceOf(
    one: Held,
    part: TunePart
  ): {
    index: number;
    offer: TuneOffer<TuneReached>;
    source: TuneReached;
  } | null {
    const offer = part.offers.change[one.scope];
    const index = Math.min(
      one.sources[partKey(part, one.scope)] ?? 0,
      offer.sources.length - 1
    );
    const source = offer.sources[index];
    return source ? { index, offer, source } : null;
  }

  /** A field's part whose change lists several places to pick among, at the element's scope; none where no part's does. */
  #placesPart(one: Held, parts: TunePart[]): TunePart | undefined {
    return parts.find(
      (part) => part.offers.change[one.scope].kind === "places"
    );
  }

  /** What a field's change does at the element's scope: its first part's offer, the places of the part that lists several, the steps each part's source writes, and what each part does on Keep with the step `mine` waiting. */
  #writesOf(
    one: Held,
    key: FieldKey,
    parts: TunePart[],
    mine: string | undefined
  ): {
    change: TuneGripOffer["change"];
    does: PartDoes[];
    still: Set<string>[];
    writable: Set<string>[];
  } {
    const writable: Set<string>[] = [];
    const still: Set<string>[] = [];
    const does: PartDoes[] = [];
    const listed = this.#placesPart(one, parts);
    let change: TuneGripOffer["change"] = {
      kind: "write",
      why: "",
      places: [],
      chosen: 0,
    };
    for (const [index, part] of parts.entries()) {
      const found = this.#sourceOf(one, part);
      if (!found) {
        continue;
      }
      const { offer, source } = found;
      const handed =
        mine === undefined ? null : this.#handed(one, key, part, found, mine);
      const { kind, why } =
        handed === null ? offer : { kind: "agent" as const, why: handed };
      if (index === 0) {
        change = { ...change, kind, why };
      }
      if (part === listed) {
        change = {
          ...change,
          chosen: found.index,
          places: offer.sources.map((each, place) => ({
            at: each.at,
            index: place,
            note: each.note,
            set: each.set,
          })),
        };
      }
      does.push({
        at: source.at,
        kind:
          mine !== undefined && this.#takesNothing(one, key, part, found, mine)
            ? "still"
            : kind,
        rebuild: rebuildSaid(source.rebuild),
        sides: part.sides,
        why,
      });
      writable.push(new Set(source.steps));
      still.push(new Set(source.still));
    }
    return { change, does, still, writable };
  }

  /** A field as the face draws it, on the element at `at` (the face's own by default). */
  field(key: FieldKey, at = this.current): TuneFieldView | null {
    const one = at ? this.held[at] : undefined;
    if (!one) {
      return null;
    }
    const [property, field] = key.split(":") as [TuneProperty, string];
    const parts = this.#partsOf(one, key);
    const [first] = parts;
    if (!first) {
      return null;
    }
    const all = this.#givenSteps(one, property, parts);
    const standing = standingOf(parts);
    const mine = one.fields[key];
    const writes = this.#writesOf(one, key, parts, mine ?? one.alike[key]);
    const removed = removedOf(property, parts, mine);
    const steps = this.#stepsOf(all, writes.writable, writes.still, standing);
    const pointed = at === this.current ? this.pointing?.[key] : undefined;
    const committedToken = mine ?? standing;
    const token = pointed ?? committedToken;
    const committed = all.find((each) => each.token === committedToken) ?? null;
    const step = all.find((each) => each.token === token) ?? null;
    const manual = token ? manualValueOf(token) : null;
    const typed = committedToken ? manualValueOf(committedToken) : null;
    const written = all.find((each) => each.token === standing) ?? null;
    const off = offOf(property, parts);
    const shown = this.#sidesNow(one, property, parts, mine);
    const apart = removed.length === 0 && isApart(shown);
    return {
      alike: mine === undefined && one.alike[key] !== undefined,
      apart,
      key,
      property,
      field,
      steps,
      committed,
      step,
      manual,
      changed: mine !== undefined,
      fallback: fallbackOf(property, parts, removed),
      lines: [
        ...this.#checkingLine(at, mine ?? pointed),
        ...(apart ? [valueOfSides(property, shown)] : []),
        ...linesOf(
          property,
          removed.length > 0
            ? this.#removesOf(one, key, parts, removed)
            : writes.does
        ),
      ],
      offer: { change: writes.change, remove: this.#removeOffer(one, parts) },
      pending: one.pending[key] !== undefined,
      removed,
      typed,
      off: mine === undefined ? off : null,
      value: valueSaid(valueOfSides(property, sidesOfParts(parts))),
      was: wasOf(written, off),
    };
  }

  /** What a step gives each part of a field at the element's scope and source: what the page computes once the part's source writes it, or the step itself where the agent does. */
  #sidesGiven(one: Held, parts: TunePart[], step: TuneStep): SideValue[] {
    return parts.map((part) => {
      const found = this.#sourceOf(one, part);
      const gives =
        found && found.offer.kind !== "agent" ? found.source.gives : {};
      return { sides: part.sides, value: gives[step.token] ?? step.value };
    });
  }

  /** A property's steps, each with what it gives a field's sides ({@link #sidesGiven}) as one value. */
  #givenSteps(
    one: Held,
    property: TuneProperty,
    parts: TunePart[]
  ): TuneStep[] {
    return this.#stepsNamed(one, property).map((step) => ({
      ...step,
      value: valueOfSides(property, this.#sidesGiven(one, parts, step)),
    }));
  }

  #stepsNamed(one: Held, property: TuneProperty): TuneStep[] {
    return (
      one.selection.properties.find((read) => read.property === property)
        ?.steps ?? []
    );
  }

  /** What each part of a field shows with the change `mine` waiting on it: as written with none, else what its step gives; a value typed by hand is every side's. */
  #sidesNow(
    one: Held,
    property: TuneProperty,
    parts: TunePart[],
    mine: string | undefined
  ): SideValue[] {
    if (mine === undefined) {
      return sidesOfParts(parts);
    }
    const step = this.#stepsNamed(one, property).find(
      (each) => each.token === mine
    );
    return step ? this.#sidesGiven(one, parts, step) : [];
  }

  /** The steps a field can move to: those every part's source writes, and that move one of its parts (a step every part would show as it does now is no change), the step it stands on kept for where it stands. */
  #stepsOf(
    all: TuneStep[],
    writable: Set<string>[],
    still: Set<string>[],
    standing: string | null
  ): TuneStep[] {
    return all.filter(
      (each) =>
        writable.every((set) => set.has(each.token)) &&
        (each.token === standing ||
          !(still.length > 0 && still.every((set) => set.has(each.token))))
    );
  }

  /** What a Remove waiting on `removed` of a field's sides does at the element's scope, part by part. */
  #removesOf(
    one: Held,
    key: FieldKey,
    parts: TunePart[],
    removed: TuneSide[]
  ): PartDoes[] {
    return this.#removing(one, key, parts, removed).map(
      ({ goes, kind, removal, why }) => ({
        at: removal?.at ?? "",
        kind,
        rebuild: null,
        sides: goes,
        why,
      })
    );
  }

  /**
   * Each part of a field a Remove of `removed` takes sides off, with the
   * sides that go and what Keep does: its offer's; or, where the places it
   * and every other Remove waiting delete together leave an `@utility` with
   * nothing in it, the agent's, saying so, as no one part's offer can.
   */
  #removing(
    one: Held,
    key: FieldKey,
    parts: TunePart[],
    removed: readonly TuneSide[]
  ): {
    goes: TuneSide[];
    kind: Keeping["kind"];
    offer: TuneOffer<TuneRemoveReached>;
    part: TunePart;
    removal: TuneRemoveReached | undefined;
    why: string;
  }[] {
    const taking = parts.flatMap((part) => {
      const offer = part.offers.remove[one.scope];
      const goes = part.sides.filter((side) => removed.includes(side));
      return offer && goes.length > 0
        ? [{ goes, offer, part, removal: offer.sources[0] }]
        : [];
    });
    const mine = takingsOf(one.scope, parts, removed);
    const { takings, writes } = this.#besides(one, key);
    const emptied = emptiedUtilities(
      goneTogether([...mine, ...takings])
    ).filter(
      ({ spans: [first] }) =>
        !writes.some(
          (plan) =>
            first !== undefined &&
            plan.file === first.file &&
            first.anchor.start <= plan.start &&
            plan.end <= first.anchor.end
        )
    );
    return taking.map((each) => {
      const own = new Set(
        takingsOf(one.scope, [each.part], each.goes).flatMap(({ plan }) =>
          plan.spans.map(spanKeyOf)
        )
      );
      const left = emptied.find(({ spans }) =>
        spans.some((span) => own.has(spanKeyOf(span)))
      );
      const { sides } = each.part;
      const step =
        each.goes.length === sides.length
          ? removeStep()
          : removeStep(each.goes);
      const why = left
        ? tuneWords.removeEmpties(left.name)
        : one.refused.get(stillKey(key, { sides, step }));
      return why === undefined
        ? { ...each, kind: each.offer.kind, why: each.offer.why }
        : { ...each, kind: "agent" as const, why };
    });
  }

  /** What Keep writes beside a Remove of field `key` of `one`: every other Remove waiting on the elements he chose, and the plan of every step. */
  #besides(
    one: Held,
    key: FieldKey
  ): { takings: TuneTaking[]; writes: TunePlan[] } {
    const waiting = Object.values(this.held).flatMap((each) =>
      Object.entries(each.fields).flatMap(([name, step]) => {
        const field = name as FieldKey;
        const own = each.selection.id === one.selection.id && field === key;
        return step === undefined || own
          ? []
          : [{ each, field, parts: this.#partsOf(each, field), step }];
      })
    );
    return {
      takings: waiting.flatMap(({ each, field, parts, step }) => {
        const [property] = field.split(":") as [TuneProperty];
        return takingsOf(each.scope, parts, removedOf(property, parts, step));
      }),
      writes: waiting.flatMap(({ each, parts, step }) =>
        isRemoveStep(step)
          ? []
          : parts.flatMap((part) => {
              const found = this.#sourceOf(each, part);
              const written = found && found.offer.kind !== "agent";
              const plan = written ? planOf(found.source.plan) : null;
              return plan ? [plan] : [];
            })
      ),
    };
  }

  /** Remove as a field's parts offer it at the element's scope: the sides it can take away and those that go each alone; null where nothing on the element sets the field. */
  #removeOffer(one: Held, parts: TunePart[]): TuneGripOffer["remove"] {
    const sides: TuneSide[] = [];
    const alone: TuneSide[] = [];
    for (const part of parts) {
      const [removal] = part.offers.remove[one.scope]?.sources ?? [];
      if (removal) {
        sides.push(...part.sides);
        alone.push(...removal.alone);
      }
    }
    return sides.length > 0 ? { sides, alone } : null;
  }

  /** A field's sides taken off the element (every side it can, with none named), beside any it takes off already: only sides its Remove offer takes away. */
  remove(key: FieldKey, sides: TuneSide[] = [], at = this.current) {
    const view = this.field(key, at ?? undefined);
    const offer = view?.offer.remove ?? null;
    if (!(at && view && offer)) {
      return;
    }
    const taking =
      sides.length > 0
        ? sides.filter((side) => offer.sides.includes(side))
        : offer.sides;
    const all = [...new Set([...view.removed, ...taking])];
    if (all.length >= offer.sides.length) {
      this.set(key, removeStep(), at);
      return;
    }
    if (all.every((side) => offer.alone.includes(side))) {
      this.set(key, removeStep(sidesInOrder(view.property, all)), at);
    }
  }

  /** A field moved to step `token` (or manual `raw:<value>`) on the face's element; its written step again takes the change away. A token none of the property's steps has is refused: nothing would be written for it. */
  set(key: FieldKey, token: string, at = this.current) {
    const one = at ? this.held[at] : undefined;
    if (!(at && one)) {
      return;
    }
    let nextToken = token;
    const rawManual = manualValueOf(token);
    if (rawManual !== null) {
      const [property] = key.split(":") as [TuneProperty];
      const valid = validManualValue(property, rawManual);
      if (valid === null) {
        return;
      }
      const view = this.field(key, at);
      const matched = view?.steps.find((each) => {
        if (isColorProperty(property) || property === "box-shadow") {
          return each.value.toLowerCase() === valid.toLowerCase();
        }
        const a = Number.parseFloat(each.value);
        const b = Number.parseFloat(valid);
        return (
          valid.endsWith("px") &&
          Number.isFinite(a) &&
          Number.isFinite(b) &&
          Math.abs(a - b) < 0.05
        );
      });
      nextToken = matched ? matched.token : manualStep(valid);
    }
    const [property] = key.split(":") as [TuneProperty];
    if (
      !isRemoveStep(nextToken) &&
      manualValueOf(nextToken) === null &&
      !this.#stepsNamed(one, property).some((each) => each.token === nextToken)
    ) {
      return;
    }
    const parts = this.#partsOf(one, key);
    const written = standingOf(parts);
    const sameAsWritten =
      nextToken === written ||
      (written === null &&
        rawManual !== null &&
        parts.length > 0 &&
        valueSaid(manualValueOf(nextToken) ?? "") ===
          valueSaid(valueOfSides(property, sidesOfParts(parts))));
    const { [key]: was, ...rest } = one.fields;
    if (
      !sameAsWritten &&
      this.#changesOf({ ...one, fields: { [key]: nextToken } }, null).length ===
        0
    ) {
      return;
    }
    // While a keep writes the field's change, its written step is a change of what the keep leaves.
    const takenAway =
      sameAsWritten && !(this.#writing !== null && was !== undefined);
    const fields = takenAway ? rest : { ...rest, [key]: nextToken };
    const { [key]: _said, ...alike } = one.alike;
    this.held = { ...this.held, [at]: { ...one, fields, alike } };
    if (!takenAway) {
      this.#writeOver(at, key);
    }
    this.#pressed();
    this.#preview(at, key);
    this.#mark();
  }

  /**
   * The changes waiting on other elements that the one just made of field
   * `key` of the element at `at` is written over, let go: two elements of
   * one rule have one padding between them at a width, which holds one step,
   * the last pressed, as a field of one element does. Kept both, one would
   * write what the other hides.
   */
  #writeOver(at: string, key: FieldKey) {
    const placesOf = (element: Held, of: FieldKey) =>
      this.#changesOf(element, null)
        .filter((each) => each.key === of)
        .flatMap(writtenAt);
    const one = this.held[at];
    const places = new Set(one ? placesOf(one, key) : []);
    for (const [other, each] of Object.entries(this.held)) {
      const hidden = (Object.keys(each.fields) as FieldKey[]).filter((of) => {
        const theirs = placesOf(each, of);
        return theirs.length > 0 && theirs.every((place) => places.has(place));
      });
      if (other !== at && hidden.length > 0) {
        const fields = { ...each.fields };
        for (const of of hidden) {
          delete fields[of];
        }
        this.held = { ...this.held, [other]: { ...each, fields } };
        this.#preview(other);
      }
    }
  }

  /** A field moved `by` steps from where it stands; from off the steps, the first move lands on the nearest. */
  stepBy(key: FieldKey, by: number, at = this.current) {
    const view = this.field(key, at ?? undefined);
    if (!(view && at) || view.steps.length === 0 || by === 0) {
      return;
    }
    const from = view.step
      ? view.steps.findIndex((one) => one.token === view.step?.token)
      : -1;
    let next: TuneStep | null;
    if (from === -1) {
      next = nearestStep(view.steps, view.value);
    } else {
      const to = Math.min(view.steps.length - 1, Math.max(0, from + by));
      next = view.steps[to] ?? null;
    }
    if (next && next.token !== view.step?.token) {
      this.set(key, next.token, at);
    }
  }

  /** A step pointed at in a field's menu, drawn until the pointing ends (null), with what pressing it sets of other fields (`brings`): what is drawn is what the press writes. */
  point(
    key: FieldKey,
    token: string | null,
    brings: Partial<Record<FieldKey, string>> = {}
  ) {
    const next = token === null ? null : { ...brings, [key]: token };
    if (JSON.stringify(next) === JSON.stringify(this.pointing)) {
      return;
    }
    this.pointing = next;
    if (this.current) {
      this.#preview(this.current);
    }
  }

  /** A field put back as written. */
  reset(key: FieldKey) {
    const at = this.current;
    const one = at ? this.held[at] : undefined;
    if (!(at && one)) {
      return;
    }
    const { [key]: _was, ...fields } = one.fields;
    const { [key]: _said, ...alike } = one.alike;
    this.held = { ...this.held, [at]: { ...one, fields, alike } };
    this.#preview(at);
    this.#mark();
  }

  /** Every change on every element put back. */
  resetAll() {
    this.held = Object.fromEntries(
      Object.entries(this.held).map(([at, one]) => [
        at,
        { ...one, fields: {}, refused: new Map(), alike: {} },
      ])
    );
    this.pointing = null;
    this.#pressed();
    this.#post(TUNE_CLEAR, { ask: this.#next(), id: null });
    this.#mark();
  }

  /** What a change moves on the face's element: this line or every use. */
  setScope(scope: TuneScope) {
    const at = this.current;
    const one = at ? this.held[at] : undefined;
    if (!(at && one) || one.scope === scope) {
      return;
    }
    this.held = {
      ...this.held,
      [at]: { ...one, scope, refused: new Map(), alike: {} },
    };
    this.#preview(at);
    this.#mark();
  }

  /** Which of a field's places a change writes, where its offer lists several. */
  setSource(key: FieldKey, index: number) {
    const at = this.current;
    const one = at ? this.held[at] : undefined;
    const part = one
      ? this.#placesPart(one, this.#partsOf(one, key))
      : undefined;
    if (!(at && one && part)) {
      return;
    }
    this.held = {
      ...this.held,
      [at]: {
        ...one,
        sources: { ...one.sources, [partKey(part, one.scope)]: index },
      },
    };
    this.#preview(at);
    this.#mark();
  }

  /**
   * What the waiting changes move at a scope on the face's element: the
   * files that use what they write there, and, at the scope they are drawn
   * at, what they move. Null where the scope can write none of them, or no
   * value at all while none waits.
   */
  reachOf(scope: TuneScope): TuneReachSum | null {
    const one = this.element;
    if (!one) {
      return null;
    }
    const keys = this.#fieldKeys(one);
    const moved = keys.filter((key) => one.fields[key] !== undefined);
    const sources = (moved.length > 0 ? moved : keys).flatMap((key) =>
      this.#partsOf(one, key).flatMap(
        (part): Pick<TuneReachSum, "beyond" | "files">[] => {
          const step = one.fields[key];
          if (step !== undefined && isRemoveStep(step)) {
            return part.offers.remove[scope]?.sources.slice(0, 1) ?? [];
          }
          const offer = part.offers.change[scope];
          const index = Math.min(
            one.sources[partKey(part, scope)] ?? 0,
            offer.sources.length - 1
          );
          const source = offer.sources[index];
          return source ? [source] : [];
        }
      )
    );
    if (sources.length === 0) {
      return null;
    }
    if (moved.length === 0) {
      return { beyond: [], files: [], moves: null };
    }
    return {
      beyond: [...new Set(sources.flatMap((each) => each.beyond))],
      files: [...new Set(sources.flatMap((each) => each.files))],
      moves: scope === one.scope ? this.#movesOf(one) : null,
    };
  }

  /** What an element's waiting changes write over, as {@link movedBy} names it. */
  #waiting(one: Held): string {
    return movedBy(this.#changesOf(one, null).map((each) => each.change));
  }

  /** What an element's waiting changes move ({@link TuneReachSum.moves}): the page's word on the changes as they stand, or that it is still to come; null where a keep writes none of them. */
  #movesOf(one: Held): TuneReachSum["moves"] {
    if (this.#changesOf(one, null).every(({ kind }) => kind === "agent")) {
      return null;
    }
    return (
      (one.moved?.of === this.#waiting(one) ? one.moved.moves : null) ?? {
        kind: "counting",
      }
    );
  }

  #fieldKeys(one: Held): FieldKey[] {
    return one.selection.properties.flatMap((read) =>
      TUNE_FIELDS[read.property].map((each) =>
        fieldKey(read.property, each.field)
      )
    );
  }

  /* Drawing ------------------------------------------------------------- */

  /** Each element's newest preview: the page answers by its ask, naming a change by its place in `changes` (and its field's in `keys`); `of` is what the changes write over. */
  readonly #drawn = new Map<
    string,
    { ask: number; changes: TuneChange[]; keys: FieldKey[]; of: string }
  >();

  /** Whether part `part` of field `key`, its source `found`, takes nothing of `step`: a step or a value it would show as it does now changes nothing of it, so nothing is written or asked for it. */
  #takesNothing(
    one: Held,
    key: FieldKey,
    part: TunePart,
    found: { source: TuneReached },
    step: string
  ): boolean {
    if (isRemoveStep(step)) {
      return false;
    }
    return (
      one.still.has(stillKey(key, { sides: part.sides, step })) ||
      found.source.still.includes(step)
    );
  }

  /** Why a keep of `step` at part `part` isn't written there, with what the page or the host said of it ({@link Held.refused}), or where its source writes no such step (one waiting from another scope, or from before the element was read again): the agent's. Null where its offer says. */
  #handed(
    one: Held,
    key: FieldKey,
    part: TunePart,
    found: { source: TuneReached },
    step: string
  ): string | null {
    const said = one.refused.get(stillKey(key, { sides: part.sides, step }));
    if (said !== undefined) {
      return said;
    }
    const [property] = key.split(":") as [TuneProperty];
    return isRemoveStep(step) ||
      manualValueOf(step) !== null ||
      found.source.steps.includes(step)
      ? null
      : tuneWords.offStep(step, property);
  }

  /** An element's waiting changes, each part's, at its scope and source, with what writes it. */
  #changesOf(
    one: Held,
    pointed: Partial<Record<FieldKey, string>> | null
  ): Omit<Keeping, "at" | "step" | "took">[] {
    const fields = { ...one.fields, ...pointed };
    return Object.entries(fields).flatMap(([name, step]) => {
      const key = name as FieldKey;
      if (step === undefined) {
        return [];
      }
      const parts = this.#partsOf(one, key);
      if (isRemoveStep(step)) {
        return this.#removalsOf(one, key, parts, step).map((each) => {
          const why = one.refused.get(stillKey(key, each.change));
          return why === undefined
            ? each
            : { ...each, kind: "agent" as const, why };
        });
      }
      return parts.flatMap((part) => {
        const found = this.#sourceOf(one, part);
        if (!found || this.#takesNothing(one, key, part, found, step)) {
          return [];
        }
        const [property] = key.split(":") as [TuneProperty];
        const handed = this.#handed(one, key, part, found, step);
        const kind = handed === null ? found.offer.kind : "agent";
        return [
          {
            key,
            kind,
            plan: found.source.plan,
            rebuild: kind === "agent" ? null : found.source.rebuild,
            brief: found.offer.brief,
            why: handed ?? found.offer.why,
            change: {
              property,
              sides: part.sides,
              scope: one.scope,
              source: found.index,
              step,
            },
          },
        ];
      });
    });
  }

  /** A field's Remove as each of its parts' changes: the field's sides it takes that the part has, at the part's Remove offer for the scope. */
  #removalsOf(
    one: Held,
    key: FieldKey,
    parts: TunePart[],
    step: string
  ): Omit<Keeping, "at" | "step" | "took">[] {
    const [property] = key.split(":") as [TuneProperty];
    const sides = removedSides(
      step,
      sidesInOrder(
        property,
        parts.flatMap((part) => part.sides)
      )
    );
    return this.#removing(one, key, parts, sides ?? []).flatMap((each) => {
      const { goes, kind, offer, part, removal, why } = each;
      if (!removal) {
        return [];
      }
      return [
        {
          key,
          kind,
          plan: removal.plan,
          rebuild: null,
          brief: offer.brief,
          why,
          // This line's Remove of a shared setter writes the runner-up's class as a step (plan 3.6).
          ...(removal.step ? { writes: removal.step } : {}),
          change: {
            property,
            sides: part.sides,
            scope: one.scope,
            source: 0,
            step:
              goes.length === part.sides.length
                ? removeStep()
                : removeStep(goes),
          },
        },
      ];
    });
  }

  /** An element's changes drawn on the page, replacing what it drew of them; `set`, the field the person has just set. */
  #preview(at: string, set?: FieldKey) {
    const one = this.held[at];
    if (!(one && this.on)) {
      return;
    }
    const made = this.#changesOf(
      one,
      at === this.current ? this.pointing : null
    );
    const ask = this.#next();
    const changes = made.map((each) => each.change);
    this.#drawn.set(at, {
      ask,
      changes,
      keys: made.map((each) => each.key),
      of: movedBy(changes),
    });
    this.#post(TUNE_PREVIEW, {
      ask,
      id: one.selection.id,
      changes,
      ...(set === undefined
        ? {}
        : { set: made.flatMap(({ key }, n) => (key === set ? [n] : [])) }),
    });
    setTimeout(() => {
      if (this.on && this.#drawn.get(at)?.ask === ask) {
        this.#isChecking(at, this.#answered.get(at) !== ask);
      }
    }, CHECKED_SOON_MS);
  }

  /** What a field says of its change `step` while it isn't drawn yet ({@link checking}). */
  #checkingLine(at: string | null, step: string | undefined): string[] {
    return at && step !== undefined && this.checking.has(at)
      ? [tuneFaceWords.checking]
      : [];
  }

  /** Element `at` said to be checked, or no more, its handles on the page with it. */
  #isChecking(at: string, checking: boolean) {
    if (this.checking.has(at) === checking) {
      return;
    }
    const others = [...this.checking].filter((one) => one !== at);
    this.checking = new Set(checking ? [...others, at] : others);
    if (at === this.current) {
      this.#mark();
    }
  }

  /** The face's element marked on the page, or none. */
  #mark() {
    const one = this.on ? this.element : null;
    const mark: TuneMark = {
      id: one?.selection.id ?? null,
      tag: "",
      scope: one?.scope ?? "line",
      outline: null,
      grips: {
        across: gripStateOf(null),
        down: gripStateOf(null),
        corner: gripStateOf(null),
        gap: gripStateOf(null),
        margin: gripStateOf(null),
      },
    };
    if (one) {
      const count = countOf(this.#movesOf(one));
      mark.tag = count === null ? "" : tuneFaceWords.moves(count);
      const outlined = this.#outlineOf(one);
      mark.outline = outlined;
      for (const grip of TUNE_GRIPS) {
        const { property, field } = GRIP_FIELD[grip];
        mark.grips[grip] = gripStateOf(this.field(fieldKey(property, field)));
      }
    }
    this.#post(TUNE_MARK, { ...mark });
    this.#letsIdleGo();
  }

  /** Who the marks outline: the first moved field's first part at its source, else the first part its scope can write. */
  #outlineOf(one: Held): TuneMark["outline"] {
    const keys = this.#fieldKeys(one);
    const order = [
      ...keys.filter((key) => one.fields[key] !== undefined),
      ...keys,
    ];
    for (const key of order) {
      for (const part of this.#partsOf(one, key)) {
        const found = this.#sourceOf(one, part);
        if (found) {
          const [property] = key.split(":") as [TuneProperty];
          return {
            property,
            sides: part.sides,
            scope: one.scope,
            source: found.index,
          };
        }
      }
    }
    return null;
  }

  /* Keeping ------------------------------------------------------------- */

  /** Every change a keep writes, on every element. */
  #keepings(): Keeping[] {
    return Object.entries(this.held).flatMap(([at, one]) =>
      this.#changesOf(one, null).map((each) => ({
        ...each,
        at,
        step: each.writes ?? each.change.step,
        took: one.fields[each.key],
      }))
    );
  }

  /** What a held change is said to be when handed to the agent: its step's name and value, or its removal. */
  #toOf(one: Keeping): string {
    if (isRemoveStep(one.step)) {
      return tuneFaceWords.removed.toLowerCase();
    }
    const [property] = one.key.split(":") as [TuneProperty];
    const held = this.held[one.at];
    const step = held
      ? this.#givenSteps(held, property, this.#partsOf(held, one.key)).find(
          (each) => each.token === one.step
        )
      : undefined;
    return step ? stepSaid(step) : (manualValueOf(one.step) ?? one.step);
  }

  /**
   * One brief per field handed over: its parts' briefs as one, the sides
   * every part moves named together, each line said once. What is wrong
   * stands in it as the offer says it, which the face shows before Keep,
   * or as the hub refused the write (`refused`).
   */
  #briefsOf(
    handed: Keeping[],
    refused: Map<Keeping, string>,
    briefs: Map<Keeping, string>
  ): TuneTold[] {
    const fields = new Map<string, Keeping[]>();
    for (const one of handed) {
      const field = `${one.at}|${one.key}`;
      fields.set(field, [...(fields.get(field) ?? []), one]);
    }
    return [...fields.values()].map((parts) => {
      // Each brief's lines by their label (`- Now:`), in the order a brief writes them: a label's lines said once each.
      const lines = new Map<string, Set<string>>();
      for (const one of parts) {
        const brief = (briefs.get(one) ?? one.brief)
          .replaceAll("{to}", this.#toOf(one))
          .replaceAll("{why}", refused.get(one) ?? one.why);
        for (const line of brief.split("\n")) {
          const label = line.startsWith("- ")
            ? line.slice(0, line.indexOf(":") + 1)
            : "";
          lines.set(label, (lines.get(label) ?? new Set()).add(line));
        }
      }
      const [first] = parts;
      const sides = first
        ? sidesInOrder(
            first.change.property,
            parts.flatMap((one) => one.change.sides)
          )
        : [];
      return {
        kind: "ask",
        pin: [...lines.values()]
          .flatMap((said) => [...said])
          .join("\n")
          .replaceAll("{sides}", tuneWords.briefSides(sides)),
      };
    });
  }

  /**
   * Changes handed to the agent working in the workspace, one whole brief
   * per field, and the page told to read the edit when it lands: each
   * field in progress until then. `press` is the keep's.
   */
  async #handOff(
    handed: Keeping[],
    why: Map<Keeping, string>,
    press: number,
    briefs: Map<Keeping, string>
  ) {
    if (handed.length === 0) {
      return;
    }
    const told = this.#briefsOf(handed, why, briefs);
    try {
      await this.#deps.tell(told);
    } catch (error) {
      this.status = {
        kind: "failed",
        words: failureWords(error),
      };
      // Asked of no one: each still waits, drawn as one that does.
      for (const at of new Set(handed.map((one) => one.at))) {
        this.#preview(at);
      }
      return;
    }
    const byElement = new Map<string, Keeping[]>();
    for (const one of handed) {
      byElement.set(one.at, [...(byElement.get(one.at) ?? []), one]);
    }
    let held = { ...this.held };
    for (const [at, group] of byElement) {
      const element = held[at];
      if (!element) {
        continue;
      }
      const pending = { ...element.pending };
      for (const one of group) {
        pending[one.key] = one.step;
      }
      held = {
        ...held,
        [at]: { ...element, fields: waitingPast(group, element), pending },
      };
      this.#tells({
        at,
        by: "agent",
        kept: keptOf(group),
        press,
        told: {
          ask: this.#next(),
          // The agent's edits land each in its own time.
          beside: [],
          by: "agent",
          since: Date.now(),
          id: element.selection.id,
          changes: group.map((one) => one.change),
        },
        writing: false,
      });
    }
    this.held = held;
    // A keep that wrote files keeps its own status, which says the agent was told: the hand-off adds to it.
    if (!(this.status && KEPT_STATUS.has(this.status.kind))) {
      this.status = {
        kind: "asked",
        words: tuneFaceWords.asked(handedSaid(why, tuneFaceWords.handed)),
      };
    }
  }

  /** Element `at` read again: its selection as the page reads it now; null where the page found nothing, or didn't answer within {@link READ_AGAIN_MS}. */
  #readAgain(at: string): Promise<TuneSelection | null> {
    const element = this.held[at];
    if (!element) {
      return Promise.resolve(null);
    }
    const ask = this.#next();
    this.#rereads.set(ask, at);
    const answer = new Promise<TuneSelection | null>((done) => {
      this.#awaited.set(ask, done);
      setTimeout(() => {
        if (this.#awaited.delete(ask)) {
          done(null);
        }
      }, READ_AGAIN_MS);
    });
    this.#post(TUNE_SELECT, { ask, id: element.selection.id });
    this.#reads.set(at, answer);
    return answer.finally(() => {
      if (this.#reads.get(at) === answer) {
        this.#reads.delete(at);
      }
    });
  }

  /** What the agent is asked for drawn no more: its element is read again for the brief as the page has it. */
  #letGo(handed: Keeping[]) {
    for (const at of new Set(handed.map((one) => one.at))) {
      const element = this.held[at];
      if (element) {
        this.#post(TUNE_CLEAR, {
          ask: this.#next(),
          id: element.selection.id,
        });
      }
    }
  }

  /**
   * The brief each change handed to the agent carries as of the keep: its
   * part's, as the page reads the element now (a hand edit since the pick
   * changes what it shows and what sets it, which the hub refused the write
   * for); as offered at the pick where the element can't be read again.
   */
  async #briefsNow(handed: Keeping[]): Promise<Map<Keeping, string>> {
    const out = new Map<Keeping, string>();
    if (handed.length === 0) {
      return out;
    }
    const ats = [...new Set(handed.map((one) => one.at))];
    const now = new Map(
      await Promise.all(
        ats.map(async (at) => [at, await this.#readAgain(at)] as const)
      )
    );
    for (const one of handed) {
      const { property, scope, sides } = one.change;
      const part = now
        .get(one.at)
        ?.properties.find((read) => read.property === property)
        ?.parts.find((each) => each.sides.join() === sides.join());
      const offers = part?.offers;
      let offer: TuneOffer<unknown> | null = null;
      if (offers) {
        offer = isRemoveStep(one.step)
          ? offers.remove[scope]
          : offers.change[scope];
      }
      if (offer?.brief) {
        out.set(one, offer.brief);
      }
    }
    return out;
  }

  /**
   * Whether an element's newest drawing waits for the page's answer: what
   * it shows already, which of its sources the drawing proved wrong, and
   * how many it moves. None waits while Tune is off: nothing is drawn. Or
   * whether one a change waits on is still to be read of the keep before:
   * its check, or what the check has put back.
   */
  #unanswered(): boolean {
    return Object.entries(this.held).some(([at, one]) => {
      const drawn = this.#drawn.get(at);
      return (
        (this.on &&
          drawn !== undefined &&
          this.#answered.get(at) !== drawn.ask) ||
        (Object.keys(one.fields).length > 0 && this.#lands(at))
      );
    });
  }

  /** Whether an earlier keep's write on element `at` is still to be read by the page, or is being put back. A source write its generator is still to be run for is waited for by no keep. */
  #lands(at: string): boolean {
    return (
      [...this.#checks.values()].some(
        (check) => check.at === at && check.by === "tune"
      ) || [...this.#undoing.values()].includes(at)
    );
  }

  /** The page has made the check `ask` names, or answered it. */
  #made(ask: number) {
    this.#making.get(ask)?.();
    this.#making.delete(ask);
  }

  /** Once the page has read what each check of `asks` compares with, or {@link CHECKING_MS} have gone by: a file written before could land mid-read. */
  async #checksMade(asks: Iterable<number>): Promise<void> {
    await Promise.all(
      [...asks].map(
        (ask) =>
          new Promise<void>((done) => {
            this.#making.set(ask, done);
            setTimeout(() => this.#made(ask), CHECKING_MS);
          })
      )
    );
  }

  /** Each wait for the page's answers told that one may have come. */
  #told() {
    const waiting = [...this.#hearing];
    this.#hearing.clear();
    for (const done of waiting) {
      done();
    }
  }

  /** Once the page has answered every element's newest drawing: a drawing asked meanwhile (a step pressed while Keep waits) is waited on too. */
  async #answersIn(): Promise<void> {
    while (this.#unanswered()) {
      await new Promise<void>((done) => {
        this.#hearing.add(done);
      });
    }
  }

  /**
   * Once what waits is offered from its files as they stand: a second change
   * made on an element right after a keep of it waits for that keep's check,
   * then for the element read again, as the line it was offered to write is
   * the one the keep wrote. One the page doesn't read again is asked for
   * once more, and past that the hub says what became of its line.
   */
  async #caughtUp(): Promise<void> {
    const asked = new Set<string>();
    for (;;) {
      await this.#answersIn();
      const behind = [...this.#behind].filter(
        (at) =>
          !asked.has(at) && Object.keys(this.held[at]?.fields ?? {}).length > 0
      );
      if (behind.length === 0) {
        return;
      }
      await Promise.all(
        behind.map((at) => {
          const reading = this.#reads.get(at);
          if (!reading) {
            asked.add(at);
          }
          return reading ?? this.#readAgain(at);
        })
      );
    }
  }

  /**
   * One Keep: every waiting change on every element written (or handed to
   * the agent where its offer is the agent's), the page told, and each
   * written element read again. Pressed before the page has answered a
   * change's drawing, it waits for that answer and writes only what the
   * answer leaves: a change the element shows already is no change, and a
   * source its drawing proved wrong is the agent's. Pressed before an
   * earlier keep of the same element is on the page, it waits for that too
   * ({@link #caughtUp}).
   */
  async keep() {
    const offered = this.#keepings();
    if (offered.length === 0 || this.keeping) {
      return;
    }
    this.keeping = true;
    this.lost = null;
    this.#pressed();
    await this.#caughtUp();
    const keeping = this.#keepings();
    if (keeping.length === 0) {
      // Every change waiting was one the element shows already: its field says so, and nothing is written.
      this.keeping = false;
      this.#mark();
      return;
    }
    this.#writing = keeping;
    const press = this.#pressed();
    const since = Date.now();
    const writing = keeping.filter((one) => one.kind !== "agent" && one.plan);
    const handed = keeping.filter((one) => !writing.includes(one));
    // Why each change the agent gets goes to it: its offer's own reason, or the hub's, which refuses its write (its line changed since it was drawn).
    const why = new Map(
      handed.filter((one) => one.why).map((one) => [one, one.why])
    );
    // The page told first, and heard: its check is made on the page as it stood before the write, and a dev server that reloads the page for it (Next) has it read the files once they land.
    const told = this.#tellKept(writing, since, press);
    await this.#checksMade(told.keys());
    let written: TuneWritten = { tuned: [], refused: [] };
    try {
      if (writing.length > 0) {
        written = await this.#deps.keep({
          changes: writing.map((one) => ({ plan: one.plan, step: one.step })),
        });
      }
    } catch (error) {
      for (const ask of told.keys()) {
        this.#checks.delete(ask);
      }
      this.#writing = null;
      this.keeping = false;
      this.status = {
        kind: "failed",
        words: tuneFaceWords.keepFailed(failureWords(error)),
      };
      // Nothing was written: every change still waits, drawn as one that does.
      this.#tellsWritten(
        since,
        [],
        unwrittenOf(told, () => true)
      );
      for (const at of Object.keys(this.held)) {
        this.#preview(at);
      }
      this.#lookAgain();
      return;
    }
    for (const no of written.refused) {
      const one = writing[no.change];
      if (one) {
        why.set(one, no.refusal.words);
        handed.push(one);
      }
    }
    const byElement = this.#wroteOn(
      writing.filter((one) => !why.has(one)),
      written,
      handedSaid(why, tuneFaceWords.keptBeside)
    );
    this.#checkWritten(told, writing, written);
    if (told.size > 0) {
      this.#tellsWritten(
        since,
        written.tuned,
        unwrittenOf(told, (one) => why.has(one))
      );
      this.#readEarly(told.keys());
    }
    await this.#rebuildAsked(
      writing.filter((one) => !why.has(one) && one.rebuild),
      written
    );
    this.#letGo(handed);
    await this.#handOff(handed, why, press, await this.#briefsNow(handed));
    this.#writing = null;
    this.keeping = false;
    // What wasn't written still waits, drawn again on the element.
    for (const at of Object.keys(this.held)) {
      if (!byElement.has(at)) {
        this.#preview(at);
      }
    }
    this.#lookAgain();
    this.#mark();
  }

  /**
   * The agent asked to run each generator a keep's source writes wait on
   * (core `TuneRebuild`), in the keep that wrote them: the page shows them
   * once the generated file is built again, which no dev server does. The
   * keep's status says what shows them.
   */
  async #rebuildAsked(wrote: Keeping[], written: TuneWritten) {
    const files = [...new Set(written.tuned.map((one) => one.file))];
    const rebuilds = new Map<string, TuneRebuild>();
    for (const one of wrote) {
      if (one.rebuild) {
        rebuilds.set(
          `${one.rebuild.by ?? ""}\0${one.rebuild.built}`,
          one.rebuild
        );
      }
    }
    if (rebuilds.size === 0 || files.length === 0) {
      return;
    }
    const asked: TuneTold[] = [...rebuilds.values()].map((one) => ({
      kind: "ask",
      pin: tuneWords.rebuildAsk(one.by, one.built, files),
    }));
    try {
      await this.#deps.tell(asked);
    } catch (error) {
      this.status = { kind: "failed", words: failureWords(error) };
      return;
    }
    this.status = {
      kind: "kept",
      words: tuneFaceWords.keptRebuild(
        files,
        [...rebuilds.values()]
          .map((one) => tuneWords.rebuild(one.by, one.built))
          .join(" ")
      ),
    };
  }

  /** The changes a keep wrote taken off their elements, by element; what it wrote said in the foot, with what of it the hub refused (`handed`). */
  #wroteOn(
    wrote: Keeping[],
    written: TuneWritten,
    handed: readonly string[]
  ): Map<string, Keeping[]> {
    const byElement = new Map<string, Keeping[]>();
    let held = { ...this.held };
    for (const one of wrote) {
      const element = held[one.at];
      if (!element) {
        continue;
      }
      const fields = waitingPast([one], element);
      held = { ...held, [one.at]: { ...element, fields } };
      // What the page still draws of it is written now: its check speaks for it.
      this.#drawn.delete(one.at);
      this.#behind.add(one.at);
      byElement.set(one.at, [...(byElement.get(one.at) ?? []), one]);
    }
    this.held = held;
    const files = [...new Set(written.tuned.map((one) => one.file))];
    if (files.length > 0) {
      this.status = {
        kind: "kept",
        words: tuneFaceWords.kept(files, handed),
      };
    }
    return byElement;
  }

  /**
   * Each element's changes a keep is about to write, handed to the page to
   * read once their files land (an update since `since` is theirs), before
   * the files change: a page its dev server reloads for the write (Next's
   * full reload) keeps the check across it, and answers it once loaded.
   * `press` is the keep's.
   */
  #tellKept(
    writing: Keeping[],
    since: number,
    press: number
  ): Map<number, Keeping[]> {
    // A source write the page shows once a generator runs is read as the agent's edit is: every update until the page carries it, with no put-back.
    const byElement = new Map<string, Keeping[]>();
    for (const one of writing) {
      const key = `${one.rebuild ? "rebuild" : "tune"}\0${one.at}`;
      byElement.set(key, [...(byElement.get(key) ?? []), one]);
    }
    const asks = new Map<number, Keeping[]>();
    for (const group of byElement.values()) {
      const [first] = group;
      const element = first ? this.held[first.at] : undefined;
      if (!(first && element)) {
        continue;
      }
      const rebuild = Boolean(first.rebuild);
      if (rebuild) {
        this.#replaces(first.at, group);
      }
      const ask = this.#next();
      const beside = [...byElement.values()].flatMap((other) => {
        const id = other[0] && this.held[other[0].at]?.selection.id;
        return other !== group && id
          ? [{ id, changes: other.map((one) => one.change) }]
          : [];
      });
      asks.set(ask, group);
      this.#tells({
        at: first.at,
        by: rebuild ? "rebuild" : "tune",
        kept: keptOf(group),
        press,
        told: {
          ask,
          beside,
          by: rebuild ? "agent" : "tune",
          since,
          id: element.selection.id,
          changes: group.map((one) => one.change),
        },
        writing: true,
      });
    }
    return asks;
  }

  /** What an earlier keep wrote on element `at` for a generator still to be run, checked no more where `group` writes the same: the generator builds the newer value alone. */
  #replaces(at: string, group: readonly Keeping[]) {
    for (const [ask, check] of this.#checks) {
      if (check.at !== at || check.by !== "rebuild") {
        continue;
      }
      const kept = check.kept.filter(
        ({ change }) => !group.some((one) => writesOver(one.change, change))
      );
      if (kept.length === 0) {
        this.#checks.delete(ask);
      } else {
        this.#checks.set(ask, { ...check, kept });
      }
    }
  }

  /** A check asked of the page, held till it answers. */
  #tells(check: Check) {
    this.#checks.set(check.told.ask, check);
    this.#post(TUNE_KEPT, { ...check.told });
  }

  /** What was written on Tune's word since `since`, told to the page: an update stamped since holds it, and a page nothing updates for it loads again (core TUNE_WRITTEN). */
  #tellsWritten(
    since: number,
    wrote: readonly { at?: number; file: string }[],
    unwritten: TuneWrittenMessage["unwritten"] = []
  ) {
    this.#wrote = {
      since,
      until: Date.now(),
      unwritten,
      wrote: wrote.flatMap(({ at, file }) =>
        at === undefined ? [] : [{ at, file }]
      ),
    };
    this.#post(TUNE_WRITTEN, { ...this.#wrote });
  }

  /** The keep's writes laid on the checks the page was told of ({@link #tellKept}): a change the hub refused writes nothing, so its check reads nothing of it. */
  #checkWritten(
    asks: Map<number, Keeping[]>,
    writing: readonly Keeping[],
    written: TuneWritten
  ) {
    for (const [ask, group] of asks) {
      const check = this.#checks.get(ask);
      if (check) {
        this.#checks.set(ask, {
          ...check,
          writing: false,
          kept: check.kept.map((one, at) => {
            const made = group[at];
            return {
              ...one,
              wrote:
                written.tuned.find(
                  ({ change }) => made && change === writing.indexOf(made)
                ) ?? null,
            };
          }),
        });
      }
    }
  }

  /** Each check of `asks` the page answered before the hub did, read now. */
  #readEarly(asks: Iterable<number>) {
    for (const ask of asks) {
      const answer = this.#checks.get(ask)?.answer;
      if (answer) {
        this.#checked(ask, answer);
      }
    }
  }

  /**
   * The page read a keep's changes once their files landed: a write that
   * didn't show (a place he picked is one), or moved a longhand it wasn't
   * offered for, is put back, or said and told to the agent; a place that
   * shows, and the agent's edit, say plainly whether this element reached
   * the value, the agent's reverting nothing. The element is read again.
   */
  #checked(ask: number, answer: Answer) {
    this.#made(ask);
    const check = this.#checks.get(ask);
    if (check?.writing) {
      this.#checks.set(ask, { ...check, answer });
      return;
    }
    this.#checks.delete(ask);
    if (!check) {
      return;
    }
    const element = this.held[check.at];
    if (element && check.by === "agent") {
      const pending = { ...element.pending };
      for (const { key, step } of check.kept) {
        // A later press asked the agent for another step of the field: that one still waits.
        if (pending[key] === step) {
          delete pending[key];
        }
      }
      this.held = { ...this.held, [check.at]: { ...element, pending } };
    }
    const told = answer.unseen
      ? this.#unseen(check)
      : this.#read(check, readOf(check, answer.held));
    if (told.length > 0) {
      this.#deps.tell(told).catch((error: unknown) => {
        this.#say(check, {
          kind: "failed",
          words: failureWords(error),
        });
      });
    }
    // Read again: the written line is the element's now, and what waits is drawn on it. Once what it put back is written, where it put any back.
    if (!this.#undoing.has(ask)) {
      this.#rereadAfter(check.at);
    }
    this.#mark();
  }

  /** Element `at` read again now a write on it is on the page, or put back, and a keep that waits for it told. */
  #rereadAfter(at: string) {
    this.#behind.add(at);
    this.#readAgain(at).catch(() => undefined);
    this.#told();
  }

  /** A keep whose read on the page failed: said, and each write told to the session. */
  #unseen(check: Check): TuneTold[] {
    this.#say(check, { kind: "unseen", words: tuneFaceWords.unseen });
    return check.kept.flatMap(({ wrote }) =>
      wrote ? [{ kind: "unseen" as const, wrote }] : []
    );
  }

  /** What the page read once the files landed: a change whose elements the page no longer had stands, said unchecked and told to the session; a place that shows and the agent's change said plainly, here; a write that didn't show (a place's too), or moved a longhand beside its own, put back, or said and told to the session. */
  #read(check: Check, held: TuneHeld[]): TuneTold[] {
    const told: TuneTold[] = [];
    const undo = new Map<string, TuneTold>();
    const undoing: string[] = [];
    const moved = new Set<string>();
    for (const one of held) {
      const kept = keptFor(check, one.change);
      if (one.held === null) {
        told.push(
          ...this.#unchecked(check, kept ?? null, one.unread ?? "left")
        );
        continue;
      }
      const what = propertyWords(one.change.property);
      const said = kept ? saidPlainly(check, kept, one.held, what) : null;
      if (said) {
        this.#say(check, said);
      } else if (kept?.kind === "places" && one.held) {
        // The place he picked shows here: said plainly, as he chose where it goes.
        this.#say(check, {
          kind: "reached",
          words: tuneFaceWords.reached(what),
        });
      } else if (!one.held && kept?.wrote?.undo) {
        // A write the page didn't show, or that moved a longhand it wasn't offered for, is put back (plan 3.5): its offer is the agent's from now on, and the line says why.
        undo.set(kept.wrote.undo, missedOf(one, kept.wrote).told);
        undoing.push(undoneSaid(check, held, one.change, kept.key));
        addAll(moved, one.moved ?? []);
      } else if (!one.held && kept?.wrote) {
        const missed = missedOf(one, kept.wrote);
        told.push(missed.told);
        this.#say(check, { kind: "missed", words: missed.words });
      }
    }
    if (undo.size > 0) {
      this.#undo(check, undo, [...new Set(undoing)].join(", "), [...moved]);
    }
    return told;
  }

  /**
   * A kept change whose check read none of its elements (core stage-tune
   * `TuneUnread`): it stands unchecked, said so with why, and a write told
   * to the session. The agent's own change whose element stands, but not
   * at this width or in this state, or on a page loaded anew for the keep's
   * write, says nothing here: what the agent was asked stands, and the
   * keep's line with it.
   */
  #unchecked(
    check: Check,
    kept: Check["kept"][number] | null,
    why: TuneUnread
  ): TuneTold[] {
    const wrote = kept?.wrote ?? null;
    if (!wrote && QUIET_UNREAD.has(why)) {
      return [];
    }
    this.#say(check, {
      kind: "unseen",
      words: tuneFaceWords.unchecked(why, wrote !== null),
    });
    return wrote ? [{ kind: "unchecked", why, wrote }] : [];
  }

  /** The writes a check didn't see put back at once (one file's in one splice, as a keep writes), on Save's path: said in one line, what one moved beside it named; one that couldn't be stands, said with why and told to the session as `undo` has it. */
  #undo(
    check: Check,
    undo: ReadonlyMap<string, TuneTold>,
    what: string,
    moved: string[]
  ) {
    const since = Date.now();
    const { ask } = check.told;
    this.#undoing.set(ask, check.at);
    this.#deps
      .keep({ changes: [], undo: [...undo.keys()] })
      .then((written) => {
        const undone = written.undone ?? [];
        this.#tellsWritten(since, undone);
        const stands = undone.filter((one) => !one.done);
        const [first] = stands;
        const done =
          moved.length > 0
            ? tuneWords.undoneMoved(what, moved)
            : tuneWords.undoneWhy(what);
        this.#say(check, {
          kind: "missed",
          words: first
            ? tuneWords.undoFailed(
                what,
                moved,
                first.why ?? tuneWords.undoUnread
              )
            : done,
        });
        const files = new Set(stands.map(({ file }) => file));
        const told = [...undo.values()].filter(
          (one) => "wrote" in one && files.has(one.wrote.file)
        );
        return told.length > 0 ? this.#deps.tell(told) : undefined;
      })
      .catch((error: unknown) => {
        this.#say(check, {
          kind: "failed",
          words: tuneFaceWords.keepFailed(failureWords(error)),
        });
      })
      .finally(() => {
        const at = this.#undoing.get(ask) ?? check.at;
        this.#undoing.delete(ask);
        this.#rereadAfter(at);
      });
  }
}
