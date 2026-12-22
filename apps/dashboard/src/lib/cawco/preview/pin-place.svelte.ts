/**
 * Where a comment's card stands beside its pill over the page, and how it
 * goes there (PinFloat): its size
 * read as it changes, what it is about as last seen, the plan (the side,
 * what it stands beside, its tallest) chosen again only when what it was
 * chosen from changes size, and its travel to a new place. PinFloat's
 * header says why each is so.
 */
import { tick, untrack } from "svelte";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { dur, ease, numberOf } from "#lib/platform/motion/curves.svelte.js";
import type { PopSide } from "#lib/platform/motion/pop.svelte.js";
import { browser } from "$app/env";

export interface Box {
  h: number;
  w: number;
  x: number;
  y: number;
}

/** The pill and what the comment is about (the pill and its element's box, one box). */
interface Seen {
  mark: Box;
  whole: Box;
}

/** Where it stands: the side, what it stands beside, and its tallest. */
export interface Plan {
  along: "subject" | "pill" | "room";
  max: number;
  side: PopSide;
}

/** The well's room, px, and how much of its foot and its top the pane's own controls stand over (its mode and what stands with it, its head): a card stands between them. */
export interface Room {
  foot: number;
  h: number;
  top: number;
  w: number;
}

/** Two boxes as one. */
const union = (parts: Box[]): Box => {
  const left = Math.min(...parts.map((one) => one.x));
  const top = Math.min(...parts.map((one) => one.y));
  return {
    x: left,
    y: top,
    w: Math.max(...parts.map((one) => one.x + one.w)) - left,
    h: Math.max(...parts.map((one) => one.y + one.h)) - top,
  };
};

/** Its size: its box, and its height with nothing capping it. */
interface FloatSize {
  height: number;
  /**
   * Its own height plus what its body and its thread's room (PinCard
   * `data-pin-room`) hold past their boxes. Where it stands is chosen by
   * this, never by the cap that choice sets, so a cap never moves it.
   */
  natural: number;
  width: number;
}

/**
 * Reads the size of `float` (its body `inner`) now, then each change in the
 * next frame (frameObserver): what it holds grows inside a ResizeObserver
 * pass (the composer's field, a thread's entries), and a size written inside
 * that pass would place it again there, a box the pass could no longer
 * deliver. The room's contents are watched too, each entry as it comes
 * and let go of as it goes (`observeChildren`): under a cap they grow
 * inside a box that keeps its size. Returns the stop.
 */
const watchSize = (
  float: HTMLElement,
  inner: HTMLElement,
  write: (size: FloatSize) => void
): (() => void) => {
  const rooms = [...float.querySelectorAll<HTMLElement>("[data-pin-room]")];
  const read = () => {
    const tall = float.offsetHeight;
    const past = rooms.reduce(
      (sum, one) => sum + one.scrollHeight - one.clientHeight,
      inner.scrollHeight - inner.clientHeight
    );
    write({
      width: float.offsetWidth,
      height: tall,
      natural: tall + Math.max(0, past),
    });
  };
  read();
  const watch = frameObserver(read);
  watch.observe(float);
  for (const one of rooms) {
    watch.observeChildren(one);
  }
  return () => watch.disconnect();
};

/**
 * The pill and what the comment is about as last seen on the page: the
 * card keeps to them while the pill is out of view, so it never leaves for
 * the well's corner as the pill scrolls away. One per card.
 */
const lastSeen = () => {
  let last: Seen | null = null;
  return (mark: Box | null, box: Box | null): Seen | null => {
    if (mark) {
      last = { mark, whole: box ? union([mark, box]) : mark };
    }
    return last;
  };
};

/**
 * What the comment is about as the well shows it (cut to the well), for
 * choosing where the card stands; the pill where none of it is shown.
 */
