/**
 * The page's and the hub's part in Tune's whole-screen bench (TuneScreen):
 * what the overlay's tuner (preview overlay tune.ts) and the stage host
 * answer, played on the real drawing beside the real face. A click chooses
 * by the overlay's own rule (overlay tune-choose.ts), the real marks
 * (overlay tune-marks.ts) stand on the element chosen, and only the trace's
 * answers are fixtures (tune-fixtures.ts, shaped from tsk-630's run on the
 * dashboard's own stage): the option tiles' and Retry change's values, the
 * places that set them and the files beyond the drawing. What the page
 * itself measures is measured here on the drawing: each step's value where
 * the element resolves it, each value as the element computes it, and who
 * a scope moves (every element its line draws). A change is drawn on the
 * element and every element its scope moves; a keep "writes" after the
 * stage's time and leaves the element standing on the kept step.
 */

import {
  TUNE_CHECKED,
  TUNE_CLEAR,
  TUNE_GRIP,
  TUNE_KEPT,
  TUNE_MARK,
  TUNE_PICK,
  TUNE_PREVIEW,
  TUNE_PREVIEWED,
  TUNE_READING,
  TUNE_SELECT,
  TUNE_SELECTED,
  type TuneChange,
  type TuneGrip,
  type TuneKeep,
  type TuneMark,
  type TunePart,
  type TuneProperty,
  type TuneReach,
  type TuneScope,
  type TuneSelection,
  type TuneSide,
  type TuneStep,
  type TuneWritten,
  type TuneWrote,
} from "@cawco/core/stage-tune";
import {
  ladderOf,
  meantRung,
  nameOf,
  stampOf,
} from "@cawco/preview/overlay/tune-choose";
import { tuneMarks } from "@cawco/preview/overlay/tune-marks";
import { optionTile, readAgain, retryChange } from "./tune-fixtures";

/** How long the page reads and traces a click's element, ms: tsk-630's run on the dashboard's stage ("select ms 1449"). */
const READ_MS = 1449;
/** How long a keep takes the stage host to write, ms. Ours: a splice and its re-read on Save's path. */
const KEEP_MS = 700;

/** The bench's own words: a click on an element the bench holds no trace for. */
const UNTRACED =
  "This bench traces the option tiles and Retry change. Click one of them.";

/** The longhands each side of a property is drawn on. */
const LONGHAND: Record<TuneProperty, (side: TuneSide) => string> = {
  padding: (side) => `padding-${side}`,
  margin: (side) => `margin-${side}`,
  gap: (side) => `${side}-gap`,
  radius: (side) => `border-${side}-radius`,
  "font-size": () => "font-size",
  color: () => "color",
};
/** The class a written step is, by property and field: `px-space-5`, `rounded-md`. */
const CLASS_OF: Record<string, string> = {
  "padding:x": "px-",
  "padding:y": "py-",
  "margin:all": "m-",
  "gap:all": "gap-",
  "radius:all": "rounded-",
  "font-size:all": "type-",
  "color:all": "text-",
};

/** The place a fixture's plan names (tune-fixtures.ts `source`: `{"at": "<file>:<line>"}`); "" for any other text. */
const placeOf = (plan: string): string => {
  let read: unknown;
  try {
    read = JSON.parse(plan);
  } catch {
    return "";
  }
  return typeof read === "object" &&
    read !== null &&
    "at" in read &&
    typeof read.at === "string"
    ? read.at
    : "";
};

/** A size no type step is: a child still on it read its token as no size (overlay tune.ts `SENTINEL`). */
const SENTINEL_SIZE = "1.234px";

/** Every longhand a change can be drawn on. */
const LONGHANDS = [
  ...["top", "right", "bottom", "left"].flatMap((side) => [
    `padding-${side}`,
    `margin-${side}`,
  ]),
  "row-gap",
  "column-gap",
  ...["top-left", "top-right", "bottom-right", "bottom-left"].map(
    (corner) => `border-${corner}-radius`
  ),
  "font",
  "font-size",
  "color",
];

