/**
 * Nothing animates that nobody can see. The few loops the app keeps (a
 * loader that is loading, the thinking indicator of a session streaming on
 * screen) hold still while the tab is hidden or they are scrolled out of
 * view: `data-at-rest` on the root holds every loop under it, and
 * `data-offscreen` on an element takes every loop under it off the
 * animation path, to start again once it is back (design.css), each loop
 * marked by the one class it carries while it runs on without end
 * (`loops`): the mark is what lets a flip of either attribute restyle only
 * the loops, not every element under it.
 *
 * `data-offscreen` has three writers: {@link restOffscreen} here, on an
 * element scrolled out of view; PaneLeaf, on a pane put away
 * (`.pane-hidden`), whose skipped subtree would otherwise run its loops on
 * ({@link holdSkipped} carries the hold into it); and a canvas frame's own
 * runtime (agent canvas away.ts `holdAway`), on its root while its
 * pane is away or none of it stands in view: a frame is a document of its
 * own, which neither of the others reaches.
 */
import type { FrameSays } from "@cawco/core/page-wire";
import { CANVAS_AWAY } from "@cawco/core/stage";
import { skipObserved } from "#lib/platform/frame-observer.js";
import { whenIdle } from "#lib/platform/idle-build.svelte.js";
import { frameIn, framesUnder } from "#lib/platform/lone-frame.svelte.js";

/** Marks the root while the tab is hidden. Returns the cleanup. */
export function restWhenHidden(): () => void {
  const root = document.documentElement;
  const sync = () => root.toggleAttribute("data-at-rest", document.hidden);
  sync();
  document.addEventListener("visibilitychange", sync);
  return () => document.removeEventListener("visibilitychange", sync);
}

/**
 * An attachment for a pane `away` (put away: `data-offscreen` and
 * `content-visibility: hidden` in one update): its loops' style asked for,
 * and its runs that end finished, once, after the frame that put it away
 * has painted.
 *
 * Chrome restyles nothing inside content it skips, so the rest set in the
 * same update as the skip never reached a loop running as its pane went
 * away: it stayed running, and the page drew a main-thread frame every
 * frame for nothing drawn (measured: 120 frames in 2s with one such loop,
 * none once it was held; tab-return 1a, an empty transcript's breath). A
 * loop's computed style, asked for, restyles what the skip held back, the
 * rest among it. Asked after the paint, the rest of the page is styled
 * already, so that is all it restyles, as long as putting the pane away
 * changed nothing its descendants inherit: an inherited property flipped
 * on the pane's box (its `pointer-events`, once) left every element under
 * it waiting, and this one read restyled them all (25,435 elements, 227ms
 * at 1x).
 *
 * What runs once (an entrance: the cover's wait-grace fade, a row's reveal)
 * is finished there, standing at its end: nothing runs while the pane is
 * away, and a person coming back sees it as it would be by then. Held
 * instead, it would play its rest as they came back (a cover's wait seen
 * again); a run already held (paused) stays as it is.
 *
 * The shared ResizeObserver lets go of what it watches in it until it is
 * back (frame-observer `skipObserved`): Chromium visits a skipped target's
 * observation every frame all the same.
 *
 * Every frame in it is told it is away (core `CANVAS_AWAY`), one loaded
 * while it is too, and told it is back as the pane comes back: a canvas
 * frame's stories run their own animation-frame loops, which WebKit runs
 * at full rate under the skip (1,245 callbacks in 20 s; Chromium none),
 * and the canvas holds them while away (agent canvas runtime).
 *
 * What is kept to be shown again at once (a composer's menu, its find
 * line: `kept`) holds no frame, so it is told nothing and adds no
 * listener, and is styled and laid out under the skip while the page is
 * idle: Chromium styles and lays out a skipped subtree only as it is shown
 * or something in it is read, and a menu mounted away took its whole
 * style and layout in the frame of its first open (27ms of layout at 4x,
 * find's places, 1440). Read once a descendant's box, the skipped subtree
 * is styled and laid out then and kept so, and its next show draws only
 * what changed while it was away; read again, idle, after each change in
 * it meanwhile (rows arriving, a list filtered back to whole).
 */
