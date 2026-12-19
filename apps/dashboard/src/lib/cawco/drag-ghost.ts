/**
 * The ghost: what a drag carries when the page draws it itself, one way for
 * every internal drag by mouse or pen (a kind's tile, a task's card, a
 * block's head). A copy of the source comes off it on the overlay's shadow,
 * tracks the pointer 1:1, and where it is let go settles on the house's
 * settle (motion/spring.ts) into the place the thing will stand, leaving
 * the hand at the hand's own velocity. Given another place on the way (a
 * refusal sending it home), it turns there from where it is drawn, at the
 * speed it is going.
 *
 * Whose place it goes to, and when the hub's answer sends it back, is each
 * drag's own (kind-dnd, board-dnd, block-dnd).
 */
import { detach } from "@cawco/core/detach";
import { HOUR_MS } from "@cawco/core/time";
import { tick } from "svelte";
import { edgeVariants } from "#lib/components/ui/elevated/index.js";
import { animate, animateKept } from "#lib/platform/motion/animate.js";
import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
import {
  integrate,
  Release,
  type Sample,
  sampleAt,
  spring,
} from "#lib/platform/motion/spring.js";
import {
  type DragEnd,
  type DragPoint,
  internalDraggable,
} from "./internal-drag";

/** Finds the box the ghost goes to; null while the page has not drawn it. */
export type Aim = () => DOMRect | null;

/** An element's box, for an {@link Aim}. */
export const boxOf = (element: Element | null | undefined): DOMRect | null =>
  element?.getBoundingClientRect() ?? null;

/** Once the page has drawn what changed, and started what moves by it (motion/rows). */
export const drawn = (): Promise<void> =>
  new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()));
  });

/** What the ghost looks like, where it is not its source's own copy. */
export interface Face {
  /** What it draws. */
  node: HTMLElement;
  /**
   * The part, found in the source and in the face, that lies over itself at
   * the lift: an aim is then that part's box, and the face keeps its own
   * width. Without one the face is the source whole, as wide as where it lands.
   */
  part?: string;
}

/** A settle under way: where it goes, and the path there since it was let go. */
interface Flight {
  runs: Animation[];
  to: DragPoint;
  x: Sample[];
  y: Sample[];
}

/** What finds the source in the page, which a copy of it answers to no longer. */
const KEYS = [
  "id",
  "data-flip",
  "data-kind",
  "data-lifted",
  "data-share",
  "data-task",
];

/**
 * The settle is a linear spring, so across and down are two settles of the
 * house's, each from its own distance and speed, played on two boxes (the
 * ghost across, its lane inside it down), whose sum is the one 2D settle.
 */
export class Ghost {
  readonly #node: HTMLElement;
  /** The box inside it that carries the settle's vertical half. */
  readonly #lane: HTMLElement;
  /** Where in it the hand holds it. */
  readonly #offset: DragPoint;
  /** Where in it its part stands (`Face.part`). */
  readonly #inset: DragPoint = { x: 0, y: 0 };
  /** Whether it is its source whole, as wide as the place it goes to. */
  readonly #whole: boolean;
  /** Where it stands while nothing moves it: its top-left corner in the viewport. */
  #at: DragPoint;
  /** The animation that holds it where the hand is, from its lift until it is let go. */
  #carry: Animation | null = null;
  #flight: Flight | null = null;
  readonly #handX = new Release();
  readonly #handY = new Release();

