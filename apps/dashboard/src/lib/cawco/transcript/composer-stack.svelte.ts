import type { AwayNote } from "@cawco/core/away-note";
import type {
  ProjectOfferAccepted,
  ProjectOfferSummary,
} from "@cawco/core/frames";
import {
  flushSync,
  getContext,
  type Snippet,
  setContext,
  untrack,
} from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { z } from "zod";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { softKeyboard } from "#lib/platform/keyboard.svelte.js";
import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
import type { GrowChange } from "#lib/platform/motion/grow-cut.js";
import { readJson, unstore, writeJson } from "#lib/platform/storage.js";
import { track } from "#lib/platform/track.js";
import { GrownShape, type ShapeSize } from "./grown";
import type { ComposerAsk } from "./grown-ask.svelte";

/** A surface's place in the order, front first: what the person opened from the tray row, then what waits. */
const ORDER: Record<StackSurface["kind"], number> = {
  plan: 0,
  waiting: 0,
  ask: 1,
  note: 2,
  offer: 3,
};

/** What a surface tells the stack of itself. */
interface SurfaceCommon {
  /** The conversation it stands in. */
  conversation: string;
  /**
   * Folded to the pill's own row by the reader (a minimized question): kept
   * built where it hides, in the pill, out of the order, so bringing it back
   * only starts its move and builds nothing.
   */
  folded?: boolean;
  /** One per surface in its pile: `ask:<askIdOf>`, `note`, `offer`. */
  id: string;
  /** Its small form's accessible name. */
  label: string;
  /** Its small form's words. */
  says: string;
  /** It waits on the person: its small form wears the needs-you ink. */
  waits?: boolean;
}

/** An ask parked on the conversation: a permission, a question, a pick. */
export interface AskSurface extends SurfaceCommon {
  ask: ComposerAsk;
  kind: "ask";
}

/** The note the conversation's session left the person while they were away (AwayNoteCard). */
export interface NoteSurface extends SurfaceCommon {
  /** Put away: it stands, out of reach, until the transcript has drawn what it uncovers, and then goes. */
  goes: boolean;
  kind: "note";
  note: AwayNote;
}

/** "Make this a project" standing on the conversation, or the project its answer joined (ProjectOffer). */
export interface StackOffer {
  /** What answering it joined: the card says so where the offer stood. */
  joined?: ProjectOfferAccepted;
  /** The offer standing; gone once it is answered. */
  offer?: ProjectOfferSummary;
}

/** The project offer, or its notice, last in the order. */
export interface OfferSurface extends SurfaceCommon, StackOffer {
  kind: "offer";
}

/**
 * What the person opens from the tray row over the pill, one at a time: the
 * session's plan (PlanPane) from its ring, the list of what waits on them
 * (WaitingCard) from its chip. It grows out of the pill in front of the
 * conversation's pile, which waits in the pill while it stands and comes
 * back as it stood; it stands over the transcript's foot without moving it
 * (the Composer Layer Rule). It goes by its Close, its chip, or Esc (the
 * stack's), and is put away by an ask arriving or anything else the person
 * opens over the pill (`ducked`). Kept built, folded in the pill, while its
 * chip stands and it is shut, as a minimized question is: opening it only
 * starts its move, and builds nothing (plan 5.1, rules 4 and 6).
 */
export interface StackLayer {
  /** Its whole form, told whether its parts are up. */
  body: Snippet<[shown: boolean]>;
  /** Its chip on the tray row (its `data-slot`): the keys go back to it as it shuts from inside. */
  chip: string;
  /** Shuts it. */
  close: () => void;
  kind: "plan" | "waiting";
  /** Its name. */
  label: string;
  /** It stands open; else it waits folded in the pill. */
  open: boolean;
}

/** The plan or the list of what waits, first in its pile's order. */
export interface LayerSurface extends SurfaceCommon {
  kind: StackLayer["kind"];
  layer: StackLayer;
}

export type StackSurface =
  AskSurface | LayerSurface | NoteSurface | OfferSurface;

/** A kind the person opens from the tray row: it takes the pile's front, the rest waiting in the pill. */
const opens = (kind: StackSurface["kind"]): kind is StackLayer["kind"] =>
  kind === "plan" || kind === "waiting";

/**
 * What the person opens over the pill that stands in front of every pile:
 * the recall wheel, the queued edit. It is first in the order (`opened`),
 * one at a time: while it stands every pile waits in the pill, and an ask
 * arriving puts it away. Each grows in an outline of its own the stack
 * makes for it on the composer's shell (`grow`), the pill's own shape with
 * shoulders that curve in (grown.ts), and folds back into the pill
 * (`fold`); the stack takes it off once it has (`close`).
 */
export interface OpenedSurface {
  /** A touch that began on the composer pans no page under it while it stands (the wheel rolls it). */
  readonly holdsTouch?: boolean;
  readonly kind: "recall" | "edit";
  /** A press it holds moves or lets go, anywhere on the page. */
  readonly pointer?: (event: PointerEvent) => void;
  /** A press lands while it stands: outside the composer (`outside`), or on its outline. */
  readonly press?: (event: PointerEvent, outside: boolean) => void;
  /** Put away at once: an ask arrived on the conversation written to. */
  readonly putAway: () => void;
  /**
   * It stands on the pill's top at the pill's height: its outline glides
   * with each change of that height on the pill's own frames, and it is
   * told the height it stands on (`set`) as the glide takes it.
   */
  readonly ride?: { base: () => number; set: (base: number) => void };
  /** It gives the composer up as its fold starts (the queued edit's words are back in the field at once); else it holds it until it is off. */
  readonly yields?: boolean;
}

/** An opened surface's own hold on its outline (ComposerStack `grow`, `fold`), bound to it. */
export interface OpenedOutline {
  fold: (base?: number) => Promise<boolean>;
  grow: (
    measure: () => ShapeSize,
    ext: (size: ShapeSize) => number,
    how: OpenedRise
  ) => GrownShape;
}

/** How an opened surface's outline rises: the shape's own options, what is set in it before it moves, and its parts' cue. */
export interface OpenedRise {
  /** Its parts come up `ms` into the rise (GrownShape `morphTo`'s cue); risen again from a fold, at once. */
  cue?: { ms: number; run: () => void };
  /** Set up in the outline before it moves (what it clips, what its drop waits on), at the sizes it was made at. */
  fit?: (shape: GrownShape, size: ShapeSize) => void;
  options?: ConstructorParameters<typeof GrownShape>[3];
}

/** A kind of card the person sizes: each kind keeps its own height. */
export type StackSizeKind = StackSurface["kind"];

const SIZES_KEY = "cawco-stack-card";
const KEPT_SIZES = z.object({
  ask: z.number().positive().optional(),
  note: z.number().positive().optional(),
  offer: z.number().positive().optional(),
  plan: z.number().positive().optional(),
  waiting: z.number().positive().optional(),
});
type KeptSizes = z.output<typeof KEPT_SIZES>;

/**
 * The height the person gave each kind of card by its top edge (StackCard's
 * grip), px: none until they drag it, and then the card stands at it, every
 * card of that kind alike. Kept on this device; the card clamps it to its
 * least and its room each time it stands, so a window grown again gets it
 * back.
 */
class StackSizes {
  heights = $state<KeptSizes>({});
  /** A grip is held: every move of the stack lands at once, the card's edge under the pointer. */
  dragging = $state(false);
  /** This device's kept sizes have been read, or a story stood some in their place. */
  #loaded: boolean;