/** Which traced element a chosen one is: an option tile, Retry change, or neither. */
type Traced = "tile" | "retry";
interface Chosen {
  el: Element;
  kind: Traced;
  ladder: Element[];
  rung: number;
  selection: TuneSelection;
}
/** One change drawn: its longhands on each element it moves. */
interface Drawn {
  change: TuneChange;
  els: Element[];
  styles: Record<string, string>;
}

/** What the bench reaches: the session's ear, the marks' shadow root, and the drawing it chooses in. */
export interface TuneBenchDeps {
  hear: (message: { type: string } & Record<string, unknown>) => void;
  shadow: ShadowRoot;
}

export class TuneBench {
  readonly #deps: TuneBenchDeps;
  readonly #marks: ReturnType<typeof tuneMarks>;
  readonly #chosen = new Map<string, Chosen>();
  /** Each chosen element's drawn changes, by its id. */
  readonly #drawn = new Map<string, Drawn[]>();
  /** What a keep wrote, standing on the elements as the written source draws them. */
  readonly #written = new Map<Element, Record<string, string>>();
  /** A click on the drawing chooses (Tune on). */
  readonly #pick: { on: boolean } = { on: false };
  #reads = 0;
  #ids = 0;
  #marked: string | null = null;
  /** What each traced element's keeps wrote: it is read again standing on them. */
  readonly #keptOf: Record<Traced, TuneChange[]> = { tile: [], retry: [] };
  /** The element chosen last: a double-click inside it steps one in. */
  #last: Chosen | null = null;

  constructor(deps: TuneBenchDeps) {
    this.#deps = deps;
    this.#marks = tuneMarks(deps.shadow, (grip: TuneGrip, by: number) => {
      if (this.#marked) {
        deps.hear({ type: TUNE_GRIP, id: this.#marked, grip, by });
      }
    });
  }

  /* The panel's words ------------------------------------------------- */

