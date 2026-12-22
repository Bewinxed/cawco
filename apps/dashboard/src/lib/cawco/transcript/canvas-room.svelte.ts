/**
 * The composer's canvas (the artifact panel's surface brief, Artifact panel, canvas and ink; Composer,
 * The pen's swipe): the draft's canvas standing over the field, grown out of
 * the pill as the recall wheel grows, the field below it writable.
 *
 * - **Open.** The grown shape (grown.ts) rises out of the pill's top edge
 *   over `--duration-slow` and keeps rising until the canvas stands over the
 *   column above the field; the canvas (its stage, canvas/stage.svelte.ts)
 *   is clipped to the shape as it grows. Reopened from its chip, the canvas
 *   opens out of the chip's box on the same clock.
 * - **Resize.** Its top edge's grab drags its height between 40% of the
 *   column and the column less the field, and settles on the house spring
 *   (motion/spring.ts) at the finger's speed; a press mid-settle takes it
 *   from where it stands. A top corner's handle drags its size: the height
 *   as the top grab does, and the width by twice the pointer's sideways
 *   travel, both sides moving so the canvas stays centred on the pill, from
 *   the pill's width to the column's less `12px` each side; both
 *   settle on one spring. The grown shape's shoulders step out from the
 *   pill's edges to it (grown.ts `wide`, the same each side). The height
 *   and the width chosen are kept across Done and reopen.
 * - **Done** folds it over `--duration-slow` into its chip, its picture the
 *   chip's thumbnail. The rail's **Remove** folds it back into the pill on
 *   the same clock, leaves no chip, and takes it out of the message as the
 *   chip's remove does; the panel still lists it.
 * - **Dock** flies the same iframe into the artifact panel (280ms on the
 *   drawer curve) while the shape gives the field's room back over the
 *   composer's clock (`--duration-fast`, ease-out); Undock flies it back.
 * - **Send** carries its `.excalidraw` file, its outline and its picture,
 *   once the hub holds what the page shows: it waits up to 5 s for the
 *   page's doc to sync and the hub's export to count what the page counts,
 *   and otherwise sends nothing and says why.
 *
 * Every motion is a Web Animation, so each turns back from where it is
 * drawn and the probe scrubs it. With reduced motion each fades
 * (`--duration-base`) and nothing travels.
 */