  constructor() {
    this.#loaded = false;
  }

  /** What this device kept, read the first time a card stands (never on the server). */
  load(): void {
    if (this.#loaded) {
      return;
    }
    this.#loaded = true;
    this.heights = readJson(SIZES_KEY, KEPT_SIZES, {});
  }

  /** Stands at `heights` as though this device had kept them (a states file's story). */
  hold(heights: KeptSizes): void {
    this.#loaded = true;
    this.heights = heights;
  }

  /** Kind `kind` at `px`; `done` once the drag or the key lets go, when it is kept. */
  set(kind: StackSizeKind, px: number, done: boolean): void {
    this.heights = { ...this.heights, [kind]: px };
    this.dragging = !done;
    if (done) {
      this.#keep();
    }
  }

  /** Kind `kind` back to its own height. */
  reset(kind: StackSizeKind): void {
    const { [kind]: _gone, ...rest } = this.heights;
    this.heights = rest;
    this.dragging = false;
    this.#keep();
  }

  #keep(): void {
    if (Object.keys(this.heights).length === 0) {
      unstore("local", SIZES_KEY);
      return;
    }
    writeJson(SIZES_KEY, this.heights);
  }
}

/** Every card's on the stack, by kind, on this device. */
export const stackSizes = new StackSizes();

/**
 * What a card on the stack is told of its height, and tells it back
 * (StackCard's context): the height the person gave its kind, clamped to
 * its least and its room, none for its own; and its least, the smallest
 * state it stands whole in, which the card measures (ask-needs, the note's
 * and the offer's own) and the grip stops at.
 */
export interface StackHold {
  floor: number;
  /** As `--stack-h`, a length; none for its own height. */
  readonly height: string | undefined;
  /** It has something to read beside its answer (a question's context, a card's reason): on a desk the composer grows to the conversation's column while it stands whole in front (`ComposerStack.reads`). */
  reads?: boolean;
}

const HOLD = Symbol("stack-hold");

/** Hands the cards StackCard draws their hold. */
export const holdStackCard = (hold: StackHold): StackHold =>
  setContext(HOLD, hold);

/** The hold of the card on the stack this is drawn in; none outside the stack (a thread, a story of the card alone). */
export const stackHold = (): StackHold | undefined =>
  getContext<StackHold | undefined>(HOLD);

/**
 * The least of a card that scrolls in one part (`scroller`): the card's
 * height less what that part takes now, and `keep` px of it, or all of it
 * where it holds less.
 */
export const scrollerFloor = (
  card: HTMLElement,
  scroller: HTMLElement,
  keep: number
): number =>
  Math.ceil(
    card.offsetHeight -
      scroller.offsetHeight +
      Math.min(scroller.scrollHeight, keep)
  );

/** The away note standing on a conversation's pile (AwayNoteCard). */
export interface StackNote {
  /** Put away: it stands, out of reach, until the transcript has drawn what it uncovers (SessionPane `standingNote`), and then goes. */
  goes: boolean;
  note: AwayNote;
}

/**
 * What each conversation the composer can be handed queues on its pile
 * (Composer `stacks`), each built whether shown or not: handed the next
 * conversation, the composer shows that one's pile, built already.
 */
export interface StackRow {
  /** The ask parked on the conversation; none with none. */
  ask?: ComposerAsk | null;
  /** The note its session left the person while they were away; none with none. */
  awayNote?: StackNote;
  /** The conversation's id: what the composer's `showing` names. */
  id: string;
  /** The plan and the list of what waits, each while its chip stands on the tray row, open or not. */
  layers?: readonly StackLayer[];
  /** "Make this a project", or the project its answer joined; none with neither. */
  offer?: StackOffer;
  /** Something stands in the tray row, which the transcript then keeps clear, and which rides on the pile's top; taken so where it is not said. */
  trayStands?: boolean;
}

export interface StackConversation {
  /** The conversation's id: what the composer's `showing` names. */
  id: string;
  surfaces: readonly StackSurface[];
}

type StackForm = "whole" | "small" | "edge" | "hidden";

export interface StackPlace {
  /** How many cards stand in front of it, as far as its look tells. */
  depth: 0 | 1 | 2;
  form: StackForm;
  /** How high its top edge stands over the pill's top, px. */
  top: number;
  z: number;
}

/** How much of a card's head shows over the small form in front of it, px (`space-2`). */
const EDGE = 8;
/** A card's depth by its place in the order, as far as its look tells. */
const DEPTHS = [0, 1, 2] as const;

/**
 * Where each card of a pile stands, `order` front first: the front whole,
 * standing its height over the pill; the next its small form, a row over
 * it; one more an edge over that; the rest hidden at the top of the last one
 * shown, so one ahead leaving uncovers them. Where the front and the rows
 * behind it do not fit the room (a phone's keyboard up), the edge goes
 * first and the small form counts it. Ducked, every card waits in the pill;
 * with what the person opened from the tray row in front (`opened`), every
 * card behind it does, hidden, and comes back as it stood once it goes.
 */
function place(at: {
  ducked: boolean;
  heights: Readonly<Record<string, number>>;
  opened: boolean;
  order: readonly string[];
  room: number;
  strip: number;
}): Record<string, StackPlace> {
  const places: Record<string, StackPlace> = {};
  const [front] = at.order;
  const tight =
    at.order.length > 2 && (at.heights[front] ?? 0) + at.strip + EDGE > at.room;
  let top = 0;
  at.order.forEach((id, n) => {
    let form: StackForm = "hidden";
    if (n === 0) {
      form = "whole";
      top += at.heights[id] ?? 0;
    } else if (at.opened) {
      places[id] = { depth: 0, form, top: 0, z: at.order.length - n };
      return;
    } else if (n === 1) {
      form = "small";
      top += at.strip;
    } else if (n === 2 && !tight) {
      form = "edge";
      top += EDGE;
    }
    places[id] = {
      depth: DEPTHS[Math.min(n, 2)],
      form,
      top: at.ducked ? 0 : top,
      z: at.order.length - n,
    };
  });
  return places;
}

/** What the cards behind the front one take of its room, px. */
function behindRoom(behind: number, strip: number, room: number) {
  if (behind < 1) {
    return 0;
  }
  return behind > 1 && room > strip + EDGE ? strip + EDGE : strip;
}

/**
 * An ask arriving puts away what the person opened from the tray row (plan
 * 4.3), once the pass that heard it is over: its owner's state is not that
 * effect's to write.
 */
function putLayersAway(surfaces: readonly StackSurface[]): void {
  for (const surface of surfaces) {
    if (
      (surface.kind === "plan" || surface.kind === "waiting") &&
      !surface.folded
    ) {
      queueMicrotask(surface.layer.close);
    }
  }
}

/** A move of a pile: where its top sets out from and lands, and the clock it runs on. */
export interface StackMove {
  /**
   * The move's clock: an animation with no target, its duration and easing
   * the move's, started in the frame every card of the move starts in; or,
   * while a keyboard falls, the dock's own transition, which the pill rides.
   * A rider takes its start time once it is `ready`, and what is left of it.
   */
  clock: Animation;
  easing: string;
  from: number;
  /** How long what is left of it runs, ms; 0 lands at once. */
  ms: number;
  /** The clock is the stack's own, to let go when the next move comes. */
  own: boolean;
  to: number;
}

