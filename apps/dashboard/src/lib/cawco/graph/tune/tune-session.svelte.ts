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
 * show on every element it should move, or files that never reached the
 * page, is said on the face and told to the session (`tell`).
 */

import {
  GRIP_FIELD,
  isColorProperty,
  isManualStep,
  isNothing,
  isRemoveStep,
  manualStep,
  manualValueOf,
  planOf,
  removedSides,
  removePlanOf,
  removeStep,
  sidesInOrder,
  TUNE_CHECKED,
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
  type TuneBeaten,
  type TuneChange,
  type TuneCovers,
  type TuneFallback,
  type TuneGripped,
  type TuneGripState,
  type TuneHeld,
  type TuneKeep,
  type TuneMark,
  type TunePart,
  type TuneProperty,
  type TuneReached,
  type TuneRefusal,
  type TuneRemoveOffer,
  type TuneScope,
  type TuneSelection,
  type TuneSide,
  type TuneStep,
  type TuneTold,
  type TuneWritten,
  type TuneWrote,
  tuneCheckedOf,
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
  /** Why each field's change wasn't drawn (the page's words), or was refused by the keep. */
  failed: Partial<Record<FieldKey, string>>;
  /** Each field's step he moved it to, by token. */
  fields: Partial<Record<FieldKey, string>>;
  refused: Partial<Record<FieldKey, TuneRefusal>>;
  scope: TuneScope;
  selection: TuneSelection;
  /** The source each part writes where a scope has more than one, by {@link partKey}. */
  sources: Record<string, number>;
  /** A Remove the element's scope refused, by field: why, and the sides it was for (pressed again at the other scope). */
  unremovable: Partial<
    Record<FieldKey, { refusal: TuneRefusal; sides: TuneSide[] }>
  >;
}

/** A part at a scope, as its chosen source is held. */
const partKey = (part: TunePart, scope: TuneScope): string =>
  `${part.field}:${part.sides.join(",")}:${scope}`;

/** What a scope moves, every waiting change's source taken together. */
export interface TuneReachSum {
  /** Files that use them which draw nothing on this page. */
  beyond: string[];
  /** Every file that uses them. */
  files: string[];
  /** The most elements one moves across the drawing. */
  graph: number;
  /** The most elements one moves in the chosen element's frame. */
  here: number;
}

/** The widths a change on the face covers, and a wider class of the element's that wins inside them. */
export interface TuneWidths {
  beaten: TuneBeaten | null;
  covers: TuneCovers;
}

/** What the face says under its foot after a keep or an ask. */
export type TuneStatus =
  | { kind: "kept" | "asked"; words: string }
  | { kind: "missed" | "unseen" | "failed"; words: string };

/** The statuses of a keep that wrote files, each saying the agent was told. */
const KEPT_STATUS: ReadonlySet<TuneStatus["kind"]> = new Set([
  "kept",
  "missed",
  "unseen",
]);

/** A field as the face draws it. */
export interface TuneFieldView {
  /** He moved it: the step it stands on is his, or a Remove waits on it. */
  changed: boolean;
  /** The field's sources where its scope has more than one (two places hold the class), and which one a change writes. */
  choices: { at: string; index: number }[];
  chosen: number;
  /** The step it stands on: his, else as written (ignoring hover preview); null off the steps. */
  committed: TuneStep | null;
  /** What it falls back to once removed; null where nothing on the element sets it. */
  fallback: TuneFallback | null;
  field: string;
  key: FieldKey;
  /** The CSS value it stands on where that is typed and no step (e.g. `13px`, `#e65d46`): the one pointed at, else {@link typed}; null on a step or untouched. */
  manual: string | null;
  /** Off the steps, and unmoved: the class or value as written, and whether a class of its own writes it (`px-2`) rather than nothing or the page's reset. */
  off: { code: string; value: string; written: boolean } | null;
  property: TuneProperty;
  /** Remove at the element's scope ({@link TuneRemoveOffer}). */
  remove: TuneRemoveOffer;
  /** The sides a Remove waiting on it takes away; none while none waits. */
  removed: TuneSide[];
  /** A Remove he pressed was refused at this scope: `stop` says why. */
  removeRefused: boolean;
  /** The step it stands on: hovered preview, else committed; null off the steps. */
  step: TuneStep | null;
  /** The steps it can move to at this scope and source. */
  steps: TuneStep[];
  /** Why it can't be written at this scope (a refusal, a keep's, or the page's words on a preview); null while it can. */
  stop: TuneRefusal | null;
  /** The CSS value he set that is no step, as {@link committed} is the step he set: hover preview ignored; null on a step or untouched. */
  typed: string | null;
  /** What it computes now on the element, as written. */
  value: string;
  /** Said back when its undo glyph puts it back: what it was. */
  was: string;
}

