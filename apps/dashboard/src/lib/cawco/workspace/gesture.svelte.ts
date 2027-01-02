/**
 * Swiping between conversations: the phone's strip of conversations is a
 * scroller of its own (PaneLeaf `data-pager`, design.css `pager`), a slot
 * per tab in the strip's order, one screen wide each, snapped to one at a
 * time.
 *
 * The finger moves it, never the page. On an iPhone a scroller is moved by
 * the browser's own process (WebKit's iOS scrolling tree), in every frame,
 * whatever the page's main thread is doing; moved from a `touchmove` by
 * script, the panes stood still for as long as a reply landing held the
 * main thread, 384ms of a 470ms swipe (the owner's iPhone, 2027-01-01). So
 * the release, the bounce at the strip's ends and which tab a fling lands
 * on are the platform's, and the page hears of the motion only to follow
 * it: which tabs to draw, where the strip's indicator stands, and which tab
 * is in front once the scroll has ended (`land`).
 *
 * At rest only the tab in front is drawn. The neighbour a finger sets out
 * toward is drawn as it does (`drawn`), and each tab the scroll passes over
 * as it comes into view; a conversation chosen before is kept built and
 * only revealed, one never chosen stands as its bones under the finger and
 * is built once the finger lets go (PaneLeaf, PaneHost). A page of another
 * kind is drawn once it is in front, never under a finger that may not keep
 * it. On a page too busy to hear the scroll, a tab comes into view as the
 * pane's ground until the page draws it.
 *
 * What keeps a touch sideways (a field, a slider, a grip, what the person
 * opened over the pill) says so with its `touch-action` (design.css
 * `pager`); a wide code block keeps its own travel until its edge, where the
 * browser hands the pan to the strip. The composer stands over the strip,
 * inside it, still (`position: sticky`), so a drag that starts on it or on a
 * card on its stack moves the strip as any other does. Each conversation's
 * pile of cards goes with its pane, written from where the strip stands as
 * the page hears its scroll (`placePiles`): on a page too busy to hear it, a
 * pile stands until the page answers. Followed by a scroll timeline, it
 * would go with the scroll itself, but in WebKit any scroll-driven animation
 * re-lays the page out every frame, at rest too (lint no-scroll-driven).
 *
 * A tab chosen any other way (a tap on the strip, a key, a jump) lands as a
 * settle: the strip stands at the tab at once, and the pane it leaves and
 * the one it lands on are drawn side by side and settle on the house's
 * spring, played by the compositor, whatever lies between them in the
 * strip (`prepare`, `arrive`).
 */

import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { motionOk } from "#lib/platform/motion/curves.svelte.js";
import { spokenFor } from "#lib/platform/motion/side-drag.js";
import { integrate, sampleAt, spring } from "#lib/platform/motion/spring.js";
import { onScrollRest } from "#lib/platform/scroll-rest.js";
import { track } from "#lib/platform/track.js";
import { holdingBy, swipingBy } from "./swiping.svelte";
import { isSessionTab } from "./tabs";
import { workspace } from "./workspace.svelte";

/** Travel before a finger's way is read, px: short of the 10px iOS pans at. */
const SLOP = 6;

/** A pane or a pile a settle moves, and where it is drawn with the settle `x` from its end. */
interface Mover {
  /** Its `translate3d` at the settle's `x`, px. */
  at: (x: number) => number;
  el: HTMLElement;
}

/** What keeps a sideways drag as its own: a field moves its caret or selection. */
const FIELD =
  "input, textarea, select, [contenteditable]:not([contenteditable='false'])";

/**
 * Whether a box between `target` and the strip pans a finger moving `dx`
 * sideways itself, so the strip never has the touch: a field, or a box that
 * scrolls sideways and can still go that way (a slideshow, a code block, a
 * wide table), or keeps its overscroll (`overscroll-behavior-x`). Read once
 * a touch, as it sets out sideways.
 */
function pansItself(
  target: EventTarget | null,
  strip: HTMLElement,
  dx: number
): boolean {
  for (
    let box = target instanceof Element ? target : null;
    box && box !== strip;
    box = box.parentElement
  ) {
    if (box.matches(FIELD)) {
      return true;
    }
    if (box.scrollWidth - box.clientWidth <= 1) {
      continue;
    }
    const style = getComputedStyle(box);
    if (style.overflowX !== "auto" && style.overflowX !== "scroll") {
      continue;
    }
    if (style.overscrollBehaviorX !== "auto") {
      return true;
    }
    const from = Math.abs(box.scrollLeft);
    if (dx > 0 ? from > 0 : from + box.clientWidth < box.scrollWidth - 1) {
      return true;
    }
  }
  return false;
}