/**
 * Where a move from `from` to `to` on `run` is drawn now: its computed
 * progress is already on its curve (the effect's own easing). A move not
 * started yet stands at its start; one over, or none, at its end.
 */
const along = (from: number, to: number, run: Animation | null): number => {
  if (!run || run.playState === "finished") {
    return to;
  }
  const progress = run.effect?.getComputedTiming().progress;
  return progress === null || progress === undefined
    ? from
    : from + (to - from) * progress;
};

/**
 * Where a move on `clock`, already `k` of its way, sets out from so that it
 * stands at `now` there: a card that takes a running clock (a keyboard's
 * fall) goes on from where it is drawn, in step with what the clock moves,
 * and never jumps.
 */
function alongFrom(now: number, to: number, clock: Animation): number {
  const k = clock.effect?.getComputedTiming().progress ?? 0;
  return k >= 0.99 ? to : (now - to * k) / (1 - k);
}

/**
 * A card's run from `from` to `to` px over the pill's top, `ms` long on
 * `easing`; with `dips`, down into the pill for the first half and up to
 * `to` for the second, each half on the curve.
 */
function travel(
  from: number,
  to: number,
  ms: number,
  easing: string,
  dips: boolean
): [Keyframe[], KeyframeAnimationOptions] {
  return dips
    ? [
        [
          { translate: `0 ${-from}px`, easing },
          { translate: "0 0", easing, offset: 0.5 },
          { translate: `0 ${-to}px` },
        ],
        { duration: ms, easing: "linear" },
      ]
    : [
        [{ translate: `0 ${-from}px` }, { translate: `0 ${-to}px` }],
        { duration: ms, easing },
      ];
}

/** The clock of a move `ms` long on the drawer's curve. */
function clockOf(ms: number): Animation {
  const clock = new Animation(
    new KeyframeEffect(null, null, {
      duration: ms,
      easing: ease("--ease-drawer"),
    }),
    document.timeline
  );
  clock.play();
  return clock;
}

/**
 * One card: the surface it draws (kept as it was while it leaves), its
 * height as laid out, and its move.
 */
export class StackEntry {
  readonly key: string;
  readonly kind: StackSizeKind;
  surface = $state.raw() as StackSurface;
  /** Its body's height as laid out; null until measured, when it is not placed yet. */
  height = $state<number | null>(null);
  /** The least it stands whole at, px, as its body measures it (`StackHold`): where its grip stops. */
  floor = $state(0);
  /** It has something to read beside its answer, as its body tells it (`StackHold`). */
  reads = $state(false);
  /** It is no longer queued: it goes down into the pill, and is gone once there. */
  leaving = $state(false);
  /** Its parts are up: from its rise's cue until it folds or steps back. */
  shown = $state(false);
  /** A move of it is under way. */
  moving = $state(false);
  /** The element that moves. */
  el: HTMLElement | null = null;
  /** Its body, as tall as it lays out. */
  body: HTMLElement | null = null;
  /** Its ground, which a hand pulls down without the card's body (`hold`). */
  ground: HTMLElement | null = null;
  /** Where it sets out from as it is first placed, px; else from the pill. */
  start = 0;
  /** It has been placed: it moves from where it is drawn. */
  placed = $state(false);
  /** How far down a hand holds its ground, px. */
  held = 0;
  /** The keys were in it, by the keyboard, as it began to leave. */
  keys: boolean;
  #run: Animation | null = null;
  /** Its run that goes down into the pill and back up (`moveTo`'s `dip`): no straight line from `#from` to `#to`. */
  #dip: Animation | null = null;
  #from = 0;
  #to = $state(0);
  #whole = false;
  #cue: ReturnType<typeof setTimeout> | undefined;

  constructor(surface: StackSurface) {
    this.key = surface.id;
    this.kind = surface.kind;
    this.surface = surface;
    this.keys = false;
  }

  /**
   * How high its top is drawn now, px over the pill's top. A run that dips
   * into the pill is no line to read it off, so it is read as drawn: only
   * when that run is turned midway, at a press.
   */
  at(): number {
    const run = this.#run;
    if (run && run === this.#dip && run.playState !== "finished" && this.el) {
      const [, drawn = "0"] = getComputedStyle(this.el).translate.split(" ");
      return -Number.parseFloat(drawn) - this.held || 0;
    }
    return along(this.#from, this.#to, run) - this.held;
  }

  /** Where it lands. */
  get to(): number {
    return this.#to;
  }

  /**
   * To `to` px over the pill's top on its pile's clock (`ms` long on
   * `easing`), from where it is drawn; with `whole`, its parts come up a
   * `--duration-fast` into the move, as there is room for them. With `dip`
   * (the front card as the person brings another forward), down into the
   * pill for the first half of the move and up behind for the second, each
   * half on the move's curve.
   */
  moveTo(
    to: number,
    { clock, easing, ms }: Pick<StackMove, "clock" | "easing" | "ms">,
    whole: boolean,
    dip = false
  ): Animation | null {
    const { el } = this;
    if (!el) {
      return null;
    }
    // Asked again for where it already goes: it goes on as it is.
    if (
      !dip &&
      this.placed &&
      this.held === 0 &&
      whole === this.#whole &&
      Math.abs(to - this.#to) < 0.5
    ) {
      return this.#run;
    }
    this.#whole = whole;
    const drawn = this.placed ? this.at() : this.start;
    // On a clock already running (a keyboard's fall, or the pile's own move
    // begun a frame or more before this card was asked), from where it is
    // drawn, in step with the clock: started on its start, from the place
    // that stands it here now. On one starting this frame, on its start.
    const riding = clock.playState === "running" && !clock.pending;
    const from = riding ? alongFrom(drawn, to, clock) : drawn;
    this.placed = true;
    this.stop();
    this.#standUp();
    this.#from = from;
    this.#to = to;
    // Where it rests once the move is over: the style under the animation.
    el.style.translate = `0 ${-to}px`;
    const rises = whole && to > 0;
    if (!rises) {
      this.shown = false;
    }
    const dips = dip && !riding && from > 0.5;
    if (ms <= 0 || (!dips && Math.abs(to - drawn) < 0.5)) {
      if (rises) {
        this.shown = true;
      }
      return null;
    }
    const run = el.animate(...travel(from, to, ms, easing, dips));
    this.#dip = dips ? run : null;
    if (riding) {
      run.startTime = clock.startTime;
    } else if (clock.pending) {
      this.#startOn(run, clock);
    }
    this.#run = run;
    this.moving = true;
    if (rises && !this.shown) {
      this.#cueParts(run, to, ms);
    }
    run.finished.then(
      () => {
        if (this.#run === run) {
          this.#run = null;
          this.moving = false;
          if (rises) {
            this.shown = true;
          }
        }
      },
      () => undefined
    );
    return run;
  }

  /** `run` starts when its pile's `clock` does, on the same frame's time, whatever task made each. */
  #startOn(run: Animation, clock: Animation): void {
    clock.ready.then(
      () => {
        if (this.#run === run && clock.startTime !== null) {
          run.startTime = clock.startTime;
        }
      },
      () => undefined
    );
  }

  /** A hand held its ground down: it stands back up with the card. */
  #standUp(): void {
    if (this.held === 0) {
      return;
    }
    this.held = 0;
    if (this.ground) {
      this.ground.style.translate = "";
    }
  }

