/**
 * The composer grown upward out of its pill: the shape the recall wheel
 * rolls in, and the one row that says a queued message is being edited. It
 * is drawn behind the pill, absolutely, so the transcript above never moves,
 * and while it stands the pill's own surface steps aside: the grown shape is
 * the composer.
 *
 * It grows as one piece: the whole pill rises at full width from its top
 * edge, evenly across it, its top corners rounding all the way; then its
 * shoulders curve in, by at most `taperRows` rows' worth however tall it
 * stands. What stands in it (the wheel's rows, the editing row) is clipped
 * to it, so it comes up out of the pill with the shape and folds back into
 * it. The wheel's rows stand inside its sides at their height (`inset`).
 *
 * It is the pill grown, on the ladder as the pill stands (ui/dock-shell):
 * its ground the step above the surface it stands over (`--ground-up`,
 * solid), its edge the edge rule's ring (`--edge-ink`), which stays while
 * the field has keyboard focus (the grown composer draws no ring), and its
 * drop the edge rule's in-flow shadows (a contact and a step), never a
 * float's deeper drop.
 *
 * The room over its top row is where a wheel row rolling past it goes out of
 * sight (RecallWheel). The wheel's shape is solid to its edge (`fade:
 * false`), so nothing behind it shows through; the queued edit's row fades
 * its top.
 *
 * Its drop comes in once it stands still, and is drawn once: a copy of the
 * outline under it with the shadow fixed. Folding, the copy shrinks with the
 * shape and fades out by a compositor animation (transform and opacity), so
 * no frame of the fold redraws a shadow.
 *
 * It is drawn as two layers cut to it (`Outline`): its ground, the
 * outline's inside, and its edge, the 1px band an SVG stroke of 1px draws
 * centred on the outline. A morph is their cuts' keyframes, worked out once
 * as it starts, one a frame, and handed to the engine (Web Animations), as
 * are the cuts of what stands in it: no frame of it runs a script, lays the
 * page out or writes a style. Drawn a frame at a time from a script, the
 * outline's path, its box's height and its rows' cuts written each frame, a
 * question card's growth laid the page out every frame and the reads after
 * it (the card's height, the transcript's pin) forced it again: WebKit's
 * frames at 4x 119ms at p95 and 367ms at worst (phone bench, 2026-12-04).
 *
 * Every size is measured once, before it is made (`measureShape`); a frame
 * only writes.
 *
 * A parked ask grows the same shape to hold its card (Composer): its sides
 * rise straight (`taper: false`), since nothing in it leans back, and its
 * top is solid to the edge (`fade: false`), since its first line is the
 * ask's title, not an oldest row going out of sight.
 *
 * A hand may draw that card's shape part-folded (`sink`): its top as far
 * below where it stands as the hand has pulled the card, its foot on the
 * pill, cut by transform and clip as a glide is ({@link GrownShape.glideBase}),
 * so a move lays nothing out. Whatever takes the shape next (a fold, a new
 * height) starts from where the hand left it.
 *
 * The composer's canvas may stand wider than the pill (`wide`): its top
 * reaches past the pill's edges by `wide.left` and `wide.right`: each side
 * steps out from the pill's edge over the pill's upper side, so the canvas
 * stands whole on the pill's top and its shoulders meet the pill's edges,
 * the step growing with the shoulders. The outline is drawn past the
 * shell's box (its layers stand past it), so nothing else moves. The wheel never
 * widens, so `inset` reads the pill's width.
 */
import {
  easeDrawer,
  easingOf,
  motionOk,
} from "#lib/platform/motion/curves.svelte.js";
import { FRAME } from "#lib/platform/motion/edge-cut.js";
import type { GrowChange } from "#lib/platform/motion/grow-cut.js";
import { castFilter } from "#lib/platform/motion/ladder-cast.js";
import { type Sample, sampleAt, spring } from "#lib/platform/motion/spring.js";

/** How far the shoulders curve in for each row of height, as a share of the width. */
const TAPER = 0.022;
/** Points sampled along each curve of a side, for `inset`. */
const SAMPLES = 48;
/** Keyframes the drop's fold is sampled at, off the outline's own height. */
const DROP_STEPS = 12;

/** The composer's sizes, read once before anything is written. */
export interface ShapeSize {
  /** The pill's height: the shape's foot. */
  base: number;
  /** The room left over the top row, grown, for its fade. */
  headroom: number;
  /** The pill's corner radius. */
  r: number;
  /** One wheel row: the field's one-line height. */
  row: number;
  w: number;
}

/** A box the shape cuts, placed off the shell's inline start and foot. */
export interface ClipBox {
  bottom: number;
  height: number;
  left: number;
}

type Map2 = (x: number, y: number) => string;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far a glide's cuts leave the outline open on their other sides: past its stroke and its wide top. */
const OPEN = "-4096px";
/** What stands in a shape whose top moves by transform is cut where the pill begins, and nowhere else. */
const PILL_CUT = `inset(${OPEN} ${OPEN} 0px ${OPEN})`;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
/** Half the edge's width: the band an SVG stroke of 1px draws either side of the outline. */
const HALF_EDGE = 0.5;
/** How far an outline's layer stands past its box on every side, past the edge's outer half. */
const SPILL = 1;

/**
 * The outline and its drop behind the pill, as utilities (Tailwind scans this
 * file): on the shell's foot, as wide as it. Not standing (`data-settled`),
 * the drop is not drawn at all; while the wheel is up (the shell's
 * `data-rolling`) the outline's ground takes a press and never pans the
 * page: its cut is its hit area.
 */
const SVG_NS = "http://www.w3.org/2000/svg";

const LAYER =
  "absolute z-1 inset-x-0 bottom-0 pointer-events-none [&>svg]:block [&>svg]:size-full [&>svg]:overflow-visible";

/** One of an outline's two layers: a box past the outline's on every side, cut to its part. */
const CUT = "absolute pointer-events-none";

let made = 0;

/** Where the shape stands: how far it has grown, how far over the pill it reaches, and the pill's height. */
interface Pose {
  base: number;
  ext: number;
  open: number;
}

/**
 * A morph in flight: where it stands `t` of the way through its time
 * (`poseAt`), its length, its animations, its cue's wait, where it lands
 * and its landing.
 */
interface Morph {
  cue: ReturnType<typeof setTimeout> | undefined;
  land: () => void;
  ms: number;
  poseAt: (t: number) => Pose;
  runs: Animation[];
  /** Where it lands. */
  to: Pose;
}

/**
 * A shape a hand holds lowered: how far below where it stands its top is
 * drawn (above, less than 0), how much taller than it stands it is laid out
 * (the room a pull up draws it in), and the spring that moves it, let go.
 */
interface Sunk {
  at: number;
  run: { path: Sample[]; runs: Animation[]; target: number } | null;
  slack: number;
}

/** One picture of a copy of the outline: each layer's cut and ground, and the box's height. */
interface Drawn {
  edge: { background: string; clipPath: string };
  ground: { background: string; clipPath: string };
  height: number;
}

