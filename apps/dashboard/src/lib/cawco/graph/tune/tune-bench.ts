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
  arbitraryClassOf,
  emptyGripStates,
  isColorProperty,
  isRemoveStep,
  manualValueOf,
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
  type TuneKeep,
  type TuneMark,
  type TunePart,
  type TuneProperty,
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
  pickRung,
  stampOf,
} from "@cawco/preview/overlay/tune-choose";
import { tuneMarks } from "@cawco/preview/overlay/tune-marks";
import {
  benchElement,
  optionTile,
  railBadge,
  railRow,
  readAgain,
  retryChange,
} from "./tune-fixtures";

/** Instant selection on the bench (the `Reading` story explicitly holds with `wait = null`). */
const READ_MS = 0;
/** How long a keep takes the stage host to write, ms. Ours: a splice and its re-read on Save's path. */
const KEEP_MS = 700;
/** Temporary attribute enabling slow-token ease-out transitions on tuned elements during live previews. */
const GLIDE_ATTR = "data-cawco-tune-glide";
const GLIDE_MS = 380;
const GLIDE_PROPS = [
  "padding",
  "margin",
  "gap",
  "border-radius",
  "font-size",
  "line-height",
  "color",
  "background-color",
  "border-width",
  "border-color",
  "outline-width",
  "outline-color",
  "box-shadow",
];
const GLIDE_CSS = `[${GLIDE_ATTR}]{transition:${GLIDE_PROPS.map((prop) => `${prop} var(--duration-slow) var(--ease-out)`).join(",")}!important}@media (prefers-reduced-motion:reduce){[${GLIDE_ATTR}]{transition:none!important}}`;

/** The longhands each side of a property is drawn on. */
const LONGHAND: Record<TuneProperty, (side: TuneSide) => string> = {
  padding: (side) => `padding-${side}`,
  margin: (side) => `margin-${side}`,
  gap: (side) => `${side}-gap`,
  radius: (side) => `border-${side}-radius`,
  "font-size": () => "font-size",
  color: () => "color",
  "background-color": () => "background-color",
  "border-width": (side) =>
    side === "all" ? "border-top-width" : `border-${side}-width`,
  "border-color": (side) =>
    side === "all" ? "border-top-color" : `border-${side}-color`,
  "outline-width": () => "outline-width",
  "outline-color": () => "outline-color",
  "box-shadow": () => "box-shadow",
};
/** The class a written step is, by property and field: `px-items`, `rounded-md`. */
const CLASS_OF: Record<string, string> = {
  "padding:x": "px-",
  "padding:y": "py-",
  "margin:all": "m-",
  "gap:all": "gap-",
  "radius:all": "rounded-",
  "font-size:all": "type-",
  "color:all": "text-",
  "background-color:all": "bg-",
  "border-width:all": "border-",
  "border-color:all": "border-",
  "outline-width:all": "outline-",
  "outline-color:all": "outline-",
  "box-shadow:all": "shadow-",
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
  "background-color",
  "border-style",
  ...["top", "right", "bottom", "left"].flatMap((side) => [
    `border-${side}-width`,
    `border-${side}-color`,
  ]),
  "outline-style",
  "outline-width",
  "outline-color",
  "box-shadow",
];

/** Which element a chosen one is: a pre-traced fixture or any live-measured element on the bench. */
type Traced = "tile" | "retry" | "badge" | "row" | "any";
interface Chosen {
  el: Element;
  keptKey: string;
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
  /** What each element's keeps wrote: it is read again standing on them. */
  readonly #keptOf = new Map<string, TuneChange[]>();
  /** The element chosen last: a double-click inside it steps one in. */
  #last: Chosen | null = null;
  #glideStyle: HTMLStyleElement | null = null;
  readonly #glideTimers = new Map<Element, ReturnType<typeof setTimeout>>();

  constructor(deps: TuneBenchDeps) {
    this.#deps = deps;
    this.#marks = tuneMarks(deps.shadow, (action) => {
      if (this.#marked) {
        deps.hear({ type: TUNE_GRIP, id: this.#marked, ...action });
      }
    });
  }