import { unhandled } from "@cawco/core/unhandled";
import { tick } from "svelte";
import { failureClause as errorOf } from "#lib/platform/hub-read.js";
import { banded, unbanded } from "#lib/platform/motion/carried.js";
import { CURVE, dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
import {
  integrate,
  Release,
  type Sample,
  spring,
} from "#lib/platform/motion/spring.js";
import {
  type CanvasExport,
  canvasSent,
  createDraftCanvas,
  exportCanvas,
  exportCanvasWithin,
} from "../artifact-api";
import {
  type Box,
  boxOf,
  type GrabValue,
  type Handle,
  type handBack,
  holdStage,
  LOST_REFUSES_MS,
  letGo,
  type Stage,
  stages,
  watch,
} from "../canvas/stage.svelte";
import { openInPanel } from "../preview/open-in-panel";
import type { SendExtras } from "../send-store";
import { closePreview } from "../stores/previews.svelte";
import type { ComposerDraft, DraftCanvas } from "./composer-draft.svelte";
import type { ComposerStack, OpenedSurface } from "./composer-stack.svelte";
import { boxCut, type ClipBox, type GrownShape, measureShape } from "./grown";

/** Keyframes a growth or fold of the shape is sampled at: its own curve, linear between. */
const STEPS = 24;
/** The shortest share of the column the canvas stands at (§5.10: "floor 40 % of the column"). */
const FLOOR = 0.4;
/**
 * How far a release carries the height, s: Apple's projection at the
 * normal deceleration rate, 0.998 a ms (`v / 1000 * d / (1 - d)`), our call
 * from WWDC 2018 "Designing Fluid Interfaces".
 */
const PROJECT = 0.998 / (1 - 0.998) / 1000;
/** A keyboard step of the grab, px. */
const KEY_STEP = 25;
/** How often a send reads the hub's export again while it waits for the page's count, ms (the app's). */
const EXPORT_AGAIN_MS = 250;
/** The least an export is given past the send's wait, ms (the app's `readForSend`). */
const EXPORT_AT_LEAST_MS = 1000;

/** The page's doc never synced, or its link has stood lost. */
const NOT_CONNECTED =
  "The canvas isn't connected to the hub, so nothing was sent. Send again once it reconnects, or remove the canvas to send your words alone.";
/** The hub's export doesn't count what the page's doc counts after the wait. */
const NOT_REACHED =
  "Your drawing hasn't reached the hub yet, so nothing was sent. Wait a moment, then send again.";

/** Why a send carried no canvas, in the sentence said under the field. */
class SendRefusal extends Error {}

export interface RoomParts {
  /** The chip, while the canvas is folded. */
  chip: () => HTMLElement | undefined;
  /** The composer's box, whose top the canvas stands on (`.composer`). */
  column: () => HTMLElement | undefined;
  /** The whole dock: the column the canvas stands in. */
  dock: () => HTMLElement | undefined;
  draft: () => ComposerDraft;
  field: () => HTMLElement | undefined;
  pill: () => HTMLElement | undefined;
  /** The session the canvas is made in and sent to. */
  session: () => string | undefined;
  shell: () => HTMLElement | undefined;
  /** The canvas's box over the field, while it stands there. */
  slot: () => HTMLElement | undefined;
  /** The composer's stack, which makes its outline and holds it in front of every pile while it stands. */
  stack: () => ComposerStack;
}

/**
 * The canvas's size as a resize moves it, px: its height (the slot's, the
 * stage a pixel inside it) and its spread, how far it stands past the
 * pill's edges, the same each side.
 */
interface Size {
  h: number;
  s: number;
}

/** What the room's motion reads once before it writes: every box in px. */
interface Sizes {
  /** The shape's box and the stage's, in the shell's terms (grown.ts ClipBox). */
  halo: ClipBox;
  /** How far the column's top stands over the pill's (the chips, a notice). */
  lift: number;
  max: number;
  min: number;
  /** How far each side may reach past the pill, centred on it: to the column's nearer edge less `12px`. */
  reach: number;
  /** The pill's shell the sizes were measured on, which the shape stands in. */
  shell: HTMLElement;
  size: ReturnType<typeof measureShape>["size"];
  /** How far each side stands past the pill now. */
  spread: number;
  stage: ClipBox;
}

/** Which way a corner's sideways travel spreads the canvas: outward is wider. */
const SPREADS: Record<Handle, number> = {
  top: 0,
  "top-left": -1,
  "top-right": 1,
};

/** The page drawn with every finite animation under `root` at its end, for one read. */
function atRest<T>(read: () => T): T {
  const runs = document
    .getAnimations()
    .filter((run) =>
      Number.isFinite(Number(run.effect?.getComputedTiming().endTime))
    );
  const was = runs.map((run) => run.currentTime);
  for (const run of runs) {
    run.currentTime = Number(run.effect?.getComputedTiming().endTime);
  }
  const value = read();
  runs.forEach((run, at) => {
    run.currentTime = was[at];
  });
  return value;
}

export class CanvasRoom {
  /** The canvas stands over the field (growing, grown or folding). */
  up = $state(false);
  /** Its height, px: the slot's, the stage's box being a pixel inside it. */
  height = $state(0);
  /** The chip is drawn but not shown: the canvas is flying into it or out of it. */
  chipHidden = $state(false);
  /** Making, reading or sending it, said under the chip or the pill. */
  error = $state("");
  /** A canvas is being made or read for a send. */
  working = $state(false);

  readonly #parts: RoomParts;
  /**
   * The canvas as it stands on the composer's stack: in front of every
   * pile, its outline the stack's; an ask arriving, or a menu or find's
   * places opening, folds it to its chip at once, and Esc folds it.
   */
  readonly #surface: OpenedSurface = {
    escape: () => {
      this.fold();
    },
    kind: "canvas",
    putAway: () => this.stepAside(),
  };
  readonly #holder = Symbol("composer");
  #stage: Stage | null = null;
  #shape: GrownShape | null = null;
  #sizes: Sizes | null = null;
  /** The height the reader chose by the grab, kept while it fits. */
  #chosen: number | null = null;
  /** How far past the pill each side was spread by a corner, kept while it fits. */
  #chosenSpread = 0;
  /** The motion running now, which the next one replaces from where it is drawn. */
  #runs: Animation[] = [];
  /** Counts each stand and each put-away: a stand that waited a tick goes on only if none came meanwhile. */
  #turn = 0;
  #settle: { run: Animation; frame: number } | null = null;
  #drag: {
    handle: Handle;
    id: number;
    /** The pointer at the press. */
    x: number;
    y: number;
    /** The size the hand held at the press. */
    from: Size;
    /** The size's speed under the hand: taller and wider are positive. */
    hand: Record<keyof Size, Release>;
  } | null = null;

  constructor(parts: RoomParts) {
    this.#parts = parts;
  }

  get draft(): ComposerDraft {
    return this.#parts.draft();
  }

  /** The stage the room shows, held while the draft has its canvas. */
  get stage(): Stage | null {
    return this.#stage;
  }

  #hold(canvas: DraftCanvas, session: string): Stage {
    if (this.#stage && this.#stage.id !== canvas.id) {
      this.#letGoStage();
    }
    const stage = holdStage(this.#holder, session, canvas.id, canvas.name);
    this.#stage = stage;
    stage.actions.composer = {
      dock: () => this.dock(),
      done: () => this.fold(),
      remove: () => this.discard(),
    };
    stage.grab = {
      down: (handle, event) => this.#grabDown(handle, event),
      key: (handle, event) => this.#grabKey(handle, event),
    };
    return stage;
  }

  #letGoStage(): void {
    const stage = this.#stage;
    if (!stage) {
      return;
    }
    if (stage.at === "composer") {
      stage.standAt(null);
    }
    stage.actions.composer = undefined;
    stage.grab = null;
    stage.grabValue = null;
    stage.slots.composer = undefined;
    if (stage.el) {
      stage.el.style.clipPath = "";
    }
    letGo(this.#holder, stage.id);
    this.#stage = null;
  }

  // --- sizes ------------------------------------------------------------------

  /** Every size, read once before anything is written, the page at rest. */
  #measure(): Sizes | null {
    const shell = this.#parts.shell();
    const pill = this.#parts.pill();
    const field = this.#parts.field();
    const dock = this.#parts.dock();
    const column = this.#parts.column();
    if (!(shell && pill && field && dock && column)) {
      return null;
    }
    return atRest(() => {
      const { size } = measureShape(shell, pill, field);
      const at = shell.getBoundingClientRect();
      const columnTop = column.getBoundingClientRect().top;
      const room = dock.getBoundingClientRect();
      const gap = Number.parseFloat(
        getComputedStyle(shell).getPropertyValue("--spacing-items")
      );
      const lift = at.top - columnTop;
      const max = Math.max(0, columnTop - room.top - gap);
      const min = Math.min(max, FLOOR * room.height);
      const height = Math.min(max, Math.max(min, this.#chosen ?? max));
      // Centred on the pill, each side reaches as far as the nearer one may.
      const reach = Math.max(
        0,
        Math.min(at.left - room.left - gap, room.right - gap - at.right)
      );
      const spread = Math.min(reach, this.#chosenSpread);
      return this.#boxes(
        { shell, size, lift, min, max, reach, spread },
        height
      );
    });
  }

  #boxes(at: Omit<Sizes, "halo" | "stage">, height: number): Sizes {
    this.height = height;
    const { size, lift, spread } = at;
    return {
      ...at,
      halo: { left: 0, bottom: 0, height: size.base + lift + height },
      stage: {
        left: 1 - spread,
        bottom: size.base + lift,
        height: height - 1,
      },
    };
  }

  /** The shape's reach over the pill: the chips' row and the canvas. */
  #ext(sizes = this.#sizes): number {
    return sizes ? sizes.lift + sizes.stage.height + 1 : 0;
  }

  /** The handles' values and bounds, for a screen reader: the height; the width, and both sizes in words. */
  #grabValues(sizes: Sizes): NonNullable<Stage["grabValue"]> {
    const { w } = sizes.size;
    const width = w + 2 * sizes.spread;
    const top: GrabValue = { min: sizes.min, max: sizes.max, now: this.height };
    return {
      top,
      corner: {
        min: w,
        max: w + 2 * sizes.reach,
        now: width,
        text: `${Math.round(width)} by ${Math.round(this.height)} px`,
      },
    };
  }

  /**
   * The canvas at `height` and `spread`: the shape, the stage's cut and its
   * handles written (the slot is written by whoever moves it).
   */
  #standAt(height: number, spread = this.#sizes?.spread): void {
    const sizes = this.#sizes;
    const shape = this.#shape;
    if (!(sizes && shape && spread !== undefined)) {
      return;
    }
    this.#sizes = this.#boxes({ ...sizes, spread }, height);
    shape.ext = this.#ext();
    shape.wide = { left: spread, right: spread };
    shape.paint();
    this.#restCut();
    this.#tellStage();
  }

  /** The stage's handles: their values, and where the shape's top corners stand, which the corner handles sit at. */
  #tellStage(): void {
    const stage = this.#stage;
    const sizes = this.#sizes;
    if (!(stage && sizes)) {
      return;
    }
    stage.grabValue = this.#grabValues(sizes);
    // The top corner stands in by the shoulder's whole curve, less the pixel the stage stands inside the slot.
    const inset = Math.max(0, (this.#shape?.taperAt(1) ?? 0) - 1);
    const radius = sizes.size.r;
    if (stage.corner.inset !== inset || stage.corner.radius !== radius) {
      stage.corner = { inset, radius };
      // The page's rail stands inside the shoulders: it hears where they are.
      stage.tellPlace();
    }
    stage.place();
  }

  /** The stage cut to the grown shape, standing. */
  #restCut(): void {
    const el = this.#stage?.el;
    if (el && this.#shape && this.#sizes) {
      el.style.clipPath = this.#shape.cutAt(1, this.#sizes.stage);
    }
  }

  /** Its outline, made by the stack at `sizes` (any it had taken off). */
  #newShape(sizes: Sizes): GrownShape {
    const shape = this.#parts
      .stack()
      .outline(this.#surface, { ...sizes.size }, this.#ext(sizes), {
        taperRows: 1,
      });
    shape.wide = { left: sizes.spread, right: sizes.spread };
    this.#shape = shape;
    return shape;
  }

  #stop(): void {
    for (const run of this.#runs) {
      run.cancel();
    }
    this.#runs = [];
    this.#drag = null;
    this.#stopSettle(false);
    this.#unfade();
  }

  /**
   * With less motion the shape and the canvas only fade, by their own style
   * (design.css `fades`): the runs it set going, to wait on with the rest. A
   * layer faded out stays out until it is put away (`#unfade`).
   */
  #fade(way: "in" | "out", ...layers: HTMLElement[]): Animation[] {
    for (const layer of layers) {
      layer.dataset.fades = way;
    }
    return layers.flatMap((layer) => layer.getAnimations());
  }

  /** Neither fades any more. */
  #unfade(): void {
    for (const layer of [this.#shape?.halo, this.#stage?.el]) {
      delete layer?.dataset.fades;
    }
  }

  /** The canvas from one box to another ({@link fly}); with less motion it fades in where it lands. */
  #fly(el: HTMLElement, from: Box, to: Box): Animation[] {
    if (motionOk.current) {
      return [fly(el, from, to)];
    }
    watch(dur("--duration-slow"));
    return this.#fade("in", el);
  }

  // --- open and fold ------------------------------------------------------------

  /**
   * ⌘⇧D, Attach → Draw, a pen's swipe: the draft's canvas opens, a new one
   * made when it has none; standing open, it folds (⌘⇧D again).
   */
  async toggle(): Promise<void> {
    const { canvas } = this.draft;
    if (canvas && !canvas.folded && this.up) {
      await this.fold();
    } else {
      await this.open();
    }
  }

  async open(): Promise<void> {
    const { draft } = this;
    if (this.up || this.working) {
      return;
    }
    const session = this.#parts.session();
    if (!session) {
      return;
    }
    this.error = "";
    if (!draft.canvas) {
      this.working = true;
      try {
        const made = await createDraftCanvas(session);
        if (this.draft !== draft) {
          return;
        }
        draft.canvas = { ...made, folded: false, thumb: null };
      } catch (error) {
        this.error = `The canvas couldn't be made: ${errorOf(error)}. Nothing changed in your message; try again.`;
        return;
      } finally {
        this.working = false;
      }
      await this.#grow(null);
      return;
    }
    const chip = draft.canvas.folded ? this.#parts.chip() : undefined;
    const from = chip ? boxOf(chip) : null;
    draft.canvas.folded = false;
    await this.#grow(from);
  }

  /**
   * The canvas stands up out of the pill (`from` null) or out of its chip's
   * box: the shape grows over `--duration-slow` and the stage, already on its
   * box, is uncovered by the same outline.
   */
  async #grow(from: Box | null): Promise<void> {
    const { canvas } = this.draft;
    const session = this.#parts.session();
    if (!(canvas && session)) {
      return;
    }
    this.#stop();
    const stage = this.#hold(canvas, session);
    this.up = true;
    this.#parts.stack().open(this.#surface);
    this.#turn += 1;
    const turn = this.#turn;
    await tick();
    if (turn !== this.#turn) {
      return;
    }
    const sizes = this.#measure();
    const slot = this.#parts.slot();
    if (!(sizes && slot && stage.el && this.draft.canvas === canvas)) {
      // It cannot stand here: it waits as its chip, off the stack.
      this.stepAside();
      return;
    }
    this.#sizes = sizes;
    slotTo(slot, sizes);
    stage.slots.composer = slot;
    const shape = this.#newShape(sizes);
    shape.open = 1;
    shape.paint();
    const slotBox = atRest(() => boxOf(slot));
    stage.pinned = slotBox;
    stage.standAt("composer");
    this.#tellStage();
    const { halo } = shape;
    const ms = dur("--duration-slow");
    const rest = shape.cutAt(1, sizes.stage);
    let runs: Animation[];
    if (motionOk.current) {
      const grown = (box: ClipBox) =>
        Array.from({ length: STEPS + 1 }, (_, i) => ({
          clipPath: shape.cutAt(i / STEPS, box),
        }));
      const chip = from
        ? boxCut(
            {
              left: from.left - slotBox.left,
              top: from.top - slotBox.top,
              width: from.width,
              height: from.height,
            },
            Number.parseFloat(
              getComputedStyle(halo).getPropertyValue("--radius-sm")
            )
          )
        : null;
      runs = [
        // Its outline's keyframes, one a frame (GrownShape `openAlong`).
        ...shape.openAlong(0, 1, ms, "linear"),
        // CSS can't: it is cut from the chip's box, or by the shape's outline, a keyframe a frame, both worked out here.
        stage.el.animate(
          chip ? [{ clipPath: chip }, { clipPath: rest }] : grown(sizes.stage),
          { duration: ms, easing: chip ? CURVE.drawer : "linear" }
        ),
      ];
    } else {
      runs = this.#fade("in", halo, stage.el);
    }
    stage.el.style.clipPath = rest;
    for (const run of runs) {
      run.id = "canvas-grow";
    }
    this.#runs = runs;
    this.chipHidden = false;
    const landed = await Promise.all(runs.map((run) => run.finished)).then(
      () => true,
      () => false
    );
    if (landed && this.#shape === shape) {
      this.#unfade();
      stage.pinned = null;
      stage.place();
      for (const run of runs) {
        run.cancel();
      }
      this.#runs = [];
      shape.morphTo(1, shape.ext, 0);
    }
  }

  /** Done: the canvas folds into its chip over `--duration-slow`; its picture becomes the chip's. */
  async fold(): Promise<void> {
    await this.#fold(true);
  }

  /**
   * The rail's Remove: the canvas folds back into the pill as Done folds it,
   * leaving no chip, and leaves the message as the chip's remove takes it
   * (`remove`); the panel still lists it.
   */
  async discard(): Promise<void> {
    if (await this.#fold(false)) {
      this.remove();
    }
  }

  /**
   * The canvas folds over `--duration-slow`: into its chip's box (`intoChip`),
   * or back into the pill along the grown shape's own fold. Whether it
   * landed folded.
   */
  async #fold(intoChip: boolean): Promise<boolean> {
    const { canvas } = this.draft;
    const stage = this.#stage;
    const shape = this.#shape;
    const sizes = this.#sizes;
    if (!(canvas && stage?.el && shape && sizes && this.up)) {
      return false;
    }
    this.#stop();
    shape.unsettle();
    const from = boxOf(stage.el);
    stage.pinned = from;
    let to: Box | null = null;
    if (intoChip) {
      this.chipHidden = true;
      canvas.folded = true;
      await tick();
      const chip = this.#parts.chip();
      to = chip ? atRest(() => boxOf(chip)) : null;
    }
    const { halo } = shape;
    const ms = dur("--duration-slow");
    let runs: Animation[];
    if (motionOk.current && (to || !intoChip)) {
      const into = to
        ? boxCut(
            {
              left: to.left - from.left,
              top: to.top - from.top,
              width: to.width,
              height: to.height,
            },
            Number.parseFloat(
              getComputedStyle(halo).getPropertyValue("--radius-sm")
            )
          )
        : null;
      runs = [
        ...shape.openAlong(1, 0, ms, "linear"),
        // CSS can't: it is cut into the chip's box, or by the shape's outline, a keyframe a frame, both worked out here.
        stage.el.animate(
          into
            ? [{ clipPath: shape.cutAt(1, sizes.stage) }, { clipPath: into }]
            : Array.from({ length: STEPS + 1 }, (_, i) => ({
                clipPath: shape.cutAt(1 - i / STEPS, sizes.stage),
              })),
          { duration: ms, easing: into ? CURVE.drawer : "linear" }
        ),
      ];
    } else {
      runs = this.#fade("out", halo, stage.el);
    }
    for (const run of runs) {
      run.id = "canvas-fold";
    }
    this.#runs = runs;
    const landed = await Promise.all(runs.map((run) => run.finished)).then(
      () => true,
      () => false
    );
    if (!(landed && this.draft.canvas === canvas)) {
      return false;
    }
    this.#runs = [];
    for (const run of runs) {
      run.cancel();
    }
    this.#putAway();
    stage.pinned = null;
    stage.standAt(null);
    this.chipHidden = false;
    if (intoChip) {
      await this.#thumb(canvas, stage);
    }
    return true;
  }

  /** The chip's thumbnail: the picture drawn now, as the hub exports it. */
  async #thumb(canvas: DraftCanvas, stage: Stage): Promise<void> {
    try {
      await stage.ready();
      await stage.picture();
      const out = await exportCanvas(canvas.id);
      if (this.draft.canvas === canvas) {
        canvas.thumb = out.png;
      }
    } catch (error) {
      if (this.draft.canvas === canvas) {
        this.error = `The canvas's picture couldn't be drawn: ${errorOf(error)}. The chip shows no picture; the canvas is kept.`;
      }
    }
  }

  /** The shape and its slot go, the canvas off the stack; the stage stays held for the chip. */
  #putAway(): void {
    this.#stop();
    this.#turn += 1;
    this.#parts.stack().close(this.#surface);
    this.#shape = null;
    this.#sizes = null;
    this.up = false;
    const stage = this.#stage;
    if (stage) {
      stage.slots.composer = undefined;
      stage.grabValue = null;
      if (stage.el) {
        stage.el.style.clipPath = "";
      }
    }
  }

  /** An ask takes the composer: the canvas folds to its chip at once. */
  stepAside(): void {
    const { canvas } = this.draft;
    if (!(canvas && this.up)) {
      return;
    }
    canvas.folded = true;
    this.#putAway();
    this.#stage?.standAt(null);
  }

  /**
   * The chip's remove and the rail's Remove: the canvas leaves the message;
   * the panel still lists it.
   */
  remove(): void {
    this.#putAway();
    this.#letGoStage();
    this.draft.canvas = null;
    this.error = "";
  }

  /**
   * The composer is handed another conversation's draft: this one's canvas
   * goes at once, and the new draft's stands at once if it was standing.
   */
  rebind(): void {
    this.#putAway();
    this.#letGoStage();
    this.error = "";
    const { canvas } = this.draft;
    if (canvas && !canvas.folded) {
      this.#grow(null);
    }
  }

  /** The window or the column changed size: the canvas keeps its height and width where they fit. */
  refit(): void {
    if (!(this.up && this.#shape && this.#runs.length === 0 && !this.#drag)) {
      return;
    }
    this.#stopSettle(false);
    const sizes = this.#measure();
    const slot = this.#parts.slot();
    if (!(sizes && slot)) {
      return;
    }
    this.#sizes = sizes;
    this.#newShape(sizes).morphTo(1, this.#ext(sizes), 0);
    slotTo(slot, sizes);
    this.#standAt(sizes.stage.height + 1);
  }

  /** The panel shows the canvas the composer stood (picked from its list): it is the panel's now. */
  yielded(): void {
    this.#putAway();
    this.#letGoStage();
    this.draft.canvas = null;
  }

  // --- dock -------------------------------------------------------------------

  /**
   * Dock: the canvas flies from its box over the field into the artifact
   * panel (the drawer on a phone), the same iframe, while the shape gives
   * the field its room back on the composer's clock.
   */
  async dock(): Promise<void> {
    const { canvas } = this.draft;
    const stage = this.#stage;
    const shape = this.#shape;
    const sizes = this.#sizes;
    const session = this.#parts.session();
    if (!(canvas && stage?.el && shape && sizes && session && this.up)) {
      return;
    }
    this.#stop();
    shape.unsettle();
    const from = boxOf(stage.el);
    stage.pinned = from;
    const { draft } = this;
    // The canvas is the panel's from here: the message no longer carries it.
    draft.canvas = null;
    try {
      await openInPanel(session, canvas.id, {
        listed: { kind: "canvas", name: canvas.name, title: "" },
      });
      const slot = await stage.slotted("panel");
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done))
      );
      const to = atRest(() => boxOf(slot));
      const { halo } = shape;
      const room = motionOk.current
        ? shape.openAlong(1, 0, dur("--duration-fast"), CURVE.out)
        : this.#fade("out", halo);
      for (const run of room) {
        run.id = "canvas-room";
      }
      stage.el.style.clipPath = "";
      stage.pinned = to;
      stage.standAt("panel");
      this.#runs = [...room, ...this.#fly(stage.el, from, to)];
      await Promise.all(this.#runs.map((run) => run.finished)).catch(
        () => undefined
      );
      stage.pinned = null;
      stage.place();
      this.#runs = [];
      this.#putAway();
      // The panel holds it now.
      stage.actions.composer = undefined;
      stage.grab = null;
      letGo(this.#holder, stage.id);
      this.#stage = null;
    } catch (error) {
      this.#unfade();
      stage.pinned = null;
      if (this.draft === draft && !draft.canvas) {
        draft.canvas = canvas;
        await tick();
        if (stage.at !== "panel") {
          stage.slots.composer = this.#parts.slot();
          stage.standAt("composer");
          this.refit();
        }
      }
      this.error = `The canvas couldn't dock: ${errorOf(error)}. It stays over the field.`;
    }
  }

  /**
   * Undock (and Done while docked): the panel gives its canvas back. It
   * flies from the panel's box to its place over the field while the shape
   * takes the field's room again on the composer's clock; folded, it is the
   * chip at once.
   */
  async takeBack(ask: NonNullable<(typeof handBack)["ask"]>): Promise<void> {
    const session = this.#parts.session();
    const stage = stages.get(ask.id);
    if (!(session && stage?.el)) {
      return;
    }
    const from = boxOf(stage.el);
    if (this.draft.canvas && this.draft.canvas.id !== ask.id) {
      this.remove();
    }
    this.#stop();
    // It leaves the panel before the message takes it, standing where it is
    // drawn: a canvas the message holds while the panel still stands it is
    // one the panel took (the composer's `yielded`).
    stage.pinned = from;
    stage.at = null;
    this.draft.canvas = {
      id: ask.id,
      name: ask.name,
      folded: ask.folded,
      thumb: null,
    };
    // The draft keeps its own (reactive) copy: that is the one compared below.
    const { canvas } = this.draft;
    if (!canvas) {
      return;
    }
    this.#hold(canvas, session);
    // The panel goes in this tab alone (closed-here.ts): another tab or
    // device showing the session keeps the canvas docked in its panel.
    closePreview(session);
    if (canvas.folded) {
      stage.pinned = null;
      stage.standAt(null);
      await this.#thumb(canvas, stage);
      return;
    }
    this.up = true;
    this.#parts.stack().open(this.#surface);
    this.#turn += 1;
    const turn = this.#turn;
    await tick();
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done))
    );
    if (turn !== this.#turn) {
      stage.pinned = null;
      return;
    }
    const sizes = this.#measure();
    const slot = this.#parts.slot();
    if (!(sizes && slot && stage.el && this.draft.canvas === canvas)) {
      stage.pinned = null;
      this.stepAside();
      return;
    }
    this.#sizes = sizes;
    slotTo(slot, sizes);
    stage.slots.composer = slot;
    const shape = this.#newShape(sizes);
    shape.open = 1;
    shape.paint();
    const to = atRest(() => boxOf(slot));
    const { halo } = shape;
    const room = motionOk.current
      ? shape.openAlong(0, 1, dur("--duration-fast"), CURVE.out)
      : this.#fade("in", halo);
    for (const run of room) {
      run.id = "canvas-room";
    }
    stage.pinned = to;
    stage.standAt("composer");
    this.#tellStage();
    const runs = [...room, ...this.#fly(stage.el, from, to)];
    this.#runs = runs;
    const landed = await Promise.all(runs.map((run) => run.finished)).then(
      () => true,
      () => false
    );
    if (landed && this.#shape === shape) {
      this.#unfade();
      stage.pinned = null;
      this.#runs = [];
      this.#restCut();
      stage.place();
      shape.morphTo(1, shape.ext, 0);
    }
  }

  // --- resize -----------------------------------------------------------------

  #grabDown(
    handle: Handle,
    event: PointerEvent & { currentTarget: HTMLElement }
  ): void {
    const sizes = this.#sizes;
    const slot = this.#parts.slot();
    // One press has the canvas: a second finger, or another button, is no one's.
    if (
      !(sizes && slot && this.up) ||
      this.#runs.length > 0 ||
      this.#drag ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    // A settle caught mid-way is taken from where it stands.
    this.#stopSettle(true);
    this.#shape?.unsettle();
    const caught = this.#sizes ?? sizes;
    const size = this.#size(caught);
    const drag = {
      handle,
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      from: {
        h: this.#handAt("h", size.h, caught),
        s: this.#handAt("s", size.s, caught),
      },
      hand: { h: new Release(), s: new Release() },
    };
    this.#drag = drag;
    this.#handDrew(event.timeStamp);
    const target = event.currentTarget;
    const move = (e: PointerEvent) => this.#grabMove(e);
    const up = (e: PointerEvent) => {
      if (e.pointerId !== drag.id) {
        return;
      }
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      this.#grabUp(e);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }

  /** The canvas's size now: its height, and how far it stands past the pill each side. */
  #size(sizes: Sizes): Size {
    return { h: this.height, s: sizes.spread };
  }

  /** A dimension's bounds, and the size the rubber band's furthest reach is a share of. */
  #bounds(
    dim: keyof Size,
    sizes: Sizes
  ): {
    min: number;
    max: number;
    scale: (bound: number) => number;
  } {
    if (dim === "h") {
      return { min: sizes.min, max: sizes.max, scale: (bound) => bound };
    }
    // A side's share of the width: the band reaches a share of the width, half each side.
    return {
      min: 0,
      max: sizes.reach,
      scale: (bound) => (sizes.size.w + 2 * bound) / 2,
    };
  }

  /** The value under the pointer: 1:1 inside its bounds, past them the house band (motion/carried), sized by the bound it passed. */
  #follow(dim: keyof Size, value: number, sizes: Sizes): number {
    const { min, max, scale } = this.#bounds(dim, sizes);
    return banded(value, [min, max], scale(value > max ? max : min));
  }

  /** The size of the hand the canvas is drawn at `value` for: a settle caught past a bound goes on from there. */
  #handAt(dim: keyof Size, value: number, sizes: Sizes): number {
    const { min, max } = this.#bounds(dim, sizes);
    return unbanded(value, [min, max]);
  }

  /** The size the hand has drawn, at `t` ms. */
  #handDrew(t: number): void {
    const drag = this.#drag;
    const sizes = this.#sizes;
    if (drag && sizes) {
      const size = this.#size(sizes);
      drag.hand.h.push(size.h, t);
      drag.hand.s.push(size.s, t);
    }
  }

  /**
   * The top grab moves the height by the pointer's travel up; a corner the
   * height so, and the spread by its travel outward, so the width moves by
   * twice it and the canvas stays centred on the pill.
   */
  #grabMove(event: PointerEvent): void {
    const drag = this.#drag;
    const sizes = this.#sizes;
    if (!(drag && sizes) || event.pointerId !== drag.id) {
      return;
    }
    const out = SPREADS[drag.handle];
    this.#write({
      h: this.#follow("h", drag.from.h - (event.clientY - drag.y), sizes),
      s:
        out === 0
          ? drag.from.s
          : this.#follow(
              "s",
              drag.from.s + out * (event.clientX - drag.x),
              sizes
            ),
    });
    this.#handDrew(event.timeStamp);
  }

  /** Writes the canvas at `size` this frame: the slot, the shape, the cut. */
  #write(size: Size): void {
    const slot = this.#parts.slot();
    if (!(slot && this.#sizes)) {
      return;
    }
    slot.style.height = `${size.h - 1}px`;
    slot.style.left = `${1 - size.s}px`;
    slot.style.right = `${1 - size.s}px`;
    this.#standAt(size.h, size.s);
  }

  /** Where the slot stands now, the settle's motion included. */
  #readSlot(slot: HTMLElement, shell: HTMLElement): Size {
    const at = slot.getBoundingClientRect();
    const pill = shell.getBoundingClientRect();
    return { h: at.height + 1, s: pill.left - at.left + 1 };
  }

  #grabUp(event: PointerEvent): void {
    const drag = this.#drag;
    const sizes = this.#sizes;
    if (!(drag && sizes) || event.pointerId !== drag.id) {
      return;
    }
    this.#drag = null;
    const now = this.#size(sizes);
    const corner = SPREADS[drag.handle] !== 0;
    // No fling where the reader asked for less motion: it stays where it was
    // let go, within its bounds.
    const speed = (dim: keyof Size) =>
      motionOk.current ? drag.hand[dim].velocity(event.timeStamp) * 1000 : 0;
    const v = { h: speed("h"), s: speed("s") };
    const land = (dim: keyof Size) => {
      const { min, max } = this.#bounds(dim, sizes);
      return Math.min(max, Math.max(min, now[dim] + v[dim] * PROJECT));
    };
    const target = { h: land("h"), s: corner ? land("s") : now.s };
    this.#chosen = target.h;
    if (corner) {
      this.#chosenSpread = target.s;
    }
    this.#settleTo(now, target, v);
  }

  /**
   * The house spring from `now` to `target` at the pointer's speed: one
   * animation of the slot on one clock, its height and, when it spreads,
   * its sides. Each dimension is integrated on the spring's own steps; the
   * run's clock is their step index, so one keyframe holds both.
   */
  #settleTo(now: Size, target: Size, v: Size): void {
    const slot = this.#parts.slot();
    const shell = this.#sizes?.shell;
    if (!(slot && shell)) {
      return;
    }
    if (!motionOk.current) {
      this.#write(target);
      this.#shape?.morphTo(1, this.#ext(), 0);
      return;
    }
    const paths = {
      h: integrate(now.h - target.h, v.h),
      s: integrate(now.s - target.s, v.s),
    };
    const moves = {
      h: now.h !== target.h || v.h !== 0,
      s: now.s !== target.s || v.s !== 0,
    };
    const at = (path: Sample[], i: number) =>
      path[Math.min(i, path.length - 1)].x;
    const long = paths.h.length >= paths.s.length ? paths.h : paths.s;
    const clock = long.map((sample, i) => ({ t: sample.t, x: i, v: 0 }));
    const [run] = spring(clock, [
      {
        el: slot,
        frame: (i) => {
          const side = `${1 - (target.s + at(paths.s, i))}px`;
          return {
            ...(moves.h
              ? { height: `${target.h + at(paths.h, i) - 1}px` }
              : {}),
            ...(moves.s ? { left: side, right: side } : {}),
          };
        },
      },
    ]);
    run.id = "canvas-settle";
    const follow = () => {
      const size = this.#readSlot(slot, shell);
      this.#standAt(size.h, size.s);
      if (this.#settle?.run === run) {
        this.#settle.frame = requestAnimationFrame(follow);
      }
    };
    this.#settle = { run, frame: requestAnimationFrame(follow) };
    run.finished.then(
      () => {
        if (this.#settle?.run === run) {
          this.#stopSettle(false);
          this.#write(target);
          this.#shape?.morphTo(1, this.#ext(), 0);
        }
      },
      () => undefined
    );
  }

  /** Stops a settle; with `keep`, where it stands is written. */
  #stopSettle(keep: boolean): void {
    const settle = this.#settle;
    if (!settle) {
      return;
    }
    this.#settle = null;
    cancelAnimationFrame(settle.frame);
    const slot = this.#parts.slot();
    const shell = this.#sizes?.shell;
    const at = slot && shell ? this.#readSlot(slot, shell) : null;
    settle.run.cancel();
    if (keep && at !== null) {
      this.#write(at);
    }
  }

  /**
   * A handle's keys: up and down the height; on a corner, toward its own
   * side wider and away narrower (both sides at once), Home and End the
   * narrowest and widest. The top grab's Home and End are its tallest and
   * shortest.
   */
  #grabKey(handle: Handle, event: KeyboardEvent): void {
    const sizes = this.#sizes;
    if (!(sizes && this.up)) {
      return;
    }
    const tall = this.#bounds("h", sizes);
    const wide = this.#bounds("s", sizes);
    const out = SPREADS[handle];
    const steps: Record<string, Partial<Size>> = {
      ArrowUp: { h: KEY_STEP },
      ArrowDown: { h: -KEY_STEP },
      PageUp: { h: tall.max },
      PageDown: { h: -tall.max },
      ...(out === 0
        ? { Home: { h: tall.max }, End: { h: -tall.max } }
        : {
            ArrowRight: { s: out * KEY_STEP },
            ArrowLeft: { s: -out * KEY_STEP },
            Home: { s: -wide.max },
            End: { s: wide.max },
          }),
    };
    const by = steps[event.key];
    if (by === undefined) {
      return;
    }
    event.preventDefault();
    this.#stopSettle(false);
    const now = this.#size(sizes);
    const next = {
      h: Math.min(tall.max, Math.max(tall.min, now.h + (by.h ?? 0))),
      s: Math.min(wide.max, Math.max(wide.min, now.s + (by.s ?? 0))),
    };
    this.#chosen = next.h;
    this.#chosenSpread = next.s;
    this.#write(next);
    this.#shape?.morphTo(1, this.#ext(), 0);
  }

  // --- send -------------------------------------------------------------------

  /**
   * What the send carries for the canvas, once the hub holds what the page
   * shows (`reached`): its `.excalidraw` file and its outline as text
   * attachments, its picture as an image, drawn now. Null when nothing can
   * go: the reason stands under the chip or the pill.
   */
  async extras(): Promise<Required<
    Pick<SendExtras, "attachments" | "images">
  > | null> {
    const { canvas } = this.draft;
    const session = this.#parts.session();
    if (!(canvas && session)) {
      return null;
    }
    this.error = "";
    this.working = true;
    try {
      const stage =
        this.#stage?.id === canvas.id
          ? this.#stage
          : this.#hold(canvas, session);
      await stage.ready();
      const { out, count } = await reached(stage, canvas);
      // The hub holds what the page shows: the page's own count says whether anything is drawn.
      if (count === 0) {
        throw new SendRefusal(
          "Nothing is drawn on the canvas, so nothing was sent. Draw on it, or remove it from the message, then send again."
        );
      }
      if (!out.png) {
        throw new SendRefusal(
          "The canvas's picture isn't drawn yet, so nothing was sent. Send again in a moment."
        );
      }
      return {
        attachments: [
          {
            kind: "text",
            name: "canvas.excalidraw",
            content: JSON.stringify(out.file),
          },
          { kind: "text", name: "canvas.md", content: out.outline },
        ],
        images: [{ mediaType: "image/png", data: out.png }],
      };
    } catch (error) {
      this.error =
        error instanceof SendRefusal
          ? error.message
          : `The canvas couldn't be read for sending: ${errorOf(error)}. Nothing was sent; send again.`;
      return null;
    } finally {
      this.working = false;
    }
  }

  /** The send went out with the canvas: it is the session's, no longer a draft, and leaves the composer. */
  sent(id: string): void {
    const session = this.#parts.session();
    this.#putAway();
    this.#letGoStage();
    if (session) {
      canvasSent(session, id).catch((error) => {
        this.error = `The canvas went out, but it is still marked as a draft: ${errorOf(error)}.`;
      });
    }
  }

  destroy(): void {
    this.#putAway();
    this.#letGoStage();
  }
}

