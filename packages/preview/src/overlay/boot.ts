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

import { pageElementOf } from "@cawco/core/house-edge";
import { CARDS_HOST } from "@cawco/core/house-root";
import { loadOf, OPENED_PARAM } from "@cawco/core/page-writes";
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

/** This document's own: the tag that loaded the script, and what an in-place navigation tells. */
export const here: {
  navigated: () => void;
  tag: HTMLScriptElement | null;
} = { navigated: () => undefined, tag: null };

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
      if (!decides()) {
        original.apply(this, args);
        here.navigated();
      }
    };
  }
}

/** Whether this document is a decision page (core house-root.ts), whose place is the person's: they are deciding on it. */
const decides = (): boolean => document.getElementById(CARDS_HOST) !== null;

/** Whether `el`, which a navigation began on, is one of the cards' own, a link in them: the element itself, or the host its shadow root is told by. */
function inCards(el: Element | null): boolean {
  let at = el;
  for (
    let root = at?.getRootNode();
    root instanceof ShadowRoot;
    root = at.getRootNode()
  ) {
    at = root.host;
  }
  return at?.id === CARDS_HOST;
}

/** CawCo itself is taking this document elsewhere ({@link leavePage}). */
let leaving = false;
/** `go`, a navigation of CawCo's own, let through {@link holdPlace}. */
export function leavePage(go: () => void): void {
  leaving = true;
  go();
  leaving = false;
}

/**
 * A decision page stays where it is, whatever the project's components on it
 * call: a router's, a Back button's or a form's navigation would take the
 * person's page, and what they have typed on it, away.
 *
 * The Navigation API tells every navigation a script or a link here asks
 * for, before it goes, and each is refused but CawCo's own: one it says
 * ({@link leavePage}), one made while the person's press in the cards is on
 * its way (a fault's Reload page), and a link's in the cards. What the
 * browser's own controls and the page holding this one ask for is told by no
 * such event for a new document (HTML, "The navigate event"), and a move
 * through the history that is, the person's Back, is let go. `userInitiated`
 * says none of it: WebKit answers true for a script's (27.2).
 *
 * A script's own move through the history can be refused in no frame (HTML,
 * "traverseCanBeCanceled": a top-level traversable's alone), where it moves
 * the page holding this one, so `history`'s methods do nothing here. A
 * browser with no Navigation API (Safari before 26.2) refuses those alone:
 * there `location` still goes.
 *
 * And no component asks the person whether to leave as they do: its
 * `beforeunload` is never heard past this one, the first on the window.
 */
export function holdPlace(): void {
  /** The person's last press or key in the cards. */
  let pressed: Event | null = null;
  for (const type of ["click", "keydown"] as const) {
    addEventListener(
      type,
      (event) => {
        pressed =
          event.isTrusted && pageElementOf(event)?.id === CARDS_HOST
            ? event
            : null;
      },
      { capture: true, passive: true }
    );
  }
  for (const method of ["back", "forward", "go"] as const) {
    const original = history[method];
    history[method] = function (...args: [delta?: number]) {
      if (!decides()) {
        original.apply(this, args);
      }
    };
  }
  window.navigation?.addEventListener("navigate", (event) => {
    if (
      decides() &&
      event.navigationType !== "traverse" &&
      !(
        leaving ||
        (pressed && pressed.eventPhase !== Event.NONE) ||
        inCards(event.sourceElement)
      )
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });
  addEventListener(
    "beforeunload",
    (event) => {
      if (decides()) {
        event.stopImmediatePropagation();
      }
    },
    true
  );
}

/**
 * What CawCo put on this document's address for itself, taken off it
 * before any script of the page's runs (overlay.ts), so the page never
 * reads it as its own: the person's load mark (core `LOAD_MARK_PARAM`,
 * `loadOf`),
 * which the preview server spent as it served the document, its word
 * that a page frames it only to show it (core `FRAMED_PARAM`), and that a
 * window of the app's holds it (core `OPENED_PARAM`).
 */
export function takeOwnAddress(): void {
  const url = new URL(location.href);
  const load = loadOf(url.pathname);
  if (load) {
    url.pathname = load.place;
  }
  const own = [LOAD_MARK_PARAM, FRAMED_PARAM, OPENED_PARAM];
  const marked = own.some((name) => url.searchParams.has(name));
  for (const name of own) {
    url.searchParams.delete(name);
  }
  if (marked || load) {
    history.replaceState(
      history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`
    );
  }
}