  /**
   * Its parts come up a `--duration-fast` into `run`, from the frame it
   * starts on, its first: what comes up inside it comes up on frames a
   * person sees.
   */
  #cueParts(run: Animation, to: number, ms: number): void {
    run.ready.then(
      () => {
        if (this.#run === run) {
          this.#cue = setTimeout(
            () => {
              if (this.#run === run || this.#to === to) {
                this.shown = true;
              }
            },
            Math.min(dur("--duration-fast"), ms)
          );
        }
      },
      () => undefined
    );
  }

  /** It moves no more: let go as it is taken off the page. */
  stop(): void {
    this.#run?.cancel();
    this.#run = null;
    this.#dip = null;
    this.moving = false;
    clearTimeout(this.#cue);
  }

  /** Its move has landed. */
  landed(): Promise<void> {
    return this.#run
      ? this.#run.finished.then(() => undefined)
      : Promise.resolve();
  }
}

/** One conversation's pile. */
export class StackPile {
  readonly id: string;
  /** Its cards, queued and leaving, by key, in the order they came. */
  readonly cards = new SvelteMap<string, StackEntry>();
  /** The card the person brought forward, until it leaves or an ask comes. */
  chosen = $state<string | null>(null);
  /** The pile stands over the pill, or is still folding into it. */
  up = $state(false);
  /**
   * The card that stood whole in front as the person brought another
   * forward: its next move dips into the pill and comes up behind (the
   * Deck), and takes this off once made (StackCard).
   */
  dips: string | null = null;
  readonly #stack: ComposerStack;
  #move: StackMove | null = null;
  /** How many times the person has brought a card forward: each is a move of its own, its top changed or not. */
  #turn = $state(0);
  /** The turn the move now was made on. */
  #movedOn = 0;
  /** It has taken what queues on its conversation once. */
  #built = false;

  constructor(id: string, stack: ComposerStack) {
    this.id = id;
    this.#stack = stack;
  }

  /** What is queued and measured, front first. */
  readonly order = $derived.by((): string[] => {
    const queued = [...this.cards.values()]
      .filter(
        (card) => !(card.leaving || card.surface.folded) && card.height !== null
      )
      .sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
    const chosen = queued.find((card) => card.key === this.chosen);
    return (
      chosen ? [chosen, ...queued.filter((card) => card !== chosen)] : queued
    ).map((card) => card.key);
  });

  readonly heights = $derived.by(() => {
    const heights: Record<string, number> = {};
    for (const card of this.cards.values()) {
      heights[card.key] = card.height ?? 0;
    }
    return heights;
  });

  /** The card the person opened from the tray row, from the update that opens it (built, measured or not) until it is put away. */
  readonly opening = $derived(
    [...this.cards.values()].find(
      (card) => opens(card.kind) && !(card.leaving || card.surface.folded)
    )
  );

  /** The card the person opened from the tray row, standing in front; none while none is. */
  readonly layer = $derived.by(() => {
    const [front] = this.order;
    const card = front === undefined ? undefined : this.cards.get(front);
    return card && opens(card.kind) ? card : undefined;
  });

  readonly places = $derived.by(() =>
    place({
      ducked: this.#stack.ducked,
      heights: this.heights,
      opened: this.layer !== undefined,
      order: this.order,
      room: this.#stack.room,
      strip: this.#stack.strip,
    })
  );

  /**
   * A card that stood whole in front and is leaving while the card taking
   * its place is still being built: it holds where it stands until that one
   * is placed (`arrive`), so the outline never dips between the two.
   */
  readonly holding = $derived.by(() => {
    const cards = [...this.cards.values()];
    const building = cards.some(
      (card) => !(card.leaving || card.surface.folded || card.placed)
    );
    return building
      ? cards.find((card) => card.leaving && card.placed && card.to > 0)
      : undefined;
  });

  /** How high the pile stands over the pill's top, where its move lands, px. */
  readonly top = $derived.by(() =>
    Math.max(
      this.holding && !this.#stack.ducked ? this.holding.to : 0,
      ...Object.values(this.places).map((one) => one.top)
    )
  );

  /** A card stands placed in it (in the pill, while ducked): what stands on the pill steps aside, and a preview sheet folds to its tab on it. */
  readonly standing = $derived(this.order.length > 0 || !!this.holding);

  /** The room the front card has: the stack's, less the rows behind it. */
  readonly frontRoom = $derived.by(() =>
    Math.max(
      0,
      this.#stack.room -
        (this.layer
          ? 0
          : behindRoom(
              this.order.length - 1,
              this.#stack.strip,
              this.#stack.room
            ))
    )
  );

  /**
   * Something is queued on it, from the update that queues it (still being
   * built) until the fold of the last one has landed: what stands on the
   * pill steps aside for it in the build's own frame and comes back with
   * the pill's ground at the landing, so no move's frame restyles the dock.
   */
  readonly queued = $derived(
    [...this.cards.values()].some(
      (card) => !(card.leaving || card.surface.folded) || card.moving
    )
  );

  /** It holds an ask, standing or on its way, from its arrival until its fold has landed. */
  readonly holdsAsk = $derived(
    [...this.cards.values()].some(
      (card) =>
        card.kind === "ask" &&
        (!(card.leaving || card.surface.folded) || card.moving)
    )
  );

  /** A card with something to read stands whole in front of it, not leaving. */
  readonly reads = $derived(
    [...this.cards.values()].some(
      (card) =>
        card.reads && !card.leaving && this.placeOf(card).form === "whole"
    )
  );

  /** Where card `key` stands: its place, or, leaving, down in the pill. */
  placeOf(card: StackEntry): StackPlace {
    const placed = this.places[card.key];
    if (placed && !card.leaving) {
      return placed;
    }
    if (card === this.holding) {
      return {
        depth: 0,
        form: "whole",
        top: this.#stack.ducked ? 0 : card.to,
        z: this.cards.size + 1,
      };
    }
    return { depth: 0, form: card.leaving ? "whole" : "hidden", top: 0, z: 0 };
  }

  /**
   * The move the pile is on now: one per change of its top, its clock made
   * by whichever reader asks first in that change, so every card of it and
   * the rider outside run on one clock. A fold to the pill or a rise out of
   * it takes `--duration-slow`; a change of height while it stands,
   * `--duration-base` (plan 4.4). While a keyboard falls the move rides the
   * pill's own fall (`ComposerStack.falling`): the card's height goes from
   * the one it stood at over the keys to the one it rests at in step with
   * the pill, so its top goes straight between the two and never stands
   * over the room the pill leaves it.
   */
  move(): StackMove {
    const to = this.top;
    const turn = this.#turn;
    const held = this.#move;
    if (held && held.to === to && this.#movedOn === turn) {
      return held;
    }
    // Brought forward: the front card goes down into the pill and up
    // behind, a fold and a rise in one, so on a fold's length.
    const turned = held !== null && this.#movedOn !== turn;
    this.#movedOn = turn;
    const from = held ? along(held.from, held.to, held.clock) : 0;
    if (held?.own) {
      held.clock.cancel();
    }
    const { falling } = this.#stack;
    let move: StackMove;
    if (
      !motionOk.current ||
      this.#stack.still ||
      (!turned && Math.abs(to - from) < 0.5)
    ) {
      move = {
        clock: clockOf(0),
        easing: "linear",
        from: to,
        ms: 0,
        own: true,
        to,
      };
    } else if (falling) {
      const timing = falling.effect?.getComputedTiming();
      move = {
        clock: falling,
        easing: String(timing?.easing ?? "linear"),
        from: alongFrom(from, to, falling),
        ms: Number(timing?.duration ?? 0),
        own: false,
        to,
      };
    } else {
      const ms =
        turned || from < 0.5 || to < 0.5
          ? dur("--duration-slow")
          : dur("--duration-base");
      move = {
        clock: clockOf(ms),
        easing: ease("--ease-drawer"),
        from,
        ms,
        own: true,
        to,
      };
    }
    this.#move = move;
    this.#settle(move);
    return move;
  }