/**
 * The canvas as the hub holds it, once the hub holds what the page shows:
 * its doc synced, its picture drawn, and the hub's export counting what
 * the page's doc counts, waited for up to {@link LOST_REFUSES_MS}. A page
 * that never synced, or whose link has stood lost, is refused; a count
 * the hub hasn't caught up with after the wait is refused too. Each export
 * is asked within what is left of the wait (a second at least), so a hub
 * that doesn't answer is said, never waited on with the box spinning.
 */
async function reached(
  stage: Stage,
  canvas: DraftCanvas
): Promise<{ out: CanvasExport; count: number }> {
  const deadline = performance.now() + LOST_REFUSES_MS;
  // Lost long enough that the pen stopped drawing: nothing here reaches the hub.
  if (stage.refused && stage.hasSynced) {
    throw new SendRefusal(NOT_CONNECTED);
  }
  await stage.synced(deadline - performance.now());
  if (!stage.hasSynced) {
    throw new SendRefusal(NOT_CONNECTED);
  }
  await stage.picture();
  for (;;) {
    const read = await exportCanvasWithin(
      canvas.id,
      Math.max(EXPORT_AT_LEAST_MS, deadline - performance.now())
    );
    let out: CanvasExport;
    switch (read.kind) {
      case "answered":
        out = read.value;
        break;
      case "unanswered":
        throw new Error(
          `the hub didn't answer for it within ${Math.ceil(read.after / 1000)} s`
        );
      default:
        unhandled("read", read);
    }
    const drawn = out.file.elements.filter((el) => !el.isDeleted).length;
    if (stage.link === "synced" && drawn === stage.drawn) {
      return { out, count: drawn };
    }
    if (performance.now() >= deadline) {
      throw new SendRefusal(NOT_REACHED);
    }
    await new Promise((done) => setTimeout(done, EXPORT_AGAIN_MS));
  }
}

/** The same layer from one box to another: a transform off its new box (FLIP). */
function fly(el: HTMLElement, from: Box, to: Box): Animation {
  // CSS can't: it flies between two boxes, read off the page.
  const run = el.animate(
    [
      {
        transformOrigin: "0 0",
        transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
      },
      { transformOrigin: "0 0", transform: "none" },
    ],
    { duration: dur("--duration-slow"), easing: CURVE.drawer }
  );
  run.id = "canvas-flight";
  run.onfinish = () => run.cancel();
  watch(dur("--duration-slow"));
  return run;
}

/** The slot written to the canvas's box: its height and how far it stands past the pill each side. */
function slotTo(slot: HTMLElement, sizes: Sizes): void {
  slot.style.height = `${sizes.stage.height}px`;
  slot.style.left = `${1 - sizes.spread}px`;
  slot.style.right = `${1 - sizes.spread}px`;
}