/**
 * `leafOf` is a getter rather than a value: a group's identity is a prop,
 * and capturing it once would bind the strip to whichever group this
 * component happened to render first.
 */
export function createSwipe(
  leafOf: () => string | undefined = () => undefined
) {
  /**
   * Whether the conversations are moving: from a scroll's first frame until
   * it lands, or a settle's. The group's composer holds Send on it, so a
   * message never goes to a chat on its way off screen.
   */
  let moving = $state(false);
  const owner = {};
  /** The panes move or come to rest; the page hears it too (swiping.svelte.ts). */
  const move = (on: boolean) => {
    if (moving !== on) {
      moving = on;
      swipingBy(owner, on);
    }
  };
  /**
   * The tabs the motion draws beside the one in front, until it lands: the
   * neighbour a finger sets out toward and each the scroll brings into view,
   * and the tab a settle is leaving. Its group reveals those it has built
   * (PaneLeaf `shown`) and builds none; at rest it is empty.
   */
  let drawn = $state<string[]>([]);
  /** Draws `id` for the motion in hand. */
  const draw = (id: string | undefined) => {
    if (id && isSessionTab(id) && !drawn.includes(id)) {
      drawn = [...drawn, id];
    }
  };
  /** Where the strip's indicator stands: part-way from the tab in front toward another, or null at rest. */
  let toward = $state<string | null>(null);
  let fraction = $state(0);

  let root: HTMLElement | null = null;
  /** The composer's stack window over the strip, a pile for each conversation (`stack`). */
  let piles: HTMLElement | null = null;
  /** The strip's width, px, kept by an observer so nothing lays the page out to learn it. */
  let width = 0;
  /** The group takes the swipe now. */
  let live = false;
  /** A finger is down on the strip: where it landed, the landing itself, and whether it set out sideways. */
  let finger: {
    x: number;
    y: number;
    landing: TouchEvent;
    sideways: boolean;
  } | null = null;
  /** The scroll in hand was set going by a finger: the person's, until it lands. */
  let handed = false;
  /** The tab a scroll landed on: its switch is the scroll's own, with no settle. */
  let flip: string | null = null;
  /** The settle in flight after a tab chosen another way, and what it moves. */
  let animations: Animation[] = [];
  let movers: Mover[] = [];
  let settleEnds = 0;

  const reduced = () => !motionOk.current;

  const tabsOf = () =>
    workspace.leaves.find((node) => node.id === leafOf())?.tabs ?? [];
  /** The tab in front's place in the strip; -1 with none. */
  const frontIndex = (): number => {
    const leaf = workspace.leaves.find((node) => node.id === leafOf());
    return leaf?.active ? leaf.tabs.indexOf(leaf.active) : -1;
  };

  /** The strip stands at tab `index`, at once. */
  const standAt = (index: number) => {
    if (root && width > 0 && index >= 0) {
      const left = index * width;
      if (Math.abs(root.scrollLeft - left) >= 1) {
        root.scrollLeft = left;
      }
    }
  };

  /** The frame reading the settle for the indicator. */
  let followFrame = 0;
  const stopSettle = () => {
    cancelAnimationFrame(followFrame);
    for (const animation of animations) {
      animation.cancel();
    }
    for (const { el } of movers) {
      el.style.removeProperty("transform");
    }
    animations = [];
    movers = [];
    settleEnds = 0;
  };

  /**
   * Each pile beside the pill where its pane stands with the strip at `x`
   * tabs along: its tab's place less `x` screens. The piles of the tabs
   * either side of the one in front stand drawn (`data-near`, design.css
   * `pile-pager`), so one coming into view is there with its pane.
   */
  const placePiles = (x: number) => {
    if (!piles) {
      return;
    }
    const tabs = tabsOf();
    const front = frontIndex();
    for (const pile of piles.querySelectorAll<HTMLElement>(
      ":scope > [data-stack-of]"
    )) {
      const at = tabs.indexOf(pile.dataset.stackOf ?? "");
      const off = at < 0 ? 0 : (at - x) * width;
      pile.style.transform = off === 0 ? "" : `translate3d(${off}px, 0, 0)`;
      pile.toggleAttribute("data-near", at >= 0 && Math.abs(at - front) === 1);
    }
  };

  /** The conversations are at rest: the strip's place says which is in front. */
  const land = () => {
    stopSettle();
    handed = false;
    const tabs = tabsOf();
    const at =
      root && width > 0 ? Math.round(root.scrollLeft / width) : frontIndex();
    const id = tabs[at];
    const front = frontIndex();
    if (id && at !== front) {
      flip = id;
      workspace.activate(id, leafOf());
    } else {
      // Moved by something not the person's (a reveal in a tab put away, a
      // resize's snap): it stands where the tab in front is.
      standAt(front);
    }
    toward = null;
    fraction = 0;
    drawn = [];
    move(false);
    placePiles(frontIndex());
  };

  /** What the scroll has in view: the tabs either side of where it stands, drawn, and the indicator between them. */
  const follow = () => {
    if (!(root && width > 0)) {
      return;
    }
    const tabs = tabsOf();
    const x = Math.max(0, Math.min(tabs.length - 1, root.scrollLeft / width));
    placePiles(root.scrollLeft / width);
    draw(tabs[Math.floor(x)]);
    draw(tabs[Math.ceil(x)]);
    const front = frontIndex();
    const off = x - front;
    const to = tabs[front + Math.sign(off)];
    // With less motion the strip does not scrub under the finger: the
    // choice moves when the swipe lands.
    toward = reduced() || !to ? null : to;
    fraction = Math.min(1, Math.abs(off));
  };

  const onScroll = () => {
    if (!(root && live) || width <= 0) {
      return;
    }
    const front = frontIndex();
    const away = Math.abs(root.scrollLeft - front * width) >= 1;
    if (!(moving || away)) {
      return;
    }
    if (finger) {
      handed = true;
    }
    // A scroll no finger set going (a reveal of something in a tab put
    // away, a `scrollIntoView`, an anchor) goes back: the strip moves by
    // the person's hand and by a switch alone, whose own stand is still.
    if (!handed) {
      if (animations.length === 0) {
        standAt(front);
      }
      return;
    }
    move(true);
    follow();
  };

  const onScrollEnd = () => {
    if (live && handed && !finger) {
      land();
    }
  };

  /**
   * The settle after a tab chosen another way, played by the compositor:
   * the path as keyframes, one set per thing it moves. With no finger
   * behind it, it sets out when the frame it starts in is drawn.
   */
  const settle = (dir: number, parts: Mover[]) => {
    stopSettle();
    const path = integrate(dir * width, 0);
    movers = parts;
    animations = spring(
      path,
      parts.map(({ el, at }) => ({
        el,
        frame: (x) => ({ transform: `translate3d(${at(x)}px, 0, 0)` }),
      })),
      { waits: true }
    );
    settleEnds = performance.now() + (path.at(-1)?.t ?? 0) * 1000;
    const mine = animations;
    const last = animations.at(-1);
    if (!last) {
      land();
      return;
    }
    // The indicator rides the settle: the same path, sampled where the
    // compositor is.
    const read = () => {
      followFrame = requestAnimationFrame(read);
      const at = last.currentTime;
      if (typeof at === "number" && width > 0) {
        fraction = Math.min(1, Math.abs(sampleAt(path, at / 1000).x) / width);
      }
    };
    followFrame = requestAnimationFrame(read);
    last.finished.then(
      () => {
        if (animations === mine) {
          land();
        }
      },
      () => {
        // Cancelled: a finger or a newer switch took over.
      }
    );
  };

  /** Tab `id`'s pane and its pile on the composer's stack, each drawn where `at` the settle's `x` puts it; none not drawn. */
  const partsOf = (
    id: string,
    pane: (x: number) => number,
    pile: (x: number) => number
  ): Mover[] =>
    [
      {
        el: root?.querySelector<HTMLElement>(
          `[data-slot="pane"][data-pane="${CSS.escape(id)}"]`
        ),
        at: pane,
      },
      {
        el: root?.querySelector<HTMLElement>(
          `[data-stack-of="${CSS.escape(id)}"]`
        ),
        at: pile,
      },
    ].flatMap(({ el, at }) => (el ? [{ el, at }] : []));

  /**
   * A tab chosen without the finger: called before the switch renders, to
   * decide what it draws: the tab it lands on and the one it leaves, and
   * nothing else.
   */
  function prepare(from: string, to: string) {
    if (flip === to || reduced()) {
      return;
    }
    drawn = [from];
  }

  /**
   * After the switch rendered: the strip stands at the tab it lands on, and
   * the pane it leaves and the one it lands on settle side by side, a width
   * apart, whatever lies between them. Each pile rides its pane's settle
   * over the place the strip's scroll gives it.
   */
  function arrive(from: string, to: string) {
    if (flip === to) {
      flip = null;
      return;
    }
    const tabs = tabsOf();
    const was = tabs.indexOf(from);
    const at = tabs.indexOf(to);
    standAt(at);
    if (reduced() || !root || was < 0 || at < 0) {
      drawn = [];
      return;
    }
    const dir = Math.sign(at - was);
    // Each is drawn where the settle has it on the screen, less where it
    // stands with the strip at `to`: the pane left, `was - at` widths off;
    // a pile, over the pill, none.
    const gap = (was - at) * width;
    move(true);
    toward = from;
    fraction = 1;
    settle(dir, [
      ...partsOf(
        to,
        (x) => x,
        (x) => x
      ),
      ...partsOf(
        from,
        (x) => x - dir * width - gap,
        (x) => x - dir * width
      ),
    ]);
  }

  /**
   * A second finger landed: the pair is the deck's (deck.svelte.ts), which
   * holds every scroller under it still while it reads it. The strip lets
   * go of the touch it held and stands at the tab in front, so no scroll is
   * left part-way and no neighbour stays drawn.
   */
  const yieldToPair = () => {
    const held = finger;
    finger = null;
    holdingBy(owner, false);
    pairing = Boolean(held?.sideways || handed);
  };
  /**
   * Whether the landing {@link yieldToPair} let go was taken by the deck,
   * asked once that landing has reached every listener under the window
   * (the window's own bubbling `touchstart`): the deck marks its pair as
   * the landing bubbles up to it, after the strip's capture listener, and a
   * microtask queued there runs before the deck's listener does (Chromium
   * and WebKit alike, for a touch the browser sends).
   */
  let pairing = false;
  const afterLanding = () => {
    if (!pairing) {
      return;
    }
    pairing = false;
    if (!root?.closest("[data-pair]")) {
      return;
    }
    handed = false;
    standAt(frontIndex());
    toward = null;
    fraction = 0;
    drawn = [];
    move(false);
    placePiles(frontIndex());
  };

  /**
   * No finger is on the strip: lifted, taken by another drag, or gone with
   * its lift never heard. What it drew beside the tab in front without
   * moving the strip goes with it, as a land would take it: a sideways
   * finger whose pan something else kept (a field's, a row's, a sheet's)
   * otherwise left its neighbour drawn, built and laid out under the page
   * until the next swipe landed.
   */
  const letGo = () => {
    finger = null;
    holdingBy(owner, false);
    if (!(handed || moving) && drawn.length > 0) {
      drawn = [];
    }
  };

  /**
   * The finger's listeners, all passive: the browser moves the strip, and
   * never waits on the page to start. Heard at the window, as they set out
   * toward what the finger is on, so a second finger landing anywhere
   * yields the strip. A lift sent to an element no longer on the page
   * reaches no listener of the page's: the next landing lets that finger
   * go, so no pane waits unbuilt behind a finger that is not there.
   */
  function listen(node: HTMLElement): () => void {
    const onStart = (event: TouchEvent) => {
      if (!live) {
        return;
      }
      const [touch] = event.touches;
      if (event.touches.length !== 1 || !touch) {
        yieldToPair();
        return;
      }
      letGo();
      if (!(event.target instanceof Node && node.contains(event.target))) {
        return;
      }
      // A settle in flight lands where it is going: the finger takes the
      // strip from there.
      if (animations.length > 0) {
        land();
      }
      finger = {
        x: touch.clientX,
        y: touch.clientY,
        landing: event,
        sideways: false,
      };
    };
    const onMove = (event: TouchEvent) => {
      const [touch] = event.touches;
      if (!(finger && touch) || finger.sideways) {
        return;
      }
      // Another drag took this touch as it landed (side-drag `speakFor`):
      // the screen's edge pulling the sidebar out, a sheet caught on its
      // way. The strip neither holds its panes nor draws a neighbour for it.
      if (spokenFor(finger.landing)) {
        finger = null;
        return;
      }
      const dx = touch.clientX - finger.x;
      const dy = touch.clientY - finger.y;
      if (Math.abs(dx) < SLOP || Math.abs(dx) <= Math.abs(dy)) {
        return;
      }
      // A box under the finger that pans sideways itself takes the touch
      // whole: the browser latches the gesture to it.
      if (pansItself(finger.landing.target, node, dx)) {
        finger = null;
        return;
      }
      // Sideways: the neighbour it sets out toward is drawn before the
      // browser's own pan starts, and no pane is built under the finger.
      finger.sideways = true;
      holdingBy(owner, true);
      draw(tabsOf()[frontIndex() - Math.sign(dx)]);
    };
    const onEnd = (event: TouchEvent) => {
      if (event.touches.length > 0) {
        return;
      }
      letGo();
      // A finger that lifted with the strip standing still leaves it so.
      if (handed && root && width > 0) {
        const x = root.scrollLeft / width;
        if (Math.abs(x - Math.round(x)) < 0.001 && !moving) {
          land();
        }
      }
    };
    const heard = { capture: true, passive: true };
    window.addEventListener("touchstart", onStart, heard);
    window.addEventListener("touchstart", afterLanding, { passive: true });
    window.addEventListener("touchmove", onMove, heard);
    window.addEventListener("touchend", onEnd, heard);
    window.addEventListener("touchcancel", onEnd, heard);
    node.addEventListener("scroll", onScroll, { passive: true });
    const unrest = onScrollRest(node, onScrollEnd);
    return () => {
      window.removeEventListener("touchstart", onStart, heard);
      window.removeEventListener("touchstart", afterLanding);
      window.removeEventListener("touchmove", onMove, heard);
      window.removeEventListener("touchend", onEnd, heard);
      window.removeEventListener("touchcancel", onEnd, heard);
      node.removeEventListener("scroll", onScroll);
      unrest();
    };
  }

  return {
    get moving() {
      return moving;
    },
    /** How long the settle in flight has left to run, in ms; 0 at rest. */
    get settleMs(): number {
      return settleEnds > 0 ? Math.max(0, settleEnds - performance.now()) : 0;
    },
    /** The tabs the motion in hand draws beside the one in front (see `drawn` above); none at rest. */
    get drawn() {
      return drawn;
    },
    prepare,
    arrive,
    /** The strip indicator's travel: toward which tab and how far, or null at rest. */
    get travel(): { toward: string; fraction: number } | null {
      return toward === null ? null : { toward, fraction };
    },

    /**
     * The strip: its listeners, its width, and its place kept at the tab in
     * front as tabs come, go and move. The page's own paint stood the tab in
     * front at the strip's start (design.css `pager`, `data-unscrolled`):
     * here the strip stands at it instead, in one task, so no frame moves.
     *
     * `enabled` is a function read as it changes rather than a condition on
     * the attachment, because detaching the listeners mid-scroll would
     * strand what the motion drew.
     */
    surface:
      (enabled: () => boolean): Attachment<HTMLElement> =>
      (node) => {
        live = untrack(enabled);
        root = node;
        // Taken from each report's own size inside the delivery (frameObserver
        // `read`): the strip has no padding, border or scrollbar, so its
        // content box is its client width. In the next frame the strip and
        // the piles stand at the tab in front at that width.
        const sizes = frameObserver(
          () => {
            node.removeAttribute("data-unscrolled");
            if (!moving) {
              standAt(frontIndex());
              placePiles(frontIndex());
            }
          },
          {
            read: (entries) => {
              const size = entries.at(-1)?.contentBoxSize[0];
              if (size) {
                width = size.inlineSize;
              }
            },
          }
        );
        sizes.observe(node);
        const unlisten = listen(node);

        // Tabs added, closed or moved, or another in front by any way but
        // a settle: the strip stands at the tab in front in the same flush,
        // so the same conversation stays in front.
        $effect(() => {
          const index = frontIndex();
          track(tabsOf().length);
          untrack(() => {
            if (!(moving || finger)) {
              standAt(index);
            }
          });
        });

        // Swiped again (its group brought forward): it lays its tabs out
        // side by side again from the strip's start, so it stands at the
        // tab in front at once; whatever the server painted is long gone.
        $effect(() => {
          const was = live;
          live = enabled();
          untrack(() => {
            if (!live && moving) {
              land();
            } else if (live && !was && !moving) {
              node.removeAttribute("data-unscrolled");
              standAt(frontIndex());
              placePiles(frontIndex());
            }
          });
        });

        return () => {
          stopSettle();
          swipingBy(owner, false);
          holdingBy(owner, false);
          sizes.disconnect();
          root = null;
          unlisten();
          live = false;
        };
      },

    /**
     * The composer's stack window over the strip, a pile for each
     * conversation (`data-stack-of`, ComposerStack): each stands where its
     * pane does (`placePiles`), placed again as piles come and go and as
     * the strip's tabs or the one in front change.
     */
    stack(node: HTMLElement) {
      piles = node;
      const place = () => {
        if (!(moving || animations.length > 0)) {
          placePiles(frontIndex());
        }
      };
      const kids = new MutationObserver(place);
      kids.observe(node, { childList: true });
      $effect(() => {
        track(frontIndex(), tabsOf().join(" "));
        untrack(place);
      });
      return () => {
        kids.disconnect();
        if (piles === node) {
          piles = null;
        }
      };
    },
  };
}
