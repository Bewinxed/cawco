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

import { GENERATION_PARAM, WIDTH_DOCUMENT_PARAM } from "@cawco/core/stage";
import { keepShell } from "./layers";
import { readPacked } from "./measure";
import type { FrameEntry, WidthFrame } from "./page";

declare global {
  interface Window {
    /** A width's document's entry, once its adapter has loaded: on the live stage the promise stands from the document's head (packs.ts) and the entry module settles it (host.ts `entryModule`); a build's entry sets it. */
    __cawcoFrame?: Promise<FrameEntry>;
  }
}

/** The class every width's frame carries (page-style.ts). */
const WIDTH_FRAME = "cawco-width-frame";

/**
 * Where a width's document is served: the canvas page's own address with
 * `frame=1`, the rest of its address kept, so the stage hands it its
 * states files' graph in packs (host.ts `packedPage`) and a build's loads
 * the stories the page names (host.ts `builtEntry`); on the live stage, at
 * the page's own module key, which the page's meta carries.
 */
function frameAddress(): string {
  const query = new URLSearchParams(location.search);
  query.set(WIDTH_DOCUMENT_PARAM, "1");
  const generation = document
    .querySelector(`meta[name="${GENERATION_PARAM}"]`)
    ?.getAttribute("content");
  if (generation) {
    query.set(GENERATION_PARAM, generation);
  }
  return `${location.pathname}?${query}`;
}

/**
 * A width's document opened in `holder`, as its last child:
 * resolved once its entry has run, rejected where it never did (the
 * document's own error, or Vite's answer for an entry it couldn't serve).
 * It stays where it is opened: an iframe moved in the page loads its
 * document again.
 */
export function openFrame(holder: Element, title: string): Promise<WidthFrame> {
  const el = document.createElement("iframe");
  el.className = WIDTH_FRAME;
  el.title = title;
  el.src = frameAddress();
  holder.append(el);
  return new Promise((done, fail) => {
    el.addEventListener(
      "load",
      () => {
        const win = el.contentWindow as (Window & typeof globalThis) | null;
        const entry = win?.__cawcoFrame;
        const doc = win?.document;
        if (!(win && entry && doc)) {
          fail(
            new Error(`[cawco] the width's document at ${el.src} ran no entry`)
          );
          return;
        }
        entry.then(
          (ran) => {
            // What it throws names its packed modules by their own addresses: its import map stands once its entry has run.
            if (win.__cawcoPacked) {
              readPacked(win.__cawcoPacked);
            }
            // The app's page it opened with is no layer any story opens.
            keepShell(doc);
            // Where its drawings stand, one under another from its top (page-style.ts FRAME_CSS); the app's own page left empty beside it.
            const into = doc.createElement("div");
            into.id = "cawco-frame";
            doc.body.prepend(into);
            done({ el, win, doc, entry: ran, holder: into });
          },
          (error: unknown) => fail(error)
        );
      },
      { once: true }
    );
  });
}
