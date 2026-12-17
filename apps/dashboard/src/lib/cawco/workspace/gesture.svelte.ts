/**
 * Swiping between conversations.
 *
 * The gesture is continuous: the finger drags the current pane off and the
 * neighbouring one on, both moving in lockstep, so the next conversation
 * reads as having been there all along rather than as something that
 * arrives. That only works because the panes are all mounted and the
 * workspace answers synchronously — a gesture cannot wait for a router.
 *
 * Who owns a touch is decided once the finger has travelled past the slop,
 * by the way it went, because only then is there a way to go by:
 *
 * - Mostly vertical is a scroll. A transcript scrolls vertically, and a
 *   thumb travelling down the screen must never take the page with it.
 * - Mostly horizontal is the page's, whatever the finger started on. A
 *   transcript is mostly tool rows and links, and a swipe that refused to
 *   start on them refused most of the screen. Once the page has it, the
 *   control under the finger does not also get its click.
 * - Except where something under the finger scrolls sideways and still has
 *   room to go the way the finger is going: a wide code block keeps its own
 *   travel until it reaches its edge, and from there the page takes over.
 *   A block that fits, or one already at that edge, is just part of the page.
 *
 * Fields keep every touch: a finger dragging across a text box is moving
 * the caret. (The composer is never under the gesture anyway: a swiping
 * group draws its composer outside the panes it moves.)
 *
 * CSS owns rest, this file owns motion — the same division as the deck's.
 * The stylesheet parks the active pane and its two neighbours by their
 * distance in the strip; while the finger holds them the handler writes a
 * translate straight onto the three, and at release the settle is
 * integrated once and handed to the compositor as keyframes. When it lands
 * the inline transforms are cleared and the parking places take over.
 */

import { flushSync } from "svelte";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { banded, unbanded } from "#lib/platform/motion/carried.js";
import { spokenFor, touchOf } from "#lib/platform/motion/side-drag.js";
import {
  goesOn,
  integrate,
  spring as play,
  Release,
  type Sample,
} from "#lib/platform/motion/spring.js";
import { catchSettle, gatherParked, type Parked, settleAt } from "./parked";
import { holdingBy, swipingBy } from "./swiping.svelte";
import { afterPaint } from "./warm.svelte";
import { workspace } from "./workspace.svelte";

/** Travel before a drag is anything at all. */
const SLOP = 10;
/** Beyond this much vertical travel it is a scroll, whatever the horizontal is. */
const SLOPE = 0.7;

type Phase = "idle" | "tracking" | "decided";
/** A pane in view: its element and its distance from the active tab. */
type Pane = Parked;

/** What keeps a touch whichever way it goes: fields and sliders. */
const KEEPS =
  'input, textarea, select, [contenteditable="true"], [role="slider"]';

/**
 * What between the finger and the pane scrolls sideways, asked when the
 * finger lands. `scrollWidth > clientWidth` is true of anything merely
 * clipping its overflow — including the transcript column — so the computed
 * style is what separates "this scrolls" from "this is cut off".
 */
function scrollersUnder(target: Element, fence: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  let node = target instanceof HTMLElement ? target : target.parentElement;
  while (node && node !== fence) {
    const { overflowX } = getComputedStyle(node);
    if (
      (overflowX === "auto" || overflowX === "scroll") &&
      node.scrollWidth - node.clientWidth > 4
    ) {
      found.push(node);
    }
    node = node.parentElement;
  }
  return found;
}

/** Whether a sideways scroller has room left the way the finger is going. */
const roomToward = (el: HTMLElement, dx: number) =>
  dx > 0
    ? el.scrollLeft > 0.5
    : el.scrollLeft < el.scrollWidth - el.clientWidth - 0.5;

/**
 * `leafOf` is a getter rather than a value: a group's identity is a prop,
 * and capturing it once would bind the gesture to whichever group this
 * component happened to render first.
 */