export function holdSkipped(away: boolean, { kept = false } = {}) {
  return (node: Element): (() => void) | undefined => {
    if (!away) {
      return;
    }
    const settled = settleAway(node);
    const observed = skipObserved(node);
    if (kept) {
      const ahead = drawAhead(node);
      return () => {
        ahead();
        settled();
        observed();
      };
    }
    tellFrames(node, true);
    const loaded = (event: Event) => {
      const frame = event.target instanceof Element && frameIn(event.target);
      if (frame) {
        tellFrame(frame, true);
      }
    };
    // `load` reaches no ancestor of a frame but in its capture phase.
    node.addEventListener("load", loaded, true);
    return () => {
      settled();
      observed();
      node.removeEventListener("load", loaded, true);
      tellFrames(node, false);
    };
  };
}

/** Each kept subtree drawn ahead now (`drawAhead`): what asks it to read again. */
const aheads = new Set<() => void>();
let focusHeard = false;

/**
 * The focus moving anywhere asks each kept subtree to read again: a style
 * over it that reads the focus (`:focus-within` on the composer round a
 * find line) changes with no change in it, and left its whole line to be
 * styled as it was shown (64 elements, 15ms at 4x). Heard once for the
 * page, by one pair of listeners for every subtree.
 */
function hearFocus(): void {
  if (focusHeard) {
    return;
  }
  focusHeard = true;
  const again = () => {
    for (const ask of aheads) {
      ask();
    }
  };
  document.addEventListener("focusin", again, true);
  document.addEventListener("focusout", again, true);
}

/** `node`'s skipped subtree styled and laid out whenever the page is idle after it changed; answers how to stop. */
function drawAhead(node: Element): () => void {
  let cancel: (() => void) | null = null;
  const read = () => {
    cancel = null;
    // The deepest last element: its box is read through every skipped
    // box over it.
    const all = node.querySelectorAll("*");
    all.item(all.length - 1)?.getBoundingClientRect();
  };
  const ask = () => {
    cancel ??= whenIdle(read);
  };
  const changes = new MutationObserver(ask);
  changes.observe(node, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  aheads.add(ask);
  hearFocus();
  ask();
  return () => {
    aheads.delete(ask);
    changes.disconnect();
    cancel?.();
  };
}

/**
 * The hold's pass over `node`, in a pane away, once the frame that changed
 * it has painted: its loops' style asked for, and its runs that end
 * finished ({@link holdSkipped}), as the pane goes away. Returns the cancel.
 */
function settleAway(node: Element): () => void {
  let task: ReturnType<typeof setTimeout> | undefined;
  const frame = requestAnimationFrame(() => {
    task = setTimeout(() => {
      // The runs still going under the skip, read once: a loop's style asked
      // for (the rest takes it off), a run that ends finished. Asked of
      // every `.loops` element instead, a long transcript's pane put away
      // restyled each of them whether it ran or not (about 120ms at 4x CPU
      // in a switch away from it).
      for (const run of node.getAnimations({ subtree: true })) {
        if (run.playState !== "running") {
          continue;
        }
        const end = Number(run.effect?.getComputedTiming().endTime);
        if (Number.isFinite(end)) {
          run.finish();
        } else if (
          run.effect instanceof KeyframeEffect &&
          run.effect.target?.classList.contains("loops")
        ) {
          getComputedStyle(run.effect.target).getPropertyValue(
            "animation-name"
          );
        }
      }
    });
  });
  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(task);
  };
}

/** Frame `frame` told its pane is away, or back (core `CANVAS_AWAY`). */
const tellFrame = (frame: HTMLIFrameElement, away: boolean) =>
  frame.contentWindow?.postMessage(
    { type: CANVAS_AWAY, away } satisfies FrameSays,
    "*"
  );

/** Every frame under `node` told its pane is away, or back. */
function tellFrames(node: Element, away: boolean): void {
  for (const frame of framesUnder(node)) {
    tellFrame(frame, away);
  }
}

/**
 * The one observer behind {@link restOffscreen}: every element it marks is
 * one more target of it, as a transcript's rows each are, mounted and let
 * go as the list scrolls.
 */
let seen: IntersectionObserver | undefined;
/** Made here and not in an element's attachment: made there, its callback closed over that element, and held the first one marked, with its whole page, for the page's life. */
const seenBy = (): IntersectionObserver => {
  seen ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      entry.target.toggleAttribute("data-offscreen", !entry.isIntersecting);
    }
  });
  return seen;
};

/** An attachment: marks its element while none of it is in view. */
export function restOffscreen(node: Element): () => void {
  const observer = seenBy();
  observer.observe(node);
  return () => observer.unobserve(node);
}
