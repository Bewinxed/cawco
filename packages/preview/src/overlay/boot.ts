/**
 * What every document the preview proxy serves runs first, its entry the
 * overlay's or a framed preview's (framed.ts): its history watch, and this
 * window's mark.
 *
 * The overlay runs once per preview, in the outermost previewed document,
 * and reaches every same-origin frame inside it (frames.ts). The proxy
 * injects the script into every HTML page, and cannot tell a page from a
 * frame inside one by its request (the preview is itself a frame in the
 * dashboard, and the top document in the app's web view), so each document
 * decides at load (overlay.ts): one whose same-origin parent carries the
 * mark stands down. The mark is set here, synchronously, before the
 * document holds any frame, so a frame never misses its parent's.
 */

import { OPENED_PARAM } from "@cawco/core/page-writes";
import { FRAMED_PARAM, LOAD_MARK_PARAM } from "@cawco/core/preview/routes";
import { hold, isHeld } from "./hold";

/** What a document's overlay answers its frames' overlays, under {@link MARK}. */
export interface OverlayMark {
  /** A frame inside navigated in place (history): the marks in it are placed again. */
  frameChanged: () => void;
  /** Whether this document is held: a frame loading inside a held one starts held. */
  held: () => boolean;
  /** This document held or let go (hold.ts), by the overlay that runs above it. */
  hold: (on: boolean) => void;
  /** The media queries this document's script asked `matchMedia` ({@link watchMedia}). */
  media: ReadonlySet<string>;
}

const MARK = "__cawcoOverlay";
type Marked = Window & { [MARK]?: OverlayMark };

/** This window's mark: an overlay runs here, or runs above and reaches here. */
/** The queries {@link watchMedia} heard, the first {@link MEDIA_MOST}. */
const asked = new Set<string>();
/** The most queries kept: a page asks a few, each again and again. Our call. */
const MEDIA_MOST = 200;

export const mark: OverlayMark = {
  frameChanged: () => undefined,
  held: isHeld,
  hold,
  media: asked,
};

/** Sets this window's {@link mark}: the entry's, before the document holds any frame. */
export function setMark(): void {
  Object.defineProperty(window, MARK, { value: mark });
}

/** A same-origin window's mark; null for another origin's, or one no overlay loaded in. */
export function markOf(view: Window): OverlayMark | null {
  try {
    return (view as Marked)[MARK] ?? null;
  } catch {
    return null;
  }
}

/** This document's own: the tag that loaded the script, what an in-place navigation tells, and the place a link to it named. */
export const here: {
  linked: LinkedPlace | null;
  navigated: () => void;
  tag: HTMLScriptElement | null;
} = { linked: null, navigated: () => undefined, tag: null };

/** The same-origin parent's mark; null at the top, under another origin, or where no overlay was loaded. */
export function parentMark(): OverlayMark | null {
  return window.parent === window ? null : markOf(window.parent);
}

/**
 * Every query this document's script asks `matchMedia` is kept
 * ({@link OverlayMark.media}), the answer the browser's own: a page that
 * draws an element at one width only by script names that width nowhere
 * in its style (core comments made-view.ts `widthThresholds`). Installed
 * before any script of the page's runs (overlay.ts), so it hears them all.
 */
export function watchMedia(): void {
  const original = window.matchMedia;
  window.matchMedia = (query: string) => {
    if (asked.size < MEDIA_MOST) {
      asked.add(query);
    }
    return original.call(window, query);
  };
}

/**
 * Every in-place navigation of this document's history is told
 * (`here.navigated`), so the overlay places its marks again and the pane
 * reads the page's path. The page is served at the root of its own origin,
 * so nothing of its addresses is changed. A move through the history and a
 * hash change fire `popstate`, which page.ts hears.
 */
export function watchHistory(): void {
  for (const method of ["pushState", "replaceState"] as const) {
    const original = history[method];
    history[method] = function (...args: Parameters<History[typeof method]>) {
      original.apply(this, args);
      here.navigated();
    };
  }
}

/**
 * The place a link to the page names, read off its address before any
 * script of the page's runs (overlay.ts): `#cawco-pin=<n>`,
 * `#cawco-card=<id>` or `#cawco-change=<anchor>`, which the dashboard's
 * `/artifact/<id>` writes from its `?pin=`, `?card=` and `?change=`, in a
 * page's own tab alone.
 */
export type LinkedPlace =
  { pin: number } | { card: string } | { change: string };

const LINKED = /^#cawco-(pin|card|change)=(.+)$/u;

/** The place `hash` names ({@link LinkedPlace}); null for any other. */
const placeOf = (hash: string): LinkedPlace | null => {
  const found = hash.match(LINKED);
  if (!found) {
    return null;
  }
  const [, kind, raw] = found;
  const value = decodeURIComponent(raw ?? "");
  if (kind === "pin") {
    const n = Number(value);
    return Number.isInteger(n) && n > 0 ? { pin: n } : null;
  }
  return kind === "card" ? { card: value } : { change: value };
};

/**
 * What CawCo put on this document's address for itself, taken off it
 * before any script of the page's runs (overlay.ts), so the page never
 * reads it as its own: the person's load mark (core `LOAD_MARK_PARAM`),
 * which the preview server spent as it served the document, its word
 * that a page frames it only to show it (core `FRAMED_PARAM`), and that a
 * window of the app's holds it (core `OPENED_PARAM`), in any document; and in a page's own tab the place its link named, which is
 * answered.
 */
export function takeOwnAddress(): LinkedPlace | null {
  const url = new URL(location.href);
  const own = [LOAD_MARK_PARAM, FRAMED_PARAM, OPENED_PARAM];
  const marked = own.some((name) => url.searchParams.has(name));
  for (const name of own) {
    url.searchParams.delete(name);
  }
  const alone = window.top === window && window.parent === window;
  const place = alone ? placeOf(url.hash) : null;
  if (place) {
    url.hash = "";
  }
  if (marked || place) {
    history.replaceState(
      history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`
    );
  }
  return place;
}