  /** The pile stands while its move is above the pill, and lets the pill have its ground back once a fold has landed. */
  #settle(move: StackMove): void {
    if (move.to > 0) {
      this.up = true;
      return;
    }
    move.clock.finished.then(
      () => {
        if (this.#move === move) {
          this.up = false;
        }
      },
      () => undefined
    );
  }

  /** The person brings card `key` forward: the one in front goes down into the pill and comes up behind it. */
  bring(key: string): void {
    const [front] = this.order;
    if (front === key) {
      return;
    }
    this.dips = front ?? null;
    this.#turn += 1;
    this.chosen = key;
  }

  /** Each card's surface as now queued: new ones built hidden, those gone leaving. */
  take(surfaces: readonly StackSurface[]): void {
    const keys = new Set(surfaces.map((surface) => surface.id));
    const arrives = surfaces.some(
      (surface) => surface.kind === "ask" && !this.cards.has(surface.id)
    );
    for (const surface of surfaces) {
      const card = this.cards.get(surface.id);
      if (card) {
        card.surface = surface;
        card.leaving = false;
      } else {
        this.cards.set(surface.id, new StackEntry(surface));
      }
    }
    for (const card of this.cards.values()) {
      if (keys.has(card.key) || card.leaving) {
        continue;
      }
      if (card.height === null) {
        // Gone before it stood: nothing of it was ever seen.
        card.stop();
        this.cards.delete(card.key);
        continue;
      }
      card.keys = !!card.el?.querySelector(":focus-visible");
      card.leaving = true;
    }
    if (this.chosen && !keys.has(this.chosen)) {
      this.chosen = null;
    }
    // Built with the pile, an ask is no arrival: it stood there first.
    if (arrives && this.#built) {
      putLayersAway(surfaces);
    }
    this.#built = true;
    // An ask arriving takes the front, unless the person is in the one
    // brought forward: no half-typed answer is pushed away.
    if (arrives && this.chosen) {
      const brought = this.cards.get(this.chosen);
      if (!brought?.el?.contains(document.activeElement)) {
        this.chosen = null;
      }
    }
  }

  /**
   * A card measured for the first time takes its place: where a card that
   * stood whole in front is leaving, the newcomer sets out from that card's
   * top and the leaving one goes, so the outline goes straight from one
   * height to the other and never folds between (plan 4.4); else it comes up
   * out of the pill, or out from behind the card in front of it.
   */
  arrive(card: StackEntry): void {
    const front = this.order[0] === card.key;
    const gone = front
      ? [...this.cards.values()].find(
          (one) => one.leaving && one.placed && one.to > 0
        )
      : undefined;
    if (gone) {
      card.start = gone.at();
      this.#stack.leave(this, gone, card);
      return;
    }
    const at = this.order.indexOf(card.key);
    const ahead = at > 0 ? this.cards.get(this.order[at - 1]) : undefined;
    card.start = ahead ? ahead.to : 0;
  }
}

export interface ComposerStackParts {
  /** The canvas stands over the field, in its own grown shape: nothing else the person opens comes up meanwhile. */
  canvasUp: () => boolean;
  /** Each conversation the composer can be handed, with what queues on it. */
  conversations: () => readonly StackConversation[];
  dock: () => HTMLElement | undefined;
  field: () => HTMLElement | null;
  /** Something the person opened has the composer in a shape of its own (a `/` or `@` menu, find's places, the canvas): every pile waits in the pill, as it does under an opened surface of the stack's. */
  opened: () => boolean;
  pill: () => HTMLElement | undefined;
  /** How high the highest thing the composer draws stands over the dock's foot, px (DockFoot `drawn`). */
  reach: () => number;
  shell: () => HTMLElement | undefined;
  /** The conversation the composer writes to: the pile that shows. */
  showing: () => string;
  /** A hand moves a card's column divider (AskDivider), which sets its height too: every move lands at once. */
  still: () => boolean;
  /** The tray row's height where it rides on the pile's top (`rideTray`), px: the room leaves it; 0 where it does not ride. */
  tray: () => number;
  /** The plan or the list of what waits opens from the tray row: what `opened` reads steps aside for it (find's places, the `/` menu). */
  yields: () => void;
}

/**
 * The dock's foot on its way down with a keyboard's fall (design.css
 * `[data-safe-bottom]`, its inset easing back on the keyboard's curve; a
 * rise is taken at once and runs none): the transition, while it runs.
 */
function footFalling(dock: HTMLElement): CSSTransition | undefined {
  return dock
    .getAnimations()
    .find(
      (one): one is CSSTransition =>
        one instanceof CSSTransition &&
        one.transitionProperty === "--safe-bottom" &&
        one.playState === "running"
    );
}

/**
 * How far the dock's foot still has to fall on `falling`, px (less than 0):
 * the transition's end less where it stands. The room is taken where the
 * pill comes to rest, so a card that fits it then fits it all the way.
 */
function fallLeft(dock: HTMLElement, falling: CSSTransition): number {
  const { effect } = falling;
  const end =
    effect instanceof KeyframeEffect
      ? effect.getKeyframes().at(-1)?.["--safe-bottom"]
      : undefined;
  const now = getComputedStyle(dock).getPropertyValue("--safe-bottom");
  const left = Number.parseFloat(String(end)) - Number.parseFloat(now);
  return Number.isFinite(left) ? Math.min(0, left) : 0;
}

/** The room over the pill as one read takes it. */
interface Room {
  base: number;
  column: number;
  falling: CSSTransition | null;
  whole: boolean;
  width: number;
}

/** The first control in `node` the keys can go to; none with none. */
export const firstControl = (node: HTMLElement): HTMLElement | null =>
  node.querySelector<HTMLElement>(
    "button:not([disabled]), [href], input, textarea, [tabindex]:not([tabindex='-1'])"
  );

/** Each composer's stack, by its dock: what stands on a composer from outside it reads it here. */
const stacks = new SvelteMap<HTMLElement, ComposerStack>();

/** The stack of the composer whose dock is `dock`; none where none stands. */
export const composerStackOf = (
  dock: HTMLElement | null | undefined
): ComposerStack | undefined => (dock ? stacks.get(dock) : undefined);

