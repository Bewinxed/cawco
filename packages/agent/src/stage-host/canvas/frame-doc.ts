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
 * Its document may load itself anew all the same: Vite reloads one for an
 * edit no module takes and as its server comes back, and a story may ask it.
 * Whatever made it, the document that stood is gone with all that ran in it,
 * and the page is handed the one that comes ({@link WidthFrame.next}).
 *
 * Its document holds the app's global styles and every module a story
 * imports; the canvas page's own code (the stage, the rig, the reads) runs
 * in the page and reaches into it: what it reads of a story's geometry it
 * reads in the page's viewport, through the overlay's mapping of each
 * frame's box (preview overlay frames.ts `rectOf`).
 */

import { whenGone } from "@cawco/core/realm";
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

/** What a wait on a width's document ends with once that document went: none of its code runs any more, so nothing it was asked ever answers. */
export class DocumentWent extends Error {
  constructor() {
    super("[cawco] the width's document went: its frame loads another");
  }
}

/** `address` of a width's document with no generation named: a document loaded again reads the files as they stand then, never as they stood when its page was served. */
const ungenerated = (address: string): string => {
  const at = new URL(address);
  at.searchParams.delete(GENERATION_PARAM);
  return at.href;
};

/**
 * What a width's iframe is asked by its page: `next`, the document of its
 * next load; `went`, which hears one go.
 */
interface FrameLoads {
  again: () => Promise<WidthFrame>;
  next: Promise<WidthFrame>;
  went: (was: WidthFrame) => void;
}

/**
 * The document that stands in `el` now, once its entry has run; rejected
 * where it never did (the document's own error, Vite's answer for an entry
 * it couldn't serve, or a stage that went away between the two), and with
 * {@link DocumentWent} where it went first.
 */
async function standingIn(
  el: HTMLIFrameElement,
  { again, next, went }: FrameLoads
): Promise<WidthFrame> {
  // Null for the browser's own error page, which stands on another origin: asked of its window, it throws.
  const doc = el.contentDocument;
  const win = doc?.defaultView;
  const entry = win?.__cawcoFrame;
  if (!(win && entry && doc)) {
    throw new Error(`[cawco] the width's document at ${el.src} ran no entry`);
  }
  let asked = false;
  win.addEventListener("cawco:reloading", () => {
    asked = true;
  });
  for (const hand of ["pointerdown", "keydown"] as const) {
    win.addEventListener(
      hand,
      ({ isTrusted }) => {
        asked ||= isTrusted;
      },
      { capture: true, passive: true }
    );
  }
  let gone = false;
  const waits = new Set<(why: DocumentWent) => void>();
  const during = <T>(work: Promise<T>) =>
    new Promise<T>((done, reject) => {
      if (gone) {
        reject(new DocumentWent());
        return;
      }
      waits.add(reject);
      work.then(done, reject).finally(() => waits.delete(reject));
    });
  let opened: WidthFrame | undefined;
  whenGone(win, () => {
    gone = true;
    // Its page first: what a wait on it goes on to is the page as it is without it.
    if (opened) {
      went(opened);
    }
    // Nothing a window that went still names leads on to the documents after it.
    opened = undefined;
    for (const end of waits) {
      end(new DocumentWent());
    }
    waits.clear();
  });
  const ran = await during(entry);
  win.history.replaceState(
    win.history.state,
    "",
    ungenerated(win.location.href)
  );
  // The app's page it opened with is no layer any story opens.
  keepShell(doc);
  // Where its drawings stand, one under another from its top (page-style.ts FRAME_CSS); the app's own page left empty beside it.
  const holder = doc.createElement("div");
  holder.id = "cawco-frame";
  doc.body.prepend(holder);
  opened = {
    again,
    get asked() {
      return asked;
    },
    doc,
    during,
    edition: editionOf(doc),
    el,
    entry: ran,
    get gone() {
      return gone;
    },
    holder,
    next,
    win,
  };
  return opened;
}

/**
 * A width's document opened in `holder`, as its last child: resolved once
 * its entry has run, rejected and taken out where it never did
 * ({@link standingIn}). It stays where it is opened: an iframe moved in the
 * page loads its document again. `behind`: the frame it is to take the place
 * of ({@link takePlace}), which stands seen until then. `went` hears each
 * document of the iframe go, as it goes.
 */
export async function openFrame(
  holder: Element,
  title: string,
  {
    behind,
    files,
    live = false,
    went,
  }: {
    behind?: HTMLIFrameElement;
    files?: string[];
    live?: boolean;
    went: (was: WidthFrame) => void;
  }
): Promise<WidthFrame> {
  const el = document.createElement("iframe");
  el.className = WIDTH_FRAME;
  el.title = title;
  el.src = frameAddress(live, files);
  if (behind) {
    el.toggleAttribute(BEHIND, true);
    el.style.cssText = behind.style.cssText;
  }
  /** The document of the iframe's next load. */
  let coming = Promise.withResolvers<WidthFrame>();
  const again = () => {
    const { promise } = coming;
    el.src = ungenerated(el.src);
    return promise;
  };
  el.addEventListener("load", async () => {
    const here = coming;
    coming = Promise.withResolvers();
    const { promise: next } = coming;
    // Said by whoever waits on it.
    next.catch(() => undefined);
    try {
      here.resolve(await standingIn(el, { again, next, went }));
    } catch (error) {
      if (error instanceof DocumentWent) {
        // Gone before it ever stood: what was waited on is the one after it.
        here.resolve(next);
      } else {
        here.reject(error);
      }
    }
  });
  const { promise: first } = coming;
  holder.append(el);
  try {
    return await first;
  } catch (error) {
    el.remove();
    throw error;
  }
}

/** `opened`, opened behind `was`, seen in its place; `was` out of sight, for its page to take out once nothing of it runs. */
export function takePlace(opened: WidthFrame, was: WidthFrame): void {
  was.el.toggleAttribute(BEHIND, true);
  opened.el.removeAttribute(BEHIND);
}