  destroy() {
    this.#clearGlide();
    this.#glideStyle?.remove();
    this.#glideStyle = null;
    this.#marks.destroy();
  }

  #glide(els: Iterable<Element>) {
    if (!this.#glideStyle) {
      this.#glideStyle = document.createElement("style");
      this.#glideStyle.dataset.cawcoTuneSheet = "";
      this.#glideStyle.textContent = GLIDE_CSS;
      document.head.append(this.#glideStyle);
    }
    const fresh: Element[] = [];
    for (const el of els) {
      if (!el.hasAttribute(GLIDE_ATTR)) {
        el.setAttribute(GLIDE_ATTR, "");
        fresh.push(el);
      }
      const prev = this.#glideTimers.get(el);
      if (prev) {
        clearTimeout(prev);
      }
      this.#glideTimers.set(
        el,
        setTimeout(() => {
          el.removeAttribute(GLIDE_ATTR);
          this.#glideTimers.delete(el);
        }, GLIDE_MS)
      );
    }
    for (const el of fresh) {
      el.getBoundingClientRect();
    }
  }

  #clearGlide() {
    for (const [el, timer] of this.#glideTimers) {
      clearTimeout(timer);
      el.removeAttribute(GLIDE_ATTR);
    }
    this.#glideTimers.clear();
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
      const { change, part, step, raw } = found;
      const [file = at, line = "0"] = at.split(":");
      const to =
        raw === null
          ? `${CLASS_OF[`${change.property}:${part.field}`] ?? ""}${step?.name ?? ""}`
          : (arbitraryClassOf(change.property, change.sides, raw) ?? raw);
      tuned.push({
        file,
        lines: { from: Number(line), to: Number(line) },
        property: change.property,
        sides: change.sides,
        scope: change.scope,
        from: part.set,
        to,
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
      if (target === drawing || ladder.length === 0) {
        this.#last = null;
        this.#marks.mark(null);
        this.#deps.hear({ type: TUNE_SELECTED, ask: 0, selection: null });
        return;
      }
      this.choose(ladder, pickRung(ladder, this.#last?.el ?? null, event), 0);
    };
    let lastTarget: Element | null = null;
    let deepSelect = false;
    const updateHover = (target: Element | null) => {
      const ladder = target ? ladderOf(target) : [];
      const rung = deepSelect ? 0 : meantRung(ladder);
      this.#marks.hover(ladder[rung] ?? null);
    };
    const over = (event: PointerEvent) => {
      if (!this.#pick.on) {
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      const nextDeep = event.metaKey || event.ctrlKey;
      if (target === lastTarget && nextDeep === deepSelect) {
        return;
      }
      lastTarget = target;
      deepSelect = nextDeep;
      updateHover(target);
    };
    const onModifier = (event: KeyboardEvent) => {
      if (!this.#pick.on || (event.key !== "Meta" && event.key !== "Control")) {
        return;
      }
      const nextDeep = event.metaKey || event.ctrlKey;
      if (nextDeep !== deepSelect) {
        deepSelect = nextDeep;
        updateHover(lastTarget);
      }
    };
    const onBlur = () => {
      if (deepSelect) {
        deepSelect = false;
        if (this.#pick.on) {
          updateHover(lastTarget);
        }
      }
    };
    const out = () => {
      lastTarget = null;
      this.#marks.hover(null);
    };
    const presses = ["pointerdown", "mousedown", "click"] as const;
    for (const type of presses) {
      drawing.addEventListener(type, press as EventListener, { capture: true });
    }
    drawing.addEventListener("pointermove", over, { capture: true });
    drawing.addEventListener("pointerleave", out);
    window.addEventListener("keydown", onModifier, { capture: true });
    window.addEventListener("keyup", onModifier, { capture: true });
    window.addEventListener("blur", onBlur);
    return () => {
      for (const type of presses) {
        drawing.removeEventListener(type, press as EventListener, {
          capture: true,
        });
      }
      drawing.removeEventListener("pointermove", over, { capture: true });
      drawing.removeEventListener("pointerleave", out);
      window.removeEventListener("keydown", onModifier, { capture: true });
      window.removeEventListener("keyup", onModifier, { capture: true });
      window.removeEventListener("blur", onBlur);
      this.#marks.mark(null);
      this.#marks.hover(null);
    };
  };

  /** Which element `el` is: a fixture trace or any live-measured element on the drawing. */
  #kindOf(el: Element): Traced {
    if (el.matches('[data-slot="option"]')) {
      return "tile";
    }
    if (el.matches('[data-slot="badge"]')) {
      return "badge";
    }
    if (el.matches("a.session-row-row")) {
      return "row";
    }
    return el.matches("button[data-again]") ? "retry" : "any";
  }

  /**
   * Rung `rung` of `ladder` chosen: read immediately (or held when `wait` is
   * null for the Reading story), answered with the fixture or live-measured
   * trace on the element's own measures, the marks standing on it at once.
   */
  choose(
    ladder: Element[],
    rung: number,
    ask: number,
    wait: number | null = READ_MS
  ) {
    const el = ladder[rung];
    if (!el) {
      return;
    }
    this.#clearGlide();
    this.#reads += 1;
    const mine = this.#reads;
    const name = nameOf(el);
    // As the overlay does: the outline and handles drawn at once, the values when read.
    this.#marked = null;
    this.#marks.mark({
      el,
      name,
      tag: "",
      scope: "line",
      grips: emptyGripStates(),
      reach: [],
    });
    this.#deps.hear({ type: TUNE_READING, ask, name });
    const answer = () => {
      if (mine !== this.#reads) {
        return;
      }
      const kind = this.#kindOf(el);
      const stamp = stampOf(el);
      const at = stamp
        ? `${stamp.file}:${stamp.line}`
        : `stage/${el.tagName.toLowerCase()}:1`;
      const keptKey = kind === "any" ? `${at}:${stamp?.column ?? name}` : kind;
      this.#ids += 1;
      const id = `${kind}-${this.#ids}`;
      let base: TuneSelection;
      if (kind === "tile") {
        base = optionTile();
      } else if (kind === "retry") {
        base = retryChange();
      } else if (kind === "badge") {
        base = railBadge(id, name, at);
      } else if (kind === "row") {
        base = railRow(id, name, at);
      } else {
        base = benchElement(id, name, at);
      }
      const traced = readAgain(base, this.#keptOf.get(keptKey) ?? []);
      const one: Chosen = {
        el,
        keptKey,
        kind,
        ladder,
        rung,
        selection: traced,
      };
      one.selection = this.#measured(one, {
        ...traced,
        id,
        name,
        ladder: { parent: rung < ladder.length - 1, child: rung > 0 },
      });
      this.#chosen.set(id, one);
      this.#last = one;
      // The marks stand on the element since the click; the panel's mark, said as it hears the selection, fills in what a change moves.
      this.#marked = id;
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

  #probeStep(
    wrap: HTMLSpanElement,
    child: HTMLSpanElement,
    property: TuneProperty,
    token: string
  ): string {
    const read = (name: string) =>
      getComputedStyle(child).getPropertyValue(name);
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
    let side: TuneSide = "top";
    if (property === "gap") {
      side = "row";
    } else if (property === "radius") {
      side = "top-left";
    }
    const longhand = LONGHAND[property](side);
    if (property === "border-width") {
      child.style.setProperty("border-top-style", "solid");
    } else if (property === "outline-width") {
      child.style.setProperty("outline-style", "solid");
    }
    child.style.setProperty(longhand, `var(${token})`);
    return read(longhand);
  }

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
    const values = steps.map((one) => ({
      ...one,
      value: this.#probeStep(wrap, child, property, one.token),
    }));
    wrap.remove();
    return isColorProperty(property) || property === "box-shadow"
      ? values
      : values.sort(
          (a, b) =>
            (Number.parseFloat(a.value) || Number.POSITIVE_INFINITY) -
            (Number.parseFloat(b.value) || Number.POSITIVE_INFINITY)
        );
  }

  /** Matches a live computed style against resolved steps for generic bench elements. */
  #matchStep(
    property: TuneProperty,
    field: string,
    value: string,
    steps: TuneStep[]
  ): { off: string | null; set: string; step: string | null } {
    const prefix = CLASS_OF[`${property}:${field}`] ?? "";
    if (isColorProperty(property) || property === "box-shadow") {
      const exact = steps.find((one) => one.value === value);
      return exact
        ? { step: exact.token, set: `${prefix}${exact.name}`, off: null }
        : { step: null, set: value, off: null };
    }
    const px = Number.parseFloat(value);
    if (!Number.isFinite(px) || px <= 0) {
      return { step: null, set: `${prefix}0`, off: "0" };
    }
    let best: TuneStep | null = null;
    let bestDiff = 1.25;
    for (const candidate of steps) {
      const candPx = Number.parseFloat(candidate.value);
      const diff = Math.abs(candPx - px);
      if (Number.isFinite(candPx) && diff <= bestDiff) {
        bestDiff = diff;
        best = candidate;
      }
    }
    if (best) {
      return { step: best.token, set: `${prefix}${best.name}`, off: null };
    }
    const rounded = `${Math.round(px * 100) / 100}px`;
    return { step: null, set: rounded, off: rounded };
  }

  /** The trace's answer on the element's own measures: each step resolved on it, each value as it computes. */
  #measured(one: Chosen, selection: TuneSelection): TuneSelection {
    const style = getComputedStyle(one.el);
    return {
      ...selection,
      properties: selection.properties.map((read) => {
        const steps = this.#resolve(one.el, read.property, read.steps);
        return {
          ...read,
          steps,
          parts: read.parts.map((part): TunePart => {
            const sideValue = (side: TuneSide) => {
              const raw =
                style.getPropertyValue(LONGHAND[read.property](side)) ||
                part.value;
              return read.property === "gap" && raw === "normal" ? "0px" : raw;
            };
            const groups = new Map<string, TuneSide[]>();
            for (const side of part.sides) {
              const at = sideValue(side);
              groups.set(at, [...(groups.get(at) ?? []), side]);
            }
            const each = [...groups].map(([at, sides]) => ({
              sides,
              value: at,
            }));
            const value =
              each.length > 1
                ? part.sides.map(sideValue).join(" ")
                : (each[0]?.value ?? part.value);
            const matched =
              one.kind === "any" && part.step === null && each.length === 1
                ? this.#matchStep(read.property, part.field, value, steps)
                : null;
            return {
              ...part,
              each,
              value,
              ...(matched ?? {}),
            };
          }),
        };
      }),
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

  /** Clamps huge preview radii (e.g. --radius-pill = 999px) to half the box's minor axis so CSS transitions animate symmetrically in both directions. */
  #previewValue(one: Chosen, reach: Element[], change: TuneChange): string {
    const raw = manualValueOf(change.step);
    const fallback = raw ?? `var(${change.step})`;
    if (change.property !== "radius" || reach.length === 0) {
      return fallback;
    }
    const resolved =
      raw ??
      one.selection.properties
        .find((each) => each.property === "radius")
        ?.steps.find((each) => each.token === change.step)?.value ??
      "";
    const px = Number.parseFloat(resolved);
    if (!Number.isFinite(px)) {
      return fallback;
    }
    const maxR = Math.max(
      1,
      ...reach.map((el) =>
        Math.ceil(Math.min(el.clientWidth, el.clientHeight) / 2)
      )
    );
    return px > maxR ? `${maxR}px` : fallback;
  }

  #preview(id: string, ask: number, changes: TuneChange[]) {
    const one = this.#chosen.get(id);
    if (!one) {
      return;
    }
    const was = this.#drawn.get(id) ?? [];
    const reach = this.#reachOf(one.el);
    const next = changes.map((change) => {
      const raw = manualValueOf(change.step);
      const value = this.#previewValue(one, reach, change);
      const styles = Object.fromEntries(
        change.sides.map((side) => [
          raw === null &&
          change.property === "font-size" &&
          this.#wholeFont.has(change.step)
            ? "font"
            : LONGHAND[change.property](side),
          value,
        ])
      );
      const nonZero = Number.parseFloat(value) > 0;
      if (change.property === "border-width" && nonZero) {
        styles["border-style"] = "solid";
      } else if (change.property === "outline-width" && nonZero) {
        styles["outline-style"] = "solid";
      }
      return { change, els: reach, styles };
    });
    this.#drawn.set(id, next);
    const affected = new Set([...was, ...next].flatMap((each) => each.els));
    this.#glide(affected);
    this.#paint(affected);
    queueMicrotask(() =>
      this.#deps.hear({
        type: TUNE_PREVIEWED,
        ask,
        id,
        failed: [],
        moves: this.#writesAll(one, changes) ? reach.length : null,
        still: [],
      })
    );
  }

  /** Whether changes wait and Tune writes every one itself: who they move is known then, as the page knows it. */
  #writesAll(one: Chosen, changes: TuneChange[]): boolean {
    return (
      changes.length > 0 &&
      changes.every((change) =>
        one.selection.properties
          .find((read) => read.property === change.property)
          ?.parts.some((part) => {
            const offers = isRemoveStep(change.step)
              ? part.offers.remove
              : part.offers.change;
            return (
              part.sides.join() === change.sides.join() &&
              offers[change.scope]?.kind === "write"
            );
          })
      )
    );
  }

  #undraw(id: string) {
    const was = this.#drawn.get(id);
    this.#drawn.delete(id);
    if (was) {
      const affected = new Set(was.flatMap((each) => each.els));
      this.#glide(affected);
      this.#paint(affected);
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
        const source =
          part?.offers.change[change.scope as TuneScope].sources[change.source];
        const step = read?.steps.find((each) => each.token === token) ?? null;
        const raw = manualValueOf(token);
        if (
          change.step === token &&
          source?.at === at &&
          part &&
          (step || raw !== null)
        ) {
          return { change, part, step, raw };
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
      scope: said.scope,
      grips: said.grips,
      reach: said.outline ? this.#reachOf(one.el) : [],
    });
  }

  /** A keep's changes written: they stand on the elements as written, the page's check finds every one carrying them, and the element is read again on them. */
  #kept(id: string, ask: number, changes: TuneChange[]) {
    this.#clearGlide();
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
        const raw = manualValueOf(each.change.step);
        const realStyles =
          each.change.property === "radius"
            ? Object.fromEntries(
                each.change.sides.map((side) => [
                  LONGHAND.radius(side),
                  raw ?? `var(${each.change.step})`,
                ])
              )
            : each.styles;
        for (const el of each.els) {
          this.#written.set(el, { ...this.#written.get(el), ...realStyles });
        }
      }
    }
    if (one) {
      const prior = this.#keptOf.get(one.keptKey) ?? [];
      this.#keptOf.set(one.keptKey, [
        ...prior.filter(
          (was) =>
            !changes.some(
              (kept) =>
                kept.property === was.property &&
                kept.sides.join() === was.sides.join()
            )
        ),
        ...changes,
      ]);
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
  chooseFirst(
    drawing: HTMLElement,
    kind: "tile" | "retry" | "badge" | "row",
    wait: number | null = 0
  ) {
    const FIRST = {
      tile: '[data-slot="option"][aria-checked="true"]',
      badge: '[data-slot="badge"]',
      row: "a.session-row-row",
    } as const;
    const el =
      kind === "retry"
        ? [...drawing.querySelectorAll("button")].find(
            (each) => this.#kindOf(each) === "retry"
          )
        : drawing.querySelector(FIRST[kind]);
    if (!el) {
      return;
    }
    const ladder = ladderOf(el);
    this.choose(ladder, Math.max(0, ladder.indexOf(el)), 0, wait);
  }
}