export class ComposerStack {
  readonly #parts: ComposerStackParts;
  /** Each conversation's pile, by id, in the composer's order. */
  readonly piles = new SvelteMap<string, StackPile>();
  /** The pane's column over the pill, where the pill comes to rest, px. */
  column = $state(0);
  /** The pill's height, px. */
  base = $state(0);
  /** The pill's width, px: what a card behind is narrowed from. */
  width = $state(0);
  /** The small form's row (`--spacing-row`), px, as laid out (ComposerStack's probe). */
  strip = $state(0);
  /**
   * A keyboard was up as the room was taken: a card takes the whole room
   * over the pill, the person answering (Composer `--pane-share`). At its
   * share of the column a question stood about 200px tall over an iPhone's
   * keyboard, its options scrolled out under its head (27.2 Simulator,
   * 2026-12-18). Taken with the room, so it changes as the pill comes to
   * stand on the keys or comes down, never on the focus, frames before.
   */
  whole = $state(false);
  /** The composer can raise something: it has conversations to queue on. */
  readonly #raises = $derived.by(() => this.#parts.conversations().length > 0);
  /** The step kept clear between the stack and the column's top (`--spacing-sections`), px. */
  #gap = $state(0);
  /** The keyboard's fall the room was last taken on, while it runs: what moves of the stack ride. */
  #falling: CSSTransition | null = null;
  /** A keyboard's rise is being taken: every move of it lands at once, with the pill. */
  #rising: boolean;
  /**
   * What the person opened over the pill (`OpenedSurface`), standing or
   * folding, oldest first: every pile waits in the pill while any is on.
   */
  opened = $state.raw<readonly OpenedSurface[]>([]);
  /** The opened surfaces whose fold has begun. */
  readonly #folding = new SvelteSet<OpenedSurface>();
  /** Each opened surface's outline, made on the composer's shell as it rises and taken off as it closes. */
  readonly #outlines = new Map<OpenedSurface, GrownShape>();