const shownOf = (whole: Box, pill: Box, room: Room): Box => {
  const left = Math.max(0, whole.x);
  const top = Math.max(0, whole.y);
  const right = Math.min(room.w, whole.x + whole.w);
  const bottom = Math.min(room.h, whole.y + whole.h);
  return right > left && bottom > top
    ? { x: left, y: top, w: right - left, h: bottom - top }
    : pill;
};

/** The stretch of the well's height a card stands in: `gap` inside its edges, and clear of the pane's controls. The head's room holds its own space under its glass; the foot's controls take `gap` over them. */
const bandOf = (room: Room, gap: number): { floor: number; head: number } => ({
  floor: room.h - room.foot - gap,
  head: Math.max(gap, room.top),
});

/** What a plan is chosen from. */
interface Placing {
  /** Its distance from the pill's box, past the pill's focus ring. */
  clear: number;
  /** Its distance from the well's edges. */
  gap: number;
  room: Room;
  size: FloatSize;
}

/**
 * The plan: beside what the comment is about, at its end side, else its
 * start side; else below it, else above it, where that side holds it whole;
 * else beside its pill alone; else under or over the pill, whichever holds
 * more. At the well's top-right with nothing seen. Never over the pane's
 * own controls ({@link Room}).
 */
const decide = (at: Seen | null, { clear, gap, room, size }: Placing): Plan => {
  const { head, floor } = bandOf(room, gap);
  const full = Math.max(0, floor - head);
  /** Its height as it will stand beside the pill: what it holds, up to the well's. */
  const tall = Math.min(size.natural || size.height, full);
  if (!at) {
    return { along: "room", side: "bottom", max: full };
  }
  const pill = at.mark;
  const subject = shownOf(at.whole, pill, room);
  const fits = (about: Box): PopSide | null => {
    if (about.x + about.w + clear + size.width <= room.w - gap) {
      return "right";
    }
    return about.x - clear - size.width >= gap ? "left" : null;
  };
  const under = floor - (subject.y + subject.h + clear);
  const over = subject.y - clear - head;
  const nextTo = fits(subject);
  if (nextTo) {
    return { along: "subject", side: nextTo, max: full };
  }
  if (under >= tall) {
    return { along: "subject", side: "bottom", max: under };
  }
  if (over >= tall) {
    return { along: "subject", side: "top", max: over };
  }
  const alone = fits(pill);
  if (alone) {
    return { along: "pill", side: alone, max: full };
  }
  const belowPill = floor - (pill.y + pill.h + clear);
  const abovePill = pill.y - clear - head;
  return belowPill >= tall || belowPill >= abovePill
    ? { along: "pill", side: "bottom", max: Math.max(0, belowPill) }
    : { along: "pill", side: "top", max: Math.max(0, abovePill) };
};

/**
 * The plan, chosen again (untracked) only when what it was chosen from
 * changes size (the well, the card, what it holds, the pill or its
 * element), never as the page under it scrolls. One per card.
 */
const heldPlan = () => {
  let planFor = "";
  let held: Plan | null = null;
  return (at: Seen | null, placing: Placing): Plan => {
    const key = [
      placing.room.w,
      placing.room.h,
      placing.room.top,
      placing.room.foot,
      placing.size.width,
      Math.round(placing.size.natural),
      at ? `${at.mark.w}x${at.mark.h}` : "none",
      at ? `${Math.round(at.whole.w)}x${Math.round(at.whole.h)}` : "",
    ].join();
    if (key !== planFor || !held) {
      planFor = key;
      held = untrack(() => decide(at, placing));
    }
    return held;
  };
};

/** What a card is placed over: its pill, what that stands on, the well. */
interface Over {
  /** The box of what the pill stands on, in the well, px. */
  box?: Box | null;
  /** The pill's box in the well, px; null while it is not on screen. */
  mark: Box | null;
  room: Room;
}

/** The card's elements, as the component binds them. */
interface Parts {
  /** What it holds: the part that scrolls. */
  body: () => HTMLElement | undefined;
  float: () => HTMLElement | undefined;
  /** Run once the flush that places it has landed, while it is still the card. */
  placed: (float: HTMLElement) => void;
}