/**
 * A copy of the outline, as two layers in a box on the shell's foot: its
 * ground (`--ground-up`), cut to the outline, and over it its edge
 * (`--edge-ink`), cut to the band an SVG stroke of 1px draws on the outline
 * (the outline's path half a pixel out, with it half a pixel in, `evenodd`).
 * The edge is translucent, so the band's inner half stands over the ground
 * and its outer half over what is behind, as a stroke over a fill. A
 * fading shape's two grounds fade at its top as the outline's two
 * gradients did, in px off the shape's top.
 */
class Outline {
  readonly box: HTMLDivElement;
  readonly #ground: HTMLDivElement;
  readonly #edge: HTMLDivElement;
  #runs: Animation[] = [];

  constructor(className: string, slot: string, ground = "") {
    this.box = document.createElement("div");
    this.box.className = className;
    this.box.setAttribute("data-slot", slot);
    this.box.setAttribute("aria-hidden", "true");
    this.#ground = document.createElement("div");
    this.#ground.className = `${CUT} ${ground}`;
    this.#edge = document.createElement("div");
    this.#edge.className = CUT;
    this.box.append(this.#ground, this.#edge);
  }

  /** The layers stand past the box by `left`, `right` and `SPILL`, so the outline drawn past it is in them. */
  place(left: number, right: number): void {
    for (const el of [this.#ground, this.#edge]) {
      el.style.inset = `-${SPILL}px -${right}px -${SPILL}px -${left}px`;
    }
  }

  /** Drawn still, as `drawn` says. */
  draw(drawn: Drawn): void {
    this.stop();
    this.box.style.height = `${drawn.height}px`;
    for (const [el, part] of [
      [this.#ground, drawn.ground],
      [this.#edge, drawn.edge],
    ] as const) {
      el.style.clipPath = part.clipPath;
      el.style.background = part.background;
    }
  }

  /**
   * Moved through `frames`, one a frame over `ms` (their offsets their
   * own), in a box as tall as the tallest: the engine runs them. A ground
   * that does not change (a solid one) is written once, not keyframed.
   */
  play(
    frames: (Drawn & { offset: number })[],
    timing: KeyframeAnimationOptions
  ): Animation[] {
    this.stop();
    const [first] = frames;
    if (!first) {
      return [];
    }
    this.box.style.height = `${Math.max(...frames.map((f) => f.height))}px`;
    const runs: Animation[] = [];
    for (const [el, part] of [
      [this.#ground, "ground"],
      [this.#edge, "edge"],
    ] as const) {
      const still = frames.every(
        (f) => f[part].background === first[part].background
      );
      el.style.background = first[part].background;
      el.style.clipPath = first[part].clipPath;
      runs.push(
        el.animate(
          frames.map((f) =>
            still
              ? { offset: f.offset, clipPath: f[part].clipPath }
              : {
                  offset: f.offset,
                  clipPath: f[part].clipPath,
                  background: f[part].background,
                }
          ),
          timing
        )
      );
    }
    this.#runs = runs;
    return runs;
  }

  /** Its motion let go, where it was last written. */
  stop(): void {
    for (const run of this.#runs) {
      run.cancel();
    }
    this.#runs = [];
  }
}

export class GrownShape {
  /** How far its grown top reaches past the pill's left and right edges, px. */
  wide = { left: 0, right: 0 };
  readonly #size: ShapeSize;
  /** Where it stands when no morph runs, and where a morph set out from. */
  #pose: Pose;
  /** The outline, drawn where the shape stands. */
  readonly #halo: Outline;
  /**
   * The box the outline moves in, on the shell's foot: while the outline
   * goes up or down under its drawn foot ({@link #standFoot}), this cuts it
   * at the foot's round corners. The cut stands still, so what moves is a
   * transform alone and the two are never a frame apart.
   */
  readonly #sill: HTMLDivElement;
  /** Its drop, a copy of the outline under it, drawn once it stands. */
  readonly #drop: HTMLDivElement;
  readonly #dropSvg: SVGSVGElement;
  readonly #dropPath: SVGPathElement;
  /** The drop's shadow, and how far past the outline it reaches. */
  readonly #dropFilter: SVGFilterElement;
  readonly #dropReach: number;
  /** The drop's ground's stop where its fade reaches solid. */
  readonly #dropMid: SVGStopElement | null;
  /** The drop's fold, while it runs. */
  #dropFold: Animation | null = null;
  readonly #clips = new Map<HTMLElement, () => ClipBox>();
  /**
   * The rows it clips that stand inside the pill, carried by the pill's own
   * cut (motion/grow-cut `carry`): a glide moves them no further.
   */
  readonly #carried = new Set<HTMLElement>();
  /** The cuts the rows it clips run through while a morph or a glide runs. */
  readonly #clipRuns = new Map<HTMLElement, Animation>();
  readonly #taper: boolean;
  /** The most rows of height the shoulders curve in for. */
  readonly #taperRows: number;
  readonly #fade: boolean;
  /** The sides' inset by height, grown, and the reach it was worked out for. */
  #sides: { ext: number; at: number[]; inset: number[] } | null = null;
  /** A morph in flight. */
  #morph: Morph | null = null;
  #done: (() => void) | null = null;
  /** What the drop waits on after the next morph lands, besides it. */
  #after: Promise<void> | null = null;
  /**
   * The outline's foot, drawn still at the pill's foot while the rest of
   * it glides on a change of the pill's height ({@link glideBase}): shown
   * only for the glide, its round corners and the straight sides' last
   * pixel.
   */
  readonly #foot: Outline;
  /** A glide in flight: its animations. */
  #glide: { runs: Animation[] } | null = null;
  /** Held lowered by a hand, or springing from where one let it go. */
  #sunk: Sunk | null = null;
  /** The shell's laid-out width, followed: the shape is always as wide as it. */
  // biome-ignore lint/style/noRestrictedGlobals: the observer exempted where it is made (the constructor), which answers in its delivery
  readonly #follow: ResizeObserver;

  constructor(
    host: HTMLElement,
    size: ShapeSize,
    ext: number,
    {
      taper = true,
      taperRows = Number.POSITIVE_INFINITY,
      fade = true,
    }: { taper?: boolean; taperRows?: number; fade?: boolean } = {}
  ) {
    this.#size = size;
    this.#pose = { open: 0, ext, base: size.base };
    this.#taper = taper;
    this.#taperRows = taperRows;
    this.#fade = fade;
    made += 1;
    const fill = `grown-fill-${made}`;
    // The drop is its own copy of the outline, its shadow drawn into it,
    // moving by transform and opacity alone: a shadow's filter changing
    // brought WebKit's compositor down (Playwright WebKit, ten opens and
    // folds: a filter transition on the shape crashed the page). The shadow
    // is the SVG's own filter, painted once with the outline, never a CSS
    // filter on the layer: WebKit applies a layer's filter again every frame
    // the layer moves (Playwright WebKit at 390, a fold's slow frames 3.75 a
    // round with it, 0.25 without), and draws no CSS filter on an SVG path.
    // The ladder's lift where the shape stands (tokens.css `--lift-shadow`),
    // as the SVG's own drops under the shape: its ground is the step up.
    const cast = castFilter(host, "--lift-shadow");
    const lay = `${cast.primitives}<feMerge>${cast.results.map((r) => `<feMergeNode in="${r}"/>`).join("")}<feMergeNode in="SourceGraphic"/></feMerge>`;
    this.#dropReach = cast.reach;
    const shade = `grown-drop-${made}`;
    this.#drop = document.createElement("div");
    this.#drop.className = `${LAYER} opacity-0 invisible origin-bottom data-settled:opacity-100 data-settled:visible data-settled:transition-fade-show`;
    this.#drop.setAttribute("data-slot", "grown-drop");
    this.#drop.setAttribute("aria-hidden", "true");
    this.#dropSvg = document.createElementNS(SVG_NS, "svg");
    this.#dropPath = document.createElementNS(SVG_NS, "path");
    this.#dropFilter = document.createElementNS(SVG_NS, "filter");
    this.#dropFilter.id = shade;
    this.#dropFilter.setAttribute("filterUnits", "userSpaceOnUse");
    this.#dropFilter.setAttribute("color-interpolation-filters", "sRGB");
    this.#dropFilter.innerHTML = lay;
    const dropDefs = document.createElementNS(SVG_NS, "defs");
    // The drop's own ground, which its shadow is cast from: solid, as the
    // ground under every row is.
    dropDefs.innerHTML = `<linearGradient id="${fill}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style="stop-color: var(--ground-up); ${fade ? "stop-opacity: 0" : ""}"/>
        <stop offset="0.2" style="stop-color: var(--ground-up)"/>
        <stop offset="1" style="stop-color: var(--ground-up)"/>
      </linearGradient>`;
    dropDefs.append(this.#dropFilter);
    this.#dropMid = dropDefs.querySelectorAll("stop")[1] ?? null;
    this.#dropPath.setAttribute("fill", `url(#${fill})`);
    this.#dropPath.setAttribute("filter", `url(#${shade})`);
    this.#dropSvg.append(dropDefs, this.#dropPath);
    this.#drop.append(this.#dropSvg);
    host.append(this.#drop);
    // Solid, not the composer's glass: the transcript must not read through
    // what stands in it. Only the top of the grown part fades. Its ground is
    // the step above the surface it stands over, its edge the edge rule's.
    this.#halo = new Outline(
      "absolute z-1 inset-x-0 bottom-0 pointer-events-none",
      "grown-halo",
      "in-data-rolling:pointer-events-auto in-data-rolling:touch-none"
    );
    this.#sill = document.createElement("div");
    this.#sill.className =
      "absolute z-1 inset-x-0 bottom-0 pointer-events-none";
    this.#sill.append(this.#halo.box);
    host.append(this.#sill);
    this.#foot = new Outline(
      "absolute z-1 inset-x-0 bottom-0 pointer-events-none",
      "grown-foot"
    );
    this.#foot.box.hidden = true;
    host.append(this.#foot.box);
    // The shell resized (the window, the panel): the shape takes its width,
    // its border box as laid out, which no transform it stands in changes.
    // Its first report lands the fraction `offsetWidth` rounded away.
    // biome-ignore lint/style/noRestrictedGlobals: the shape is absolutely placed in its shell and redraws its own cuts and height, which resize no box watched; it takes the shell's width in the frame the shell took it
    this.#follow = new ResizeObserver(([entry]) => {
      const w = entry?.borderBoxSize[0]?.inlineSize ?? host.offsetWidth;
      if (w > 0 && Math.abs(w - this.#size.w) >= 0.01) {
        this.#size.w = w;
        this.#sides = null;
        if (this.#morph) {
          this.#replay();
        } else {
          this.paint();
        }
        if (this.#drop.hasAttribute("data-settled")) {
          this.#settle();
        }
      }
    });
    this.#follow.observe(host);
  }

  /** Where it stands now: a morph's pose read off its clock, which lays nothing out. */
  #now(): Pose {
    const morph = this.#morph;
    if (!morph) {
      return this.#pose;
    }
    const at = morph.runs[0]?.currentTime;
    const t = typeof at === "number" ? clamp01(at / morph.ms) : 0;
    return morph.poseAt(t);
  }

  /** How far it has grown: 0 is the pill, 1 is grown. */
  get open(): number {
    return this.#now().open;
  }

  set open(open: number) {
    this.#halt();
    this.#pose = { ...this.#pose, open };
  }

  /** How far above the pill it reaches, grown. */
  get ext(): number {
    return this.#now().ext - this.#sunkAt();
  }

  set ext(ext: number) {
    this.#halt();
    this.#pose = { ...this.#pose, ext };
  }

  get base(): number {
    return this.#now().base;
  }

  /**
   * The pill grew or shrank under it, laid out as it lands (a change no one
   * watches). A morph in flight takes it on its way.
   */
  set base(base: number) {
    this.#endGlide();
    if (this.#morph) {
      this.#retarget(base);
      return;
    }
    this.#pose = { ...this.#pose, base };
    this.#stand();
  }

  /** A morph let go where it stands: drawn still there, its cue called off. */
  #halt(): void {
    this.#unsink();
    const morph = this.#morph;
    if (!morph) {
      return;
    }
    this.#pose = this.#now();
    this.#morph = null;
    clearTimeout(morph.cue);
    for (const run of morph.runs) {
      run.cancel();
    }
    this.paint();
  }

  /**
   * The pill grew or shrank under it on a run of its own (motion/grow-cut,
   * a line the field gains or gives up as it is edited): the shape takes
   * the change on the same frames, by transform and clip, laying nothing
   * out frame by frame. A change only lengthens or shortens the straight
   * sides between the outline's top and its foot, so the shape is laid out
   * once at the taller of the two heights, and all of it above the foot
   * glides by `translateY` from the height it was drawn at to the one it
   * lands at, cut at the foot's round corners; the foot itself is drawn
   * still under it. The rows it clips glide with it. A shorter shape is
   * laid out at its height once the glide has run, `beforeLand` first (the
   * rows' own place). Resolves to whether it ran to its end.
   */
  glideBase(change: GrowChange, beforeLand?: () => void): Promise<boolean> {
    this.#endGlide();
    // Growing or folding, the morph takes the pill's new height on its way.
    if (this.#morph) {
      beforeLand?.();
      this.#retarget(change.to);
      return Promise.resolve(false);
    }
    if (this.#sunk) {
      beforeLand?.();
      this.base = change.to;
      return Promise.resolve(false);
    }
    const rows = [...this.#clips.keys()].filter(
      (row) => !this.#carried.has(row)
    );
    return this.#glideTop("base", change, rows, beforeLand);
  }

  /**
   * What stands in it was laid out taller or shorter over the same foot
   * (`row`, which it clips, on its own foot): its top goes there and the
   * words in the row go with it, one move on the same frames as a change of
   * the pill's height is ({@link glideBase}). Morphed there instead
   * ({@link morphTo}), the outline is a path the page draws each frame while
   * the words' travel is the compositor's, a frame ahead of it: the
   * question's title ran up to 15px past the edge it stands under. On its
   * way up or down already, it morphs on.
   */
  glideExt(change: Omit<GrowChange, "at">, row: HTMLElement): void {
    this.#endGlide();
    const words = row.firstElementChild;
    if (this.#morph || !(words instanceof HTMLElement)) {
      this.morphTo(1, change.to, change.ms);
      return;
    }
    this.#glideTop("ext", change, [words]);
    // The words' foot starts past the row's, over the pill: cut there.
    const cut = { clipPath: PILL_CUT };
    this.#glide?.runs.push(row.animate([cut, cut], change.ms));
  }

  /** The glide of everything over the foot as `part` goes from one height to another, `movers` with it; as {@link glideBase} says. */
  #glideTop(
    part: "base" | "ext",
    {
      at,
      easing,
      from,
      ms,
      to,
    }: Omit<GrowChange, "at"> & Partial<Pick<GrowChange, "at">>,
    movers: HTMLElement[],
    beforeLand?: () => void
  ): Promise<boolean> {
    if (!motionOk.current || ms <= 0 || Math.abs(from - to) <= 0.5) {
      beforeLand?.();
      this.#pose = { ...this.#pose, [part]: to };
      this.#stand();
      return Promise.resolve(false);
    }
    const laid = Math.max(from, to);
    // What moves with a change of the pill's height is laid out at the
    // taller of the two until it lands; what changed its own height is laid
    // out at the one it goes to.
    const moverLaid = part === "base" ? laid : to;
    this.#pose = { ...this.#pose, [part]: laid };
    const height = this.paint();
    this.#standFoot(this.#drawn(this.#pose));
    const curve = easingOf(easing);
    /** How far below where it is laid out the shape is drawn, `t` ms in. */
    const shiftAt = (t: number, stands = laid) =>
      stands - lerp(from, to, curve(t / ms));
    const times: number[] = [];
    for (let t = 0; t < ms; t += FRAME) {
      times.push(t);
    }
    times.push(ms);
    const timing: KeyframeAnimationOptions = {
      duration: ms,
      easing: "linear",
      fill: "forwards",
    };
    const play = (el: HTMLElement, frames: Keyframe[]) => {
      const run = el.animate(frames, timing);
      if (at !== undefined) {
        run.startTime = at;
      }
      return run;
    };
    const runs = [
      play(
        this.#halo.box,
        times.map((t) => ({
          offset: t / ms,
          transform: `translateY(${shiftAt(t).toFixed(2)}px)`,
        }))
      ),
      ...movers.map((mover) =>
        play(
          mover,
          times.map((t) => ({
            offset: t / ms,
            transform: `translateY(${shiftAt(t, moverLaid).toFixed(2)}px)`,
          }))
        )
      ),
    ];
    // The drop under it stretches to the shape's height at each moment, its
    // foot on the pill's: a blur's stretch never shows.
    if (this.#drop.hasAttribute("data-settled") && this.#pose.open === 1) {
      this.#settle();
      runs.push(
        play(
          this.#drop,
          times.map((t) => ({
            offset: t / ms,
            transform: `scaleY(${((height - shiftAt(t)) / height).toFixed(4)})`,
          }))
        )
      );
    }
    const glide = { runs };
    this.#glide = glide;
    return Promise.all(runs.map((run) => run.finished)).then(
      () => {
        if (this.#glide !== glide) {
          return false;
        }
        beforeLand?.();
        this.#endGlide();
        this.#pose = { ...this.#pose, [part]: to };
        this.#stand();
        return true;
      },
      () => false
    );
  }

  /** A glide let go: its motion off the layers, the foot put away. */
  #endGlide(): void {
    const glide = this.#glide;
    if (!glide) {
      return;
    }
    this.#glide = null;
    for (const run of glide.runs) {
      run.cancel();
    }
    this.#liftFoot();
  }

  /** How far below where it stands its top is drawn now, its spring read off its clock. */
  #sunkAt(): number {
    const sunk = this.#sunk;
    if (!sunk?.run) {
      return sunk?.at ?? 0;
    }
    const { path, runs, target } = sunk.run;
    const played = runs[0]?.currentTime;
    // One already put down by whoever played it has no clock: it had landed.
    return typeof played === "number"
      ? target + sampleAt(path, played / 1000).x
      : target;
  }

  /** A hand holds it: its top drawn `at` px below where it stands, from wherever it was growing or gliding. For a shape with straight sides. */
  sink(at: number): void {
    if (!this.#sunk) {
      this.#halt();
      this.#endGlide();
      // Part-grown, it is held at the height it had reached.
      const ext = this.#outline(this.#pose).up;
      this.#pose = { ...this.#pose, open: 1, ext };
      this.#sunk = { at, run: null, slack: ext };
      this.paint();
      return;
    }
    this.#stopSink(at);
    this.#drawSunk();
  }

  /** The hand let go: its top goes along `path`, the spring to `target` below where it stands. Its animations. */
  sinkAlong(path: Sample[], target: number): Animation[] {
    const sunk = this.#sunk;
    if (!sunk) {
      return [];
    }
    const moves = this.#sunkMoves(sunk);
    const runs = spring(
      path,
      moves.map(({ el, frame }) => ({ el, frame: (x) => frame(x + target) }))
    );
    sunk.run = { path, runs, target };
    return runs;
  }

  /** The hand is done with it: it stands, still, where the hand left its top. */
  unsink(): void {
    this.#unsink();
    this.#freeDrop();
  }

  get sunk(): boolean {
    return this.#sunk !== null;
  }

  /** Its spring put down, its top `at` px below where it stands. */
  #stopSink(at: number): void {
    const sunk = this.#sunk;
    if (sunk) {
      for (const run of sunk.run?.runs ?? []) {
        run.cancel();
      }
      sunk.run = null;
      sunk.at = at;
    }
  }

  /**
   * What draws it lowered, by how far: the outline, laid out `slack`
   * taller, moved down behind its sill; and its drop, stretched to its
   * height and gone as it reaches the pill.
   */
  #sunkMoves({ slack }: Sunk): {
    el: HTMLElement;
    frame: (at: number) => Record<string, string>;
  }[] {
    const { base, ext } = this.#pose;
    const tall = base + ext;
    const moves = [
      {
        el: this.#halo.box,
        frame: (at: number): Record<string, string> => ({
          transform: `translateY(${(at + slack).toFixed(2)}px)`,
        }),
      },
    ];
    if (this.#drop.hasAttribute("data-settled")) {
      moves.push({
        el: this.#drop,
        frame: (at) => ({
          transform: `scaleY(${((tall - at) / tall).toFixed(4)})`,
          opacity: clamp01(1 - at / ext).toFixed(3),
        }),
      });
    }
    return moves;
  }

