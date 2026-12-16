/**
 * How a finger reaches the page in Comment mode: a tap comments, and a swipe
 * scrolls as it does out of it. Which of the two a touch is, is the
 * browser's to say: it takes a touch over to scroll and tells the page so
 * (`pointercancel`; Pointer Events, "The pointercancel event"), and one it
 * lets end is a tap or a hold (page.ts). It can take one over only where the
 * touch lands on what scrolls, so under a finger the overlay's layer steps
 * aside (page.ts `.layer.comment`) and the page itself is touched, in this
 * document and in each same-origin frame's: the scroller under the finger
 * goes, sideways or down, and what it can't take goes on to the one round it.
 *
 * Nothing the page draws answers meanwhile. Its script hears none of the
 * touch (page.ts stops it on the window), and what would answer by itself is
 * kept from it, the finger landing on what holds it, which scrolls and is
 * commented on as ever. A control that takes a touch without a click (a
 * slider, a video's bar) takes none ({@link SHEET}); the overlay looks
 * through that to name what the finger was on ({@link Finger.through}). A
 * frame of another origin, whose presses this page never hears, has a cover
 * over it: WebKit looks for what a touch lands on inside a frame before it
 * asks whether the frame takes any (WebCore `RenderWidget::nodeAtPoint`), so
 * `pointer-events` on the frame keeps nothing out there.
 */

import { type FrameElement, frameDocument, framesIn, layOver } from "./frames";
import { COVER_TAG } from "./own-nodes";
import { overlayTopsIn } from "./top-layer";
import { treesOf } from "./trees";

/**
 * What a finger meets in Comment mode, in each document it reaches: every
 * box lets the browser scroll and pinch from it, whatever the page's own
 * `touch-action`; a hold selects no words, opens no menu of the browser's and
 * lifts nothing to drag, so it stays the overlay's (page.ts `pressHold`).
 */
const SHEET = `@media (hover: none) {
  *, ::before, ::after {
    touch-action: pan-x pan-y pinch-zoom !important;
    -webkit-touch-callout: none !important;
    -webkit-user-select: none !important;
    user-select: none !important;
    -webkit-user-drag: none !important;
  }
  object, embed, video, audio, input, select, textarea {
    pointer-events: none !important;
  }
}`;

/** A cover's own style, no rule of the page's reaching it: over its frame, wherever `layOver` puts that, and what else stands there. */
const COVER_STYLE =
  "all:initial;position:absolute;left:0;top:0;z-index:2147483647";

export interface Finger {
  /** The page moved, was drawn again, or a frame came: each frame of another origin is covered where it stands now. */
  again: () => void;
  /** `doc`, this page's or a same-origin frame's, is reached by a finger too. */
  reach: (doc: Document) => void;
  /** Comment mode came or went. */
  set: (on: boolean) => void;
  /** What `look` finds under a point, the page answering its hit tests as it does out of Comment mode. */
  through: <T>(look: () => T) => T;
}

/** What a finger meets in `doc`: its trees, and the overlay's own layers over them. */
const met = (doc: Document) => [...treesOf(doc), ...overlayTopsIn(doc)];

export function startFinger(): Finger {
  /** Each document reached, and its sheet while Comment mode is on. */
  const sheets = new Map<Document, CSSStyleSheet | null>();
  let on = false;

  /** Each frame of another origin's cover, while it stands. */
  const covers = new Map<FrameElement, HTMLElement>();

  /** The frames of another origin in `doc` covered, where a finger is what points: a mouse meets the overlay's layer over them all. */
  const cover = (doc: Document) => {
    if (!doc.defaultView?.matchMedia("(hover: none)").matches) {
      return;
    }
    for (const frame of framesIn(doc)) {
      if (frameDocument(frame) || covers.has(frame)) {
        continue;
      }
      const made = doc.createElement(COVER_TAG);
      made.setAttribute("aria-hidden", "true");
      made.style.cssText = COVER_STYLE;
      covers.set(frame, made);
    }
    for (const [frame, made] of covers) {
      if (frameDocument(frame) || !layOver(frame, made)) {
        made.remove();
        covers.delete(frame);
      }
    }
  };

  const put = (doc: Document) => {
    const view = doc.defaultView as (Window & typeof globalThis) | null;
    if (!view) {
      // Its frame went, or went on to another page.
      sheets.delete(doc);
      return;
    }
    cover(doc);
    let sheet = sheets.get(doc);
    if (!sheet) {
      // A document takes only a sheet its own window made.
      sheet = new view.CSSStyleSheet();
      sheet.replaceSync(SHEET);
      sheets.set(doc, sheet);
    }
    for (const tree of met(doc)) {
      if (!tree.adoptedStyleSheets.includes(sheet)) {
        tree.adoptedStyleSheets = [...tree.adoptedStyleSheets, sheet];
      }
    }
  };

  const take = (doc: Document, sheet: CSSStyleSheet | null) => {
    if (sheet) {
      for (const tree of met(doc)) {
        tree.adoptedStyleSheets = tree.adoptedStyleSheets.filter(
          (one) => one !== sheet
        );
      }
      sheets.set(doc, null);
    }
  };

  const uncover = () => {
    for (const made of covers.values()) {
      made.remove();
    }
    covers.clear();
  };

  return {
    again: () => {
      if (on) {
        for (const doc of [...sheets.keys()]) {
          put(doc);
        }
      }
    },
    reach: (doc) => {
      for (const one of [...sheets.keys()]) {
        if (!one.defaultView) {
          sheets.delete(one);
        }
      }
      if (!sheets.has(doc)) {
        sheets.set(doc, null);
      }
      if (on) {
        put(doc);
      }
    },
    set: (next) => {
      if (next === on) {
        return;
      }
      on = next;
      for (const [doc, sheet] of [...sheets]) {
        if (on) {
          put(doc);
        } else {
          take(doc, sheet);
        }
      }
      if (!on) {
        uncover();
      }
    },
    through: (look) => {
      const standing = [...sheets.values()].filter((sheet) => sheet !== null);
      for (const sheet of standing) {
        sheet.disabled = true;
      }
      try {
        return look();
      } finally {
        for (const sheet of standing) {
          sheet.disabled = false;
        }
      }
    },
  };
}