/**
 * One card's placing: its size as it changes, what it is about as last
 * seen, and its plan, from what `over` reads now. Made as its component
 * starts: it watches the card's size from the moment the card is drawn.
 */
export class FloatPlace {
  width = $state(0);
  height = $state(0);
  /** Its height with nothing capping it ({@link FloatSize}). */
  natural = $state(0);
  /** Its distance from the well's edges: `8px`. */
  readonly gap = $derived((browser ? numberOf("--spacing-items") : 0) || 7);
  readonly #over: () => Over;
  /**
   * Its distance from the pill's box: `8px` from the pill as drawn,
   * past its focus ring (PinMark `data-focused`: a 2px outline 2px out), so
   * nothing of the pill ever stands on it.
   */
  readonly clear = $derived.by(() => this.gap + 4);
  readonly #seenOf = lastSeen();
  readonly #hold = heldPlan();

  constructor(over: () => Over, { body, float, placed }: Parts) {
    this.#over = over;
    $effect(() => {
      const el = float();
      const inner = body();
      if (!(el && inner)) {
        return;
      }
      const stop = watchSize(el, inner, (size) => {
        this.width = size.width;
        this.height = size.height;
        this.natural = size.natural;
      });
      tick().then(() => {
        if (float() === el) {
          placed(el);
        }
      });
      return stop;
    });
  }

  /** The pill and what the comment is about as last seen on the page. */
  readonly seen = $derived.by(() => {
    const { mark, box = null } = this.#over();
    return this.#seenOf(mark, box);
  });

  readonly #placing: Placing = $derived.by(() => ({
    clear: this.clear,
    gap: this.gap,
    room: this.#over().room,
    size: { width: this.width, height: this.height, natural: this.natural },
  }));

  /** Where it stands. */
  readonly plan: Plan = $derived(this.#hold(this.seen, this.#placing));

  /**
   * For `plan`: its height under the plan's cap, a left and a top held
   * whole inside the well at that height, and the well's top-right with
   * the plan's side and cap (where it stands with nothing seen).
   */
  frame(plan: Plan) {
    const { gap, width } = this;
    const { room } = this.#over();
    const { head, floor } = bandOf(room, gap);
    const tall = Math.min(this.natural || this.height, plan.max);
    const inX = (x: number) => Math.max(gap, Math.min(x, room.w - width - gap));
    return {
      tall,
      inX,
      inY: (y: number) => Math.max(head, Math.min(y, floor - tall)),
      corner: {
        left: inX(room.w - width - gap),
        top: head,
        side: plan.side,
        max: plan.max,
      },
    };
  }
}

/** A spot in the well, px. */
interface Spot {
  left: number;
  top: number;
}

/** How far a travel in flight has it from where it stands, px: its `translate` as drawn. */
const drawnShift = (el: HTMLElement): [number, number] => {
  const shift = getComputedStyle(el).translate;
  const [dx = 0, dy = 0] =
    shift === "none"
      ? []
      : shift.split(" ").map((one) => Number.parseFloat(one));
  return [dx, dy];
};

/**
 * It travels from `before` to where it now stands, `now`, over
 * `--duration-base` on `--ease-drawer`, starting from where it is drawn, a
 * travel in flight counted (The Interruptible Rule). Returns the travel,
 * the one to cancel when the next starts.
 */
export const travelTo = (
  el: HTMLElement,
  before: Spot,
  now: Spot,
  running: Animation | null
): Animation => {
  const [dx, dy] = drawnShift(el);
  running?.cancel();
  // CSS can't: it sets out from where it is drawn, read off the page, a travel in flight counted.
  const travel = el.animate(
    [
      {
        translate: `${before.left - now.left + dx}px ${before.top - now.top + dy}px`,
      },
      { translate: "0px 0px" },
    ],
    { duration: dur("--duration-base"), easing: ease("--ease-drawer") }
  );
  travel.onfinish = () => travel.cancel();
  return travel;
};