  /** Draws it where the hand holds it. Writes only. */
  #drawSunk(): void {
    const sunk = this.#sunk;
    if (!sunk) {
      return;
    }
    // Its fade-in would ease each write after the hand.
    this.#drop.style.transition = "none";
    for (const { el, frame } of this.#sunkMoves(sunk)) {
      Object.assign(el.style, frame(sunk.at));
    }
  }

  /** Stood where it was drawn lowered, as its own reach; its drop keeps its look for what moves it next. */
  #unsink(): void {
    if (!this.#sunk) {
      return;
    }
    const at = this.#sunkAt();
    this.#stopSink(at);
    this.#drawSunk();
    this.#sunk = null;
    this.#halo.box.style.transform = "";
    this.#liftFoot();
    this.#pose = { ...this.#pose, ext: this.#pose.ext - at };
    this.paint();
  }

  /** The drop is its stylesheet's again, after a hand. */
  #freeDrop(): void {
    Object.assign(this.#drop.style, {
      opacity: "",
      transform: "",
      transition: "",
    });
  }

  /** The outline's foot drawn still, cut from the outline `drawn`, and the sill that cuts what moves over it at the same line. */
  #standFoot(drawn: Drawn): void {
    this.#sill.style.clipPath = `inset(${OPEN} ${OPEN} ${this.#size.r}px ${OPEN})`;
    this.#foot.draw(drawn);
    this.#foot.box.style.clipPath = `inset(calc(100% - ${this.#size.r + 1}px) ${OPEN} ${OPEN} ${OPEN})`;
    this.#foot.box.hidden = false;
  }

  /** The outline is one piece again: its foot and its sill put away. */
  #liftFoot(): void {
    this.#foot.box.hidden = true;
    this.#foot.box.style.clipPath = "";
    this.#sill.style.clipPath = "";
  }

  /** How far the shoulders curve in, grown. */
  taper(ext = this.ext): number {
    if (!this.#taper) {
      return 0;
    }
    const { row, w, headroom } = this.#size;
    const rows = Math.min(this.#taperRows, Math.max(0, (ext - headroom) / row));
    return (TAPER * (rows + 0.5) * w) / 2;
  }

  /**
   * The drop comes in once the next morph has landed and `still` has
   * resolved too: what stands in the shape has stopped moving. Rows still
   * rolling under a fresh shadow cost WebKit a frame in three (Playwright
   * WebKit: every slow frame of an open fell after the shape landed, while
   * the roll's spring settled).
   */
  settleAfter(still: Promise<void>): void {
    this.#after = still;
  }

  /**
   * How far in from the shell's inline edges the grown shape's sides stand
   * at `h` px above its foot: the outline's own curves, worked out once per
   * reach and read off a table, so a frame only does arithmetic.
   */
  inset(h: number): number {
    const { ext, base } = this.#now();
    if (this.#sides?.ext !== ext) {
      this.#sides = this.#side(ext);
    }
    const { at, inset } = this.#sides;
    const y = base + ext - h;
    if (y <= at[0]) {
      return inset[0];
    }
    for (let i = 1; i < at.length; i += 1) {
      if (y <= at[i]) {
        const t = (y - at[i - 1]) / (at[i] - at[i - 1] || 1);
        return lerp(inset[i - 1], inset[i], t);
      }
    }
    return 0;
  }

  /**
   * How far in from its reach each side of the grown outline stands `y` px
   * below its top: the shoulder's curve, which runs from the pill's top to
   * the top corner (`outline` at 1), found by halving.
   */
  taperAt(y: number): number {
    const { r } = this.#size;
    const { ext } = this.#now();
    const k = this.taper(ext);
    const s = Math.max(r, ext);
    const d = s - r;
    if (y >= s) {
      return 0;
    }
    // y(t) falls from s at t = 0 to r at t = 1; x(t) moves in by k·(3t² - 2t³).
    const yAt = (at: number) => {
      const u = 1 - at;
      return (
        u * u * u * s +
        3 * u * u * at * (s - d * 0.55) +
        3 * u * at * at * (r + d * 0.35) +
        at * at * at * r
      );
    };
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i += 1) {
      const mid = (lo + hi) / 2;
      if (yAt(mid) > y) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    const t = (lo + hi) / 2;
    return k * (3 * t * t - 2 * t * t * t);
  }

  /**
   * The grown outline's right side, top down, as (y from its top, inset)
   * pairs: the top corner's quarter, the shoulder's curve, then straight
   * down the pill. The sides are mirror images grown.
   */
  #side(ext: number): { ext: number; at: number[]; inset: number[] } {
    const { w, r } = this.#size;
    const k = this.taper(ext);
    const R = w - k;
    const at: number[] = [];
    const inset: number[] = [];
    const push = (x: number, y: number) => {
      at.push(y);
      inset.push(w - x);
    };
    // The corner: Q from (R - r, 0) through (R, 0) to (R, r).
    for (let i = 0; i <= SAMPLES; i += 1) {
      const t = i / SAMPLES;
      const u = 1 - t;
      push(u * u * (R - r) + 2 * u * t * R + t * t * R, t * t * r);
    }
    // The shoulder: C from (R, r) through (R, r + (ext - r) * 0.35) and
    // (w, ext - (ext - r) * 0.55) to (w, ext), the pill's top.
    const y1 = r + (ext - r) * 0.35;
    const y2 = ext - (ext - r) * 0.55;
    for (let i = 1; i <= SAMPLES; i += 1) {
      const t = i / SAMPLES;
      const u = 1 - t;
      const b = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      push(
        b[0] * R + b[1] * R + b[2] * w + b[3] * w,
        b[0] * r + b[1] * y1 + b[2] * y2 + b[3] * ext
      );
    }
    return { ext, at, inset };
  }

  /**
   * Cut `el` to the shape, in the box `box` says it stands in. A row inside
   * the pill (`carried`) is moved by the pill's cut, not by a glide.
   */
  clip(
    el: HTMLElement,
    box: () => ClipBox,
    { carried = false }: { carried?: boolean } = {}
  ): void {
    this.#clips.set(el, box);
    if (carried) {
      this.#carried.add(el);
    } else {
      this.#carried.delete(el);
    }
    if (this.#morph) {
      this.#replay();
    } else {
      this.paint();
    }
  }

  /**
   * The grown composer at `pose` (`open` 0: the pill, 1: grown), `grow` px
   * out from it on every side (in, when negative): its sides, top and foot
   * moved out, its corners' radii with them, the curves between carried
   * along. Half a pixel either way is the edge's band. `map` places each
   * point in another box; the shape's own box has its foot on the shell's.
   */
  #outline(
    { open: p, ext, base }: Pose,
    map: Map2 = (x, y) => `${x} ${y}`,
    grow = 0
  ) {
    const { w, r } = this.#size;
    // Up from the pill's top evenly across it: the top stays level.
    const up = ext * easeDrawer(p * 1.25);
    const height = base + up;
    const pw = easeDrawer(clamp01((p - 0.25) / 0.75));
    const k = this.taper(ext) * pw;
    // How far each side stands out past the pill (the canvas wider than it),
    // and the band of the pill's upper side its step out takes.
    const eR = this.wide.right * pw;
    const eL = this.wide.left * pw;
    const L = -eL + k;
    const R = w + eR - k;
    // Each side runs straight up the pill, steps out to its reach at the
    // pill's top, then sweeps in to its rounded top corner.
    const sR = Math.max(r, up);
    const sL = Math.max(r, up);
    const bR = Math.min(Math.abs(eR), Math.max(0, height - r - sR));
    const bL = Math.min(Math.abs(eL), Math.max(0, height - r - sL));
    const P = map;
    const g = grow;
    const rg = Math.max(0, r + g);
    const top = -g;
    const foot = height + g;
    let d = `M ${P(r, foot)} L ${P(w - r, foot)} A ${rg} ${rg} 0 0 0 ${P(w + g, height - r)} L ${P(w + g, sR + bR)}`;
    d += ` C ${P(w + g, sR + bR * 0.45)} ${P(w + eR + g, sR + bR * 0.55)} ${P(w + eR + g, sR)}`;
    d += ` C ${P(w + eR + g, sR - (sR - r) * 0.55)} ${P(R + g, r + (sR - r) * 0.35)} ${P(R + g, r)}`;
    d += ` Q ${P(R + g, top)} ${P(R - r, top)}`;
    // The top eases from one side's height to the other's.
    const span = R - L - 2 * r;
    d += ` C ${P(R - r - span * 0.4, top)} ${P(L + r + span * 0.4, top)} ${P(L + r, top)}`;
    d += ` Q ${P(L - g, top)} ${P(L - g, r)}`;
    d += ` C ${P(L - g, r + (sL - r) * 0.35)} ${P(-eL - g, sL - (sL - r) * 0.55)} ${P(-eL - g, sL)}`;
    d += ` C ${P(-eL - g, sL + bL * 0.55)} ${P(-g, sL + bL * 0.45)} ${P(-g, sL + bL)}`;
    d += ` L ${P(-g, height - r)} A ${rg} ${rg} 0 0 0 ${P(r, foot)} Z`;
    return { d, height, up };
  }

  /** The shape at `p` as `path()`, in a box `box` placed in the shell: a keyframe for what stands in it. */
  cutAt(p: number, box: ClipBox): string {
    const { ext, base } = this.#now();
    return this.#cut({ open: p, ext, base }, box);
  }

  /** The outline and its drop, for a motion that moves them as layers. */
  get layers(): { halo: HTMLElement; drop: HTMLElement } {
    return { halo: this.#halo.box, drop: this.#drop };
  }

  /** The drop goes at once: a motion of the layers is about to run. */
  unsettle(): void {
    this.#dropFold?.cancel();
    this.#dropFold = null;
    this.#drop.removeAttribute("data-settled");
  }

  /** The shape at `pose` as `path()`, in a box `box` placed in the shell. */
  #cut(pose: Pose, box: ClipBox): string {
    const { height } = this.#outline(pose);
    const top = height - box.bottom - box.height;
    return `path("${
      this.#outline(
        pose,
        (x, y) => `${(x - box.left).toFixed(1)} ${(y - top).toFixed(1)}`
      ).d
    }")`;
  }

  /**
   * A copy of the outline at `pose`, in a box as tall as the shape stands
   * then (`box`, when a taller one holds a morph's every frame): each
   * layer's cut, placed past the box by the wide top's reach and `SPILL`,
   * and its ground, which fades at a fading shape's top.
   */
  #drawn(pose: Pose, box?: number): Drawn {
    const { height, up } = this.#outline(pose);
    const tall = box ?? height;
    const left = Math.max(0, this.wide.left) + SPILL;
    const top = tall - height + SPILL;
    const P: Map2 = (x, y) =>
      `${(x + left).toFixed(2)} ${(y + top).toFixed(2)}`;
    const shape = this.#outline(pose, P).d;
    const band = `${this.#outline(pose, P, HALF_EDGE).d} ${this.#outline(pose, P, -HALF_EDGE).d}`;
    let ground = "var(--ground-up)";
    let edge = "var(--edge-ink)";
    // Behind every row it is solid; only the grown top fades, where the
    // oldest row is fading already: the ground from clear at the top to
    // solid a quarter of the way up the grown part (24px at most), the
    // edge from clear 4% down to solid 40% of the way (40px at most).
    if (this.#fade && height > 0) {
      const px = (n: number) => `${(top + n).toFixed(2)}px`;
      ground = `linear-gradient(to bottom, transparent ${px(0)}, var(--ground-up) ${px(Math.min(24, up * 0.25))})`;
      edge = `linear-gradient(to bottom, transparent ${px(height * 0.04)}, var(--edge-ink) ${px(Math.max(height * 0.04, Math.min(40, up * 0.4)))})`;
    }
    return {
      height: tall,
      ground: { clipPath: `path("${shape}")`, background: ground },
      edge: { clipPath: `path(evenodd, "${band}")`, background: edge },
    };
  }

  /** The layers stand past the shell by the wide top's reach (`Outline.place`). */
  #place(): void {
    const left = Math.max(0, this.wide.left) + SPILL;
    const right = Math.max(0, this.wide.right) + SPILL;
    this.#halo.place(left, right);
    this.#foot.place(left, right);
  }

  /** Draws the outline `d`, `height` tall, into the drop. */
  #drawDrop(d: string, height: number): void {
    this.#drop.style.height = `${height}px`;
    this.#dropSvg.setAttribute("viewBox", `0 0 ${this.#size.w} ${height}`);
    this.#dropPath.setAttribute("d", d);
  }

  /** Writes the shape where it stands now, still. Writes only. */
  paint(): number {
    const sunk = this.#sunk;
    const now = this.#now();
    const pose = sunk ? { ...now, ext: now.ext + sunk.slack } : now;
    this.#place();
    const drawn = this.#drawn(pose);
    this.#halo.draw(drawn);
    if (sunk) {
      this.#standFoot(drawn);
      this.#drawSunk();
    }
    for (const [el, box] of this.#clips) {
      this.#clipRuns.get(el)?.cancel();
      this.#clipRuns.delete(el);
      // Lowered, what stands in it goes with its top, cut at the pill's.
      el.style.clipPath = sunk ? PILL_CUT : this.#cut(pose, box());
    }
    return drawn.height;
  }

  /**
   * Painted where it stands now, its drop with it if it is in. The drop is
   * as solid as the page: left at the height a glide down set out from, it
   * stood over the conversation above the card, the tabs too (a question's
   * card on a phone, the keyboard up).
   */
  #stand(): void {
    this.paint();
    if (this.#drop.hasAttribute("data-settled")) {
      this.#settle();
    }
  }

  /** The drop, once it stands grown: drawn here, once, and faded in. */
  #settle(): void {
    const pose = this.#now();
    if (pose.open !== 1) {
      return;
    }
    this.#dropFold?.cancel();
    this.#dropFold = null;
    if (!this.#sunk) {
      this.#freeDrop();
    }
    const { d, height, up } = this.#outline(pose);
    this.#drawDrop(d, height);
    if (this.#fade && height > 0) {
      this.#dropMid?.setAttribute(
        "offset",
        String(Math.min(24, up * 0.25) / height)
      );
    }
    // The shadow's own region: the outline and as far past it as it reaches.
    const reach = this.#dropReach;
    const { left, right } = this.wide;
    for (const [name, value] of [
      ["x", -reach - Math.max(0, left)],
      ["y", -reach],
      [
        "width",
        this.#size.w + Math.max(0, left) + Math.max(0, right) + 2 * reach,
      ],
      ["height", height + 2 * reach],
    ] as const) {
      this.#dropFilter.setAttribute(name, String(value));
    }
    this.#drop.setAttribute("data-settled", "");
  }

  /**
   * The drop follows the shape from `from` to `to` over `ms`: it stretches
   * to the shape's height at each moment (its foot on the pill's), and
   * folding (`fade`) fades out evenly over the whole of it, so no one frame
   * takes much of it away. Transform and opacity only: the compositor runs
   * it, and its shadow is never redrawn. Standing grown again, it is drawn
   * anew.
   */
  #followDrop(from: Pose, to: Pose, ms: number, fade: boolean): void {
    this.#dropFold?.cancel();
    this.#dropFold = null;
    if (!motionOk.current || ms <= 0) {
      if (fade) {
        this.#drop.removeAttribute("data-settled");
      }
      return;
    }
    const tall = Number.parseFloat(this.#drop.style.height) || 1;
    // Still fading in, it fades out from where it is: its fade-in (a CSS
    // transition, which would outrank this motion) gives way to it.
    const shown = Number(getComputedStyle(this.#drop).opacity);
    for (const run of this.#drop.getAnimations()) {
      if (run instanceof CSSTransition) {
        run.cancel();
      }
    }
    const frames: Keyframe[] = [];
    for (let i = 0; i <= DROP_STEPS; i += 1) {
      const t = i / DROP_STEPS;
      const up =
        lerp(from.ext, to.ext, easeDrawer(t)) *
        easeDrawer(lerp(from.open, to.open, t) * 1.25);
      const height = lerp(from.base, to.base, easeDrawer(t)) + up;
      frames.push({
        transform: `scaleY(${(height / tall).toFixed(4)})`,
        // Folding it fades out; standing grown, it finishes coming in.
        opacity: fade ? shown * (1 - t) : shown + (1 - shown) * t,
      });
    }
    const run = this.#drop.animate(frames, {
      duration: ms,
      easing: "linear",
      fill: "forwards",
    });
    this.#dropFold = run;
    run.finished.then(
      () => {
        if (fade && this.#dropFold === run) {
          // Hidden for good in the same task the motion lets go of it.
          this.#drop.removeAttribute("data-settled");
          run.cancel();
          this.#dropFold = null;
        }
      },
      () => undefined
    );
  }

  /**
   * The shape and what it cuts through `poseAt`'s poses over `ms`, one
   * keyframe a frame, the outline's box as tall as the tallest: handed to
   * the engine, which plays them with no script, layout or style written a
   * frame. Their animations.
   */
  #play(
    poseAt: (t: number) => Pose,
    ms: number,
    easing = "linear"
  ): Animation[] {
    const times: number[] = [];
    for (let t = 0; t < ms; t += FRAME) {
      times.push(t / ms);
    }
    times.push(1);
    const poses = times.map((t) => poseAt(t));
    const box = Math.max(...poses.map((pose) => this.#outline(pose).height));
    this.#place();
    const timing: KeyframeAnimationOptions = {
      duration: ms,
      easing,
      fill: "forwards",
    };
    const runs = this.#halo.play(
      poses.map((pose, i) => ({
        offset: times[i] ?? 1,
        ...this.#drawn(pose, box),
      })),
      timing
    );
    for (const [el, boxOf] of this.#clips) {
      const clipBox = boxOf();
      this.#clipRuns.get(el)?.cancel();
      el.style.clipPath = this.#cut(poses[0] ?? this.#pose, clipBox);
      const run = el.animate(
        poses.map((pose, i) => ({
          offset: times[i] ?? 1,
          clipPath: this.#cut(pose, clipBox),
        })),
        timing
      );
      this.#clipRuns.set(el, run);
      runs.push(run);
    }
    return runs;
  }

  /**
   * Its outline and what it cuts open from `from` to `to` on a run's timing
   * (`ms`, `easing`), from wherever it stands drawn: for a motion that runs
   * other things on the same timing (the canvas's room, its stage's cut).
   * Their animations, to hold, cancel or wait on with the rest; once they
   * have run, the shape stands open at `to`, still.
   */
  openAlong(from: number, to: number, ms: number, easing: string): Animation[] {
    this.#halt();
    const { ext, base } = this.#pose;
    const runs = this.#play(
      (t) => ({ open: lerp(from, to, t), ext, base }),
      ms,
      easing
    );
    Promise.all(runs.map((run) => run.finished)).then(
      () => {
        if (runs.every((run) => run.playState === "finished")) {
          this.#pose = { open: to, ext, base };
          this.paint();
        }
      },
      () => undefined
    );
    return runs;
  }

  /**
   * Grows or folds to `open`, reaching `ext` above the pill, over `ms` on
   * the drawer curve; with `base`, its foot glides to that height on the
   * same curve (a field growing or shrinking under it as it folds). Turns
   * back from wherever it is drawn. With reduced motion it lands at once.
   *
   * Its clock is the engine's: a morph begins on the first frame the page
   * draws after it is asked for, so one asked while the browser holds its
   * frames (iOS Safari, while an on-screen keyboard rises after a focus:
   * none drawn for 370ms of a lift, probe-kit ios-safari-motion, 2026-10-23)
   * is seen whole once they come. `cue` runs once the morph has run
   * `cue.ms` of its time (at once with reduced motion, and at its landing
   * if it is shorter): what comes up inside the shape after it comes up on
   * frames a person sees too.
   */
  morphTo(
    open: number,
    ext: number,
    ms: number,
    base = this.base,
    cue?: { ms: number; run: () => void }
  ): Promise<void> {
    this.#halt();
    this.#endGlide();
    this.#done?.();
    const from = this.#pose;
    const to: Pose = { open, ext, base };
    if (this.#drop.hasAttribute("data-settled") && open <= from.open) {
      this.#followDrop(from, to, ms, open < from.open);
    } else {
      // Growing (or turned back mid-fold): the drop comes in once it lands.
      this.#dropFold?.cancel();
      this.#dropFold = null;
      this.#freeDrop();
      this.#drop.removeAttribute("data-settled");
    }
    return new Promise((done) => {
      this.#done = done;
      let cued = !cue;
      const fireCue = () => {
        if (!cued) {
          cued = true;
          cue?.run();
        }
      };
      const land = () => {
        fireCue();
        this.#done = null;
        const after = this.#after;
        this.#after = null;
        if (after) {
          // Once what moves in it stands still too, unless it has moved on.
          after.then(() => {
            if (!this.#done) {
              this.#settle();
            }
          });
        } else {
          this.#settle();
        }
        done();
      };
      if (!motionOk.current || ms <= 0) {
        this.#pose = to;
        this.paint();
        land();
        return;
      }
      const poseAt = (t: number): Pose => ({
        open: lerp(from.open, open, t),
        ext: lerp(from.ext, ext, easeDrawer(t)),
        base: lerp(from.base, base, easeDrawer(t)),
      });
      const morph: Morph = {
        cue: undefined,
        land: () => {
          clearTimeout(morph.cue);
          this.#morph = null;
          this.#pose = morph.to;
          this.paint();
          land();
        },
        ms,
        poseAt,
        runs: this.#play(poseAt, ms),
        to,
      };
      this.#morph = morph;
      this.#watch(morph);
      if (cue) {
        // From the frame the morph starts on: its first.
        const [first] = morph.runs;
        (first ? first.ready : Promise.resolve()).then(
          () => {
            if (this.#morph === morph) {
              morph.cue = setTimeout(fireCue, Math.min(cue.ms, ms));
            }
          },
          () => undefined
        );
      }
    });
  }

  /** The morph lands once its animations have run, unless they were let go or played again. */
  #watch(morph: Morph): void {
    const { runs } = morph;
    Promise.all(runs.map((run) => run.finished)).then(
      () => {
        if (this.#morph === morph && morph.runs === runs) {
          morph.land();
        }
      },
      () => undefined
    );
  }

  /**
   * The morph in flight turned to land on the pill's height `base`: from
   * where it stands, over the time it has left, on the drawer curve.
   */
  #retarget(base: number): void {
    const morph = this.#morph;
    if (!morph) {
      return;
    }
    const at = morph.runs[0]?.currentTime;
    const t0 = typeof at === "number" ? clamp01(at / morph.ms) : 0;
    const from = morph.poseAt(t0);
    const to = { ...morph.to, base };
    morph.to = to;
    morph.poseAt = (t) => ({
      open: lerp(from.open, to.open, t),
      ext: lerp(from.ext, to.ext, easeDrawer(t)),
      base: lerp(from.base, to.base, easeDrawer(t)),
    });
    morph.ms *= 1 - t0;
    this.#restart(morph);
  }

  /** The morph's animations played again from its `poseAt` over its `ms`; one with under a frame left lands. */
  #restart(morph: Morph): void {
    for (const run of morph.runs) {
      run.cancel();
    }
    if (morph.ms < FRAME) {
      morph.runs = [];
      morph.land();
      return;
    }
    morph.runs = this.#play(morph.poseAt, morph.ms);
    this.#watch(morph);
  }

  /**
   * The morph in flight played again from where it stands to where it
   * lands, over the time it has left: what it cuts changed (a row to clip
   * came), or the width it is drawn at.
   */
  #replay(): void {
    const morph = this.#morph;
    if (!morph) {
      return;
    }
    const at = morph.runs[0]?.currentTime;
    const t0 = typeof at === "number" ? clamp01(at / morph.ms) : 0;
    const { poseAt } = morph;
    morph.poseAt = (t) => poseAt(t0 + (1 - t0) * t);
    morph.ms *= 1 - t0;
    this.#restart(morph);
  }

  remove(): void {
    this.#follow.disconnect();
    this.#halt();
    this.#endGlide();
    this.#done?.();
    this.#sill.remove();
    this.#foot.box.remove();
    this.#drop.remove();
    for (const [el] of this.#clips) {
      this.#clipRuns.get(el)?.cancel();
      el.style.clipPath = "";
    }
    this.#clipRuns.clear();
    this.#clips.clear();
    this.#carried.clear();
  }
}