  constructor(source: HTMLElement, at: DragPoint, face?: Face) {
    const copy = face?.node ?? source.cloneNode(true);
    if (!(copy instanceof HTMLElement)) {
      throw new TypeError("A drag source's copy is an element");
    }
    for (const part of [copy, ...copy.querySelectorAll("*")]) {
      for (const key of KEYS) {
        part.removeAttribute(key);
      }
    }
    const box = source.getBoundingClientRect();
    const part = face?.part;
    this.#whole = part === undefined;
    const node = document.createElement("div");
    node.popover = "manual";
    node.inert = true;
    node.setAttribute("aria-hidden", "true");
    Object.assign(node.style, {
      position: "fixed",
      inset: "auto",
      left: "0",
      top: "0",
      margin: "0",
      padding: "0",
      border: "0",
      background: "transparent",
      overflow: "visible",
      pointerEvents: "none",
      width: this.#whole ? `${box.width}px` : "max-content",
      borderRadius: "var(--radius-sm)",
      boxShadow: "none",
      transition: motionOk.current
        ? "box-shadow var(--duration-fast) var(--ease-out)"
        : "none",
      willChange: "transform",
    });
    const lane = document.createElement("div");
    lane.append(copy);
    node.append(lane);
    // In the surface its list stands in, so it keeps the grounds, the edges
    // and the insets it has there (theme.css, the ladder); the top layer
    // draws it above every dialog, outside whatever would clip or re-anchor
    // a fixed box. Beside the list, never in it: the list's rows come and go.
    const surface = source.closest("[data-reflow]")?.parentElement;
    (surface ?? document.body).append(node);
    node.showPopover();
    this.#node = node;
    this.#lane = lane;
    let origin: DragPoint = box;
    if (part !== undefined) {
      const own = node.getBoundingClientRect();
      const mine = node.querySelector(part)?.getBoundingClientRect() ?? own;
      const its = source.querySelector(part)?.getBoundingClientRect() ?? box;
      this.#inset = { x: mine.x - own.x, y: mine.y - own.y };
      origin = { x: its.x - this.#inset.x, y: its.y - this.#inset.y };
      // A face narrower than its source stays under the hand.
      origin.x = Math.max(origin.x, at.x - own.width);
    }
    this.#offset = { x: at.x - origin.x, y: at.y - origin.y };
    this.#at = { x: origin.x, y: origin.y };
    // Carried on an animation the compositor holds: each step of the hand
    // retargets it (`move`). Written to its inline transform instead, every
    // step restyled the ghost and layerized the whole page on the main
    // thread (1.2ms a frame on the work path, dragging), however little
    // moved.
    // Kept (motion/animate `animateKept`): retargeted at every step, and
    // cancelled as it is sent or goes.
    this.#carry = animateKept(node, this.#pose(), {
      duration: CARRY_MS,
      fill: "forwards",
    });
    requestAnimationFrame(() => {
      // Lifted as a float (ui/elevated `edgeVariants`), its shadow coming up.
      if (this.#carry) {
        node.style.removeProperty("box-shadow");
        node.classList.add(edgeVariants());
      }
    });
  }

  /** The pointer moved to `at`. */
  move(at: DragPoint) {
    this.#at = { x: at.x - this.#offset.x, y: at.y - this.#offset.y };
    const now = performance.now();
    this.#handX.push(this.#at.x, now);
    this.#handY.push(this.#at.y, now);
    const effect = this.#carry?.effect;
    if (effect instanceof KeyframeEffect) {
      effect.setKeyframes(this.#pose());
    }
  }

  /**
   * Settles into the box `aim` finds (once the page has drawn it, for one
   * still opening), its shadow down: from the hand, at the hand's velocity
   * at `now`; from a settle under way, where it is drawn and as fast as it
   * goes. No box, and it stays where it is.
   */
  async settle(aim: Aim, now = performance.now()): Promise<void> {
    this.#node.classList.remove(edgeVariants());
    this.#node.style.boxShadow = "none";
    let box = aim();
    if (!box) {
      await tick();
      box = aim();
    }
    if (!box) {
      return;
    }
    const to = { x: box.x - this.#inset.x, y: box.y - this.#inset.y };
    const was = this.#flight;
    if (
      was &&
      Math.abs(was.to.x - to.x) < 0.5 &&
      Math.abs(was.to.y - to.y) < 0.5
    ) {
      return;
    }
    if (this.#whole) {
      this.#node.style.width = `${box.width}px`;
    }
    const carry = this.#carry;
    this.#carry = null;
    if (motionOk.current) {
      const from = this.#leaving(now);
      const x = integrate(from.x.x - to.x, from.x.v);
      const y = integrate(from.y.x - to.y, from.y.v);
      const runs = [
        ...spring(x, [
          {
            el: this.#node,
            frame: (dx) => ({ transform: place(to.x + dx, to.y) }),
          },
        ]),
        ...spring(y, [
          { el: this.#lane, frame: (dy) => ({ transform: place(0, dy) }) },
        ]),
      ];
      this.#flight = { runs, to, x, y };
    } else {
      this.#flight = null;
      this.#node.style.transform = place(to.x, to.y);
    }
    this.#at = to;
    // Under what moves it from this frame on, what moved it before ends.
    for (const run of [carry, ...(was?.runs ?? [])]) {
      run?.cancel();
    }
  }

  /**
   * Answers once it is at rest, in whichever place it was last sent to, and
   * the page has drawn that place: a list reads what arrived in it in the
   * next frame (motion/rows), and must still find it carried.
   */
  async rest(): Promise<void> {
    let flight: Flight | null;
    do {
      flight = this.#flight;
      await Promise.allSettled(flight?.runs.map((run) => run.finished) ?? []);
      await drawn();
    } while (flight !== this.#flight);
  }

  /** Gone, what it carried drawn under it: it fades off that. */
  leave() {
    const gone = () => {
      this.#node.remove();
      for (const run of [this.#carry, ...(this.#flight?.runs ?? [])]) {
        run?.cancel();
      }
      this.#carry = null;
      this.#flight = null;
    };
    animate(this.#node, [{ opacity: 1 }, { opacity: 0 }], {
      duration: dur("--duration-fast"),
      easing: ease("--ease-out"),
      fill: "forwards",
    }).finished.then(gone, gone);
  }

  /** Where it is drawn and how fast it goes, px and px/s, each way, as it is sent somewhere. */
  #leaving(now: number): Record<"x" | "y", Pick<Sample, "v" | "x">> {
    if (this.#flight) {
      const { runs, to, x, y } = this.#flight;
      // Both halves started as one; the longer one's clock is the flight's.
      const since =
        Math.max(...runs.map((run) => Number(run.currentTime))) / 1000;
      const across = sampleAt(x, since);
      const down = sampleAt(y, since);
      return {
        x: { x: to.x + across.x, v: across.v },
        y: { x: to.y + down.x, v: down.v },
      };
    }
    const hand = {
      x: { x: this.#at.x, v: this.#handX.velocity(now) * 1000 },
      y: { x: this.#at.y, v: this.#handY.velocity(now) * 1000 },
    };
    this.#handX.clear();
    this.#handY.clear();
    return hand;
  }

  /** Where the hand holds it now, as the carry's two keyframes (it stands still between steps). */
  #pose(): Keyframe[] {
    const transform = place(this.#at.x, this.#at.y);
    return [{ transform }, { transform }];
  }
}

const place = (x: number, y: number) => `translate3d(${x}px, ${y}px, 0)`;

/** The carry's length: longer than any drag, so it holds until it is let go. */
const CARRY_MS = HOUR_MS;

/**
 * An internal drag source (internal-drag.ts) that carries its ghost. `onEnd`
 * is handed the ghost where the hand let it go, at `now`, to put down: it
 * leaves from where it is drawn, the hand's last step, for put first where
 * the drop says the pointer was, it would jump the frame it is behind.
 */
export function ghostDraggable(
  node: HTMLElement,
  source: {
    canDrag?: (at: DragPoint) => boolean;
    data: () => Record<string, unknown>;
    /** What the ghost looks like; its source's copy without one. */
    face?: () => Face;
    onEnd: (ghost: Ghost, drop: DragEnd, now: number) => Promise<void>;
    onLift: () => void;
  }
): () => void {
  let ghost: Ghost | null = null;
  return internalDraggable(node, {
    canDrag: source.canDrag,
    data: source.data,
    onStart: (at) => {
      ghost = new Ghost(node, at, source.face?.());
      source.onLift();
    },
    onMove: (at) => ghost?.move(at),
    onEnd: (drop) => {
      if (ghost) {
        detach(source.onEnd(ghost, drop, performance.now()), "drop");
      }
      ghost = null;
    },
  });
}