  /** A message the session posts to the page. */
  post = (message: { type: string } & Record<string, unknown>) => {
    switch (message.type) {
      case TUNE_PICK:
        this.#pick.on = message.on === true;
        if (!this.#pick.on) {
          this.#marks.hover(null);
        }
        return;
      case TUNE_SELECT:
        this.#select(message);
        return;
      case TUNE_PREVIEW:
        this.#preview(
          String(message.id),
          Number(message.ask),
          message.changes as TuneChange[]
        );
        return;
      case TUNE_CLEAR:
        for (const id of message.id === null
          ? [...this.#drawn.keys()]
          : [String(message.id)]) {
          this.#undraw(id);
        }
        return;
      case TUNE_MARK:
        this.#mark(message as unknown as TuneMark);
        return;
      case TUNE_KEPT:
        this.#kept(
          String(message.id),
          Number(message.ask),
          message.changes as TuneChange[]
        );
        return;
      default:
    }
  };

  /** The hub's write of a keep: each change's plan names its place, written after the stage's time. */
  keep = async (keep: TuneKeep): Promise<TuneWritten> => {
    await new Promise((done) => setTimeout(done, KEEP_MS));
    const tuned: TuneWrote[] = [];
    for (const asked of keep.changes) {
      const at = placeOf(asked.plan);
      const found = this.#findDrawn(at, asked.step);
      if (!found) {
        continue;
      }
      const { change, part, step } = found;
      const [file = at, line = "0"] = at.split(":");
      tuned.push({
        file,
        lines: { from: Number(line), to: Number(line) },
        property: change.property,
        sides: change.sides,
        scope: change.scope,
        from: part.set,
        to: `${CLASS_OF[`${change.property}:${part.field}`] ?? ""}${step.name}`,
      });
    }
    return { tuned, refused: [] };
  };

  /* Choosing ------------------------------------------------------------ */

  /** The drawing's presses while a click chooses (`drawing` the story's frame): a press chooses, a pointer over an element edges what a click would choose. */
  attach = (drawing: HTMLElement) => {
    const press = (event: MouseEvent) => {
      if (!this.#pick.on || event.button !== 0) {
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (!target) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.type !== "click") {
        return;
      }
      const ladder = ladderOf(target);
      const last = this.#last;
      const inside = last && event.detail >= 2 ? ladder.indexOf(last.el) : -1;
      this.choose(ladder, inside > 0 ? inside - 1 : meantRung(ladder), 0);
    };
    const over = (event: PointerEvent) => {
      if (!this.#pick.on) {
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      const ladder = target ? ladderOf(target) : [];
      this.#marks.hover(ladder[meantRung(ladder)] ?? null);
    };
    const out = () => this.#marks.hover(null);
    const presses = ["pointerdown", "mousedown", "click"] as const;
    for (const type of presses) {
      drawing.addEventListener(type, press as EventListener, { capture: true });
    }
    drawing.addEventListener("pointermove", over, { capture: true });
    drawing.addEventListener("pointerleave", out);
    return () => {
      for (const type of presses) {
        drawing.removeEventListener(type, press as EventListener, {
          capture: true,
        });
      }
      drawing.removeEventListener("pointermove", over, { capture: true });
      drawing.removeEventListener("pointerleave", out);
      this.#marks.mark(null);
      this.#marks.hover(null);
    };
  };

  /** Which traced element `el` is. */
  #kindOf(el: Element): Traced | null {
    if (el.matches('[data-slot="option"]')) {
      return "tile";
    }
    return el.matches("button[data-again]") ? "retry" : null;
  }

  /**
   * Rung `rung` of `ladder` chosen: read while the page would read and
   * trace it (`wait` ms; null holds the read until another click), then
   * answered with the fixture's trace on the element's own measures, the
   * marks standing on it at once.
   */
  choose(
    ladder: Element[],
    rung: number,
    ask: number,
    wait: number | null = READ_MS
  ) {
    const el = ladder[rung];
    if (!(el && stampOf(el))) {
      this.#deps.hear({
        type: TUNE_SELECTED,
        ask,
        refusal: { code: "no-stamp", words: UNTRACED, offers: [], pin: "" },
      });
      return;
    }
    this.#reads += 1;
    const mine = this.#reads;
    const name = nameOf(el);
    this.#marks.reading({ el, name });
    this.#deps.hear({ type: TUNE_READING, ask, name });
    const answer = () => {
      if (mine !== this.#reads) {
        return;
      }
      const kind = this.#kindOf(el);
      if (!kind) {
        this.#marks.reading(null);
        this.#deps.hear({
          type: TUNE_SELECTED,
          ask,
          refusal: { code: "no-trace", words: UNTRACED, offers: [], pin: "" },
        });
        return;
      }
      this.#ids += 1;
      const id = `${kind}-${this.#ids}`;
      const traced = readAgain(
        kind === "tile" ? optionTile() : retryChange(),
        this.#keptOf[kind]
      );
      const one: Chosen = { el, kind, ladder, rung, selection: traced };
      one.selection = this.#measured(one, {
        ...traced,
        id,
        name,
        ladder: { parent: rung < ladder.length - 1, child: rung > 0 },
      });
      this.#chosen.set(id, one);
      this.#last = one;
      // The marks stand on the element read at once; the panel's mark, said as it hears the selection, fills in what a change moves.
      this.#marked = id;
      this.#marks.mark({
        el,
        name,
        tag: "",
        grips: { across: "", down: "", corner: "" },
        reach: [],
      });
      this.#deps.hear({ type: TUNE_SELECTED, ask, selection: one.selection });
    };
    if (wait === null) {
      return;
    }
    if (wait > 0) {
      setTimeout(answer, wait);
    } else {
      answer();
    }
  }

  /** Element `id` read again, or its parent or child chosen. */
  #select(message: Record<string, unknown>) {
    const ask = Number(message.ask);
    const one =
      typeof message.id === "string" ? this.#chosen.get(message.id) : null;
    if (!one) {
      return;
    }
    const { rung, ladder } = one;
    const { step } = message;
    if (step === "parent" && rung < ladder.length - 1) {
      this.choose(ladder, rung + 1, ask);
    } else if (step === "child" && rung > 0) {
      this.choose(ladder, rung - 1, ask);
    } else {
      this.choose(ladder, rung, ask);
    }
  }

  /** Who a scope moves: every element of the drawing its line draws (the drawing holds no other use of the place). */
  #reachOf(el: Element): Element[] {
    const stamp = stampOf(el);
    const frame = el.closest("[data-cawco-story]") ?? document.body;
    if (!stamp) {
      return [el];
    }
    return [...frame.querySelectorAll("*")].filter((each) => {
      const other = stampOf(each);
      return (
        other !== null &&
        other.file === stamp.file &&
        other.line === stamp.line &&
        other.column === stamp.column
      );
    });
  }

  /** The tokens that are a whole `font` (a type role), drawn as one. */
  readonly #wholeFont = new Set<string>();

  /**
   * Each step's value where `el` resolves it, read off a probe inside it as
   * the overlay reads it (tune.ts `stepValue`): a type role is tried as a
   * whole `font`, then as a `font-size`; a figure's steps stand in order of
   * their figure.
   */
  #resolve(el: Element, property: TuneProperty, steps: TuneStep[]) {
    // A wrap holding a sentinel the child inherits: a token that is no value of the property leaves the child on it.
    const wrap = document.createElement("span");
    const child = document.createElement("span");
    wrap.style.cssText =
      "position:absolute;inset:0;inline-size:0;block-size:0;overflow:hidden;visibility:hidden";
    wrap.append(child);
    el.append(wrap);
    const read = (name: string) =>
      getComputedStyle(child).getPropertyValue(name);
    const stepValue = (token: string): string => {
      child.style.cssText = "display:block";
      if (property === "font-size") {
        wrap.style.setProperty("font-size", SENTINEL_SIZE);
        for (const name of ["font", "font-size"]) {
          child.style.setProperty(name, `var(${token})`);
          if (read("font-size") !== SENTINEL_SIZE) {
            if (name === "font") {
              this.#wholeFont.add(token);
            }
            return read("font-size");
          }
          child.style.removeProperty(name);
        }
        return "";
      }
      const longhand =
        property === "padding" || property === "margin"
          ? `${property}-top`
          : LONGHAND[property](property === "gap" ? "row" : "top-left");
      child.style.setProperty(longhand, `var(${token})`);
      return read(longhand);
    };
    const values = steps.map((one) => ({
      ...one,
      value: stepValue(one.token),
    }));
    wrap.remove();
    return property === "color"
      ? values
      : values.sort(
          (a, b) =>
            (Number.parseFloat(a.value) || Number.POSITIVE_INFINITY) -
            (Number.parseFloat(b.value) || Number.POSITIVE_INFINITY)
        );
  }

  /** The trace's answer on the element's own measures: each step resolved on it, each value as it computes, each reach counted on the drawing. */
  #measured(one: Chosen, selection: TuneSelection): TuneSelection {
    const style = getComputedStyle(one.el);
    const reach = this.#reachOf(one.el);
    const counted = (scope: TuneReach): TuneReach =>
      scope.writable
        ? {
            ...scope,
            sources: scope.sources.map((source) => ({
              ...source,
              here: reach.length,
              graph: reach.length,
            })),
          }
        : scope;
    return {
      ...selection,
      properties: selection.properties.map((read) => ({
        ...read,
        steps: this.#resolve(one.el, read.property, read.steps),
        parts: read.parts.map((part): TunePart => ({
          ...part,
          value:
            style.getPropertyValue(
              LONGHAND[read.property](part.sides[0] ?? "top")
            ) || part.value,
          scopes: {
            line: counted(part.scopes.line),
            every: counted(part.scopes.every),
          },
        })),
      })),
    };
  }

  /* Drawing ------------------------------------------------------------ */

  /** Each element's longhands as it stands: what a keep wrote, then what is drawn over it. */
  #paint(els: Iterable<Element>) {
    const drawnOn = new Map<Element, Record<string, string>>();
    for (const list of this.#drawn.values()) {
      for (const one of list) {
        for (const el of one.els) {
          drawnOn.set(el, { ...drawnOn.get(el), ...one.styles });
        }
      }
    }
    for (const el of els) {
      if (!(el instanceof HTMLElement || el instanceof SVGElement)) {
        continue;
      }
      for (const longhand of LONGHANDS) {
        el.style.removeProperty(longhand);
      }
      for (const [longhand, value] of Object.entries({
        ...this.#written.get(el),
        ...drawnOn.get(el),
      })) {
        el.style.setProperty(longhand, value);
      }
    }
  }

  #preview(id: string, ask: number, changes: TuneChange[]) {
    const one = this.#chosen.get(id);
    if (!one) {
      return;
    }
    const was = this.#drawn.get(id) ?? [];
    const reach = this.#reachOf(one.el);
    const next = changes.map((change) => ({
      change,
      els: reach,
      styles: Object.fromEntries(
        change.sides.map((side) => [
          change.property === "font-size" && this.#wholeFont.has(change.step)
            ? "font"
            : LONGHAND[change.property](side),
          `var(${change.step})`,
        ])
      ),
    }));
    this.#drawn.set(id, next);
    this.#paint(new Set([...was, ...next].flatMap((each) => each.els)));
    queueMicrotask(() =>
      this.#deps.hear({ type: TUNE_PREVIEWED, ask, id, failed: [] })
    );
  }

  #undraw(id: string) {
    const was = this.#drawn.get(id);
    this.#drawn.delete(id);
    if (was) {
      this.#paint(new Set(was.flatMap((each) => each.els)));
    }
  }

  /** The drawn change of a place and step, with the part it is of. */
  #findDrawn(at: string, token: string) {
    for (const [id, list] of this.#drawn) {
      const one = this.#chosen.get(id);
      for (const { change } of list) {
        const read = one?.selection.properties.find(
          (each) => each.property === change.property
        );
        const part = read?.parts.find(
          (each) => each.sides.join() === change.sides.join()
        );
        const scope = part?.scopes[change.scope as TuneScope];
        const source =
          scope?.writable === true ? scope.sources[change.source] : undefined;
        const step = read?.steps.find((each) => each.token === token);
        if (change.step === token && source?.at === at && part && step) {
          return { change, part, step };
        }
      }
    }
    return null;
  }

  #mark(said: TuneMark) {
    const one = said.id ? this.#chosen.get(said.id) : undefined;
    this.#marked = one ? (said.id ?? null) : null;
    if (!one) {
      this.#marks.mark(null);
      return;
    }
    this.#marks.mark({
      el: one.el,
      name: one.selection.name,
      tag: said.tag,
      grips: said.grips,
      reach: said.outline ? this.#reachOf(one.el) : [],
    });
  }

  /** A keep's changes written: they stand on the elements as written, the page's check finds every one carrying them, and the element is read again on them. */
  #kept(id: string, ask: number, changes: TuneChange[]) {
    const one = this.#chosen.get(id);
    const drawn = this.#drawn.get(id) ?? [];
    for (const each of drawn) {
      if (
        changes.some(
          (kept) =>
            kept.property === each.change.property &&
            kept.sides.join() === each.change.sides.join() &&
            kept.step === each.change.step
        )
      ) {
        for (const el of each.els) {
          this.#written.set(el, { ...this.#written.get(el), ...each.styles });
        }
      }
    }
    if (one) {
      this.#keptOf[one.kind] = [
        ...this.#keptOf[one.kind].filter(
          (was) =>
            !changes.some(
              (kept) =>
                kept.property === was.property &&
                kept.sides.join() === was.sides.join()
            )
        ),
        ...changes,
      ];
    }
    setTimeout(() => {
      this.#deps.hear({
        type: TUNE_CHECKED,
        ask,
        id,
        unseen: false,
        held: changes.map((change) => ({ change, held: true, missed: 0 })),
      });
    }, 0);
  }

  /** The element the story opens on, as a click on it chooses it (`kind`: the chosen tile, or Retry change), answered at once or after `wait`. */
  chooseFirst(drawing: HTMLElement, kind: Traced, wait: number | null = 0) {
    const el =
      kind === "tile"
        ? drawing.querySelector('[data-slot="option"][aria-checked="true"]')
        : [...drawing.querySelectorAll("button")].find(
            (each) => this.#kindOf(each) === "retry"
          );
    if (!el) {
      return;
    }
    const ladder = ladderOf(el);
    this.choose(ladder, Math.max(0, ladder.indexOf(el)), 0, wait);
  }
}