/**
 * A rounded box as `path()`, drawn with the grown outline's own commands
 * in the same order, so a motion between the two interpolates point by
 * point: the composer's canvas folding into its chip's box and opening
 * out of it.
 */
export function boxCut(
  box: { left: number; top: number; width: number; height: number },
  r: number
): string {
  const x0 = box.left;
  const y0 = box.top;
  const x1 = box.left + box.width;
  const y1 = box.top + box.height;
  const q = Math.min(r, box.width / 2, box.height / 2);
  const P = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const top = P(x1, y0 + q);
  const left = P(x0, y0 + q);
  let d = `M ${P(x0 + q, y1)} L ${P(x1 - q, y1)} A ${q} ${q} 0 0 0 ${P(x1, y1 - q)} L ${top}`;
  // The outline's step out and its shoulder, each a curve of no length here.
  d += ` C ${top} ${top} ${top} C ${top} ${top} ${top}`;
  d += ` Q ${P(x1, y0)} ${P(x1 - q, y0)}`;
  d += ` C ${P(x1 - q, y0)} ${P(x0 + q, y0)} ${P(x0 + q, y0)}`;
  d += ` Q ${P(x0, y0)} ${left}`;
  d += ` C ${left} ${left} ${left} C ${left} ${left} ${left}`;
  d += ` L ${P(x0, y1 - q)} A ${q} ${q} 0 0 0 ${P(x0 + q, y1)} Z`;
  return `path("${d}")`;
}