export function createSwipe(
  leafOf: () => string | undefined = () => undefined
) {
  let phase = $state<Phase>("idle");
  /** The neighbour the finger is uncovering, and whether it is past the commit point. */
  let targetId = $state<string | null>(null);
  let past = $state(false);
  /**
   * Where the strip's indicator should be: part-way from the active tab
   * toward another, by a fraction of the width. Under the finger it is the
   * drag; after release it is the settle, read off its clock each frame, so
   * the indicator lands with the pane. The one thing here written per move,
   * because a template reads it.
   */
  let toward = $state<string | null>(null);
  let fraction = $state(0);
  /**
   * Whether the conversations are moving: from the moment a finger claims
   * the drag until the settle lands, or snaps back. The group's composer
   * holds Send on it, so a message never goes to a chat on its way off
   * screen.
   */
  let moving = $state(false);
  /** The panes move or come to rest; the page hears it too (swiping.svelte.ts). */
  const move = (on: boolean) => {
    moving = on;
    swipingBy(owner, on);
  };
  const owner = {};
  /**
   * The conversation a committed release brings into reach on the far side
   * of the new tab. It stays unpainted until the settle is running on the
   * compositor: revealing a transcript styles and lays out the whole of it,
   * and in the release task that work held the pane still under the lifted
   * finger (WebKit: 28ms of a 35ms release). It sits a width or more off
   * screen for the whole settle, so a frame or two later nobody sees it
   * arrive, and the work lands while the compositor moves the panes. A tab
   * chosen by a tap veils the same way, and also the tab it jumped past.
   */
  let veiled = $state<string[]>([]);
  /**
   * The conversation a tap is leaving when it jumps further than the next
   * tab: painted beside the one arriving for the length of the settle, as if
   * the two were neighbours, and hidden again when it lands.
   */
  let leaving = $state<string | null>(null);

  // Not reactive: the finger writes the transforms itself, straight onto the
  // panes in view, and writing state per touchmove would schedule a render
  // for values no template reads. Only a change of target or of side of the
  // commit point reaches the header.
  let root: HTMLElement | null = null;
  /** The cards over the panes (`cards`, below); null with none. */
  let cards: HTMLElement | null = null;
  /** The group takes the swipe now. */
  let live = false;
  let offset = 0;
  /** The stack's width, kept by an observer so neither a claim nor a tap lays the page out to learn it. */
  let width = 0;
  /** The touch being read, by its identifier: a second finger is not it. */
  let finger = -1;
  let startX = 0;
  let startY = 0;
  /** Where the finger had the active pane as it landed: mid-settle, not 0. */
  let base = 0;
  /** Where the pane was drawn under the finger, for the speed it lets go at. */
  const hand = new Release();
  /** The panes in view, gathered at claim and again after a tab flip. */
  let panes: Pane[] = [];
  /** The settle in flight: its path and the animations playing it. */
  let path: Sample[] = [];
  let animations: Animation[] = [];
  /** The frame reading the settle for the indicator. */
  let followFrame: number | null = null;
  /** What sideways scrollers the finger landed in, asked again at the claim for room. */
  let scrollers: HTMLElement[] = [];
  /**
   * The tab a committed release is switching to. The switch reaches the
   * group like any other (`prepare`, `arrive`), and this is how the release
   * says the settle for it is already its own.
   */
  let flip: string | null = null;
  /**
   * The tab a committed release parks the panes around (`parked`), while
   * the switch itself waits for the frame the settle starts in to paint.
   * The release's own flush then holds only what that frame draws: the
   * panes' new parking places and the strip's indicator. Switching in it
   * (`workspace.activate`) ran everything that follows the chosen tab, the
   * composer handed the new draft, the header, the strip's choice, in the
   * task the settle waited on (WebKit: 9-26ms of the release's `touchend`).
   */
  let parkedOn = $state<string | null>(null);
  /** The switch waiting for its frame, and the tab it leaves; called off once made. */
  let pending: { cancel: () => void; here: string | null } | null = null;

  const reduced = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const tabsOf = () =>
    workspace.leaves.find((node) => node.id === leafOf())?.tabs ?? [];

  /** The tabs either side of the active one, in strip order and without wrapping. */
  const neighbours = () => {
    const id = leafOf();
    const leaf = id ? workspace.leaves.find((node) => node.id === id) : null;
    const tabs = leaf?.tabs ?? [];
    const at = leaf?.active ? tabs.indexOf(leaf.active) : -1;
    return {
      here: leaf?.active ?? null,
      prev: at > 0 ? tabs[at - 1] : null,
      next: at >= 0 && at < tabs.length - 1 ? tabs[at + 1] : null,
    };
  };

  /** A pane and the card standing over it, if one does and the pane is painted: they move as one. */
  const withCard = (pane: Pane): Pane[] => {
    const id = pane.el.dataset.pane;
    const card =
      cards && id && !veiled.includes(id)
        ? cards.querySelector<HTMLElement>(
            `[data-card-of="${CSS.escape(id)}"]:not(:empty)`
          )
        : null;
    return card ? [pane, { el: card, delta: pane.delta }] : [pane];
  };

  const gather = (): Pane[] =>
    gatherParked(root, '[data-slot="pane"][data-pane]').flatMap(withCard);

  /** A pane's parking place, in px: the stylesheet's `±100%`, evaluated. */
  const rest = (delta: number) => delta * width;

  const paint = (x: number) => {
    for (const { el, delta } of panes) {
      el.style.transform = `translate3d(${rest(delta) + x}px, 0, 0)`;
      // The card of a conversation not being written to is put away
      // (Composer `cards`): seen for as long as its pane is moving in or out.
      if (el.dataset.cardOf !== undefined) {
        el.style.visibility = "visible";
      }
    }
  };

  const clear = () => {
    for (const { el } of panes) {
      el.style.transform = "";
      el.style.visibility = "";
    }
  };

  /** How far the active pane goes each way: a width toward a neighbour, nowhere at the strip's end. */
  const reach = (): [number, number] => {
    const { prev, next } = neighbours();
    return [next ? -width : 0, prev ? width : 0];
  };

  /** Where the active pane is drawn with the finger `dx` from where it landed: 1:1 between tabs, a band past the last. */
  const drawnAt = (dx: number) =>
    Math.max(-width, Math.min(width, banded(base + dx, reach(), width)));

  const stopFollow = () => {
    if (followFrame !== null) {
      cancelAnimationFrame(followFrame);
      followFrame = null;
    }
  };

  const stopSettle = () => {
    stopFollow();
    for (const animation of animations) {
      animation.cancel();
    }
    animations = [];
  };

  /**
   * The switch a release left for its frame, made now: before anything
   * else reads the active tab (a touch taking hold, the settle landing).
   * The strip's indicator turns with it: on the new tab, drawn back toward
   * the one it left by what is left to travel.
   */
  const switchNow = () => {
    const due = pending;
    const id = parkedOn;
    if (!(due && id)) {
      return;
    }
    due.cancel();
    pending = null;
    workspace.activate(id, leafOf());
    parkedOn = null;
    if (toward !== null) {
      toward = due.here;
      fraction = 1 - fraction;
    }
  };

  /** The panes are at rest: hand them back to the stylesheet. */
  const land = () => {
    switchNow();
    stopSettle();
    clear();
    move(false);
    offset = 0;
    toward = null;
    fraction = 0;
    leaving = null;
    flip = null;
  };

  /** Two frames on — one to hand the settle to the compositor, one to paint — show what was veiled. */
  const unveil = () => {
    const mine = veiled;
    if (mine.length === 0) {
      return;
    }
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (veiled === mine) {
          veiled = [];
        }
      })
    );
  };

  const travelled = () =>
    width > 0 ? Math.min(1, Math.abs(offset) / width) : 0;

  /** Where the settle is right now, read off the active pane's clock. */
  const progress = () => settleAt(panes, animations, path);

  /**
   * The settle, played by the compositor: the path as keyframes, one set per
   * pane, offset by its parking place. `waits`: no finger threw it.
   */
  function spring(velocity: number, waits = false) {
    stopSettle();
    path = integrate(offset, velocity);
    animations = play(
      path,
      panes.map(({ el, delta }) => ({
        el,
        frame: (x) => ({
          transform: `translate3d(${rest(delta) + x}px, 0, 0)`,
        }),
      })),
      { waits }
    );
    const active = animations[panes.findIndex((pane) => pane.delta === 0)];
    if (!active) {
      land();
      return;
    }
    // The indicator rides the settle: the same path, sampled where the
    // compositor is. Whoever stops the settle decides what the travel is
    // next, so the loop simply ends when the animations are gone.
    const follow = () => {
      followFrame = null;
      if (animations.length === 0) {
        return;
      }
      const at = progress();
      if (at) {
        const left = width > 0 ? Math.min(1, Math.abs(at.x) / width) : 0;
        // Before the switch is made the strip still has the old tab chosen,
        // and the indicator travels from it toward the new one.
        fraction = parkedOn === null ? left : 1 - left;
      }
      followFrame = requestAnimationFrame(follow);
    };
    followFrame = requestAnimationFrame(follow);
    // The last keyframe is the parking place itself, so handing back to the
    // stylesheet in one task — cancel, then clear — paints no frame that
    // differs from the one the compositor is already holding.
    const mine = animations;
    active.finished.then(
      () => {
        if (animations === mine) {
          land();
        }
      },
      () => {
        /* cancelled mid-settle — a newer spring() or stopSettle() already took over */
      }
    );
  }

  const caught = catchSettle({
    animations: () => animations,
    items: () => panes,
    land,
    path: () => path,
    spring,
    stand: (x) => {
      offset = x;
      paint(offset);
    },
    stop: stopSettle,
  });

  /** The finger let go at `now`; not `allowed`, the touch was taken away, and the panes go back. */
  function release(allowed: boolean, now: number) {
    const velocity = hand.velocity(now);
    const { here, prev, next } = neighbours();
    const left = offset < 0;
    let target: string | null;
    if (offset === 0) {
      target = null;
    } else {
      target = left ? next : prev;
    }

    phase = "idle";
    holdingBy(owner, false);
    targetId = null;
    past = false;
    if (allowed && target && goesOn(travelled(), left ? -velocity : velocity)) {
      // Park first, then compensate in the same synchronous step: every
      // pane's parking place is derived from the tab they park around
      // (`parked`), so parking them on the target moves the outgoing pane's
      // base by a whole width and the correction leaves the picture exactly
      // where the finger left it. The flush puts the new deltas on the panes
      // before they are gathered again; the old set is cleared first so the
      // pane that left the view drops its inline transform with it. The tab
      // beyond the target is veiled before the flush, so the flush never
      // paints it. The switch itself is made once the frame the settle
      // starts in has painted (`parkedOn`).
      const tabs = tabsOf();
      const beyond = tabs.indexOf(target) + (left ? 1 : -1);
      veiled = tabs.slice(Math.max(beyond, 0), beyond + 1);
      // The strip keeps the old tab chosen until the switch is made, the
      // indicator drawn from it toward the new one by how far the finger
      // took it, and turns over with the switch (`switchNow`).
      toward = target;
      fraction = travelled();
      flip = target;
      parkedOn = target;
      flushSync();
      clear();
      panes = gather();
      offset += left ? width : -width;
      paint(offset);
      pending = { here, cancel: afterPaint(switchNow) };
    } else {
      toward = target;
      fraction = travelled();
    }

    if (reduced()) {
      land();
    } else {
      spring(velocity * 1000);
    }
    unveil();
  }

  /**
   * A tab chosen without the finger — a tap on the strip, a key, a jump —
   * lands the way a committed swipe does: the panes start where they were,
   * a width apart, and settle on the same spring, from rest. Called before
   * the switch renders, to decide what it paints: the tab beyond the new
   * one, and the tab a far jump passes over, stay veiled until the settle
   * runs, and a far jump keeps the pane it is leaving painted beside the
   * new one.
   */
  function prepare(from: string, to: string) {
    if (flip === to || reduced()) {
      return;
    }
    // Another tab chosen while a release's switch waited for its frame: the
    // choice made since stands, and the release's switch is let go.
    if (pending) {
      pending.cancel();
      pending = null;
      parkedOn = null;
    }
    const tabs = tabsOf();
    const was = tabs.indexOf(from);
    const at = tabs.indexOf(to);
    const dir = Math.sign(at - was);
    const far = Math.abs(at - was) > 1;
    leaving = far ? from : null;
    veiled = [tabs[at + dir], far ? tabs[at - dir] : undefined].filter(
      (id): id is string => id !== undefined
    );
  }

  /** After the switch rendered: play the settle `prepare` readied. */
  function arrive(from: string, to: string) {
    if (flip === to) {
      flip = null;
      return;
    }
    if (reduced() || !root) {
      return;
    }
    const tabs = tabsOf();
    const was = tabs.indexOf(from);
    const at = tabs.indexOf(to);
    const dir = Math.sign(at - was);
    // A settle in flight hands over where it has the picture: the pane
    // leaving is where it was drawn, and the one arriving a width beyond it.
    const now = animations.length > 0 ? progress() : null;
    stopSettle();
    clear();
    const out = root.querySelector<HTMLElement>(
      `:scope > [data-slot="pane"][data-pane="${CSS.escape(from)}"]`
    );
    panes = gather().filter((pane) => pane.delta !== -dir);
    if (out) {
      panes.push(...withCard({ el: out, delta: -dir }));
    }
    offset = (now?.x ?? 0) + dir * width;
    // The strip's choice rides the settle, as after a swipe, whether the tab
    // is the next one or further along: one path for a finger and a tap.
    toward = from;
    fraction = travelled();
    move(true);
    paint(offset);
    spring(now?.v ?? 0, true);
    unveil();
  }

  /**
   * A finger's listeners on `node`, the stack or the cards over it. `touchmove`
   * must be non-passive so the gesture can claim the touch once it owns it.
   */
  function listen(node: HTMLElement): () => void {
    /** Stand down: whatever was under the finger goes back to its place. */
    const standDown = (event: TouchEvent) => {
      if (phase === "decided") {
        release(false, event.timeStamp);
      } else if (phase === "tracking") {
        caught.resume();
      }
      phase = "idle";
    };

    const onStart = (event: TouchEvent) => {
      if (!live) {
        return;
      }
      if (phase !== "idle") {
        // The panes are the first finger's until it lifts: another landing
        // beside it (a palm, the other thumb) changes nothing.
        if (phase === "decided" && touchOf(event.touches, finger)) {
          return;
        }
        // Before that, a second finger makes the pair the deck's. And a
        // finger no longer down lifted unheard, on an element since gone.
        standDown(event);
      }
      // One at the screen's edge is the sidebar's pull (edge-pull).
      if (event.touches.length !== 1 || spokenFor(event)) {
        return;
      }
      // A switch still waiting for its frame is made before the touch
      // reads which tabs stand either side.
      switchNow();
      const { target } = event;
      if (
        !(target instanceof Element && node.contains(target)) ||
        target.closest(KEEPS)
      ) {
        return;
      }
      scrollers = scrollersUnder(target, node);
      const [touch] = event.touches;
      finger = touch.identifier;
      startX = touch.clientX;
      startY = touch.clientY;
      phase = "tracking";
      caught.hold();
      base = unbanded(offset, reach());
      hand.clear();
      hand.push(offset, event.timeStamp);
    };

    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: the one-finger tab-swipe touchmove handler — one state machine, not split in this pass
    const onMove = (event: TouchEvent) => {
      if (phase !== "tracking" && phase !== "decided") {
        return;
      }
      if (phase === "tracking" && event.touches.length !== 1) {
        standDown(event);
        return;
      }
      const touch = touchOf(event.changedTouches, finger);
      if (!touch) {
        // Another finger's move: not the panes', nor a scroll or a pinch
        // while they are held.
        event.preventDefault();
        return;
      }
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      const at = drawnAt(dx);
      hand.push(at, event.timeStamp);

      const { prev, next } = neighbours();
      if (phase === "tracking") {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) {
          return;
        }
        // A scroll, or a sideways scroller's own travel: stand down for
        // the rest of this touch.
        if (
          Math.abs(dy) > Math.abs(dx) * SLOPE ||
          scrollers.some((el) => roomToward(el, dx))
        ) {
          caught.resume();
          phase = "idle";
          return;
        }
        if (!(prev || next)) {
          caught.resume();
          phase = "idle";
          return;
        }
        // Taking hold mid-settle picks the pane up where the finger
        // stopped it; the settle is dropped, not rewound. A far tap's
        // leaving pane is out of reach of a drag, so it goes now.
        caught.drop();
        if (leaving) {
          clear();
          leaving = null;
        }
        panes = gather();
        phase = "decided";
        holdingBy(owner, true);
        move(true);
      }

      // Claimed: the page owns this gesture now, so the browser must not
      // also scroll with it.
      event.preventDefault();
      offset = at;
      paint(offset);
      if (offset < 0) {
        targetId = next;
      } else {
        targetId = offset > 0 ? prev : null;
      }
      past = goesOn(travelled(), 0);
      // With less motion the strip does not scrub under the finger: the
      // choice moves when the swipe lets go.
      toward = reduced() ? null : targetId;
      fraction = travelled();
    };

    const onEnd = (event: TouchEvent) => {
      if (!touchOf(event.changedTouches, finger)) {
        return;
      }
      if (phase === "decided") {
        // The page had this touch: the row or link it started on does not
        // also get the click a lifted finger would send it.
        event.preventDefault();
        release(true, event.timeStamp);
      } else if (phase === "tracking") {
        caught.resume();
      }
      phase = "idle";
    };

    /** The browser took the finger's touch: the panes go back. */
    const onCancel = (event: TouchEvent) => {
      if (touchOf(event.changedTouches, finger)) {
        standDown(event);
      }
    };

    // `touchend` is not passive either: cancelling it is what keeps the
    // click from a claimed touch.
    node.addEventListener("touchstart", onStart, { passive: true });
    node.addEventListener("touchmove", onMove, { passive: false });
    node.addEventListener("touchend", onEnd, { passive: false });
    node.addEventListener("touchcancel", onCancel, { passive: true });

    return () => {
      node.removeEventListener("touchstart", onStart);
      node.removeEventListener("touchmove", onMove);
      node.removeEventListener("touchend", onEnd);
      node.removeEventListener("touchcancel", onCancel);
    };
  }

  return {
    get phase() {
      return phase;
    },
    get targetId() {
      return targetId;
    },
    get moving() {
      return moving;
    },
    /** How long the settle in flight has left to run, in ms; 0 at rest. */
    get settleMs(): number {
      const at =
        animations[panes.findIndex((pane) => pane.delta === 0)]?.currentTime;
      if (typeof at !== "number" || path.length === 0) {
        return 0;
      }
      return Math.max(0, (path.at(-1)?.t ?? 0) * 1000 - at);
    },
    /** Panes in reach that are not painted yet (see `veiled` above). */
    get veiled() {
      return veiled;
    },
    /** The tab the panes park around while a release's switch waits for its frame; null otherwise (the active tab is). */
    get parked() {
      return parkedOn;
    },
    /** A pane out of reach painted for a tap's settle (see `leaving` above). */
    get leaving() {
      return leaving;
    },
    prepare,
    arrive,
    /**
     * The conversation the header should be NAMING right now — the target
     * once the drag has passed the point it would commit at, the current one
     * before that. Crossing back drags the name back with it. The threshold
     * is deliberately the same one release uses, so the header is never
     * showing something the settle is about to contradict.
     */
    get previewId(): string | null {
      if (phase === "idle" || !targetId) {
        return null;
      }
      return past ? targetId : null;
    },
    /** The strip indicator's travel: toward which tab and how far, or null at rest. */
    get travel(): { toward: string; fraction: number } | null {
      return toward === null ? null : { toward, fraction };
    },

    /**
     * Attaches the listeners ({@link listen}).
     *
     * `enabled` is a parameter rather than a condition on the `use:` because
     * a directive cannot be applied conditionally — and detaching listeners
     * mid-gesture would strand the state machine part-way through a drag.
     */
    action(node: HTMLElement, enabled = true) {
      live = enabled;
      root = node;
      // Taken from each report's own size inside the delivery (frameObserver
      // `read`), its first in the first delivery after it mounts: the stack
      // has no padding, border or scrollbar, so its content box is its client
      // width. Read back off the node in the next frame's callbacks instead,
      // it laid the page out there on every frame the stack resized, under
      // whatever those callbacks had written (a rail drag on nightly 7148:
      // 27ms of style over 1,240 elements a frame, the most of any one
      // call); read as it mounted, it laid out the page the hydration was
      // still building (7% of a session page's hydration task). Nothing reads
      // the width before a touch drags the stack.
      const sizes = frameObserver(null, {
        read: (entries) => {
          const size = entries.at(-1)?.contentBoxSize[0];
          if (size) {
            width = size.inlineSize;
          }
        },
      });
      sizes.observe(node);

      // The panes stand where their transforms put them; the stack itself
      // never scrolls. Its overflow is hidden, not clipped, so a reveal of
      // something in a parked neighbour (a `scrollIntoView`, an anchor)
      // still scrolls it, up to a third of a width in WebKit, and drew that
      // neighbour over the tab in front while the composer wrote to the tab
      // in front. Put back as it happens, before the frame paints.
      const unscroll = () => {
        if (node.scrollLeft !== 0 || node.scrollTop !== 0) {
          node.scrollLeft = 0;
          node.scrollTop = 0;
        }
      };
      node.addEventListener("scroll", unscroll, { passive: true });

      const unlisten = listen(node);

      return {
        update(next: boolean) {
          live = next;
          if (!next && phase !== "idle") {
            phase = "idle";
            holdingBy(owner, false);
            targetId = null;
            past = false;
            caught.drop();
            land();
          }
        },
        destroy() {
          switchNow();
          stopSettle();
          swipingBy(owner, false);
          holdingBy(owner, false);
          sizes.disconnect();
          node.removeEventListener("scroll", unscroll);
          root = null;
          unlisten();
          live = false;
        },
      };
    },
    /**
     * The box of cards standing over the panes in the composer's root, each
     * named for its conversation (`data-card-of`): the return's recap
     * (Composer `recapSwipe`). A finger starts the swipe on one as it does
     * on the pane under it, and each card travels with its own pane.
     */
    cards(node: HTMLElement) {
      cards = node;
      const unlisten = listen(node);
      return () => {
        unlisten();
        cards = null;
      };
    },
  };
}
