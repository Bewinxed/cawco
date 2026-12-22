/**
 * What a page inside another page's frame says to the page holding it,
 * which reads nothing of it, being of another origin (a decision page's
 * Preview, a reply's block): that it is there, that it still arrives, that
 * it shows something of its own or broke as it loaded, and how it is laid
 * out. Every document the overlay runs in says it (page.ts, framed.ts).
 * What the holding page asks of its elements it hands on, to be answered by
 * answers.ts. A document at the top has no parent and says nothing.
 */

import { observersOf } from "@cawco/core/realm";
import {
  EMBED_ARRIVING,
  EMBED_DRAWN,
  EMBEDDED,
  PAGE_EMBED_LAID,
  PAGE_EMBED_MEASURE,
} from "@cawco/core/stage";
import { thrownBeforeLoad } from "./faults";

/** The page asks the element at a point of the embed's viewport; answered as {@link TARGET}. */
export const AT = "cawco:embed-at";
export const TARGET = "cawco:embed-target";
/** The page asks where anchors stand; answered, and told again as they move, as {@link FOUND}. */
export const FIND = "cawco:embed-find";
export const FOUND = "cawco:embed-found";
/** The page asks a picture of a box of the embed's viewport (a pin's crop); answered as {@link PICTURED}. */
export const PICTURE = "cawco:embed-picture";
export const PICTURED = "cawco:embed-pictured";
/** What the holding page asks of this page's elements, each answered by answers.ts. */
const ASKS: ReadonlySet<unknown> = new Set([AT, FIND, PICTURE]);

/** What of the page's changes and nodes is the page's own, the overlay's told apart. */
export interface GreetingDeps {
  /** Whether a record of the page's may change what it draws, or where (own-nodes.ts `changesPage`). */
  changes: (record: MutationRecord) => boolean;
  /** Whether a node is the overlay's own, which shows nothing of the page's. */
  own: (node: Node) => boolean;
}

/** Greets the page holding this one, and hears it from then on: how this page is laid out, told here; what it asks of an element, handed to `ask`. */
export function greetEmbedder(
  deps: GreetingDeps,
  ask: (event: MessageEvent) => void
): void {
  if (window.parent === window) {
    return;
  }
  addEventListener("message", (event) => {
    if (event.source !== window.parent) {
      return;
    }
    const type = (event.data as { type?: unknown } | null)?.type;
    if (type === PAGE_EMBED_MEASURE) {
      tellLaid(event.origin);
    } else if (ASKS.has(type)) {
      ask(event);
    }
  });
  window.parent.postMessage({ type: EMBEDDED }, "*");
  tellDrawn(deps);
}

/** The origin that asked {@link tellLaid}, where each layout goes; null before any asked. */
let laidTo: string | null = null;
/** The layout last told, so one that didn't move is told once. */
let laidSaid = "";
/**
 * The page's content's own height, whatever its frame's: the root's box
 * (its height `auto`, so as tall as the body's margin box) with the root's
 * own margins, or, taller, the farthest the body's content overflows it. The
 * root's `scrollHeight` is never less than the frame's own height, so a frame
 * sized by it could grow but never shrink to a short page. A page that sizes
 * itself to its frame (`height: 100%`, `min-height: 100vh`) is as tall as
 * the frame it stands in, as it asks.
 */
function contentHeight(): number {
  const root = document.documentElement;
  const rootStyle = getComputedStyle(root);
  const box =
    root.getBoundingClientRect().height +
    Number.parseFloat(rootStyle.marginTop) +
    Number.parseFloat(rootStyle.marginBottom);
  const { body } = document;
  const overflow = body
    ? body.getBoundingClientRect().top + window.scrollY + body.scrollHeight
    : 0;
  return Math.ceil(Math.max(box, overflow));
}
const laidNow = () => {
  const height = contentHeight();
  const top = window.scrollY;
  const laid = {
    type: PAGE_EMBED_LAID,
    height,
    above: top > 0,
    below: top + window.innerHeight < document.documentElement.scrollHeight - 1,
  };
  const now = JSON.stringify(laid);
  if (laidTo && now !== laidSaid) {
    laidSaid = now;
    window.parent.postMessage(laid, laidTo);
  }
};
/**
 * Tells the page holding this one, at `origin`, how this page is laid out
 * (core `PAGE_EMBED_LAID`): its content's own height ({@link contentHeight})
 * and whether more of it is
 * above or below what its frame shows, now and again as any of them moves.
 * A decision page's Preview of a page asks it (core `PAGE_EMBED_MEASURE`):
 * the page stands on an origin of its own, so its Preview reads none of it.
 * Its root's and its body's boxes are watched for a change of its height,
 * which its frame's height lays out again, and its scroll for what is past
 * its edges.
 */