/**
 * Where the field stands in the shell: its foot is the foot of its last
 * line, the line the wheel's pick sits on; `height` is the whole field's,
 * every line of the draft in it.
 */
export interface LineBox {
  bottom: number;
  height: number;
  left: number;
  width: number;
}

/**
 * Where the shell stands in the room it can grow into: its foot, from the
 * room's top (px), and the room's height. The room is the nearest box that
 * clips what stands over the shell (a pane, a popover), else the window: a
 * shape grown past it is cut there, so its reach is a share of it, wherever
 * that room stands on the page.
 */
export interface ViewBox {
  bottom: number;
  height: number;
}

/** The nearest ancestor of `el` that clips down the page, as a box in viewport px; the window where none does. */
function roomOf(el: HTMLElement): { top: number; height: number } {
  for (let at = el.parentElement; at; at = at.parentElement) {
    const { overflowY, contain } = getComputedStyle(at);
    if (overflowY !== "visible" || PAINT_CONTAINS.test(contain)) {
      const { top, height } = at.getBoundingClientRect();
      return { top, height };
    }
  }
  return { top: 0, height: window.innerHeight };
}
const PAINT_CONTAINS = /\b(?:paint|strict|content)\b/u;

/**
 * How much the transforms `el` stands under scale it on the screen now (a
 * popover rising out of `--pop-scale`): its box's width over its laid-out
 * width. A length read off `getBoundingClientRect()` divided by it is the
 * layout's, which is what a shape drawn in that box is cut in.
 */