/** A kept change the page found not holding: what the session is told, and what the person reads (the longhands it moved beside it, else how many elements don't show it). */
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

/** A change made for a keep: the element, the field, the change said to the page, and the plan the hub writes. */
interface Keeping {
  at: string;
  change: TuneChange;
  key: FieldKey;
  plan: string;
  step: string;
}

/** A step as a person reads it: ``items` (12px)`. */
export const stepSaid = (step: TuneStep): string =>
  step.value ? `${step.name} (${step.value})` : step.name;

/** Off-step notice when untouched and written off the scale. */
const offOf = (
  mine: string | undefined,
  first: TunePart
): TuneFieldView["off"] =>
  mine === undefined && first.step === null
    ? {
        code: first.off ?? first.set,
        value: first.value,
        written: first.off !== null && first.off === first.set,
      }
    : null;

/** What a field falls back to once removed, as the face says it: the value, and where it comes from where that isn't nothing. */
export const fallbackSaid = (fallback: TuneFallback | null): string => {
  if (!fallback) {
    return "";
  }
  const num = Number.parseFloat(fallback.value);
  const value =
    Number.isFinite(num) && fallback.value.trim().endsWith("px")
      ? `${Math.round(num * 100) / 100}px`
      : fallback.value;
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
  const num = Number.parseFloat(raw);
  if (Number.isFinite(num)) {
    return String(Math.round(num * 100) / 100);
  }
  return view.manual ?? view.step?.name ?? view.off?.code ?? raw;
};

/** Full grip state sent to the on-canvas overlay for handles and click popovers: what he picked (its marks, and the value its field starts from), but for the words, which say what is drawn as the pointer is on a step. */
const gripStateOf = (view: TuneFieldView | null): TuneGripState => {
  if (!view) {
    return {
      short: "",
      said: "",
      token: null,
      manual: null,
      value: "",
      changed: false,
      was: "",
      off: null,
      steps: [],
      choices: [],
      chosen: 0,
      stop: null,
      remove: null,
      removed: [],
    };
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
    said = `${view.off.code} (${view.off.value})`;
  }
  return {
    short: shortOf(view),
    said,
    token: view.committed?.token ?? null,
    manual: view.typed,
    value: view.typed ?? view.committed?.value ?? view.off?.value ?? view.value,
    changed: view.changed,
    was: view.was,
    off,
    steps: view.steps,
    choices: view.choices,
    chosen: view.chosen,
    stop: view.stop,
    remove: view.remove,
    removed: view.removed,
  };
};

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

export class TuneSession {
  readonly #deps: TuneSessionDeps;
  #ask = 1;
  /** Each keep the page was told of, by its ask: the writes it answers for. */
  readonly #checks = new Map<
    number,
    { at: string; kept: { change: TuneChange; wrote: TuneWrote | null }[] }
  >();
  /** The ask of a read again after a keep, by the element's line: its answer keeps the element chosen. */
  readonly #rereads = new Map<number, string>();