  constructor(parts: ComposerStackParts) {
    this.#parts = parts;
    this.#rising = false;

    // An ask arriving on the conversation written to takes the front: what
    // the person opened over the pill puts itself away (plan 4.3).
    let asked = untrack(() => this.holdsAsk);
    $effect(() => {
      const holds = this.holdsAsk;
      const came = holds && !asked;
      asked = holds;
      if (!came) {
        return;
      }
      untrack(() => {
        for (const surface of this.opened) {
          if (!(this.#folding.has(surface) && surface.yields)) {
            surface.putAway();
          }
        }
      });
    });

    // One thing the person opens stands at a time (plan 4.2). Anything
    // opened over the pill puts away the plan or the list of what waits;
    // either opening puts away what stood open before it. Read first in the
    // effects, once the composer that hands the parts is made.
    let ducked = false;
    $effect(() => {
      const now = this.ducked;
      const came = now && !ducked;
      ducked = now;
      if (came) {
        untrack(() => this.#putLayerAway());
      }
    });
    let layer: StackEntry | undefined;
    $effect(() => {
      const now = this.showing?.opening;
      const came = now !== undefined && now !== layer;
      layer = now;
      if (!came) {
        return;
      }
      untrack(() => {
        for (const surface of this.opened) {
          surface.putAway();
        }
        parts.yields();
      });
    });

    // Esc shuts the plan or the list of what waits, one way for each: from
    // inside it, it shuts and the keys go back to its chip; from wherever
    // the person works under it (the tray row, the composer it rises from,
    // the page with the focus nowhere in particular, as a pointer opened
    // it), it shuts and the focus stays, so a draft goes on. What took Esc
    // first (a menu, the composer's own) keeps it. Held from the
    // composer's mount, never added as one opens.
    $effect(() => {
      const dock = parts.dock();
      if (!(dock && this.#raises)) {
        return;
      }
      const key = (event: KeyboardEvent) => {
        const card = this.showing?.layer;
        if (event.key !== "Escape" || event.defaultPrevented || !card) {
          return;
        }
        const { surface } = card;
        if (!(surface.kind === "plan" || surface.kind === "waiting")) {
          return;
        }
        const at = document.activeElement;
        const inside = !!(at && card.el?.contains(at));
        if (!(inside || !at || at === document.body || dock.contains(at))) {
          return;
        }
        event.preventDefault();
        surface.layer.close();
        if (inside) {
          dock
            .querySelector<HTMLElement>(
              `[data-slot="${CSS.escape(surface.layer.chip)}"]`
            )
            ?.focus();
        }
      };
      window.addEventListener("keydown", key);
      return () => window.removeEventListener("keydown", key);
    });

    // What an opened surface hears of the pointer and the touch, held from
    // the composer's mount, never added as one opens: a press outside the
    // composer or on an outline, the moves and the release of a press it
    // holds, and the touch a wheel rolls, which pans no page. A touch's moves
    // go to the element it began on, so the shell's own listener hears every
    // touch that began on the composer, and only those.
    $effect(() => {
      const shell = parts.shell();
      if (!(shell && this.#raises)) {
        return;
      }
      const press = (event: PointerEvent) => {
        const { target } = event;
        const inside = target instanceof Element && shell.contains(target);
        if (inside && !target.closest('[data-slot="grown-halo"]')) {
          return;
        }
        for (const surface of this.opened) {
          surface.press?.(event, !inside);
        }
      };
      const pointer = (event: PointerEvent) => {
        for (const surface of this.opened) {
          surface.pointer?.(event);
        }
      };
      const moved = (event: TouchEvent) => {
        if (event.cancelable && this.opened.some((one) => one.holdsTouch)) {
          event.preventDefault();
        }
      };
      document.addEventListener("pointerdown", press, true);
      document.addEventListener("pointermove", pointer);
      document.addEventListener("pointerup", pointer);
      document.addEventListener("pointercancel", pointer);
      shell.addEventListener("touchmove", moved, { passive: false });
      return () => {
        document.removeEventListener("pointerdown", press, true);
        document.removeEventListener("pointermove", pointer);
        document.removeEventListener("pointerup", pointer);
        document.removeEventListener("pointercancel", pointer);
        shell.removeEventListener("touchmove", moved);
      };
    });
    $effect(() => () => {
      for (const outline of this.#outlines.values()) {
        outline.remove();
      }
      this.#outlines.clear();
    });

    // Each pile takes what queues on its conversation, before the update
    // draws it, so a card arriving is built in the same pass that queues it.
    $effect.pre(() => {
      const conversations = parts.conversations();
      const ids = new Set(conversations.map((one) => one.id));
      for (const conversation of conversations) {
        let pile = this.piles.get(conversation.id);
        if (!pile) {
          pile = new StackPile(conversation.id, this);
          this.piles.set(conversation.id, pile);
        }
        const taking = pile;
        untrack(() => taking.take(conversation.surfaces));
      }
      for (const [id, pile] of this.piles) {
        if (!ids.has(id)) {
          for (const card of pile.cards.values()) {
            card.stop();
          }
          this.piles.delete(id);
        }
      }
    });

    // The room: read on the layout the frame has just done, never forced.
    // The dock and the pill resize it; a keyboard moving the pill does too.
    let measured: Room | null = null;
    const sizes = frameObserver(
      () => {
        if (measured) {
          this.#take(measured);
          measured = null;
        }
      },
      {
        read: () => {
          measured = this.#measure();
        },
      }
    );
    // A composer that raises nothing (a task's, a comment's) measures
    // nothing either.
    $effect(() => {
      const dock = parts.dock();
      const pill = parts.pill();
      if (!(dock && pill && this.#raises)) {
        return;
      }
      sizes.observe(dock);
      // Its border box: an ask takes the pill's top padding away.
      sizes.observe(pill, { box: "border-box" });
      return () => {
        sizes.unobserve(dock);
        sizes.unobserve(pill);
      };
    });
    // A keyboard rising lifts the pill in one step, and the cards take
    // their new room in that step too: glided from the height they had, a
    // question's top stood 242px over its rest, over the top bar, until the
    // glide caught up (27.2 Simulator, 2026-12-18). Its fall eases the pill
    // down, and the moves ride it (`falling`).
    let overlap = untrack(() => softKeyboard.overlap);
    $effect(() => {
      track(softKeyboard.focused);
      const now = softKeyboard.overlap;
      const rose = now !== overlap && untrack(() => softKeyboard.rising);
      overlap = now;
      if (!rose) {
        sizes.readNext();
        return;
      }
      // Out of the effect that heard it, where nothing may be flushed, and
      // in its frame still.
      queueMicrotask(() => this.#rise());
    });
    $effect(() => () => sizes.disconnect());

    // Published by its dock, for what stands on the composer from outside.
    $effect(() => {
      const dock = parts.dock();
      if (!dock) {
        return;
      }
      stacks.set(dock, this);
      return () => {
        if (stacks.get(dock) === this) {
          stacks.delete(dock);
        }
      };
    });
  }

  /** Every pile waits in the pill: something the person opened has the composer. */
  get ducked(): boolean {
    return this.#parts.opened() || this.opened.length > 0;
  }

  /** The plan or the list of what waits on the pile shown is put away. */
  #putLayerAway(): void {
    const surface = this.showing?.opening?.surface;
    if (surface && (surface.kind === "plan" || surface.kind === "waiting")) {
      surface.layer.close();
    }
  }

  /** The opened surface that holds the composer now: the newest whose fold has not given it up. */
  get front(): OpenedSurface | undefined {
    return this.opened.findLast(
      (one) => !(one.yields && this.#folding.has(one))
    );
  }

  /** An opened surface of `kind` is on the stack, standing or folding. */
  holds(kind: OpenedSurface["kind"]): boolean {
    return this.opened.some((one) => one.kind === kind);
  }

  /** Nothing else the person opens may come up: an ask holds the composer, the canvas stands, or an opened surface does. */
  get refuses(): boolean {
    return this.holdsAsk || this.#parts.canvasUp() || this.front !== undefined;
  }

  /** `surface` is on the stack in front of every pile, from the update that opens it, before its outline is made: every pile waits in the pill. */
  open(surface: OpenedSurface): void {
    this.#folding.delete(surface);
    if (!this.opened.includes(surface)) {
      this.opened = [...this.opened, surface];
    }
  }

  /**
   * `surface` grows out of the pill in front of every pile: its outline is
   * made on the composer's shell at the sizes `measure` reads, reaching
   * `ext` px over the pill, fitted (`fit`), and rises on `--duration-slow`,
   * its parts cued into it. Risen again while it folds, it turns back up
   * from where it is drawn and measures nothing.
   */
  grow(
    surface: OpenedSurface,
    measure: () => ShapeSize,
    ext: (size: ShapeSize) => number,
    how: OpenedRise = {}
  ): GrownShape {
    this.open(surface);
    const standing = this.#outlines.get(surface);
    if (standing) {
      standing.morphTo(1, standing.ext, dur("--duration-slow"));
      how.cue?.run();
      return standing;
    }
    const host = this.#parts.shell();
    if (!host) {
      throw new Error("An opened surface rose before its composer stood.");
    }
    const size = measure();
    const shape = new GrownShape(host, size, ext(size), how.options);
    this.#outlines.set(surface, shape);
    how.fit?.(shape, size);
    shape.morphTo(1, shape.ext, dur("--duration-slow"), shape.base, how.cue);
    return shape;
  }

  /** `surface`'s outline while it is on the stack. */
  outlineOf(surface: OpenedSurface): GrownShape | undefined {
    return this.#outlines.get(surface);
  }

  /**
   * `surface` folds back into the pill on `--duration-slow`, its foot at
   * `base` (the pill's height once the field has fitted a pick). Resolves
   * once it has landed: true where it is still folding then, risen again
   * by nothing meanwhile.
   */
  async fold(surface: OpenedSurface, base?: number): Promise<boolean> {
    const shape = this.#outlines.get(surface);
    if (!shape) {
      return false;
    }
    this.#folding.add(surface);
    await shape.morphTo(0, shape.ext, dur("--duration-slow"), base);
    return this.#outlines.get(surface) === shape && this.#folding.has(surface);
  }

  /** `surface` is off the stack: its outline taken off the page, and the piles back up once nothing else is open. */
  close(surface: OpenedSurface): void {
    this.#outlines.get(surface)?.remove();
    this.#outlines.delete(surface);
    this.#folding.delete(surface);
    if (this.opened.includes(surface)) {
      this.opened = this.opened.filter((one) => one !== surface);
    }
  }

  /**
   * A change of the pill's height its cut draws (motion/grow-cut, the
   * composer's `follow`): each opened surface that rides the pill takes it
   * on the same frames (GrownShape `glideBase`), laid out at the taller of
   * the two heights while it glides, then at the pill's.
   */
  followPill(change: GrowChange): void {
    for (const surface of this.opened) {
      const shape = this.#outlines.get(surface);
      const { ride } = surface;
      if (!(shape && ride)) {
        continue;
      }
      ride.set(Math.max(change.from, change.to));
      shape.glideBase(change, () => {
        if (this.#outlines.get(surface) === shape) {
          ride.set(change.to);
        }
      });
    }
  }

  /**
   * The pill laid out at a height no cut drew (the window narrowing, less
   * motion): each opened surface that rides it stands on its top at once.
   */
  pillLaid(base: number): void {
    for (const surface of this.opened) {
      const shape = this.#outlines.get(surface);
      const { ride } = surface;
      if (shape && ride && Math.abs(base - ride.base()) > 0.5) {
        ride.set(base);
        shape.base = base;
      }
    }
  }

  /** Every move lands at once: a hand sizes a card, or a keyboard's rise is being taken. */
  get still(): boolean {
    return this.#rising || stackSizes.dragging || this.#parts.still();
  }

  /**
   * A hand or the keys size card `card` by its top edge (StackCard's grip)
   * to `px`, or back to its own height with none: its kind takes it, and
   * the card is laid out in it and its height read before the frame is
   * drawn, so its top is the grip under the pointer. Heard from the card's
   * resize, it stood a frame behind.
   */
  size(card: StackEntry, px: number | null, done = true): void {
    if (px === null) {
      stackSizes.reset(card.kind);
    } else {
      stackSizes.set(card.kind, px, done);
    }
    flushSync();
    if (card.body && !card.leaving) {
      card.height = card.body.offsetHeight;
    }
  }

  /** The keyboard's fall the pill is on, while it runs: what a move rides. */
  get falling(): CSSTransition | null {
    const fall = this.#falling;
    return fall?.playState === "running" ? fall : null;
  }

  /** The room as laid out now, where the pill comes to rest; none before the composer stands. */
  #measure(): Room | null {
    const dock = this.#parts.dock();
    const shell = this.#parts.shell();
    const pill = this.#parts.pill();
    if (!(dock && shell && pill)) {
      return null;
    }
    if (this.#gap === 0) {
      this.#gap = Number.parseFloat(
        getComputedStyle(shell).getPropertyValue("--spacing-sections")
      );
    }
    const falling = footFalling(dock) ?? null;
    const left = falling ? fallLeft(dock, falling) : 0;
    const base = pill.offsetHeight;
    const foot =
      shell.getBoundingClientRect().bottom -
      dock.getBoundingClientRect().top -
      left;
    return {
      base,
      column: Math.max(0, foot - base),
      falling,
      whole: softKeyboard.up,
      width: pill.offsetWidth,
    };
  }

  #take(room: Room): void {
    this.base = room.base;
    this.width = room.width;
    this.column = room.column;
    this.whole = room.whole;
    this.#falling = room.falling;
  }

  /**
   * A keyboard's rise: the room read now, each card laid out in it and its
   * height read before anything is drawn, and every move of it landed at
   * once, the cards standing on the pill where it now stands.
   */
  #rise(): void {
    const room = this.#measure();
    if (!room) {
      return;
    }
    this.#rising = true;
    try {
      this.#take(room);
      flushSync();
      for (const pile of this.piles.values()) {
        for (const card of pile.cards.values()) {
          if (card.body && !card.leaving && card.height !== null) {
            card.height = card.body.offsetHeight;
          }
        }
      }
      flushSync();
    } finally {
      this.#rising = false;
    }
  }

  /**
   * The room the stack has over the pill, px: the column less a step under
   * its top (plan 4.6), and less the tray row where it rides on the pile's
   * top (the Deck), so the row stands inside the column with the cards.
   */
  readonly room = $derived.by(() =>
    Math.max(0, this.column - this.#gap - this.#parts.tray())
  );

  /** The pile of the conversation written to. */
  readonly showing = $derived.by(() => this.piles.get(this.#parts.showing()));

  /** The pile shown holds a card with something to read whole in front: on a desk the composer stands as wide as the conversation's column (theme.css `dock-reads-wide`). */
  readonly reads = $derived(this.showing?.reads ?? false);

  /** How high the pile shown stands over the pill's top, where its move lands, px. */
  readonly top = $derived(this.showing?.top ?? 0);

  /**
   * How high what waits stands over the composer's foot, where its move
   * lands; 0 with none. The plan and the list of what waits count in it
   * nothing: they stand over the transcript's foot without moving it (the
   * Composer Layer Rule; plan 4.7).
   */
  readonly rise = $derived(
    this.top > 0 && !this.showing?.layer ? this.base + this.top : 0
  );

  /** How high the plan or the list of what waits stands over the composer's foot, where its move lands; 0 with neither. */
  readonly layerRise = $derived(
    this.top > 0 && this.showing?.layer ? this.base + this.top : 0
  );

  /** The kind the person opened from the tray row on the pile shown; none with none standing. */
  readonly layer = $derived(this.showing?.layer?.kind);

  /** How high the highest thing the composer draws stands over its dock's foot, where it lands, px. */
  get reach(): number {
    return this.#parts.reach();
  }

  /** A card of the pile shown is placed (in the pill, while ducked): what stands on the pill steps aside for it, and a preview sheet folds to its tab on it. */
  readonly asking = $derived(this.showing?.standing ?? false);

  /** Something is queued on the pile shown, from its build until the last fold has landed: what stands on the pill steps aside. */
  readonly queued = $derived(this.showing?.queued ?? false);

  /** The pile shown stands over the pill, or is still folding into it: the pill's ground is the stack's. */
  readonly up = $derived(this.showing?.up ?? false);

  /** The pile shown holds an ask, queued or leaving. */
  readonly holdsAsk = $derived(this.showing?.holdsAsk ?? false);

  /** The move of the pile shown now, its clock and where it goes; none with no pile. Asked in an effect: the first to ask for a change makes its clock. */
  get move(): StackMove | null {
    return this.showing?.move() ?? null;
  }

  /**
   * Card `gone` takes no more part: off the page, and, where the keys were in
   * it, onto the card taking its place (the next in front, as one leaves
   * from there), or the field.
   */
  leave(pile: StackPile, gone: StackEntry, next?: StackEntry): void {
    const now = document.activeElement;
    // Only where nothing else took them meanwhile (a minimized question's
    // bar), and only a keyboard's: a finger's press moves no focus, so no
    // phone's keyboard comes up for it.
    const keys =
      gone.keys && (!now || now === document.body || !!gone.el?.contains(now));
    gone.stop();
    pile.cards.delete(gone.key);
    if (!keys) {
      return;
    }
    const into = next?.el ? firstControl(next.el) : null;
    into?.focus();
    // One still out of reach (its parts not up yet) takes no focus: the field does.
    if (!into || document.activeElement !== into) {
      this.#parts.field()?.focus();
    }
  }

  /**
   * The card a hand pulls down (grown-swipe.ts): its ground goes with the
   * hand as the card's body does by itself; let go, it stands back up.
   */
  hold(conversation: string, key: string) {
    const card = this.piles.get(conversation)?.cards.get(key);
    if (!(card && !card.leaving && card.placed)) {
      return null;
    }
    return {
      height: () => card.height ?? 0,
      sink: (at: number) => {
        card.held = at;
        if (card.ground) {
          card.ground.style.translate = `0 ${at}px`;
        }
      },
      rest: () => {
        if (card.leaving) {
          return;
        }
        card.held = 0;
        if (card.ground) {
          card.ground.style.translate = "";
        }
      },
      stands: () => !card.leaving && this.piles.get(conversation) !== undefined,
    };
  }
}

/** What the tray row rides on. */
export interface TrayRideParts {
  /** How far the tray row's foot stands over the pill's top at rest, px: the lines between them (attachments, a failed send), which the cards stand over. */
  lead: () => number;
  /** The tray row. */
  node: () => HTMLElement | undefined;
  /** It rides: something stands in it, and no keyboard has taken its room. */
  rides: () => boolean;
  stack: ComposerStack;
}

/**
 * The tray row (the plan's ring, the waiting chip, the suggestion chips)
 * riding on the top of the pile shown (the Deck, tsk-721): lifted by
 * `translate` alone, on the pile's own move, so its foot and the front
 * card's top go as one edge and nothing is laid out again. It stands
 * on the card from the lines over the pill up (`lead`), never under it;
 * handed another conversation, it stands on that one's pile at once. Its
 * effects run while the component that calls this stands.
 */
export function rideTray(parts: TrayRideParts): void {
  let from = 0;
  let to = 0;
  let run: Animation | null = null;

  /** To where the pile's move lands, on its clock while it runs, from where the row is drawn; at once with no move running. */
  const go = (
    node: HTMLElement,
    move: StackMove | null,
    lead: number | null
  ): void => {
    const next = move && lead !== null ? Math.max(0, move.to - lead) : 0;
    if (Math.abs(next - to) < 0.5) {
      return;
    }
    const drawn = along(from, to, run);
    run?.cancel();
    run = null;
    from = drawn;
    to = next;
    node.style.translate = next > 0 ? `0 ${-next}px` : "";
    const clock = move?.clock;
    const runs = !!clock && (clock.pending || clock.playState === "running");
    if (!(
      move &&
      clock &&
      runs &&
      move.ms > 0 &&
      Math.abs(next - drawn) >= 0.5
    )) {
      return;
    }
    const riding = !clock.pending;
    from = riding ? alongFrom(drawn, next, clock) : drawn;
    const ride = node.animate(
      [{ translate: `0 ${-from}px` }, { translate: `0 ${-next}px` }],
      { duration: move.ms, easing: move.easing }
    );
    run = ride;
    if (riding) {
      ride.startTime = clock.startTime;
      return;
    }
    clock.ready.then(
      () => {
        if (run === ride && clock.startTime !== null) {
          ride.startTime = clock.startTime;
        }
      },
      () => undefined
    );
  };

  $effect(() => {
    const node = parts.node();
    const { move } = parts.stack;
    const lead = parts.rides() ? parts.lead() : null;
    if (!node) {
      return;
    }
    untrack(() => go(node, move, lead));
  });
  $effect(() => () => run?.cancel());
}