export function layoutScale(el: HTMLElement): number {
  const laid = el.offsetWidth;
  const shown = el.getBoundingClientRect().width;
  return laid > 0 && shown > 0 ? shown / laid : 1;
}

/**
 * The sizes a grown shape stands on, read in one pass: the shell and where
 * it stands in the room it can grow into, its pill, the field's one-line height (one wheel
 * row) and its last line. The room over the top row is a step of the
 * spacing ladder. Read before anything is written, so growing costs the page
 * one layout, in the frame it is drawn.
 */
export function measureShape(
  shell: HTMLElement,
  pill: HTMLElement,
  field: HTMLElement
): { size: ShapeSize; line: LineBox; view: ViewBox } {
  const box = shell.getBoundingClientRect();
  const text = field.getBoundingClientRect();
  const style = getComputedStyle(shell);
  // The shape is drawn in the shell's own box, under any transform it
  // stands in: a popover still at its open scale shows the shell smaller
  // than it is laid out, and a shape cut to that box clips the card for
  // good. Its sizes are the layout's; the rects' offsets are scaled back.
  // The shape then follows the shell's border box as it resizes (GrownShape).
  const w = shell.offsetWidth;
  const scale = layoutScale(shell);
  return {
    view: (() => {
      const room = roomOf(shell);
      return { bottom: box.bottom - room.top, height: room.height };
    })(),
    size: {
      w,
      base: pill.offsetHeight,
      r: Number.parseFloat(getComputedStyle(pill).borderTopLeftRadius) || 0,
      headroom: Number.parseFloat(style.getPropertyValue("--spacing-items")),
      row: Number.parseFloat(style.getPropertyValue("--spacing-control-md")),
    },
    line: {
      left: (text.left - box.left) / scale,
      bottom: (box.bottom - text.bottom) / scale,
      height: text.height / scale,
      width: field.clientWidth,
    },
  };
}
