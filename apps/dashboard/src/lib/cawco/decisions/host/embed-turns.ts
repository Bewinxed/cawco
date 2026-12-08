/**
 * The order a page's Previews boot their frames in (Preview.svelte): the
 * one nearest the view first, a few at once.
 *
 * A design graph's Preview loads its build (core stage-build.ts): a page
 * and a few content-hashed files, the first frame of a build fetching them
 * and every later one taking them from the browser's cache, so it has no
 * graph to share out and asks the network little. Booting many frames at
 * once still costs: each evaluates its own copy of its code on the page's
 * one main thread, and a frame that boots far down the page holds back the
 * one in view. So at most {@link MAX_BOOTING} boot at once, the nearest
 * first, as Storybook's review grid does ("booting many embed iframes at
 * once can fail with `net::ERR_INSUFFICIENT_RESOURCES`", its
 * previewScheduler's `MAX_CONCURRENT_PREVIEWS = 3`). A frame boots until it
 * says its shape or why it can't draw, else until {@link BOOT_MS} passes;
 * once booted it stays loaded until the page is left (the owner's pick,
 * 2026-12-08: frames never unload).
 *
 * A whole screen (a dev server's or a folder's preview) loads a whole app
 * from a dev server, of a size nobody here knows, so it boots alone
 * (`alone`): no other frame boots beside it and none starts while it
 * loads, until its app has mounted (core `EMBED_DRAWN`) or
 * {@link BOOT_MS} passes. Seven dashboards on one page, loaded at once,
 * each held the page's frames white for most of a minute.
 *
 * Frames go nearest the view first, as the page stands then (in view
 * first, top to bottom), so a page scrolled to its middle boots what the
 * person sees before what is above or below. The first boots start once the
 * page's Previews have all asked (a task after the first ask), so they go
 * by place too, not to whichever asked first.
 */

/** How many frames boot at once. Storybook's review grid's (previewScheduler `MAX_CONCURRENT_PREVIEWS`). */
const MAX_BOOTING = 3;

/** How long one frame holds its place among those booting at most. Our call: past a slow phone's boot of a whole-shell story. */
const BOOT_MS = 20_000;

interface Asked {
  /** A whole screen's: it boots alone. */
  alone: boolean;
  /** Where its picture stands on the page, when it stands anywhere. */
  place: () => Element | null | undefined;
  /** Its boot starts: its frame loads. */
  start: () => void;
}

/** The frames waiting to boot. */
const waiting: Asked[] = [];
/** The frames booting now, each with the timer that ends its boot. */
const booting = new Map<Asked, ReturnType<typeof setTimeout>>();
let pending = false;

/**
 * The nearest box `el` scrolls up and down in (a decision page scrolls its
 * cards in its own, Decisions.svelte `page-scroll`): one whose overflow-y
 * scrolls and whose content is taller than it. A well wider than its card
 * scrolls sideways (`overflow-x-auto`, Well.svelte), which computes its
 * overflow-y to auto too, yet it holds its piece at the piece's own height
 * and never scrolls up and down: taken as the scroller, every wide Preview
 * stood in its own well's view, mounted and drew at once, and was ranked
 * from its well, not the page. Null where only the window scrolls it: the
 * document's own root and body scroll as the window does, and taken as a
 * box (an IntersectionObserver's `root`) they are as tall as the whole
 * page, so every Preview on it stood in its view.
 */
export function scrollerOf(el: Element): Element | null {
  for (
    let up = el.parentElement;
    up && up !== document.documentElement && up !== document.body;
    up = up.parentElement
  ) {
    const scrolls = getComputedStyle(up).overflowY;
    if (
      (scrolls === "auto" || scrolls === "scroll") &&
      up.scrollHeight > up.clientHeight + 1
    ) {
      return up;
    }
  }
  return null;
}

/** The part of the window `el` is seen through, top and bottom: its scroller's box ({@link scrollerOf}), inside the window's. */
function viewOf(el: Element): { bottom: number; top: number } {
  let top = 0;
  let bottom = window.innerHeight;
  const scroller = scrollerOf(el);
  if (scroller) {
    const box = scroller.getBoundingClientRect();
    top = Math.max(top, box.top);
    bottom = Math.min(bottom, box.bottom);
  }
  return { top, bottom };
}

/** How far a place stands from the view, px (0 inside it), then how far down: the nearest first, top to bottom. */
function rank(one: Asked): [number, number] {
  const el = one.place();
  if (!el) {
    return [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  }
  const box = el.getBoundingClientRect();
  const view = viewOf(el);
  let away = 0;
  if (box.bottom < view.top) {
    away = view.top - box.bottom;
  } else if (box.top > view.bottom) {
    away = box.top - view.bottom;
  }
  return [away, box.top];
}

const nearest = (): Asked | undefined => {
  let best: Asked | undefined;
  let bestRank: [number, number] = [
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
  ];
  for (const one of waiting) {
    const [away, top] = rank(one);
    if (
      best === undefined ||
      away < bestRank[0] ||
      (away === bestRank[0] && top < bestRank[1])
    ) {
      best = one;
      bestRank = [away, top];
    }
  }
  return best;
};

/** A frame's boot ended, or it left before it came: its place is free. */
const letGo = (one: Asked): void => {
  clearTimeout(booting.get(one));
  booting.delete(one);
  const at = waiting.indexOf(one);
  if (at >= 0) {
    waiting.splice(at, 1);
  }
  soon();
};

/** The nearest waiting frames boot while fewer than {@link MAX_BOOTING} do; a whole screen boots alone. */
const next = () => {
  for (let one = nearest(); one; one = nearest()) {
    const aloneBooting = [...booting.keys()].some((each) => each.alone);
    const room = one.alone
      ? booting.size === 0
      : !aloneBooting && booting.size < MAX_BOOTING;
    if (!room) {
      return;
    }
    waiting.splice(waiting.indexOf(one), 1);
    const started = one;
    booting.set(
      started,
      setTimeout(() => letGo(started), BOOT_MS)
    );
    started.start();
  }
};

/** The next boots started a task later: once every Preview mounting now has asked, or once the page has laid out what the last boot drew. */
const soon = () => {
  if (pending) {
    return;
  }
  pending = true;
  setTimeout(() => {
    pending = false;
    next();
  });
};

export interface EmbedTurn {
  /** Its boot ended (its shape said, its app drawn, or why it can't), or it left before it came: later calls do nothing. */
  done: () => void;
}

/** A place among the page's frames waiting to boot, for the picture standing at `place`; `start` loads its frame; `alone` for a whole screen. */
export function embedTurn(
  place: () => Element | null | undefined,
  start: () => void,
  alone = false
): EmbedTurn {
  let ended = false;
  const asked: Asked = { alone, place, start };
  waiting.push(asked);
  soon();
  return {
    done: () => {
      if (!ended) {
        ended = true;
        letGo(asked);
      }
    },
  };
}
