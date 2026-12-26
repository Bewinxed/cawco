/**
 * A width's document: where the canvas page draws the stories it draws at
 * one width. An iframe of the page's own origin (the stage's page at
 * `CANVAS_PATH?frame=1`, host.ts `entryModule`) whose viewport is as
 * wide as that width and as tall as its screen, so everything a story lays
 * out against the viewport answers it as a device's window would: its
 * media queries, `vw` and `dvh`, `position: fixed`, a popover in the top
 * layer and where CSS anchor positioning flips it, and `innerWidth`. The
 * page holds one per width it draws at; a width changed resizes its frame,
 * never loads it again.
 *
 * Its document holds the app's global styles and every module a story
 * imports; the canvas page's own code (the stage, the rig, the reads) runs
 * in the page and reaches into it: what it reads of a story's geometry it
 * reads in the page's viewport, through the overlay's mapping of each
 * frame's box (preview overlay frames.ts `rectOf`).
 */

import {
  EDITION_META,
  GENERATION_PARAM,
  LIVE_PARAM,
  RENDER_STATE_PARAM,
  WIDTH_DOCUMENT_PARAM,
} from "@cawco/core/stage";
import { keepShell } from "./layers";
import type { FrameEntry, WidthFrame } from "./page";

declare global {
  interface Window {
    /** A width's document's entry, once its adapter has loaded (host.ts `entryModule`). */
    __cawcoFrame?: Promise<FrameEntry>;
  }
}

/** The class every width's frame carries (page-style.ts). */
const WIDTH_FRAME = "cawco-width-frame";
/** On a frame opened behind the one it is to take the place of (page-style.ts): laid out at that one's size, unseen. */
const BEHIND = "data-behind";

/**
 * Where a width's document is served: the canvas page's own address with
 * `frame=1`, the rest of its address kept, so the stage hands it its
 * states files' graph in packs (link.ts), at the page's own module key,
 * which the page's meta carries. `live`: the stage's, on a page drawn from
 * a build, whose own is the build's. `files`: for these states files' graph
 * alone, in place of the page's.
 */
function frameAddress(live: boolean, files: string[] | undefined): string {
  const query = new URLSearchParams(location.search);
  if (files) {
    query.delete(RENDER_STATE_PARAM);
    query.delete("file");
    for (const file of files) {
      query.append("file", file);
    }
  }
  query.set(WIDTH_DOCUMENT_PARAM, "1");
  const generation = document
    .querySelector(`meta[name="${GENERATION_PARAM}"]`)
    ?.getAttribute("content");
  if (generation) {
    query.set(GENERATION_PARAM, generation);
  }
  if (live) {
    query.set(LIVE_PARAM, "1");
  }
  return `${location.pathname}?${query}`;
}

/** The edition the stage wrote into `doc` as it served it; null for a build's document. */
const editionOf = (doc: Document): number | null => {
  const said = doc
    .querySelector(`meta[name="${EDITION_META}"]`)
    ?.getAttribute("content");
  return said ? Number(said) : null;
};

/**
 * A width's document opened in `holder`, as its last child:
 * resolved once its entry has run, rejected and taken out where it never did
 * (the document's own error, Vite's answer for an entry it couldn't serve,
 * or a stage that went away between the two). It stays where it is opened:
 * an iframe moved in the page loads its document again. `behind`: the
 * frame it is to take the place of ({@link takePlace}), which stands seen
 * until then.
 */
export function openFrame(
  holder: Element,
  title: string,
  {
    behind,
    files,
    live = false,
  }: { behind?: HTMLIFrameElement; files?: string[]; live?: boolean } = {}
): Promise<WidthFrame> {
  const el = document.createElement("iframe");
  el.className = WIDTH_FRAME;
  el.title = title;
  el.src = frameAddress(live, files);
  if (behind) {
    el.toggleAttribute(BEHIND, true);
    el.style.cssText = behind.style.cssText;
  }
  holder.append(el);
  return new Promise((done, reject) => {
    const fail = (error: unknown) => {
      el.remove();
      reject(error);
    };
    el.addEventListener(
      "load",
      () => {
        // Null for the browser's own error page, which stands on another origin: asked of its window, it throws.
        const doc = el.contentDocument;
        const win = doc?.defaultView;
        const entry = win?.__cawcoFrame;
        if (!(win && entry && doc)) {
          fail(
            new Error(`[cawco] the width's document at ${el.src} ran no entry`)
          );
          return;
        }
        entry.then((ran) => {
          // The app's page it opened with is no layer any story opens.
          keepShell(doc);
          // Where its drawings stand, one under another from its top (page-style.ts FRAME_CSS); the app's own page left empty beside it.
          const into = doc.createElement("div");
          into.id = "cawco-frame";
          doc.body.prepend(into);
          done({
            el,
            win,
            doc,
            edition: editionOf(doc),
            entry: ran,
            holder: into,
          });
        }, fail);
      },
      { once: true }
    );
  });
}

/** `opened`, opened behind `was`, seen in its place; `was` out of sight, for its page to take out once nothing of it runs. */
export function takePlace(opened: WidthFrame, was: WidthFrame): void {
  was.el.toggleAttribute(BEHIND, true);
  opened.el.removeAttribute(BEHIND);
}
