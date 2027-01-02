import type { AwayNote } from "@cawco/core/away-note";
import { detach } from "@cawco/core/detach";
import type {
  ProjectOfferAccepted,
  ProjectOfferSummary,
} from "@cawco/core/frames";
import { LET_GO } from "@cawco/core/let-go";
import { questionsOf } from "@cawco/core/question";
import { getContext, type Snippet, setContext, untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { z } from "zod";
import {
  deliveringNow,
  deliverWithRoot,
  type FrameObserver,
  frameObserver,
} from "#lib/platform/frame-observer.js";
import { whenIdle } from "#lib/platform/idle-build.svelte.js";
import { softKeyboard } from "#lib/platform/keyboard.svelte.js";
import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
import type { GrowChange } from "#lib/platform/motion/grow-cut.js";
import { keyed } from "#lib/platform/motion/keyed.svelte.js";
import {
  goesWith,
  hasSetOut,
  layoutClock,
  underWay,
} from "#lib/platform/motion/move-clock.js";
import { holdSkipped } from "#lib/platform/motion/rest.js";
import type { ReflowClock } from "#lib/platform/motion/rows.svelte.js";
import { caretToEnd } from "#lib/platform/open-field.js";
import { readJson, unstore, writeJson } from "#lib/platform/storage.js";
import type { RowDrawn } from "../decisions/host/row-drawn";
import { OWN_FIELD } from "../question";
import {
  type FirstCard,
  type FirstStack,
  STACK_SIZES_KEY,
} from "./first-measured";
import { GrownShape, type ShapeOptions, type ShapeSize } from "./grown";
import type { ComposerAsk } from "./grown-ask.svelte";
import { type Standing, swipeAway } from "./grown-swipe";
import {
  type AskNeeds,
  FLOORS,
  type FloorKind,
  foldOf,
  foldRoomIn,
  scrollerIn,
} from "./stack-floors";
import {
  BEHIND_LENGTHS,
  barOf,
  behindRows,
  gapOf,
  place,
  type StackPlace,
  trayLift,
} from "./stack-geometry";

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
   * Folded to the pill's own row by the reader (a minimized question or note): kept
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
  /** Its row of drawings as it first stands (grown-ask `askDrawsOf`), told the same way. */
  draws: RowDrawn | null;
  kind: "ask";
  /** It has something to read beside its answer as it first stands (grown-ask `askReadsOf`): its card says so from its build, the server's too. */
  reads: boolean;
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
 * (the Composer Layer Rule), which keeps the room the pile had there
 * (`StackPile.waits`). It goes by its Close, its chip, or Esc (the
 * stack's), and is put away by an ask arriving or anything else the person
 * opens over the pill (`ducked`). Kept built, folded in the pill, while its
 * chip stands and it is shut, as a minimized question is: opening it only
 * starts its move, and builds nothing (plan 5.1, rules 4 and 6).
 */
export interface StackLayer {
  /** Its whole form, told whether its controls are the person's (StackCard `up`). */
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
  /** It shows the question the composer is asked, whole: the question's bar steps aside while it stands. */
  tells?: boolean;
}

/** The plan or the list of what waits, first in its pile's order. */
export interface LayerSurface extends SurfaceCommon {
  kind: StackLayer["kind"];
  layer: StackLayer;
}

export type StackSurface =
  AskSurface | LayerSurface | NoteSurface | OfferSurface;

/**
 * The same card's words and what it draws, field for field: handed one
 * equal to the one it holds, a card keeps it, and what it draws from it
 * stands. Each conversation's surfaces are made afresh on any change to any
 * of them (Composer `stackConversations`); taken as new, a press on one
 * card drew every card in every pile again.
 */
function sameSurface(held: StackSurface, next: StackSurface): boolean {
  const a = Object.entries(held);
  return (
    a.length === Object.keys(next).length &&
    a.every(([key, value]) =>
      Object.is(value, (next as unknown as Record<string, unknown>)[key])
    )
  );
}

/** A kind that folds to its bar in the pill's own row (card-bar.svelte.ts). */
type BarredSurface = AskSurface | NoteSurface;
const bars = (surface: StackSurface): surface is BarredSurface =>
  surface.kind === "ask" || surface.kind === "note";

/** It waits in the pill, kept built and out of the order: folded to its bar. */
const aside = (surface: StackSurface): boolean => !!surface.folded;

/** A kind the person opens from the tray row: it takes the pile's front, the rest waiting in the pill. */
const opens = (kind: StackSurface["kind"]): kind is StackLayer["kind"] =>
  kind === "plan" || kind === "waiting";

/** What the person opens over the pill, by kind. */
export type OpenedKind = "recall" | "edit" | "canvas" | "menu" | "find";

/**
 * What one opened surface puts away as it opens, one at a time over the
 * pill: a menu or find's places, the canvas and one another; the canvas, a
 * menu or find's places. The wheel and the queued edit refuse one another
 * themselves (`refuses`), and a menu typed in the queued edit's words stands
 * over it.
 */
const RIVALS: Record<OpenedKind, ReadonlySet<OpenedKind>> = {
  canvas: new Set(["menu", "find"]),
  edit: new Set(),
  find: new Set(["menu", "find", "canvas"]),
  menu: new Set(["menu", "find", "canvas"]),
  recall: new Set(),
};

/**
 * What the person opens over the pill that stands in front of every pile:
 * the recall wheel, the queued edit, the canvas, a `/` or `@` menu, find's
 * places. It is first in the order (`opened`), one at a time: while it
 * stands every pile waits in the pill. The wheel, the queued edit and the
 * canvas each grow in an outline the stack makes for it on the composer's
 * shell (`grow`, `outline`), the pill's own shape with shoulders that curve
 * in (grown.ts), and fold back into the pill (`fold`); the stack takes it
 * off once it has (`close`). A menu and find's places stand straight in the
 * stack's own card (`straight`).
 */
export interface OpenedSurface {
  /** Esc puts it away (the canvas folds to its chip); one with none hears its keys itself. */
  readonly escape?: () => void;
  /** Standing straight in the stack's card, its rows travel on the card's clock as they change (`OpenedCard.clock`): the card's outline goes from one height to the next with them. Else a change of its height lands at once. */
  readonly glides?: boolean;
  /** A touch that began on the composer pans no page under it while it stands (the wheel rolls it). */
  readonly holdsTouch?: boolean;
  readonly kind: OpenedKind;
  /** A press it holds moves or lets go, anywhere on the page. */
  readonly pointer?: (event: PointerEvent) => void;
  /** A press lands while it stands: outside the composer (`outside`), or on its outline. */
  readonly press?: (event: PointerEvent, outside: boolean) => void;
  /** Put away at once: an ask arrived on the conversation written to, or a rival opened (`RIVALS`). */
  readonly putAway: () => void;
  /**
   * It stands on the pill's top at the pill's height: its outline glides
   * with each change of that height on the pill's own frames, and it is
   * told the height it stands on (`set`) as the glide takes it.
   */
  readonly ride?: { base: () => number; set: (base: number) => void };
  /** A straight one (`straight`) is asked for: it stands in the stack's card while this says so, and folds back into the pill once it stops. */
  readonly stands?: () => boolean;
  /** An ask arriving leaves it standing (a menu, find's places, the wheel, a queued message being edited: the person is at it with the keys); the ask comes up once it closes. */
  readonly stays?: boolean;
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
  options?: ShapeOptions;
}

/** A kind of card the person sizes: each kind keeps its own height. */
export type StackSizeKind = StackSurface["kind"];

/** Where this device keeps them; the first paint reads them too (first-measure.ts). */
const SIZES_KEY = STACK_SIZES_KEY;
const KEPT_SIZES = z.object({
  note: z.number().positive().optional(),
  offer: z.number().positive().optional(),
  plan: z.number().positive().optional(),
  waiting: z.number().positive().optional(),
});
type KeptSizes = z.output<typeof KEPT_SIZES>;

/**
 * The height the person gave a card by its handle (StackCard's), px: none
 * until they drag it, and then the card stands at it. A question is sized
 * for itself alone and only while the page stands: each ask opens as tall
 * as it needs (theme.css `--spacing-ask-room-reads`), so one dragged small
 * cuts no later one's options. Every other kind keeps its height on this
 * device, every card of that kind alike. The card clamps it to its least
 * and its room each time it stands, so a window grown again gets it back.
 */
class StackSizes {
  /**
   * What this device kept, read as the page's code loads (the server keeps
   * none), so a card the page hydrates stands at the height the first paint
   * drew it at from the same keep (first-measure.ts).
   */
  heights = $state<KeptSizes>(readJson(SIZES_KEY, KEPT_SIZES, {}));
  /** Each question's, by its card's key; `*` every question's (a states file's story). */
  asks = $state<Record<string, number>>({});
  /** A hand is sizing a card: every move of the stack lands at once, the card's top under the hand. */
  dragging = $state(false);

  /** Stands at `heights` as though this device had kept them, `ask` for every question (a states file's story). */
  hold({ ask, ...heights }: KeptSizes & { ask?: number }): void {
    this.heights = heights;
    this.asks = ask === undefined ? {} : { "*": ask };
  }

  /** The height `card` was given, px; none for its own. */
  of(card: SizedCard): number | undefined {
    return card.kind === "ask"
      ? (this.asks[card.key] ?? this.asks["*"])
      : this.heights[card.kind];
  }

  /** `card` at `px`; `done` once the drag or the key lets go, when a kind's is kept. */
  set(card: SizedCard, px: number, done: boolean): void {
    this.dragging = !done;
    if (card.kind === "ask") {
      this.asks = { ...this.asks, [card.key]: px };
      return;
    }
    this.heights = { ...this.heights, [card.kind]: px };
    if (done) {
      this.#keep();
    }
  }

  /** `card` back to its own height. */
  reset(card: SizedCard): void {
    this.dragging = false;
    if (card.kind === "ask") {
      const { [card.key]: _gone, ...rest } = this.asks;
      this.asks = rest;
      return;
    }
    const { [card.kind]: _gone, ...rest } = this.heights;
    this.heights = rest;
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

/** What a card is sized by: its kind, and for a question its own key. */
interface SizedCard {
  readonly key: string;
  readonly kind: StackSizeKind;
}

/** Every card's on the stack: a question's for itself, every other kind's on this device. */
export const stackSizes = new StackSizes();

/**
 * What a card on the stack is told of its height, and tells it back
 * (StackCard's context): the height the person gave it (`stackSizes`), which the
 * card clamps to its least and its room (theme.css `stack-held`), none for
 * its own; its least, the smallest state it stands whole in, which the card
 * measures (stack-floors.ts) and a hand sizes it down to; and how it is put
 * away, where the card itself knows.
 */
export interface StackHold {
  /** It is a pick between drawings: how many, and the widest's own width, px, once one has said it. On a desk the composer grows to hold their row at its real size while it stands whole in front. */
  draws?: RowDrawn | null;
  /** What the first paint measured an ask's card at, as the page hydrates it (first-measure.ts); none elsewhere. */
  readonly first?: AskNeeds;
  floor: number;
  /** Its least as `--stack-floor`, a length; none until measured. */
  readonly floorLength?: string;
  /** How tall it stands at rest where it holds more than its room, its edge under its last whole line (stack-floors.ts `foldOf`), px; null where it stands whole. */
  fold: number | null;
  /** That as `--stack-fold`, a length. */
  readonly foldLength?: string;
  /** As `--stack-h`, a length: the height the person gave it; none for its own height. */
  readonly height: string | undefined;
  /** The card's own Close, for the hand that pulls it down (the project joined). */
  putAway?: PutAway;
  /** It has something to read beside its answer (a question's context, a card's reason): on a desk the composer grows to the conversation's column while it stands whole in front (`ComposerStack.widened`). */
  reads?: boolean;
  /** Its conversation is the one the composer writes to: the card is on screen, or in the pill there. */
  readonly seen: boolean;
}

/** What a card in front asks the composer to stand wider for (theme.css `dock-widened`): what it has to read, or its row of drawings. */
export type Widened = "reads" | RowDrawn;

/** Two asks for width are one: the composer stands as it did. */
export const sameWidened = (a: Widened | null, b: Widened | null): boolean =>
  a === b ||
  (typeof a === "object" &&
    typeof b === "object" &&
    a?.count === b?.count &&
    a?.of === b?.of &&
    a?.widest === b?.widest);

/**
 * The least a hand makes the card in `body` and the most, px, as its style
 * resolves them (theme.css `--stack-least`, design.css `--stack-most`): read
 * as a hand takes hold of it, or a key steps it.
 */
export const rangeOf = (body: HTMLElement): readonly [number, number] => {
  const card = body.querySelector<HTMLElement>("[data-floor-of]");
  const px = (node: HTMLElement, name: string) =>
    Number.parseFloat(getComputedStyle(node).getPropertyValue(name)) || 0;
  const least = card ? px(card, "--stack-least") : 0;
  return [least, Math.max(least, px(body, "--stack-most"))];
};

/** Puts a card away, as its own Close or minimize does. */
export type PutAway = () => void;

const HOLD = Symbol("stack-hold");

/** Hands the cards StackCard draws their hold. */
export const holdStackCard = (hold: StackHold): StackHold =>
  setContext(HOLD, hold);

/** The hold of the card on the stack this is drawn in; none outside the stack (a thread, a story of the card alone). */
export const stackHold = (): StackHold | undefined =>
  getContext<StackHold | undefined>(HOLD);

/**
 * A card's least, kept in its `hold` as the boxes `watch` observes resize:
 * `least` reads it on the layout the frame has just done, inside the size
 * observer's delivery. The first reading comes in the frame the card mounts
 * in and is written there, so that frame is drawn with it; a resize after
 * (a new text, a face loading, a refusal under its lines) is written in the
 * next frame. Read in the effect that mounted the card, and again in the
 * next frame's callbacks, each card arriving on the stack laid the page out
 * ahead of the frame (the away note: 1.8ms of layout and 5.5ms of style at
 * 4x CPU, 390 wide). What else the reading measured is written with it
 * (`taken`). For an effect: hands back its cleanup.
 */
export function keepFloor(
  hold: StackHold,
  watch: (sizes: FrameObserver) => void,
  least: () => number,
  taken?: () => void
): () => void {
  // Mounted by what a delivery wrote, the frame can deliver it no more: its
  // first least is written in the next frame's answer.
  const inFrame = !deliveringNow();
  let read: number | null = null;
  const take = () => {
    if (read !== null) {
      hold.floor = read;
      read = null;
      taken?.();
    }
  };
  const sizes = frameObserver(take, {
    read: () => {
      read = least();
    },
    first: () => {
      if (!inFrame) {
        sizes.request();
        return;
      }
      return take;
    },
  });
  watch(sizes);
  // What its first write resizes is delivered again in the same frame.
  if (inFrame) {
    deliverWithRoot();
  }
  return () => sizes.disconnect();
}

/** Each row of `scroller` that slides now (motion/rows, a list on its own clock). */
const slidesIn = (scroller: HTMLElement | null): Animation[] =>
  [...(scroller?.querySelectorAll<HTMLElement>("[data-flip-over]") ?? [])]
    .flatMap((row) => row.getAnimations())
    .filter((run) => run.playState === "running");

/**
 * Card `card` of `kind`, which scrolls in one part, kept in its `hold`: its
 * least and where it folds at rest, as the card, its scroller, any block it
 * holds or its room resizes (a new text, a face loading, the pane's
 * height). For an effect: hands back its cleanup.
 *
 * From the person's first press, key or scroll in it, it folds where it did
 * until its room changes: a press that unfolds a row would else move the
 * card's top, and the row away from their finger. Its fold is the most it
 * stands at, so with less in it, it is still as short as that. It is read
 * with its rows at rest: one that slides is drawn where it was.
 */
export const keepScroller = (
  hold: StackHold,
  card: HTMLElement,
  kind: Exclude<FloorKind, "ask" | "offer">
): (() => void) => {
  const scroller = scrollerIn(card);
  const room = foldRoomIn(card);
  let fold: number | null = null;
  let least = 0;
  /** The room it stood in at the person's first act in it. */
  let actedIn: number | null = null;
  const acts = new AbortController();
  for (const act of ["pointerdown", "keydown", "wheel"] as const) {
    card.addEventListener(
      act,
      () => {
        actedIn ??= room?.offsetHeight ?? 0;
      },
      { capture: true, passive: true, signal: acts.signal }
    );
  }
  let sizes: FrameObserver | undefined;
  let waits = false;
  const stop = keepFloor(
    hold,
    (observer) => {
      sizes = observer;
      observer.observe(card);
      if (scroller) {
        observer.observe(scroller);
        observer.observeChildren(scroller);
      }
      if (room) {
        observer.observe(room);
      }
    },
    () => {
      const slides = slidesIn(scroller);
      if (slides.length > 0) {
        if (!waits) {
          waits = true;
          detach(
            Promise.allSettled(slides.map((run) => run.finished)).then(() => {
              waits = false;
              sizes?.readNext();
            }),
            "read a card's fold with its rows at rest"
          );
        }
        return least;
      }
      if (actedIn !== null && actedIn !== (room?.offsetHeight ?? 0)) {
        actedIn = null;
      }
      if (actedIn === null) {
        fold = foldOf(card, kind);
      }
      least = FLOORS[kind](card) ?? 0;
      return least;
    },
    () => {
      hold.fold = fold;
    }
  );
  return () => {
    acts.abort(LET_GO);
    stop();
  };
};

/** The away note standing on a conversation's pile (AwayNoteCard). */
export interface StackNote {
  /** Put away: it stands, out of reach, until the transcript has drawn what it uncovers (SessionPane `standingNote`), and then goes. */
  goes: boolean;
  note: AwayNote;
}

/**
 * The phone's strip of conversations, as the composer's piles lie on it
 * (PaneLeaf, ComposerStack): each at its conversation's screen, a share of
 * the strip's track, as its pane is, so the browser carries it with the
 * pane in every frame of a swipe.
 */
export interface StackStrip {
  /** Where conversation `id`'s screen starts; undefined for one not on the strip. */
  left: (id: string) => string | undefined;
  /** Conversation `id` stands beside the one in front: its pile is drawn, to come into view with its pane. */
  near: (id: string) => boolean;
  /** One screen. */
  width: string;
}

/**
 * The pill's width and place in a screen of the composer's dock: its tray
 * row's, its column's and each window of its stack's (Composer,
 * ComposerStack), each a grid item of a box a screen wide that centres it.
 */
export const PILL_LANE =
  "not-group-data-flush/dock:desk:ms-inside not-group-data-flush/dock:max-desk:justify-self-stretch not-group-data-flush/dock:max-desk:mx-items not-group-data-flush/dock:max-desk:w-auto w-composer-w";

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
  /** What of its transcript rides on the pile's top with the tray row (`rideTray`): its foot fade and its "Jump to latest". */
  riders?: readonly HTMLElement[];
  /** Something stands in the tray row, which the transcript then keeps clear, and which rides on the pile's top; taken so where it is not said. */
  trayStands?: boolean;
}

export interface StackConversation {
  /** The conversation's id: what the composer's `showing` names. */
  id: string;
  surfaces: readonly StackSurface[];
}

/**
 * An ask arriving, or a card pressed back up from its bar, puts away what
 * the person opened from the tray row (plan 4.3), once the pass that heard
 * it is over: its owner's state is not that effect's to write.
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
  /** The move's clock: an animation with no target, its duration and easing the move's (move-clock.ts). What goes with the move rides it (move-clock `goesWith`). */
  clock: Animation;
  easing: string;
  from: number;
  /** How long what is left of it runs, ms; 0 lands at once. */
  ms: number;
  /** The clock is the stack's own, to let go when the next move comes. */
  own: boolean;
  /** How much taller the pill became as it was asked for, px: what stands over the pill moved up by that much with nothing else (ComposerStack `turnRow`). */
  pill: number;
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
 * stands at `now` there: a rider that takes a running clock goes on from
 * where it is drawn, in step with what the clock moves, and never jumps.
 */
function alongFrom(now: number, to: number, clock: Animation): number {
  const k = clock.effect?.getComputedTiming().progress ?? 0;
  return k >= 0.99 ? to : (now - to * k) / (1 - k);
}

/**
 * How long after an answer the person is still tapping through a run of asks
 * (`StackPile.tapping`). The owner answered ten in 5.2s, one each 520ms;
 * twice that is still the same run, and reading a card's reason before the
 * next answer (several lines) takes longer: that pause ends it, and the
 * transcript shows what the answers brought. Our call.
 */
const TAPPING_MS = 1000;

/** How soon after an answer the next key is still part of giving it: an Enter out of habit follows within a few hundred ms. Our call. */
const SAME_ACT_MS = 1000;

/** The clock of a move `ms` long on the drawer's curve, set going with the transitions the same change starts (move-clock `layoutClock`). */
const clockOf = (ms: number): Animation =>
  layoutClock(ms, ease("--ease-drawer"));

/**
 * One card: the surface it draws (kept as it was while it leaves), and what
 * the person's hand and keys did in it. Where it stands is the layout's
 * (StackCard's slot in its pile's column): nothing of it is measured to
 * place it.
 */
export class StackEntry {
  readonly key: string;
  readonly kind: StackSizeKind;
  /**
   * It was queued as its pile was built: it stood there before anything
   * was drawn, and the card that stands in front takes a press from its
   * first frame.
   */
  readonly stood: boolean;
  /**
   * What it draws. This, `floor`, `fold`, `reads` and `draws` are made in
   * the constructor with their first values, never declared empty and written
   * after: while an `await` in the page is pending (a pane's code loading),
   * every other update reads what that one wrote as it was before, and a
   * card built in it was read with no surface, which took the composer down.
   */
  surface: StackSurface;
  /** The least it stands whole at, px, as its body measures it (`StackHold`): where a hand stops making it shorter. */
  floor: number;
  /** How tall it stands at rest where it holds more than its room, px, as its body measures it (`StackHold`). */
  fold: number | null;
  /** It has something to read beside its answer, as its body tells it (`StackHold`). */
  reads: boolean;
  /** Its row of drawings, as its body tells it (`StackHold`). */
  draws: RowDrawn | null;
  /** It is no longer queued: out of the pile's column at once, or, the last one standing, folding into the pill with its pile; taken off the page after. */
  leaving = $state(false);
  /** A hand is sizing it now. */
  sized = $state(false);
  /** The element that moves. */
  el: HTMLElement | null = null;
  /** Its body, as tall as it lays out. */
  body: HTMLElement | null = null;
  /** How far down a hand holds its ground, px. */
  held = 0;
  /** The last press in it was a key's, not a finger's or a mouse's. */
  keys: boolean;
  /** That key answered it here: the card after it may take the keys on. */
  answered: boolean;
  /** Its answer was taken as given, so nothing more pressed in it changes that; until it is queued again. */
  done: boolean;
  /** The focus was last in it, and has gone to nothing else since. */
  within: boolean;
  /** The focus is on its way to it, from the card before it or from its small form: it takes it once it stands in front (StackCard). */
  takes = $state(false);
  /** The control of the card before it the keys walked with, by name (`data-walks`): they go to its own. */
  walked: string | undefined;

  /** What the first paint measured of it, where the page hydrates the card the server drew (first-measured.ts). */
  readonly first: FirstCard | undefined;

  constructor(surface: StackSurface, stood: boolean, first?: FirstCard) {
    this.key = surface.id;
    this.kind = surface.kind;
    this.surface = $state.raw(surface);
    this.stood = stood;
    this.keys = false;
    this.answered = false;
    this.done = false;
    this.within = false;
    this.first = first;
    this.floor = $state(first ? first.floor : 0);
    this.fold = $state(first ? first.fold : null);
    // Told from what it asks before its body says so (StackHold `reads`).
    this.reads = $state(surface.kind === "ask" && surface.reads);
    this.draws = $state(surface.kind === "ask" ? surface.draws : null);
  }

  /** The key held down since the focus was in it; none until one is. */
  #held: string | null = null;

  /** A press in it, `keys` a key's: what it answers, if it does, comes after. */
  press(keys: boolean): void {
    this.keys = keys;
    this.answered = false;
  }

  /** A key pressed in it: whether it is one held down since before the focus came, which is no press of anything here. */
  stale(event: KeyboardEvent): boolean {
    if (event.repeat && this.#held !== event.code) {
      return true;
    }
    this.#held = event.code;
    this.press(true);
    return false;
  }

  /** The focus came into it from elsewhere. */
  came(): void {
    this.#held = null;
  }

  /** Its first control only answers, as an option of a question or a pick does; one that grants something (a permission, an offer) is never chosen for the person. */
  get #chooses(): boolean {
    const { surface } = this;
    if (surface.kind === "ask") {
      const { ask } = surface;
      return (
        ask.kind === "parked" ||
        !!questionsOf(ask.request.toolName, ask.request.input)
      );
    }
    return surface.kind !== "offer";
  }

  /** The person answered it here. */
  answer(): void {
    this.answered = this.keys && this.within;
  }

  /**
   * It takes the keys. Where the person went to it (`went`): after a key, the
   * control it was walked to with, else the field of their own words where it
   * stands open (the words they were writing as its asker put it in the last
   * one's place), at their end, else its first; after a mouse, what of it is
   * answered by keys alone (`KEYED`). Else the card itself holds them, where
   * no key answers it until Tab takes the person to a control: come after one
   * they answered, a card that grants something (`#chooses`), or after a
   * finger, where a field would bring up a phone's keyboard.
   */
  enter(went: boolean): void {
    const { body, el, walked } = this;
    this.walked = undefined;
    if (!(body && el)) {
      return;
    }
    let first = went
      ? body.querySelector<HTMLElement>(`[data-walks="${walked}"]`)
      : null;
    if (went && this.#chooses && !first) {
      if (this.keys) {
        first =
          body.querySelector<HTMLElement>(OWN_FIELD) ?? firstControl(body);
      } else if (matchMedia("(pointer: fine)").matches) {
        first = body.querySelector<HTMLElement>(KEYED);
      }
    }
    first?.focus({ preventScroll: true });
    if (first) {
      caretToEnd(first);
    }
    if (!first || document.activeElement !== first) {
      el.focus({ preventScroll: true });
    }
  }

  /** It waits in the pill, kept built: folded to its bar (`aside`). */
  get folded(): boolean {
    return aside(this.surface);
  }

  /** It stands as its bar in the pill's own row. */
  get barred(): boolean {
    return bars(this.surface) && !!this.surface.folded && !this.leaving;
  }

  /**
   * A question that waited before the page came, drawn standing by the
   * server, which knows no screen: a phone folds it to its bar as the page
   * arrives (SessionPane `foldsOnArrival`), so until then a phone's screen
   * draws the pile without it (StackPile `foldsPlaces`, design.css
   * `folds-arrival`).
   */
  get arriving(): boolean {
    const { surface } = this;
    return surface.kind === "ask" && surface.ask.arriving === "stands";
  }
}

/** What of `surfaces` queues on its pile, none of it waiting aside in the pill (`aside`): one string, so a change of it is told by it. */
const queuedIn = (surfaces: readonly StackSurface[]): string =>
  surfaces
    .filter((surface) => !aside(surface))
    .map((surface) => surface.id)
    .join("\n");

/**
 * A front card's box (a pile's whole card, the straight card's host)
 * telling its outline where it stands: the height the layout reports it at,
 * written on the outline inside the frame that laid it out (design.css
 * `stack-outline`, `--front-h`, or `--front-h-folds` for the front on a
 * screen that folds a question that waited, `folds-arrival`). It places no
 * card, which the layout does: the outline, a layer drawn under the front,
 * goes to that card's top by its own `translate`, on the compositor. Named
 * as a CSS anchor and sized by it, the outline held everything that moves
 * the composer (the keyboard's ride, a pile's rise, a tab's settle, the
 * deck) on WebKit's main thread (KeyframeEffect
 * `computeAnimationIsAcceleratedAndAffectsAnchorGeometry`). Until its first
 * report the outline stands hidden and the front draws its own ground.
 */
export const outlineFrom =
  (outline: () => HTMLElement | null, folds = false): Attachment<HTMLElement> =>
  (node) => {
    const sizes = frameObserver(null, {
      inside: (entries) => {
        const height = entries.findLast((entry) => entry.target === node)
          ?.borderBoxSize[0]?.blockSize;
        if (height === undefined) {
          return;
        }
        return () => {
          const drawn = outline();
          drawn?.style.setProperty(
            folds ? "--front-h-folds" : "--front-h",
            `${height}px`
          );
          drawn?.setAttribute("data-outlined", "");
        };
      },
    });
    sizes.observe(node);
    return () => sizes.disconnect();
  };

/**
 * One conversation's pile: a column of cards from the pill's top up, laid
 * out by the page (ComposerStack.svelte, StackCard's slot). The script says
 * only which card is where in the order: the front whole, the one behind as
 * its small form a row over it, one more as an edge over that. The pile
 * rises out of the pill and folds into it by its own `translate` (design.css
 * `stack-pile`), and the outline round the front goes from one card's top to
 * the next one's by its own translate (`stack-outline`, `outlineFrom`).
 */
export class StackPile {
  readonly id: string;
  /** Its cards, queued and leaving, by key, in the order they came. */
  readonly cards = new SvelteMap<string, StackEntry>();
  /** The card the person brought forward, until it leaves or an ask comes. */
  chosen = $state<string | null>(null);
  /** The pile stands over the pill, or is still folding into it. */
  up = $state(false);
  /**
   * How tall its column is laid out, px: the one size of the pile script
   * reads, as the layout reports it (ComposerStack.svelte), for what stands
   * outside the composer's box and moves with the pile's top: the room the
   * transcript keeps under its last row, and the tray row, its fade and its
   * "Jump to latest" riding on the top (`rideTray`). No box in the
   * transcript can be sized or moved by a box in the composer in CSS: an
   * anchor must stand inside the box it positions.
   */
  height = $state(0);
  /**
   * The outline round the front glides from one card's top to the next
   * (design.css `stack-outline`): once the pile has stood drawn, so as it
   * rises out of the pill the outline rises with it, at the card's top.
   */
  glides = $state(false);
  /** The outline round the front card (ComposerStack.svelte): its ground, which a hand pulls down without its body. */
  outline: HTMLElement | null = null;

  /** The front card's slot (StackCard), telling its outline where it stands; `folds`: the front on a screen that folds a question that waited. */
  frontSize(folds: boolean): Attachment<HTMLElement> {
    return outlineFrom(() => this.outline, folds);
  }
  /** The card the person went to, by its bar or its small form, until it goes: it may take the keys, where one that came up by itself may not. */
  #went: string | null = null;

  /** The person goes to card `key`. */
  went(key: string): void {
    this.#went = key;
  }

  /** The person went to `card`: by its own bar or small form, by its place in the run of asks, or by opening it from the tray row. */
  wentTo({ key, surface }: StackEntry): boolean {
    return (
      this.#went === key ||
      opens(surface.kind) ||
      (surface.kind === "ask" &&
        surface.ask.run.went !== null &&
        key === `ask:${surface.ask.run.went}`)
    );
  }

  /** `card` goes, or steps back: up again by itself, it takes no keys. */
  gone({ key, surface }: StackEntry): void {
    if (this.#went === key) {
      this.#went = null;
    }
    if (surface.kind === "ask" && key === `ask:${surface.ask.run.went}`) {
      surface.ask.run.went = null;
    }
  }
  /** How far down a hand holds its top, px: its next move sets out from there, and one it has brought down into the pill is over at once. */
  pulled = 0;
  /** How much taller the pill has just become under it, px, until its next move (ComposerStack `turnRow`). */
  #turned = 0;

  /** The pill's top moves by `by` px under the pile, in the press that asks it to. */
  turn(by: number): void {
    this.#turned += by;
  }
  readonly #stack: ComposerStack;
  #move: StackMove | null = null;
  /** It was built with cards queued: its first move lands at once, where the page's HTML drew them. */
  readonly #stood: boolean;
  /** The keys of what stood queued on it (not leaving, not folded) at its last take. */
  #queued: string;
  /**
   * It holds still: it was built with cards queued on it, or its
   * conversation came in front with them standing (`stand`), and nothing has
   * changed it since. What rides on its top lands at once, so what stood
   * there before anything was drawn stands where it lands. The first change
   * the pile itself sees ends it for good: a card coming, going or folding,
   * one brought forward, the pile ducked, the person's hand on a card
   * (`settle`).
   */
  still = $state(false);

  /** Built with what queues on its conversation, each card at what the first paint measured of it. */
  constructor(
    id: string,
    stack: ComposerStack,
    surfaces: readonly StackSurface[]
  ) {
    this.id = id;
    this.#stack = stack;
    for (const surface of surfaces) {
      this.cards.set(
        surface.id,
        new StackEntry(surface, true, stack.firstCard(id, surface.id))
      );
    }
    // Built with cards queued, it holds still, and stands over the pill from
    // its first render, the server's too: the pill's ground is the stack's.
    this.#queued = queuedIn(surfaces);
    this.#stood = this.#queued !== "";
    this.still = this.#stood;
    this.up = this.#stood;
    this.glides = this.#stood;
  }

  /** What is queued, front first. */
  readonly order = $derived.by((): string[] => {
    const queued = [...this.cards.values()]
      .filter((card) => !(card.leaving || card.folded))
      .sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
    // Opened from the tray row, it stands before the one brought forward too,
    // which has the front again once it is shut.
    const chosen =
      queued.find((card) => opens(card.kind)) ??
      queued.find((card) => card.key === this.chosen);
    return (
      chosen ? [chosen, ...queued.filter((card) => card !== chosen)] : queued
    ).map((card) => card.key);
  });

  /** The card standing in front, whole; none while none is queued. */
  readonly front = $derived(this.cards.get(this.order[0] ?? ""));

  /** The outline's place among the cards (StackCard's `--stack-z`, twice the order's): over every card behind the one standing whole, under it. */
  readonly outlineZ = $derived.by(() => {
    const whole = this.front ?? this.folding;
    return whole ? 2 * this.placeOf(whole).z - 1 : 0;
  });

  /** The card the person opened from the tray row, from the update that opens it until it is put away. */
  readonly opening = $derived(
    [...this.cards.values()].find(
      (card) => opens(card.kind) && !(card.leaving || card.folded)
    )
  );

  /** The card the person opened from the tray row, standing in front; none while none is. */
  readonly layer = $derived(
    this.front && opens(this.front.kind) ? this.front : undefined
  );

  /** It stands over the pill: something is queued, and nothing the person opened has the composer. */
  readonly raised = $derived.by(
    () => this.order.length > 0 && !this.#stack.ducked
  );

  /**
   * The card that stood whole in front as the last one queued left: it
   * folds into the pill with its pile, as it stood, and is taken off the
   * page once the pile has landed there (`landed`).
   */
  folding = $state.raw<StackEntry | null>(null);

  /** Where the cards of `order` stand: `opened`, one the person opened in front. */
  #placed(order: readonly string[]): Record<string, StackPlace> {
    return place({ opened: opensFirst(this.cards, order), order });
  }

  readonly places = $derived.by(() => this.#placed(this.order));

  /** A card queued is a question that waited before the page came, which a phone's screen folds to its bar (`arriving`). */
  readonly arrives = $derived(
    this.order.some((key) => this.cards.get(key)?.arriving)
  );

  /** The order on a phone's screen while a question that waited stands: the pile without it (`arriving`). */
  readonly #foldsOrder = $derived(
    this.arrives
      ? this.order.filter((key) => !this.cards.get(key)?.arriving)
      : this.order
  );

  /** Where each card stands on a phone's screen while a question that waited stands (`arrives`); else `places`. */
  readonly foldsPlaces = $derived.by(() =>
    this.arrives ? this.#placed(this.#foldsOrder) : this.places
  );

  /**
   * The room the front card has, as a length the layout resolves in the
   * stack's window: its column (`100cqb`) less what it leaves clear under
   * its top (`stack-clear`), the tray row where it rides, and the rows
   * behind the front; `folds`, on a phone's screen (`foldsPlaces`).
   */
  roomLength(folds: boolean, tray: boolean): string {
    const order = folds ? this.#foldsOrder : this.order;
    const behind = opensFirst(this.cards, order)
      ? 0
      : behindRows(order.length - 1);
    return `calc(100cqb - var(--stack-clear) - ${tray ? "var(--tray-row)" : "0px"} - ${BEHIND_LENGTHS[behind]})`;
  }

  /** Every card queued is a question that waited before the page came: a phone's screen, which folds each to its bar, draws none of the pile (design.css `folds-arrival`). */
  readonly arrivingAlone = $derived(
    this.order.length > 0 &&
      this.order.every((key) => this.cards.get(key)?.arriving)
  );

  /**
   * How high the pile stands over the pill's top, where its move lands, px:
   * its column's height while it stands raised, 0 once it folds or ducks.
   */
  readonly top = $derived(this.raised ? this.height : 0);

  /** What stood over the pill as the person opened something in front of it ({@link waits}). */
  #parked = 0;

  /**
   * What waited as the person answered an ask and the next of its run took
   * its place, while they tap on through it (`tapping`): the room the
   * transcript keeps holds at it ({@link waits}), so no row moves with each
   * card's height, and settles once as they stop.
   */
  #runRoom = $state<number | null>(null);
  #stopped: ReturnType<typeof setTimeout> | undefined;

  /**
   * The person is tapping through a run of asks: from an answer that stands
   * the next ask of the run in its place until no ask stands in front, they
   * go to another conversation, or {@link TAPPING_MS} pass with no answer.
   * The transcript holds still under the cards meanwhile (Transcript
   * `footHolds`), and settles once as it ends. It times nothing the person
   * does: no press waits on it.
   */
  readonly tapping = $derived(this.#runRoom !== null);

  /**
   * Tapping through a run of asks goes on from an answer (`answered`) that
   * stands the next ask in the answered one's place, the room held at what
   * waited before it (`waited`), and stops once no ask stands in front.
   */
  #tapped(answered: boolean, waited: number): void {
    if (this.front?.kind !== "ask") {
      this.stopTapping();
    } else if (answered) {
      this.#runRoom ??= waited;
      clearTimeout(this.#stopped);
      this.#stopped = setTimeout(() => this.stopTapping(), TAPPING_MS);
    }
  }

  /** The person stopped tapping through the run: the room and the transcript settle, once. */
  stopTapping(): void {
    clearTimeout(this.#stopped);
    this.#runRoom = null;
  }

  /**
   * How high what waits stands over the pill's top, px: the pile's {@link top},
   * and as much while something the person opened stands in front of it (the
   * plan, the list of what waits, a menu, the wheel), so nothing the
   * transcript shows moves as that opens or shuts (the Composer Layer Rule).
   * None under find's places, which park there themselves (DockFoot
   * `findHeight`).
   */
  // @kept only with nothing in front, as the height it gives back then; asked again in front of it, the same
  readonly waits = $derived.by((): number => {
    if (this.#stack.holds("find")) {
      return 0;
    }
    if (this.#runRoom !== null) {
      return this.#runRoom;
    }
    if (!(this.layer || this.#stack.ducked)) {
      this.#parked = this.order.length > 0 ? this.height : 0;
    }
    return this.order.length > 0 ? this.#parked : 0;
  });

  /** A card stands placed in it (in the pill, while ducked): what stands on the pill steps aside, and a preview sheet folds to its tab on it. */
  readonly standing = $derived(this.order.length > 0 || !!this.folding);

  /** The asks standing placed in it, by id: one more is a question raised on whoever reads over the pile. */
  readonly asks = $derived(
    this.order.filter((id) => this.cards.get(id)?.kind === "ask")
  );

  /** Card `card` waits in the pill under the plan or the list of what waits, and the transcript keeps its room ({@link waits}). */
  keeps(card: StackEntry): boolean {
    return (
      this.layer !== undefined &&
      this.layer !== card &&
      this.order.includes(card.key)
    );
  }

  /**
   * Something is queued on it, from the update that queues it until the
   * fold of the last one has landed: what stands on the pill steps aside for
   * it in the build's own frame and comes back with the pill's ground at the
   * landing, so no move's frame restyles the dock.
   */
  readonly queued = $derived(this.order.length > 0 || !!this.folding);

  /** It holds an ask, standing or on its way, from its arrival until its fold has landed. */
  readonly holdsAsk = $derived(
    this.order.some((key) => this.cards.get(key)?.kind === "ask") ||
      this.folding?.kind === "ask"
  );

  /** What the card standing whole in front of it asks the composer to stand wider for; the one folding asks for as long as it stands. */
  readonly widened = $derived.by((): Widened | null => {
    const card = this.front ?? this.folding;
    if (!card || this.#stack.ducked) {
      return null;
    }
    return card.reads ? "reads" : card.draws;
  });

  /** How much taller the pill is for card `card`'s bar standing in it, px: nothing where another's shares the row. */
  rowOf(card: StackEntry): number {
    const shared = [...this.cards.values()].some(
      (other) => other !== card && other.barred
    );
    return shared ? 0 : this.#stack.bar;
  }

  /** Where card `card` stands on a phone's screen while a question that waited stands (`foldsPlaces`). */
  foldsPlaceOf(card: StackEntry): StackPlace {
    return this.foldsPlaces[card.key] ?? hiddenPlace(card === this.folding);
  }

  /** Where card `card` stands: its place, or, folding with the pile, whole as it stood; else in the pill. */
  placeOf(card: StackEntry): StackPlace {
    return this.places[card.key] ?? hiddenPlace(card === this.folding);
  }

  /**
   * The move the pile's top is on now, for what rides it outside the
   * composer's box (the transcript's room, the tray row): one per change of
   * its top, or of what waits under what the person opened ({@link waits}),
   * its clock made by whichever reader asks first in that change, so the
   * riders run on one clock. A rise out of the pill or a fold into it takes
   * `--duration-slow`, as the pile's own `translate` does; a change of height
   * while it stands, `--duration-base`, as its outline's does (design.css
   * `stack-pile`, `stack-outline`).
   */
  move(): StackMove {
    const to = this.top;
    const held = this.#move;
    const { waits } = this;
    const roomChanged = waits !== this.#roomed;
    this.#roomed = waits;
    if (held && held.to === to && !roomChanged && this.#turned === 0) {
      return held;
    }
    const pill = this.#turned;
    const from = held
      ? along(held.from, held.to, held.clock) - this.pulled - pill
      : 0;
    this.pulled = 0;
    this.#turned = 0;
    if (held?.own) {
      held.clock.cancel();
    }
    if (this.#stack.ducked) {
      this.settle();
    }
    const still =
      !motionOk.current ||
      this.#stack.still ||
      untrack(() => this.still) ||
      // Its first: the cards stand where the page's HTML drew them.
      (held === null && this.#stood) ||
      !(roomChanged || Math.abs(to - from) >= 0.5);
    // Out of the pill or into it, as the pile's `translate`; else as its outline.
    const runs =
      from < 0.5 || to < 0.5 ? dur("--duration-slow") : dur("--duration-base");
    const ms = still ? 0 : runs;
    const move: StackMove = {
      clock: clockOf(ms),
      easing: still ? "linear" : ease("--ease-drawer"),
      from: still ? to : from,
      ms,
      own: true,
      pill,
      to,
    };
    this.#move = move;
    return move;
  }

  /** What waited ({@link waits}) as the move now was made. */
  #roomed = 0;

  /** The pile's fold into the pill has landed (its `translate`'s transition ended), or it had none to make: the card that folded with it is taken off, and the pill's ground is its own again. */
  landed(): void {
    if (this.raised) {
      return;
    }
    this.up = false;
    this.glides = false;
    const gone = this.folding;
    if (gone) {
      this.folding = null;
      this.#stack.leave(this, gone);
    }
  }

  /** What stood there as it was built stands as it is: its moves from now on are seen. */
  settle(): void {
    if (untrack(() => this.still)) {
      this.still = false;
    }
  }

  /** Its conversation comes in front: what stands on it stands as it is from the first frame. */
  stand(): void {
    if (this.up) {
      this.still = true;
    }
  }

  /** The person brings card `key` forward: it takes the front, and the one there steps behind it. */
  bring(key: string): void {
    this.settle();
    if (this.order[0] === key) {
      return;
    }
    this.went(key);
    this.chosen = key;
  }

  /** Each card queued is handed its surface (kept where it is the same), and one new is built. */
  #hand(surfaces: readonly StackSurface[]): void {
    for (const surface of surfaces) {
      const card = this.cards.get(surface.id);
      if (!card) {
        this.cards.set(surface.id, new StackEntry(surface, false));
        continue;
      }
      if (!sameSurface(card.surface, surface)) {
        card.surface = surface;
      }
      if (card.leaving) {
        card.leaving = false;
        card.done = false;
        if (this.folding === card) {
          this.folding = null;
        }
      }
    }
  }

  /**
   * Each card's surface as now queued: new ones built, those gone leaving.
   * One that leaves the last one standing in front folds into the pill with
   * its pile (`folding`); any other is out of the column at once, the next
   * standing in its place in the same frame, and is taken off the page once
   * the page is idle: taken off in the press's own frame, a card's removal
   * cost 15-40ms at 4x CPU (Chromium, 390).
   */
  take(surfaces: readonly StackSurface[]): void {
    const keys = new Set(surfaces.map((surface) => surface.id));
    // An ask comes up.
    const arrives = surfaces.some(
      (surface) => surface.kind === "ask" && !this.cards.has(surface.id)
    );
    const raised = surfaces.some(
      (surface) =>
        bars(surface) &&
        !surface.folded &&
        this.cards.get(surface.id)?.surface.folded
    );
    const { front } = this;
    const waited = untrack(() => this.waits);
    this.#hand(surfaces);
    const queued = queuedIn(surfaces);
    if (queued !== this.#queued) {
      // A change of what is queued is one the person sees.
      this.settle();
      this.#queued = queued;
    }
    const gone: StackEntry[] = [];
    for (const card of this.cards.values()) {
      if (keys.has(card.key) || card.leaving) {
        continue;
      }
      card.leaving = true;
      gone.push(card);
    }
    // The one in front goes, answered or folded to its bar, and nothing is
    // left standing: it folds into the pill with its pile, as it stood.
    if (this.folding && this.order.includes(this.folding.key)) {
      this.folding = null;
    }
    if (front && this.order.length === 0 && this.up && !this.#stack.ducked) {
      this.folding = front;
    }
    for (const card of gone) {
      if (card !== this.folding) {
        this.#stack.leaveSoon(this, card);
      }
    }
    this.#tapped(front?.kind === "ask" && gone.includes(front), waited);
    if (queued !== "") {
      this.up = true;
    }
    if (arrives || raised) {
      putLayersAway(surfaces);
    }
    this.#keepChosen(surfaces, arrives);
  }

  /** The card brought forward keeps the front while it is queued, unless an ask arriving takes it while the person is not in it: no half-typed answer is pushed away. */
  #keepChosen(surfaces: readonly StackSurface[], arrives: boolean): void {
    // Gone, or folded to its bar: the next to come up is not the one brought forward.
    if (
      !surfaces.some((surface) => surface.id === this.chosen && !aside(surface))
    ) {
      this.chosen = null;
    }
    if (arrives && this.chosen) {
      const brought = this.cards.get(this.chosen);
      if (!brought?.el?.contains(document.activeElement)) {
        this.chosen = null;
      }
    }
  }
}

/** A card with no place of its own in the order: in the pill, or, folding with its pile, whole as it stood. */
const hiddenPlace = (folding: boolean): StackPlace =>
  folding
    ? { depth: 0, form: "whole", z: 99 }
    : { depth: 0, form: "hidden", z: 0 };

/** The front of `order` opens from the tray row (the plan, the list of what waits). */
function opensFirst(
  cards: ReadonlyMap<string, StackEntry>,
  order: readonly string[]
): boolean {
  const front = order[0] === undefined ? undefined : cards.get(order[0]);
  return !!front && opens(front.kind);
}

/**
 * The stack's own card for what the person opened that stands straight on
 * the pill (a `/` or `@` menu, find's places), kept for the composer's life
 * (ComposerStack.svelte), the box of what stands in it stood in its `host`.
 * It hangs from the pill's top as a card of the piles does, the same raised
 * card, as tall as its box lays out, and rises out of the pill and folds
 * back into it by its own `translate` (design.css `stack-straight`). What
 * stands in it stands still while it moves (plan 4.5), its words uncovered
 * as it rises and covered as it folds: its host goes the other way by its
 * own height on the same transition, cut at the card's top. Standing, a
 * change of its box's height is the layout's at once, and its outline goes
 * from the one height to the other as the piles' does (`stack-outline`); a
 * list whose rows travel asks for the clock of its change (`clock`), the
 * outline's curve from that frame, so rows and outline set out together.
 */
export class OpenedCard {
  /** The surface whose box stands in it, while one does. */
  surface = $state.raw<OpenedSurface | null>(null);
  /** The box it holds, which goes away once the card has folded with it. */
  box: HTMLElement | null = null;
  /** Puts the box it holds away, as another takes the card. */
  release: (() => void) | null = null;
  /**
   * Its box's laid-out height, px, as the layout reports it
   * (ComposerStack.svelte): for what stands outside the composer's box over
   * the transcript's foot (the room under find's places, DockFoot), and the
   * height a preview sheet stands over (`openedRise`). Nothing places the
   * card by it.
   */
  height = $state(0);
  /** Its surface's box is on its way out: it folds into the pill. */
  folding = $state(false);
  /** The box shown in it was away and has not stood yet: from the update that shows it until the card lands with it. */
  coming = $state(false);
  /** It stands over the pill, or is on its way down: from the update its surface stands in it until its fold has landed (`landed`). */
  up = $state(false);
  /** It stands raised over the pill: its surface stands, and does not fold. */
  readonly raised = $derived(this.surface !== null && !this.folding);
  /** It has risen and landed: its outline may go from one height of its box to the next (design.css `stack-outline`), where its box's rows travel (`OpenedSurface.glides`); as it rises the outline rises with it. */
  landedUp = $state(false);
  /** Its outline goes from one height of its box to the next, with its box's rows. */
  readonly glides = $derived(this.landedUp && !!this.surface?.glides);
  /** Its outline, which a hand pulls down without its box. */
  ground: HTMLElement | null = null;
  /** Where each straight surface's box is kept (`straight`): a box mounting before it is drawn is placed as it comes. */
  host = $state.raw<HTMLElement | null>(null);
  /** How far down a hand holds its outline, px. */
  held = 0;
  /** A finger put it down on the pill: its box goes away at once as its surface stops standing. */
  down: boolean;
  /** What waits for the fold to land, as the surface that asked for it. */
  #landing: (() => void) | null = null;

  constructor() {
    this.down = false;
  }

  /**
   * The clock a change of its box's rows runs on (motion/rows `reflow`):
   * its outline's curve, from the frame the change is laid out in. None
   * where the change lands at once: the card is down or folding, in a hand,
   * a key's action (motion/keyed), or less motion.
   */
  readonly clock = (): ReflowClock | null =>
    motionOk.current && !keyed.current && this.raised && this.held === 0
      ? {
          duration: dur("--duration-base"),
          easing: ease("--ease-drawer"),
          start: Number(document.timeline.currentTime),
        }
      : null;

  /** It rises: its surface stands. */
  rise(): void {
    this.up = true;
  }

  /** It folds into the pill with its box; `then` once it has landed there, unless it rose again meanwhile. */
  fold(then: () => void): void {
    this.folding = true;
    this.landedUp = false;
    this.#landing = then;
    if (!motionOk.current) {
      this.landed();
    }
  }

  /** Its `translate` has landed (its transition ended), or it had none to make. */
  landed(): void {
    this.coming = false;
    if (this.raised) {
      this.landedUp = true;
      return;
    }
    this.up = false;
    const then = this.#landing;
    this.#landing = null;
    then?.();
  }

  /** Down on the pill at once: a finger put it there. */
  settle(): void {
    this.#standUp();
    this.coming = false;
    this.landedUp = false;
    this.up = false;
    this.#landing = null;
  }

  /** A hand held its outline down: it stands back up with the card. */
  #standUp(): void {
    if (this.held === 0) {
      return;
    }
    this.held = 0;
    if (this.ground) {
      this.ground.style.translate = "";
    }
  }
}

/** A surface that stands straight in the stack's card: it says when it is asked for. */
export type StraightSurface = OpenedSurface & {
  readonly stands: () => boolean;
};

/** How a straight surface stands in the stack's card (ComposerStack `straight`): its kept box, and a finger's swipe down. */
export interface StraightStand {
  /** The clock a change of the box's rows runs on, the card's own (OpenedCard `clock`): what its list's `reflow` is given. */
  readonly clock: () => ReflowClock | null;
  /**
   * The box, built once and kept in the stack's card for the composer's
   * life: away (`data-away`: out of the card's flow, unseen and skipped,
   * motion/rest `holdSkipped`) while its
   * surface does not stand, shown in the card as it does, the card rising
   * to hold it and following its height, and away again once the card has
   * folded back into the pill with it. Opening it builds nothing.
   */
  readonly keep: Attachment<HTMLElement>;
  /** Its box is shown: from the update its surface stands until the card has folded with it. What it draws holds still while it folds. */
  readonly shown: boolean;
  /** A swipe down on what the box holds puts it away (grown-swipe.ts), while it stands; `dismiss` closes it once it is down. */
  readonly swipe: (dismiss: () => void) => Attachment<HTMLElement>;
}

/** Where a composer's `/` and `@` menus stand: its stack's card over a transcript ({@link ComposerStack}), or a float on a composer in a card (menu-float.svelte.ts). */
export interface MenuStands {
  /** Where `surface` stands while it says it does. */
  straight: (surface: StraightSurface) => StraightStand;
}

export interface ComposerStackParts {
  /** The composer's own element, which holds the focus between two cards and after the last one. */
  composer: () => HTMLElement | undefined;
  /** Each conversation the composer can be handed, with what queues on it. */
  conversations: () => readonly StackConversation[];
  dock: () => HTMLElement | undefined;
  field: () => HTMLElement | null;
  /** A hand pulled a card down to its bar's place: it folds there (CardBar `fold`). */
  fold: (surface: BarredSurface) => void;
  /** The composer hears keys pressed anywhere in its group: its pane shows. */
  keys: () => boolean;
  pill: () => HTMLElement | undefined;
  /** How high the highest thing the composer draws stands over the dock's foot, px (DockFoot `drawn`). */
  reach: () => number;
  shell: () => HTMLElement | undefined;
  /** The keys that open what stands on the composer from anywhere in its group (the canvas's ⌘⇧D): whether `event` was one. */
  shortcut: (event: KeyboardEvent) => boolean;
  /** The conversation the composer writes to: the pile that shows. */
  showing: () => string;
  /** A hand moves a card's column divider (AskDivider), which sets its height too: every move lands at once. */
  still: () => boolean;
  /** The tray row rides on the pile's top (`rideTray`): the room leaves it. */
  trayRides: () => boolean;
}

/** The control in card `node` the keys go to: its answers' tab stop, else its first under its head; none with none. */
export const firstControl = (node: HTMLElement): HTMLElement | null =>
  node.querySelector<HTMLElement>('[data-slot="option"][tabindex="0"]') ??
  [
    ...node.querySelectorAll<HTMLElement>(
      "button:not([disabled]), [href], input, textarea, [tabindex]:not([tabindex='-1'])"
    ),
  ].find((control) => !control.closest("[data-ask-title]")) ??
  null;

/** What of a card is answered by keys alone, which a mouse that opened it need not press again: a pick's options, and the field of a question with none. A pick made inside its drawing has no option here: the foot's Other is none of its answers. */
const KEYED = `[data-open-answer] :is(${OWN_FIELD}), [data-parked] [data-slot="body"] [data-slot="option"][tabindex="0"]`;

/** The control every ask's card has in one place, by its name (`data-walks`, AskPlace): walked with the keys, they stay on it from one card to the next. */
const walkedWith = (at: Element | null): string | undefined =>
  at instanceof HTMLElement ? at.dataset.walks : undefined;

/** Whether the focus is held by nothing a person would see it on, for what stands in `node` (any place without one): the page, or a box round `node` that holds it between two cards. */
export const focusIsLoose = (
  now: Element | null,
  node?: Element | null
): boolean =>
  now === null || now === document.body || !!(node && now.contains(node));

/** Each composer's stack, by its dock: what stands on a composer from outside it reads it here. */
const stacks = new SvelteMap<HTMLElement, ComposerStack>();

/** The stack of the composer whose dock is `dock`; none where none stands. */
export const composerStackOf = (
  dock: HTMLElement | null | undefined
): ComposerStack | undefined => (dock ? stacks.get(dock) : undefined);

export class ComposerStack implements MenuStands {
  readonly #parts: ComposerStackParts;
  /** Each conversation's pile, by id, in the composer's order. */
  readonly piles = new SvelteMap<string, StackPile>();
  /** The pill's height, px: what the pile's top stands over the composer's foot by (`rise`), read as the layout reports it. */
  base = $state(0);
  /**
   * A keyboard is up: a card takes the whole room over the pill, the
   * person answering (Composer `--pane-share`). At its share of the column
   * a question stood about 200px tall over an iPhone's keyboard, its
   * options scrolled out under its head (27.2 Simulator, 2026-12-18).
   */
  readonly whole = $derived(softKeyboard.up);
  /** The composer can raise something: it has conversations to queue on. */
  readonly #raises = $derived.by(() => this.#parts.conversations().length > 0);
  /** How tall the row of bars stands on the pill (Composer `asked`), px, there or not: its tokens, as the pill's style resolves them. */
  bar = $state(0);
  /**
   * What the person opened over the pill (`OpenedSurface`), standing or
   * folding, oldest first: every pile waits in the pill while any is on.
   */
  opened = $state.raw<readonly OpenedSurface[]>([]);
  /** The opened surfaces whose fold has begun. */
  readonly #folding = new SvelteSet<OpenedSurface>();
  /** Each opened surface's outline, made on the composer's shell as it rises and taken off as it closes. */
  readonly #outlines = new Map<OpenedSurface, GrownShape>();
  /** The card a menu or find's places stands straight in. */
  readonly card = new OpenedCard();

  /**
   * What the first paint measured each card of the pile shown at, by its
   * key (first-measured.ts), until that pile is built as the page hydrates.
   */
  #firstCards: { cards: Record<string, FirstCard>; of: string } | null;

  /**
   * `first`: what the first paint measured of this composer's stack before
   * the page was drawn, where the page hydrates the server's: the pill, and
   * each card's least and fold, so what the page's first render draws is
   * what was drawn.
   */
  constructor(parts: ComposerStackParts, first?: FirstStack) {
    this.#parts = parts;
    this.left = false;
    this.#back = null;
    this.#cards = false;
    this.#firstCards = first
      ? { cards: first.cards, of: untrack(() => parts.showing()) }
      : null;
    if (first) {
      this.base = first.base;
      this.bar = first.bar;
    }
    // What queued before the page came is built with the stack, so it is
    // drawn in its first render, the server's: before anything here reads
    // a pile (the server keeps the first reading of each derived).
    untrack(() => this.#takePiles(parts.conversations()));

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
          if (!(
            surface.stays ||
            (this.#folding.has(surface) && surface.yields)
          )) {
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
    // holds, and the touch a wheel rolls, which pans no page. A wheel rolls
    // under a touch that began on the pill (the hold that brought it up),
    // the wheel or its halo, and the last two pan nothing (`touch-none`):
    // the pill's own listener, which holds a scroll (the pill's sideways
    // drift would move the strip of conversations), hears every touch that
    // began on it, and the browser waits for the page only over the pill,
    // where the shell's box takes in the stack's window over the whole
    // conversation.
    $effect(() => {
      const shell = parts.shell();
      const pill = parts.pill();
      if (!(shell && pill && this.#raises)) {
        return;
      }
      const press = (event: PointerEvent) => {
        this.#back = null;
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
      pill.addEventListener("touchmove", moved, { passive: false });
      return () => {
        document.removeEventListener("pointerdown", press, true);
        document.removeEventListener("pointermove", pointer);
        document.removeEventListener("pointerup", pointer);
        document.removeEventListener("pointercancel", pointer);
        pill.removeEventListener("touchmove", moved);
      };
    });
    $effect(() => () => {
      for (const outline of this.#outlines.values()) {
        outline.remove();
      }
      this.#outlines.clear();
    });

    // Each pile takes what queues on its conversation before each update
    // draws a change, so a card arriving is built in the same pass that
    // queues it (and once as the stack is made, first in it, above).
    $effect.pre(() => {
      const conversations = parts.conversations();
      untrack(() => this.#takePiles(conversations));
    });

    // Another conversation in front, after its pile has taken what queues.
    // One taps through a run no more once another is in front.
    let shown = untrack(() => this.showing);
    $effect.pre(() => {
      const pile = this.showing;
      if (pile !== shown) {
        const left = shown;
        shown = pile;
        untrack(() => {
          left?.stopTapping();
          pile?.stand();
        });
      }
    });

    // The pill's height and the bar row's tokens, read on the layout the
    // frame has just done, never forced: what the pile's top stands over
    // the composer's foot by (`rise`). A composer that raises nothing (a
    // task's, a comment's) reads nothing.
    let pill: { bar: number; base: number } | null = null;
    const sizes = frameObserver(
      () => {
        if (pill) {
          this.base = pill.base;
          this.bar = pill.bar;
          pill = null;
        }
      },
      {
        read: () => {
          const node = parts.pill();
          const shell = parts.shell();
          pill =
            node && shell
              ? { bar: barOf(shell), base: node.offsetHeight }
              : null;
        },
      }
    );
    $effect(() => {
      const node = parts.pill();
      if (!(node && this.#raises)) {
        return;
      }
      // Its border box: an ask takes the pill's top padding away.
      sizes.observe(node, { box: "border-box" });
      return () => sizes.unobserve(node);
    });
    $effect(() => () => {
      sizes.disconnect();
      this.#hands?.disconnect();
    });

    // Every pile stands over the pill again as what the person opened over
    // it goes, those with something queued.
    $effect(() => {
      if (this.ducked) {
        return;
      }
      untrack(() => {
        for (const pile of this.piles.values()) {
          if (pile.order.length > 0) {
            pile.up = true;
          }
        }
      });
    });

    // The keys the composer answers from anywhere in its group (the
    // field's own reach it through the field, `key`), held from its mount.
    $effect(() => {
      if (!this.#raises) {
        return;
      }
      const heard = (event: KeyboardEvent) => {
        const dock = parts.dock();
        if (event.defaultPrevented || !(dock && parts.keys())) {
          return;
        }
        const at = document.activeElement;
        const ours =
          !at ||
          at === document.body ||
          !!dock.closest('[data-slot="leaf"]')?.contains(at);
        if (ours && at !== parts.field()) {
          this.key(event);
        }
      };
      window.addEventListener("keydown", heard);
      return () => window.removeEventListener("keydown", heard);
    });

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

  /** What the first paint measured card `key` of pile `pile` at, as that pile is built; none once it is, or for any other pile. */
  firstCard(pile: string, key: string): FirstCard | undefined {
    const first = this.#firstCards;
    return first && first.of === pile ? first.cards[key] : undefined;
  }

  /** Each conversation's pile takes what queues on it; the pile of one no longer handed is let go. */
  #takePiles(conversations: readonly StackConversation[]): void {
    const ids = new Set(conversations.map((one) => one.id));
    for (const conversation of conversations) {
      const pile = this.piles.get(conversation.id);
      if (pile) {
        pile.take(conversation.surfaces);
      } else {
        this.piles.set(
          conversation.id,
          new StackPile(conversation.id, this, conversation.surfaces)
        );
      }
    }
    // Built once: a pile built again later measures for itself.
    this.#firstCards = null;
    for (const id of this.piles.keys()) {
      if (!ids.has(id)) {
        this.piles.delete(id);
      }
    }
  }

  /** Every pile waits in the pill: something the person opened has the composer. */
  get ducked(): boolean {
    return this.opened.length > 0;
  }

  /** The pill draws no surface of its own: a pile stands on it, or something the person opened grows out of it. */
  get grown(): boolean {
    return this.up || this.opened.length > 0;
  }

  /**
   * The composer's one key handler, for its field and its group: a key that
   * opens what stands on it (`shortcut`), and Esc, which puts away the
   * opened surface in front where it says Esc does (`escape`). Whether the
   * key was the stack's.
   */
  key(event: KeyboardEvent): boolean {
    if (this.#leftOver(event)) {
      event.preventDefault();
      return true;
    }
    if (this.#parts.shortcut(event)) {
      return true;
    }
    const shut = event.key === "Escape" ? this.front?.escape : undefined;
    if (!shut || event.defaultPrevented) {
      return false;
    }
    event.preventDefault();
    shut();
    return true;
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

  /** Nothing else the person opens may come up: an ask holds the composer, or an opened surface stands. */
  get refuses(): boolean {
    return this.holdsAsk || this.front !== undefined;
  }

  /**
   * `surface` is on the stack in front of every pile, from the update that
   * opens it, before its outline is made: every pile waits in the pill, and
   * each rival standing (`RIVALS`) is put away.
   */
  open(surface: OpenedSurface): void {
    this.#folding.delete(surface);
    if (this.opened.includes(surface)) {
      return;
    }
    const rivals = RIVALS[surface.kind];
    for (const other of this.opened) {
      if (rivals.has(other.kind)) {
        other.putAway();
      }
    }
    this.opened = [...this.opened, surface];
  }

  /**
   * `surface` (a menu, find's places) stands straight on the pill in the
   * stack's card while it says it stands (`stands`): its box, kept in the
   * card's host from the composer's mount, is shown, the card rising to its
   * height and following it, and the card folds back into the pill as it
   * stops standing, the box going away once it is down. Standing again
   * while the card folds, the card turns back up from where it is drawn; a
   * box shown while another folds takes the card from where it is drawn, up
   * to its own height, or at once down to it.
   */
  straight(surface: StraightSurface): StraightStand {
    const { card } = this;
    let shown = $state(false);
    let kept: HTMLElement | null = null;
    /** Lets go of the box's skip (motion/rest `holdSkipped`) as it is shown. */
    let skip: (() => void) | undefined;
    /** Its box away: out of the card's flow, unseen and skipped. */
    const away = () => {
      shown = false;
      if (!kept || skip) {
        return;
      }
      kept.toggleAttribute("data-away", true);
      kept.toggleAttribute("data-offscreen", true);
      const box = kept;
      const held = holdSkipped(true, { kept: true })(box);
      // It shows next at its top, as a box built for that open would:
      // scrolled back while the page is idle, which reads its layout.
      const top = whenIdle(() => {
        for (const scroller of box.querySelectorAll("*")) {
          if (scroller.scrollTop !== 0) {
            scroller.scrollTop = 0;
          }
        }
      });
      skip = () => {
        top();
        held?.();
      };
    };
    /** Its box shown in the card, taken from what stood there. */
    const show = (box: HTMLElement) => {
      const was = card.surface;
      if (card.box !== box) {
        card.release?.();
      }
      // Out of the skip its loops are off (`data-offscreen`), and stay so
      // until the card lands with it: one still folding runs on, and one
      // handed a card that stands already shows at once.
      card.coming = skip !== undefined && !(card.up && card.raised);
      skip?.();
      skip = undefined;
      box.removeAttribute("data-away");
      box.removeAttribute("data-offscreen");
      shown = true;
      card.box = box;
      card.release = away;
      card.surface = surface;
      card.folding = false;
      card.down = false;
      card.rise();
      if (was && was !== surface) {
        this.close(was);
      }
      this.open(surface);
    };
    /** Folded with the card, or gone with the composer: its surface is off the stack. */
    const letGo = (box: HTMLElement) => {
      if (card.box === box) {
        card.box = null;
        card.release = null;
        card.surface = null;
        card.folding = false;
      }
      away();
      this.close(surface);
    };
    /** It stopped standing: the card folds back into the pill with its box. */
    const fold = (box: HTMLElement) => {
      if (card.box !== box || card.surface !== surface) {
        // Another took the card, or it never stood.
        away();
        return;
      }
      if (card.folding) {
        return;
      }
      // It gives the composer up as its fold starts (`front`).
      this.#folding.add(surface);
      if (card.down) {
        // A finger put it down on the pill already: it goes at once.
        card.folding = true;
        card.settle();
        letGo(box);
        return;
      }
      card.fold(() => {
        if (card.box === box) {
          letGo(box);
        }
      });
    };
    return {
      clock: card.clock,
      get shown() {
        return shown;
      },
      keep: (box) => {
        kept = box;
        away();
        // Kept in the card's host, wherever the box was mounted.
        $effect(() => {
          const { host } = card;
          if (host && box.parentElement !== host) {
            host.append(box);
          }
        });
        $effect(() => {
          const stands = surface.stands();
          untrack(() => (stands ? show(box) : fold(box)));
        });
        return () =>
          untrack(() => {
            if (card.box === box) {
              letGo(box);
            }
            skip?.();
            skip = undefined;
            kept = null;
          });
      },
      // The box outlives what puts it away, so its gesture is made again each
      // time it is shown: one a swipe has ended is spent, what it moved left
      // off the screen until it is let go of (motion/drag).
      swipe: (dismiss) => (node) => {
        if (!shown || card.folding) {
          return;
        }
        return swipeAway({
          dismiss: () => {
            card.down = true;
            dismiss();
          },
          standing: () =>
            card.surface === surface && !card.folding && card.ground
              ? {
                  // Read as the hand takes hold: where the drag's arithmetic starts.
                  height: () => card.host?.offsetHeight ?? 0,
                  leaves: 0,
                  sink: (at: number) => {
                    card.held = at;
                    if (card.ground) {
                      card.ground.style.translate = `0 ${at}px`;
                    }
                  },
                  rest: () => {
                    card.held = 0;
                    if (card.ground) {
                      card.ground.style.translate = "";
                    }
                  },
                  stands: () => card.surface === surface && !card.folding,
                }
              : null,
        })(node);
      },
    };
  }

  /** How high the straight card of `kind` stands over the pill, px, as its box lays out; 0 where none stands. */
  cardRise(kind: OpenedKind): number {
    const { card } = this;
    return card.surface?.kind === kind && card.raised ? card.height : 0;
  }

  /** How high the straight card (a menu, find's places) stands over the composer's foot, px; 0 with none up. */
  get openedRise(): number {
    const { card } = this;
    return card.raised && card.height > 0 ? this.base + card.height : 0;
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
    const size = measure();
    const shape = this.outline(surface, size, ext(size), how.options);
    how.fit?.(shape, size);
    shape.morphTo(1, shape.ext, dur("--duration-slow"), shape.base, how.cue);
    return shape;
  }

  /**
   * `surface`'s outline made on the composer's shell at `size`, reaching
   * `ext` px over the pill, closed: the one place a grown outline is made.
   * One it had is taken off first (the canvas made again at a new size).
   * `grow` rises it; a surface that moves its outline itself (the canvas,
   * along its stage's own cut) takes it here.
   */
  outline(
    surface: OpenedSurface,
    size: ShapeSize,
    ext: number,
    options?: ShapeOptions
  ): GrownShape {
    const host = this.#parts.shell();
    if (!host) {
      throw new Error("An opened surface rose before its composer stood.");
    }
    this.open(surface);
    this.#outlines.get(surface)?.remove();
    const shape = new GrownShape(host, size, ext, options);
    this.#outlines.set(surface, shape);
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

  /** Every move lands at once: a hand sizes a card, or its column divider. */
  get still(): boolean {
    return stackSizes.dragging || this.#parts.still();
  }

  /** A hand or the keys size card `card` by its handle (StackCard) to `px`, or back to its own height with none: its kind takes it, and the layout stands the card at it, within its least and its room (theme.css `stack-held`). */
  size(card: StackEntry, px: number | null, done = true): void {
    if (px === null) {
      stackSizes.reset(card);
    } else {
      stackSizes.set(card, px, done);
    }
  }

  /**
   * THE PILL TAKES A ROW, OR GIVES IT BACK, IN THE PRESS. A minimized
   * question's bar (Composer `asked`) comes into the pill or leaves it with
   * the press that folds the card or brings it back, so the pill's height is
   * known there, and what rides on the pile's top is placed from it in the
   * frame the press draws, a frame before the layout reports it. Answers
   * how much taller the pill is, px: 0 while it was never read.
   */
  turnRow(stands: boolean): number {
    if (!(this.base > 0 && this.#raises)) {
      return 0;
    }
    const by = stands ? this.bar : -this.bar;
    this.base += by;
    this.showing?.turn(by);
    return by;
  }

  /**
   * The room the stack has over the pill, as a length its window resolves
   * (a size container, design.css `stack-window`): the column less what it
   * leaves clear under its top (plan 4.6), and less the tray row where it
   * rides on the pile's top (the Deck), so the row stands inside the column
   * with the cards.
   */
  readonly roomLength = $derived.by(
    () =>
      `calc(100cqb - var(--stack-clear) - ${this.#parts.trayRides() ? "var(--tray-row)" : "0px"})`
  );

  /** The pile of the conversation written to. */
  readonly showing = $derived.by(() => this.piles.get(this.#parts.showing()));

  /** The person is tapping through a run of asks on the pile shown (`StackPile.tapping`). */
  readonly tapping = $derived(this.showing?.tapping ?? false);

  /** What the card whole in front of the pile shown asks the composer to stand wider for on a desk (theme.css `dock-widened`); null for none. */
  readonly widened = $derived(this.showing?.widened ?? null);

  /** How high the pile shown stands over the pill's top, where its move lands, px. */
  readonly top = $derived(this.showing?.top ?? 0);

  /**
   * How high what waits stands over the composer's foot, where its move
   * lands; 0 with none: the room the transcript keeps for it. What the
   * person opened in front of it changes nothing here: that stands over the
   * transcript's foot without moving it (the Composer Layer Rule;
   * `StackPile.waits`).
   */
  readonly rise = $derived.by(() => {
    const waits = this.showing?.waits ?? 0;
    return waits > 0 ? this.base + waits : 0;
  });

  /** How high the pile shown is drawn over the composer's foot, where its move lands, the plan or the list of what waits in front of it or not; 0 with none up. */
  readonly drawnRise = $derived(this.top > 0 ? this.base + this.top : 0);

  /** The kind the person opened from the tray row on the pile shown; none with none standing. */
  readonly layer = $derived(this.showing?.layer?.kind);

  /** How high the highest thing the composer draws stands over its dock's foot, where it lands, px. */
  get reach(): number {
    return this.#parts.reach();
  }

  /** A card of the pile shown is placed (in the pill, while ducked): what stands on the pill steps aside for it, and a preview sheet folds to its tab on it. */
  readonly asking = $derived(this.showing?.standing ?? false);

  /** The asks standing on the pile shown (StackPile `asks`). */
  readonly asks = $derived(this.showing?.asks ?? []);

  /** Something is queued on the pile shown, from its build until the last fold has landed: what stands on the pill steps aside. */
  readonly queued = $derived(this.showing?.queued ?? false);

  /** The pile shown, or the straight card, stands over the pill or is still folding into it: the pill's ground is the stack's. */
  readonly up = $derived((this.showing?.up ?? false) || this.card.up);

  /** The pile shown holds an ask, queued or leaving. */
  readonly holdsAsk = $derived(this.showing?.holdsAsk ?? false);

  /** The move of the pile shown's top now, its clock and where it goes; none with no pile. Asked in an effect: the first to ask for a change makes its clock. */
  get move(): StackMove | null {
    return this.showing?.move() ?? null;
  }

  /** The pile shown has not told its height since it was built (`StackPile.height`): how high it stands is the page's layout's, which DockFoot does not tell. */
  readonly flowing = $derived(!!this.showing?.up && this.showing.height === 0);

  /** Every card on the pile shown is a question that waited before the page came, which a phone's screen folds to its bar (StackPile `arrivingAlone`). */
  readonly arrivingAlone = $derived(
    this.opened.length === 0 && (this.showing?.arrivingAlone ?? false)
  );

  /** A card that goes, and what the focus in it goes back to (`handBack`), until the frame's delivery does it. */
  #handing: { card: StackEntry; to: HTMLElement | null } | null = null;

  #hands: FrameObserver | null = null;

  /**
   * Card `card` goes, answered or put down: where the focus was in it, it
   * goes on at the press to something that stands (`takeFocus`), so it is
   * never left in a card out of reach, and never on nothing.
   * Done on the layout of the frame that draws the press (`inside`), where
   * finding the opener focusable costs nothing: asked in the press's flush,
   * the focus laid out the whole change ahead of the frame.
   */
  handBack(card: StackEntry, opener: HTMLElement | null): void {
    const asked = this.#handing;
    this.#handing = {
      card,
      to: opener ?? (asked?.card === card ? asked.to : null),
    };
    this.#hands ??= frameObserver(null, {
      // In the delivery's own reading, on the layout the frame has just
      // done, before any site's writes: found focusable there for nothing.
      // Handed back among the writes, after the cards' window set out, each
      // focus brought the page's style up to date first (5ms at 4x CPU).
      inside: () => {
        const handing = this.#handing;
        this.#handing = null;
        if (handing) {
          this.#handOn(handing.card, handing.to);
        }
      },
    });
    if (!this.#hands.readInFrame()) {
      this.#hands.readNext();
    }
  }

  /** Only the person's own act takes the keys to the card after it: they went to that one, or answered `gone` with a key. One settled elsewhere, withdrawn, or covered by a card that came up by itself hands them to nothing that a key answers. */
  #handOn(gone: StackEntry, opener: HTMLElement | null): void {
    const now = document.activeElement;
    // A control that goes busy as it is pressed drops the focus on the page.
    const dropped = gone.leaving && gone.within && focusIsLoose(now);
    if (!(dropped || (now && gone.el?.contains(now)))) {
      return;
    }
    gone.within = false;
    // Walked from one ask to the next, the keys go on with the walk, not
    // back to what brought the first up.
    const pile = this.showing;
    const front = pile?.front;
    const next = front === gone ? undefined : front;
    const goes = next && (gone.answered || pile?.wentTo(next));
    const walked = goes ? walkedWith(now) : undefined;
    // Settled elsewhere, or covered: a key on its way was meant for the card.
    const taken =
      (gone.kind === "ask" && gone.leaving && !gone.answered) ||
      (!!next && !goes && !gone.folded);
    this.takeFocus(walked || taken ? null : opener, gone.keys, {
      holds: taken,
      next: goes ? next : undefined,
      walked,
    });
    const field = this.#parts.field();
    const back = gone.answered && !!field && document.activeElement === field;
    this.#back = back ? performance.now() : null;
    this.#cards = back;
  }

  /** When the message got the keys back by themselves from a card answered with a key, on the clock of an event's `timeStamp`, until the person does something there; else null. */
  #back: number | null;
  /** The key held down now went down for that card. */
  #cards: boolean;

  /**
   * An Enter in the message that belongs to the answer just given: held down
   * since, or pressed as the very next key within {@link SAME_ACT_MS} of it.
   * It would send the words waiting there. Any other sends as ever.
   */
  #leftOver(event: KeyboardEvent): boolean {
    if (event.repeat) {
      return this.#cards && event.key === "Enter";
    }
    const back = this.#back;
    this.#back = null;
    this.#cards =
      back !== null &&
      event.key === "Enter" &&
      !(event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) &&
      event.timeStamp - back < SAME_ACT_MS;
    return this.#cards;
  }

  /**
   * Tab from the message goes to the card standing over it: whether it did.
   * Once back from the card (`left`), Tab goes past it, so the composer's own
   * controls are reached.
   */
  enter(): boolean {
    const card = this.showing?.front;
    const past = this.left;
    this.left = false;
    if (past || this.ducked || !card) {
      return false;
    }
    card.press(true);
    card.enter(true);
    return true;
  }

  /** The keys went from a card back to the composer. */
  left: boolean;

  /**
   * The composer takes the focus something held that goes: a card of its own
   * (`gone`), or what stood in front of it (a phone's sheet, SideSheet).
   *
   * - what held it before that (`opener`: a card's chip, the question's bar,
   *   the page's link in a question), as a dialog's goes back to what opened
   *   it, the field only as below;
   * - else `next`, the card the person's own act takes them to, once its
   *   controls take a press (StackCard, `StackEntry.takes`), the composer
   *   holding it until then;
   * - else the composer: its field where the keyboard had the focus
   *   (`keys`), and the composer itself (`holds`) where a card stands or the
   *   one the keys were in was settled elsewhere, so a key on its way answers
   *   and sends nothing, and after a finger or a mouse, so a press brings up
   *   no phone's keyboard.
   */
  takeFocus(
    opener: HTMLElement | null,
    keys: boolean,
    {
      holds = this.asking,
      next,
      walked,
    }: { holds?: boolean; next?: StackEntry; walked?: string } = {}
  ): void {
    // Never scrolled to: all of these stand on the composer, in view.
    // Scrolled to, the focus laid the page out again under the
    // `:focus-within` its own move had just changed.
    const still = { preventScroll: true };
    const field = this.#parts.field();
    if (
      opener?.isConnected &&
      (opener !== field || keys) &&
      !opener.closest('[data-slot="stack-card"][aria-hidden], [inert]')
    ) {
      opener.focus(still);
      if (document.activeElement === opener) {
        return;
      }
    }
    if (next) {
      next.keys = keys;
      next.walked = walked;
      next.takes = true;
    }
    (next || holds || !keys ? this.#parts.composer() : field)?.focus(still);
  }

  /** Card `gone` takes no more part: off the page, unless it is queued again meanwhile. */
  leave(pile: StackPile, gone: StackEntry): void {
    if (gone.leaving && pile.cards.get(gone.key) === gone) {
      pile.cards.delete(gone.key);
    }
  }

  /** Card `gone`, out of its pile's column, taken off the page once the page is idle (`StackPile.take`). */
  leaveSoon(pile: StackPile, gone: StackEntry): void {
    whenIdle(() => this.leave(pile, gone));
  }

  /** A hand put the card of `surface` down on its bar's place: it folds there. */
  foldToBar(surface: BarredSurface): void {
    this.#parts.fold(surface);
  }

  /** Moves the tray row with the front card under a hand, px down from where it rides (`rideTray`); none where no row rides. */
  carryTray: ((at: number) => void) | null = null;
  /** Sets the tray row going to the pile shown's top as the layout reports it, in the frame that laid it out, on the transition that change started (`rideTray`); none where no row rides. */
  rideTray: ((top: number, moving: Animation | undefined) => void) | null =
    null;

  /**
   * Pile `pile`'s laid-out height, read on the layout each frame reports
   * (ComposerStack.svelte): told to what rides on its top inside that frame
   * (`rideTray`), which moves no box, and to its state in the next frame's
   * callbacks (`StackPile.height`), which the transcript's room is read from.
   */
  pileSize(pile: StackPile): Attachment<HTMLElement> {
    return (node) => {
      let laid: number | null = null;
      const sizes = frameObserver(
        () => {
          if (laid !== null) {
            pile.height = laid;
            if (pile.raised && laid > 0) {
              pile.glides = true;
            }
          }
        },
        {
          inside: () => {
            const height = node.offsetHeight;
            laid = height;
            // Its style is the frame's own here: read for nothing. Its top
            // is its outline's while the front stands alone; a card behind
            // stands over it at its own place at once.
            const moving = [node, pile.order.length > 1 ? null : pile.outline]
              .flatMap((one) => one?.getAnimations({ subtree: true }) ?? [])
              .find(
                (run) =>
                  run instanceof CSSTransition && run.playState === "running"
              );
            return () => {
              if (pile === this.showing) {
                this.rideTray?.(pile.raised ? height : 0, moving);
              }
            };
          },
        }
      );
      sizes.observe(node);
      return () => sizes.disconnect();
    };
  }

  /**
   * The one gesture that sizes card `card` of pile `pile` and puts it away,
   * for its body (StackCard; grown-swipe.ts, motion/drag). By its handle or
   * its title row (`by`) a finger or a mouse makes it taller, up to its
   * room, and shorter, down to its least; past that the same pull sinks it into
   * the pill, as a finger's pull from any other part does from the height
   * it has. `putAway` closes it once it is down; with none, only its answer
   * ends it, and it comes back up. Put away, it keeps the height it had
   * before the hand took it.
   */
  drawer({
    by,
    card,
    pile,
    putAway,
  }: {
    by: string;
    card: StackEntry;
    pile: StackPile;
    putAway: PutAway | undefined;
  }): Attachment<HTMLElement> {
    /** The height its kind was kept at (none: its own) as a hand began to size it, until the hand's is kept. */
    let was: { px: number | null } | null = null;
    /** Back to that height, the card put away. */
    const restore = () => {
      if (was) {
        const { px } = was;
        was = null;
        this.size(card, px);
      }
    };
    const dismiss =
      putAway &&
      (() => {
        putAway();
        restore();
      });
    return (node) => {
      const off = swipeAway({
        dismiss,
        hold: (on) => {
          if (!on && card.sized) {
            card.sized = false;
            stackSizes.dragging = false;
          }
        },
        scrolls: true,
        sizes: {
          by,
          // Read as the hand takes hold: where the drag's arithmetic starts.
          // What it writes the layout clamps (theme.css `stack-held`).
          give: () => (card.body ? gapOf(card.body) : 0),
          height: () => card.body?.offsetHeight ?? 0,
          range: () => (card.body ? rangeOf(card.body) : [0, 0]),
          size: (px, kept) => {
            was ??= { px: stackSizes.of(card) ?? null };
            card.sized = !kept;
            this.size(card, px, kept);
            if (kept) {
              was = null;
            }
          },
        },
        standing: () => this.#standing(pile, card),
      })(node);
      return () => {
        off();
        untrack(restore);
      };
    };
  }

  /** Card `card` under a hand: its ground goes with the hand as its body does by itself, and the tray row with its top where it rides on it; let go, they stand back up. */
  #standing(pile: StackPile, card: StackEntry): Standing | null {
    if (card.leaving || pile.front !== card) {
      return null;
    }
    /** Its ground: the pile's outline round the front (design.css `stack-outline`). */
    const ground = () => pile.outline;
    return {
      // Read as the hand takes hold: where the drag's arithmetic starts.
      height: () => card.body?.offsetHeight ?? 0,
      // The row its bar adds to the pill, with the step under it.
      leaves: bars(card.surface) ? pile.rowOf(card) : 0,
      sink: (at) => {
        card.held = at;
        const node = ground();
        if (node) {
          node.style.translate = `0 ${at}px`;
        }
        // A card behind stands over it: the pile's top, and the row that
        // rides on it, are that one's.
        if (pile.order.length === 1) {
          pile.pulled = at;
          this.carryTray?.(at);
        }
      },
      rest: () => {
        card.held = 0;
        const node = ground();
        if (node) {
          node.style.translate = "";
        }
        pile.pulled = 0;
        this.carryTray?.(0);
      },
      stands: () => !card.leaving && this.piles.get(pile.id) === pile,
    };
  }
}

/** What the tray row rides on. */
export interface TrayRideParts {
  /** How far the tray row's foot stands over the pill's top at rest, px: the lines between them (attachments, a failed send), which the cards stand over. */
  lead: () => number;
  /** The tray row, and what rides with it of the conversation shown (`StackRow.riders`). */
  nodes: () => HTMLElement[];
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
 * handed another conversation, it stands on that one's pile at once. Under
 * a hand that holds the card (ComposerStack `drawer`) it goes with the
 * card's top, as far down as its own rest. The transcript's foot fade and
 * its "Jump to latest" go with it on the same move (`StackRow.riders`), so
 * nothing is read cut between the chips and the card; a conversation put
 * away keeps its own where its pile stands. Its effects run while the
 * component that calls this stands.
 */
export function rideTray(parts: TrayRideParts): void {
  let from = 0;
  let to = 0;
  let riders: HTMLElement[] = [];
  /** Each rider's flight, all on one clock: the first is read for where they are drawn. */
  let runs: Animation[] = [];
  /** How far a hand holds it off its ride, px down. */
  let held = 0;

  const carry = (at: number): void => {
    held = to > 0 ? Math.min(at, to) : 0;
    for (const node of riders) {
      node.style.transform = held === 0 ? "" : `translate3d(0, ${held}px, 0)`;
    }
  };

  const stand = (node: HTMLElement): void => {
    node.style.translate = to > 0 ? `0 ${-to}px` : "";
  };

  const land = (): void => {
    for (const run of runs) {
      run.cancel();
    }
    runs = [];
  };

  /** To where the pile's move lands, on its clock while it runs, from where the row is drawn; at once with no move running. */
  const go = (move: StackMove | null, rest: number | null): void => {
    const next = move && rest !== null ? trayLift(move.to, rest) : 0;
    if (Math.abs(next - to) < 0.5) {
      return;
    }
    const drawn = along(from, to, runs[0] ?? null) - held;
    land();
    carry(0);
    from = drawn;
    to = next;
    for (const node of riders) {
      stand(node);
    }
    const clock = move?.clock;
    if (!(
      move &&
      clock &&
      underWay(clock) &&
      move.ms > 0 &&
      Math.abs(next - drawn) >= 0.5
    )) {
      return;
    }
    const riding = hasSetOut(clock);
    from = riding ? alongFrom(drawn, next, clock) : drawn;
    runs = riders.map((node) => {
      // CSS can't: it rides the pile's clock, from where it is drawn.
      const goes = node.animate(
        [{ translate: `0 ${-from}px` }, { translate: `0 ${-next}px` }],
        { duration: move.ms, easing: move.easing }
      );
      goes.onfinish = () => {
        runs = runs.filter((run) => run !== goes);
        goes.cancel();
      };
      goesWith(goes, clock);
      return goes;
    });
  };

  /** The lead as the row last rode with; none where it rides nothing. */
  let lead: number | null = null;
  /**
   * The pile's top as the layout reports it, inside the frame that laid it
   * out (ComposerStack `pileSize`), on `moving`, the transition the same
   * change started (the pile's `translate` out of the pill or into it, its
   * outline's height): the row sets out with it, on its start and its curve.
   * Told only in the next frame's state, it set out two or three frames
   * after the outline. With none running, it stands there at once.
   */
  const rideTo = (top: number, moving: Animation | undefined): void => {
    const next = lead === null ? 0 : trayLift(top, lead);
    if (Math.abs(next - to) < 0.5) {
      return;
    }
    const timing = moving?.effect?.getComputedTiming();
    go(
      {
        clock: moving ?? clockOf(0),
        easing: String(timing?.easing ?? "linear"),
        from: along(from, to, runs[0] ?? null),
        ms: moving ? Number(timing?.duration ?? 0) : 0,
        own: false,
        pill: 0,
        to: top,
      },
      lead
    );
  };

  $effect(() => {
    const nodes = parts.nodes();
    const { move } = parts.stack;
    lead = parts.rides() ? parts.lead() : null;
    untrack(() => {
      const came = nodes.filter((node) => !riders.includes(node));
      riders = nodes;
      for (const node of came) {
        stand(node);
      }
      go(move, lead);
    });
  });
  $effect(() => {
    const { stack } = parts;
    stack.carryTray = carry;
    stack.rideTray = rideTo;
    return () => {
      stack.carryTray = null;
      stack.rideTray = null;
      land();
    };
  });
}