  /** The Tune tool is on: a click on the page chooses an element. */
  on = $state(false);
  /** Every element he chose, by the line that draws it. */
  held = $state<Record<string, Held>>({});
  /** The element on the face, by its line; null before a click. */
  current = $state<string | null>(null);
  /** Why the last click chose nothing (the page's words); null after one that did. */
  refusal = $state<string | null>(null);
  /** The element a click chose, by name, while the page reads and traces it; null once its selection or refusal comes. */
  reading = $state<string | null>(null);
  /** A step pointed at in a field's menu: drawn until the pointing ends. */
  pointing = $state<{ key: FieldKey; step: string } | null>(null);
  /** A keep under way. */
  keeping = $state(false);
  status = $state<TuneStatus | null>(null);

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
    const removal = shown?.remove[one.scope];
    if (waiting !== undefined && isRemoveStep(waiting) && removal?.removable) {
      return { covers: removal.covers, beaten: null };
    }
    const found = shown ? this.#sourceOf(one, shown) : null;
    return found && "source" in found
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

  /** A new page stands in the frame: what the last one chose is gone with it. */
  loaded() {
    this.held = {};
    this.current = null;
    this.refusal = null;
    this.reading = null;
    this.pointing = null;
    this.#checks.clear();
    this.#rereads.clear();
    if (this.on) {
      this.#post(TUNE_PICK, { on: true });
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
          this.#selected(
            said.ask,
            "selection" in said ? said.selection : null,
            "refusal" in said ? said.refusal : null
          );
        }
        return true;
      }
      case TUNE_PREVIEWED: {
        const said = tunePreviewedOf(message);
        if (said) {
          this.#previewed(said.id, said.ask, said.failed);
        }
        return true;
      }
      case TUNE_CHECKED: {
        const said = tuneCheckedOf(message);
        if (said) {
          this.#checked(said.ask, said.unseen, said.held);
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

  #selected(
    ask: number,
    selection: TuneSelection | null,
    refusal: TuneRefusal | null
  ) {
    const reread = this.#rereads.get(ask);
    this.#rereads.delete(ask);
    this.reading = null;
    if (!selection) {
      // A read again that found nothing leaves the element as it was.
      if (reread === undefined) {
        if (refusal) {
          this.refusal = refusal.words;
        } else {
          this.deselect();
        }
      }
      return;
    }
    const { at } = selection;
    const was = this.held[at];
    if (was && was.selection.id !== selection.id) {
      this.#post(TUNE_CLEAR, { ask: this.#next(), id: was.selection.id });
    }
    const hasLine = selection.properties.some((read) =>
      read.parts.some((part) => part.scopes.line.writable)
    );
    const hasEvery = selection.properties.some((read) =>
      read.parts.some((part) => part.scopes.every.writable)
    );
    const defaultScope: TuneScope = !hasLine && hasEvery ? "every" : "line";
    this.held = {
      ...this.held,
      [at]: {
        selection,
        scope: was?.scope ?? defaultScope,
        fields: was?.fields ?? {},
        sources: was?.sources ?? {},
        failed: {},
        refused: was?.refused ?? {},
        unremovable: was?.unremovable ?? {},
      },
    };
    if (reread === undefined || this.current === reread) {
      this.current = at;
    }
    this.refusal = null;
    this.#preview(at);
    this.#mark();
  }

  #previewed(
    id: string,
    ask: number,
    failed: { change: number; words: string }[]
  ) {
    const entry = Object.entries(this.held).find(
      ([, each]) => each.selection.id === id
    );
    const drawn = this.#drawn.get(ask);
    this.#drawn.delete(ask);
    if (!(entry && drawn)) {
      return;
    }
    const [at, one] = entry;
    const words: Partial<Record<FieldKey, string>> = {};
    for (const miss of failed) {
      const key = drawn[miss.change];
      if (key) {
        words[key] = miss.words;
      }
    }
    this.held = { ...this.held, [at]: { ...one, failed: words } };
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
    if (action.scope !== undefined) {
      this.setScope(action.scope);
    }
    if (action.ask) {
      this.ask(key);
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

  /** A part's source at the element's scope: the one he chose, else the first; null where the scope can't write it. */
  #sourceOf(
    one: Held,
    part: TunePart
  ): { index: number; source: TuneReached } | { refusal: TuneRefusal } {
    const reach = part.scopes[one.scope];
    if (!reach.writable) {
      return { refusal: reach.refusal };
    }
    const index = Math.min(
      one.sources[partKey(part, one.scope)] ?? 0,
      reach.sources.length - 1
    );
    const source = reach.sources[index];
    return source
      ? { index, source }
      : {
          refusal: {
            code: "no-source",
            words: tuneWords.noSetter(part.field),
            offers: ["pin"],
            pin: "",
          },
        };
  }

  /**
   * What a field's parts can write at the element's scope: why it can't
   * (a refusal, the keep's, or the page's words on a preview), else the
   * steps each part's source writes, and where two places hold its first
   * part, which one a change writes.
   */
  #writesOf(
    one: Held,
    key: FieldKey,
    parts: TunePart[]
  ): {
    choices: { at: string; index: number }[];
    chosen: number;
    stop: TuneRefusal | null;
    writable: Set<string>[];
  } {
    let stop: TuneRefusal | null = one.refused[key] ?? null;
    const writable: Set<string>[] = [];
    let chosen = 0;
    let choices: { at: string; index: number }[] = [];
    for (const [index, part] of parts.entries()) {
      const found = this.#sourceOf(one, part);
      if ("refusal" in found) {
        stop ??= found.refusal;
        continue;
      }
      const reach = part.scopes[one.scope];
      if (index === 0 && reach.writable && reach.sources.length > 1) {
        chosen = found.index;
        choices = reach.sources.map((source, place) => ({
          at: source.at,
          index: place,
        }));
      }
      writable.push(new Set(found.source.steps));
    }
    const failed = one.failed[key];
    if (!stop && failed) {
      stop = { code: "preview", words: failed, offers: ["pin"], pin: "" };
    }
    if (!stop && writable.length === 0) {
      stop = {
        code: "no-source",
        words: tuneWords.noSetter(key.split(":")[0] ?? key),
        offers: ["pin"],
        pin: "",
      };
    }
    return { stop, writable, chosen, choices };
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
    const all =
      one.selection.properties.find((read) => read.property === property)
        ?.steps ?? [];
    const writes = this.#writesOf(one, key, parts);
    const { chosen, choices } = writes;
    const mine = one.fields[key];
    const sides = sidesInOrder(
      property,
      parts.flatMap((part) => part.sides)
    );
    const removed =
      mine !== undefined && isRemoveStep(mine)
        ? (removedSides(mine, sides) ?? [])
        : [];
    const { steps, stop } = this.#stepsOf(
      one,
      key,
      all,
      writes,
      removed.length > 0
    );
    const pointed =
      this.pointing?.key === key && at === this.current
        ? this.pointing.step
        : undefined;
    const committedToken = mine ?? first.step;
    const token = pointed ?? committedToken;
    const committed = all.find((each) => each.token === committedToken) ?? null;
    const step = all.find((each) => each.token === token) ?? null;
    const manual = token ? manualValueOf(token) : null;
    const typed = committedToken ? manualValueOf(committedToken) : null;
    const written = all.find((each) => each.token === first.step) ?? null;
    return {
      key,
      property,
      field,
      steps,
      committed,
      step,
      manual,
      changed: mine !== undefined,
      fallback: first.fallback,
      remove: this.#removeOffer(one, parts),
      removed,
      removeRefused: one.unremovable[key] !== undefined,
      off: offOf(mine, first),
      typed,
      value: first.value,
      was: written
        ? stepSaid(written)
        : `${first.off ?? first.set}, ${first.value}`,
      stop,
      choices,
      chosen,
    };
  }

  /**
   * The steps a field can move to, and why it can't be written where it
   * can't: a Remove he pressed refused at this scope, else (with no Remove
   * waiting) its sources' refusal, or no step they can all write.
   */
  #stepsOf(
    one: Held,
    key: FieldKey,
    all: TuneStep[],
    writes: { stop: TuneRefusal | null; writable: Set<string>[] },
    removing: boolean
  ): { steps: TuneStep[]; stop: TuneRefusal | null } {
    const [property] = key.split(":") as [TuneProperty];
    const unremovable = one.unremovable[key]?.refusal ?? null;
    const stop = removing ? null : writes.stop;
    const steps = stop
      ? []
      : all.filter((each) =>
          writes.writable.every((set) => set.has(each.token))
        );
    // No step its sources can write: said, never a field that takes nothing (width and shadow fields also carry discrete CSS presets).
    const none =
      !(stop || removing) &&
      steps.length === 0 &&
      property !== "border-width" &&
      property !== "outline-width" &&
      property !== "box-shadow";
    if (none) {
      return {
        steps,
        stop: unremovable ?? {
          code: "no-utility",
          words: tuneWords.noUtility(property, "any of its steps"),
          offers: ["pin"],
          pin: "",
        },
      };
    }
    return { steps, stop: unremovable ?? stop };
  }

  /** Remove as a field's parts offer it at the element's scope: the sides it can take away and those that go each alone; else why not, or null where nothing on the element sets it. */
  #removeOffer(one: Held, parts: TunePart[]): TuneRemoveOffer {
    const sides: TuneSide[] = [];
    const alone: TuneSide[] = [];
    let refusal: TuneRefusal | null = null;
    for (const part of parts) {
      const said = part.remove[one.scope];
      if (said.removable) {
        sides.push(...part.sides);
        alone.push(...said.alone);
      } else if (said.refusal.code !== "unset") {
        refusal ??= said.refusal;
      }
    }
    if (sides.length > 0) {
      return { sides, alone };
    }
    return refusal ? { refusal } : null;
  }

  /** A field's sides taken off the element (every side it can, with none named), beside any it takes off already; refused at its scope, the field says why. */
  remove(key: FieldKey, sides: TuneSide[] = [], at = this.current) {
    const one = at ? this.held[at] : undefined;
    const view = this.field(key, at ?? undefined);
    const offer = view?.remove ?? null;
    if (!(at && one && view && offer)) {
      return;
    }
    const refuse = (refusal: TuneRefusal) => {
      this.held = {
        ...this.held,
        [at]: {
          ...one,
          unremovable: { ...one.unremovable, [key]: { refusal, sides } },
        },
      };
      this.#mark();
    };
    if ("refusal" in offer) {
      refuse(offer.refusal);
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
    const apart = all.filter((side) => !offer.alone.includes(side));
    if (apart.length > 0) {
      const [part] = this.#partsOf(one, key);
      refuse({
        code: "apart",
        words: tuneWords.removeApart(
          part?.set ?? view.value,
          sidesInOrder(view.property, apart).join(", ")
        ),
        offers: ["pin"],
        pin: "",
      });
      return;
    }
    this.set(key, removeStep(sidesInOrder(view.property, all)), at);
  }

  /** A field moved to step `token` (or manual `raw:<value>`) on the face's element; its written step again takes the change away. */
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
    const [firstPart] = this.#partsOf(one, key);
    const written = firstPart?.step;
    const sameAsWritten =
      nextToken === written ||
      (written === null &&
        rawManual !== null &&
        firstPart !== undefined &&
        nextToken === manualStep(firstPart.value));
    const { [key]: _was, ...rest } = one.fields;
    const fields = sameAsWritten ? rest : { ...rest, [key]: nextToken };
    const { [key]: _refused, ...refused } = one.refused;
    const { [key]: _unremovable, ...unremovable } = one.unremovable;
    this.held = {
      ...this.held,
      [at]: { ...one, fields, refused, unremovable },
    };
    this.status = null;
    this.#preview(at);
    this.#mark();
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

  /** A step pointed at in a field's menu, drawn until the pointing ends (null). */
  point(key: FieldKey, token: string | null) {
    const next = token === null ? null : { key, step: token };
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
    const { [key]: _refused, ...refused } = one.refused;
    const { [key]: _unremovable, ...unremovable } = one.unremovable;
    this.held = {
      ...this.held,
      [at]: { ...one, fields, refused, unremovable },
    };
    this.#preview(at);
    this.#mark();
  }

  /** Every change on every element put back. */
  resetAll() {
    this.held = Object.fromEntries(
      Object.entries(this.held).map(([at, one]) => [
        at,
        { ...one, fields: {}, refused: {}, failed: {}, unremovable: {} },
      ])
    );
    this.pointing = null;
    this.status = null;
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
    // A Remove the other scope refused is pressed again at this one.
    const again = Object.entries(one.unremovable);
    this.held = {
      ...this.held,
      [at]: { ...one, scope, failed: {}, unremovable: {} },
    };
    for (const [key, said] of again) {
      if (said) {
        this.remove(key as FieldKey, said.sides, at);
      }
    }
    this.#preview(at);
    this.#mark();
  }

  /** Which of a field's sources a change writes, where two places hold it. */
  setSource(key: FieldKey, index: number) {
    const at = this.current;
    const one = at ? this.held[at] : undefined;
    const part = one ? this.#partsOf(one, key)[0] : undefined;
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
   * What a scope moves on the face's element: every waiting change's source
   * at that scope taken together (the files they use, the most elements one
   * moves here and across the drawing), else every value's that scope can
   * write; null where it can write none.
   */
  reachOf(scope: TuneScope): TuneReachSum | null {
    const one = this.element;
    if (!one) {
      return null;
    }
    const keys = this.#fieldKeys(one);
    const moved = keys.filter((key) => one.fields[key] !== undefined);
    const sources = (moved.length > 0 ? moved : keys).flatMap((key) =>
      this.#partsOf(one, key).flatMap((part): Omit<TuneReachSum, never>[] => {
        const step = one.fields[key];
        if (step !== undefined && isRemoveStep(step)) {
          const said = part.remove[scope];
          return said.removable ? [said] : [];
        }
        const reach = part.scopes[scope];
        if (!reach.writable) {
          return [];
        }
        const index = Math.min(
          one.sources[partKey(part, scope)] ?? 0,
          reach.sources.length - 1
        );
        const source = reach.sources[index];
        return source ? [source] : [];
      })
    );
    if (sources.length === 0) {
      return null;
    }
    return {
      here: Math.max(...sources.map((each) => each.here)),
      graph: Math.max(...sources.map((each) => each.graph)),
      files: [...new Set(sources.flatMap((each) => each.files))],
      beyond: [...new Set(sources.flatMap((each) => each.beyond))],
    };
  }

  #fieldKeys(one: Held): FieldKey[] {
    return one.selection.properties.flatMap((read) =>
      TUNE_FIELDS[read.property].map((each) =>
        fieldKey(read.property, each.field)
      )
    );
  }

  /* Drawing ------------------------------------------------------------- */

  /** Each preview's changes by place, by its ask: the page's failures name a change by its place. */
  readonly #drawn = new Map<number, FieldKey[]>();

  /** An element's waiting changes, each part's, at its scope and source. */
  #changesOf(
    one: Held,
    pointed: { key: FieldKey; step: string } | null
  ): { change: TuneChange; key: FieldKey; plan: string }[] {
    const fields = { ...one.fields };
    if (pointed) {
      fields[pointed.key] = pointed.step;
    }
    return Object.entries(fields).flatMap(([name, step]) => {
      const key = name as FieldKey;
      if (step === undefined) {
        return [];
      }
      const parts = this.#partsOf(one, key);
      if (isRemoveStep(step)) {
        return this.#removalsOf(one, key, parts, step);
      }
      return parts.flatMap((part) => {
        const found = this.#sourceOf(one, part);
        if (
          "refusal" in found ||
          !(isManualStep(step) || found.source.steps.includes(step))
        ) {
          return [];
        }
        const [property] = key.split(":") as [TuneProperty];
        return [
          {
            key,
            plan: found.source.plan,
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

  /** A field's Remove as each of its parts' changes: the field's sides it takes that the part has, at the part's Remove plan for the scope. */
  #removalsOf(
    one: Held,
    key: FieldKey,
    parts: TunePart[],
    step: string
  ): { change: TuneChange; key: FieldKey; plan: string }[] {
    const [property] = key.split(":") as [TuneProperty];
    const sides = removedSides(
      step,
      sidesInOrder(
        property,
        parts.flatMap((part) => part.sides)
      )
    );
    return parts.flatMap((part) => {
      const said = part.remove[one.scope];
      const goes = part.sides.filter((side) => sides?.includes(side));
      if (!said.removable || goes.length === 0) {
        return [];
      }
      return [
        {
          key,
          plan: said.plan,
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

  /** An element's changes drawn on the page, replacing what it drew of them. */
  #preview(at: string) {
    const one = this.held[at];
    if (!(one && this.on)) {
      return;
    }
    const made = this.#changesOf(
      one,
      at === this.current ? this.pointing : null
    );
    const ask = this.#next();
    this.#drawn.set(
      ask,
      made.map((each) => each.key)
    );
    this.#post(TUNE_PREVIEW, {
      ask,
      id: one.selection.id,
      changes: made.map((each) => each.change),
    });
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
      const reach = this.reachOf(one.scope);
      mark.tag = reach ? tuneFaceWords.moves(reach.here) : "";
      const outlined = this.#outlineOf(one);
      mark.outline = outlined;
      for (const grip of TUNE_GRIPS) {
        const { property, field } = GRIP_FIELD[grip];
        mark.grips[grip] = gripStateOf(this.field(fieldKey(property, field)));
      }
    }
    this.#post(TUNE_MARK, { ...mark });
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
        if (!("refusal" in found)) {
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
        at,
        key: each.key,
        change: each.change,
        plan: each.plan,
        step: each.change.step,
      }))
    );
  }

  /** One Keep: every waiting change on every element written, the page told, and each written element read again. */
  async keep() {
    const keeping = this.#keepings();
    if (keeping.length === 0 || this.keeping) {
      return;
    }
    this.keeping = true;
    this.status = null;
    let written: TuneWritten;
    try {
      written = await this.#deps.keep({
        changes: keeping.map((one) => ({ plan: one.plan, step: one.step })),
      });
    } catch (error) {
      this.keeping = false;
      this.status = {
        kind: "failed",
        words: tuneFaceWords.keepFailed(failureWords(error)),
      };
      return;
    }
    this.keeping = false;
    const refused = new Map(written.refused.map((one) => [one.change, one]));
    /** A write paired with the change that made it: its plan's file, property, sides and scope. */
    const wroteOf = (one: Keeping): TuneWrote | null => {
      if (isRemoveStep(one.step)) {
        const removal = removePlanOf(one.plan);
        const sides = removal ? removedSides(one.step, removal.sides) : null;
        return (
          written.tuned.find(
            (each) =>
              removal !== null &&
              each.removed === true &&
              each.property === removal.property &&
              each.scope === removal.scope &&
              removal.spans.some(
                (span) =>
                  span.file === each.file || each.file.endsWith(`/${span.file}`)
              ) &&
              each.sides.some((side) => sides?.includes(side))
          ) ?? null
        );
      }
      const plan = planOf(one.plan);
      return (
        written.tuned.find(
          (each) =>
            plan !== null &&
            each.file === plan.file &&
            each.property === plan.property &&
            each.scope === plan.scope &&
            each.sides.join() === plan.sides.join()
        ) ?? null
      );
    };
    const byElement = new Map<
      string,
      { kept: Keeping[]; wrote: (TuneWrote | null)[] }
    >();
    let held = { ...this.held };
    for (const [index, one] of keeping.entries()) {
      const element = held[one.at];
      if (!element) {
        continue;
      }
      const no = refused.get(index);
      if (no) {
        held = {
          ...held,
          [one.at]: {
            ...element,
            refused: { ...element.refused, [one.key]: no.refusal },
          },
        };
        continue;
      }
      const { [one.key]: _kept, ...fields } = element.fields;
      held = { ...held, [one.at]: { ...element, fields } };
      const group = byElement.get(one.at) ?? { kept: [], wrote: [] };
      group.kept.push(one);
      group.wrote.push(wroteOf(one));
      byElement.set(one.at, group);
    }
    this.held = held;
    const files = [...new Set(written.tuned.map((one) => one.file))];
    if (files.length > 0) {
      this.status = {
        kind: "kept",
        words: tuneFaceWords.kept(files),
      };
    }
    for (const [at, group] of byElement) {
      const element = this.held[at];
      if (!element) {
        continue;
      }
      const ask = this.#next();
      this.#checks.set(ask, {
        at,
        kept: group.kept.map((one, index) => ({
          change: one.change,
          wrote: group.wrote[index] ?? null,
        })),
      });
      this.#post(TUNE_KEPT, {
        ask,
        id: element.selection.id,
        changes: group.kept.map((one) => one.change),
      });
    }
    // What wasn't written still waits, drawn again on the element.
    for (const at of Object.keys(this.held)) {
      if (!byElement.has(at)) {
        this.#preview(at);
      }
    }
    this.#mark();
  }

  /** The page read a keep's written changes: what didn't show is said and told, and the element read again. */
  #checked(ask: number, unseen: boolean, held: TuneHeld[]) {
    const check = this.#checks.get(ask);
    this.#checks.delete(ask);
    if (!check) {
      return;
    }
    const told: TuneTold[] = [];
    if (unseen) {
      for (const { wrote } of check.kept) {
        if (wrote) {
          told.push({ kind: "unseen", wrote });
        }
      }
      this.status = { kind: "unseen", words: tuneFaceWords.unseen };
    } else {
      for (const one of held) {
        const wrote =
          check.kept.find(
            (each) =>
              each.change.property === one.change.property &&
              each.change.step === one.change.step &&
              each.change.sides.join() === one.change.sides.join()
          )?.wrote ?? null;
        if (!one.held && wrote) {
          const missed = missedOf(one, wrote);
          told.push(missed.told);
          this.status = { kind: "missed", words: missed.words };
        }
      }
    }
    if (told.length > 0) {
      this.#deps.tell(told).catch((error: unknown) => {
        this.status = {
          kind: "failed",
          words: failureWords(error),
        };
      });
    }
    // Read again: the written line is the element's now, and what waits is drawn on it.
    const element = this.held[check.at];
    if (element) {
      const again = this.#next();
      this.#rereads.set(again, check.at);
      this.#post(TUNE_SELECT, { ask: again, id: element.selection.id });
    }
  }

  /** Ask the agent for a field Tune can't write: its refusal's pin, with the step he chose. */
  async ask(key: FieldKey) {
    const one = this.element;
    const view = this.field(key);
    if (!(one && view)) {
      return;
    }
    const to = view.step?.name ?? view.was;
    const [part] = this.#partsOf(one, key);
    const pin = view.stop?.pin
      ? view.stop.pin.replaceAll("{to}", to)
      : tuneWords.pin(
          one.selection.at,
          view.property,
          part?.set ?? view.value,
          to,
          view.stop?.words ?? ""
        );
    try {
      await this.#deps.tell([{ kind: "ask", pin }]);
      // A keep that wrote files keeps its own status, which says the agent was told: the ask adds to it.
      if (!(this.status && KEPT_STATUS.has(this.status.kind))) {
        this.status = { kind: "asked", words: tuneFaceWords.asked };
      }
    } catch (error) {
      this.status = {
        kind: "failed",
        words: failureWords(error),
      };
    }
  }
}