function tellLaid(origin: string): void {
  const watching = laidTo !== null;
  laidTo = origin;
  // Asked again (its Preview loaded again): told whether it moved or not.
  laidSaid = "";
  laidNow();
  if (!watching) {
    const resized = new (observersOf(window).ResizeObserver)(laidNow);
    resized.observe(document.documentElement);
    if (document.body) {
      resized.observe(document.body);
    }
    addEventListener("scroll", laidNow, { passive: true });
  }
}

/** The elements that draw something of their own with no words: a picture, a drawing, a video, a frame. */
const DRAWS = "img, svg, canvas, video, picture, iframe, object, embed";

/** Whether the page shows something of its own now: a word, or an element that draws ({@link DRAWS}), seen, the overlay's own left out. */
function showsAny(own: (node: Node) => boolean): boolean {
  const seen = (el: Element | null, node: Node) =>
    !!el &&
    !own(node) &&
    el.checkVisibility({
      visibilityProperty: true,
      contentVisibilityAuto: true,
    });
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = words.nextNode(); node; node = words.nextNode()) {
    if (node.textContent?.trim() && seen(node.parentElement, node)) {
      return true;
    }
  }
  return [...document.body.querySelectorAll(DRAWS)].some((el) => seen(el, el));
}

/** What the page threw before a load at which it showed nothing ({@link tellDrawn}); null while it hasn't broken so. */
let broke: string | null = null;

/**
 * Tells the page holding this one that this page broke as it loaded, when
 * it did: at its load, and again after each `cawco:ready` (page.ts
 * `ready`), which tells a pane the page answers and clears what it heard of
 * the load before.
 */
export function tellBroken(): void {
  if (broke !== null && window.parent !== window) {
    window.parent.postMessage(
      { type: "cawco:down", down: "crashed", why: broke },
      "*"
    );
  }
}

/**
 * Tells the page holding this one, once, that it has loaded and shows
 * something of its own (core `EMBED_DRAWN`), to any parent: nothing else.
 * Read at its load and at each change to its document after, until it does:
 * an app whose root keeps the window's size (a dashboard) shows nothing at
 * its load and mounts later. Watched by its changes, never an animation
 * frame, which Chromium gives no cross-origin frame off screen or unseen.
 *
 * A page that shows nothing at its load after a script of it threw
 * (faults.ts `thrownBeforeLoad`) broke as it loaded: its parent hears so at
 * once, as the proxy's own page says a hop that didn't answer (`cawco:down`,
 * core `PreviewDown` `crashed`), what it threw as its why, and draws why in
 * its place rather than a blank frame.
 */
function tellDrawn({ changes, own }: GreetingDeps): void {
  const arriving = tellArriving();
  const start = () => {
    const tell = () => {
      if (!(document.body && showsAny(own))) {
        return false;
      }
      arriving();
      window.parent.postMessage({ type: EMBED_DRAWN }, "*");
      return true;
    };
    if (tell()) {
      return;
    }
    broke = thrownBeforeLoad();
    tellBroken();
    const drawing = new (observersOf(window).MutationObserver)((records) => {
      if (records.some(changes) && tell()) {
        drawing.disconnect();
      }
    });
    drawing.observe(document.documentElement, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
  };
  if (document.readyState === "complete") {
    start();
  } else {
    addEventListener("load", start, { once: true });
  }
}

/** How often at most the page holding this one hears that its files still arrive (core `EMBED_ARRIVING`). Ours: the Preview's clock counts in tens of seconds. */
const ARRIVING_MS = 1000;
/** The resources a page asks of its own will at run time (its data calls): what keeps arriving for an app that polls, never its code. */
const DATA_CALLS = new Set(["fetch", "xmlhttprequest", "beacon"]);

/**
 * Tells the page holding this one, at most once per {@link ARRIVING_MS},
 * that a file this document loads (its scripts and modules, its styles, its
 * fonts and pictures) arrived from its server (core `EMBED_ARRIVING`): a
 * cold dev server answers the document at once and compiles each module as
 * it is asked for, so a page that shows nothing yet is still arriving, and
 * its Preview waits. Its own data calls ({@link DATA_CALLS}) say nothing:
 * an app that polls and stays empty is empty. Read off the browser's own
 * resource timeline, the ones before this ran included; the call it
 * answers ends the telling, once the page shows something.
 */
function tellArriving(): () => void {
  let last = 0;
  let owed: ReturnType<typeof setTimeout> | undefined;
  const say = () => {
    owed = undefined;
    last = Date.now();
    window.parent.postMessage({ type: EMBED_ARRIVING }, "*");
  };
  const watcher = new PerformanceObserver((list) => {
    const arrived = list
      .getEntries()
      .some(
        (entry) =>
          !DATA_CALLS.has((entry as PerformanceResourceTiming).initiatorType)
      );
    if (!arrived || owed !== undefined) {
      return;
    }
    const wait = last + ARRIVING_MS - Date.now();
    if (wait <= 0) {
      say();
    } else {
      owed = setTimeout(say, wait);
    }
  });
  watcher.observe({ type: "resource", buffered: true });
  return () => {
    watcher.disconnect();
    clearTimeout(owed);
    owed = undefined;
  };
}
