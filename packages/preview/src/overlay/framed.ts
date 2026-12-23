/**
 * The script of a preview another page only shows: a design's story, a page,
 * a folder's or a dev server's preview in a Preview on a decision page, in a
 * reply's block or in a composer question (core `FRAMED_PATH`, which the
 * preview server puts in the overlay's place). Nobody comments, draws or
 * tunes in it, no host says it hello and its doc joins nothing, so it loads
 * none of what those take. It does what something reads:
 *
 * - what it meets as it draws goes to its artifact for the agent (faults.ts);
 * - the page holding it hears that it is there, arriving, drawn or broken,
 *   and how it is laid out (embedded.ts), and the person's hand on it
 *   (touch.ts);
 * - its own script finds `window.cawco`, and its fields show what its doc
 *   held as it was served (page-state.ts). Its options take no pick and show
 *   none: nothing here would keep it, and where a choice is asked the page
 *   holding this one asks it, on a card of its own;
 * - a comment made over it, or a pin standing in it, asks after its elements:
 *   what reads them loads then (framed-reader.ts), never before.
 *
 * It runs before every script of the page's, as the overlay does. A framed
 * preview is served no write key; one that came is let go.
 */

import { PAGE_TOUCHED_MESSAGE } from "@cawco/core/preview/routes";
import { EMBEDDED } from "@cawco/core/stage";
import { drawingAsked } from "@cawco/core/stage-build";
import { artifact } from "./artifact";
import { here, setMark, takeOwnAddress, watchMedia } from "./boot";
import { NO_ARTIFACT } from "./bridge";
import { greetEmbedder } from "./embedded";
import type { FrameThere } from "./embeds";
import { faultsGoTo, watchFaults } from "./faults";
import { watchFrames } from "./frames";
import { startPageState } from "./page-state";
import { hearTouches, tellTouched } from "./touch";
import { witness } from "./witness";

/** Where framed-reader.ts is served, at its key, put in by this script's build (preview proxy.ts `bundleScript`). */
declare const __CAWCO_FRAMED_READER__: string;

setMark();
here.tag = document.currentScript as HTMLScriptElement | null;
takeOwnAddress();
watchMedia();
witness.standDown();

const {
  artifact: id,
  build,
  maps,
  pageHash = "",
  revision,
} = here.tag?.dataset ?? {};
if (id && revision) {
  faultsGoTo(
    id,
    Number(revision),
    build
      ? {
          build,
          stories: [...(drawingAsked(location.search)?.stories ?? [])],
        }
      : undefined
  );
}
watchFaults();

if (id && maps) {
  artifact.show(id, maps);
}
const state = startPageState({
  // No host stands over it to ask or to tell.
  ask: () => new Promise(() => undefined),
  failed: () => undefined,
  interacting: () => false,
  near: () => undefined,
  onlyShown: true,
  pageHash: () => pageHash,
  resolved: () => undefined,
  send: () => Promise.reject(new Error(NO_ARTIFACT)),
});
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => state.fill(), {
    once: true,
  });
} else {
  state.fill();
}

/**
 * The frames of another origin in this page whose script said it is there
 * (`cawco:embedded`), each by its window: said once as each loads, before
 * framed-reader.ts is there to hear it. A hand on one is a hand on this page.
 */
const there: FrameThere = new Map();
addEventListener("message", ({ data, origin, source }) => {
  const type = (data as { type?: unknown } | null)?.type;
  if (source === null || source === window.parent) {
    return;
  }
  if (type === EMBEDDED) {
    there.set(source, origin);
  } else if (type === PAGE_TOUCHED_MESSAGE && there.get(source) === origin) {
    tellTouched();
  }
});
watchFrames(
  () => undefined,
  () => undefined,
  hearTouches
);

type Reader = typeof import("./framed-reader");
/** What answers after this page's elements, from the first ask on. */
let answering: Promise<ReturnType<Reader["answersOf"]>> | undefined;
const readerLoaded = async () => {
  const reader: Reader = await import(__CAWCO_FRAMED_READER__);
  return reader.answersOf({ pageHash, there });
};
const answers = () => {
  answering ??= readerLoaded();
  return answering;
};
greetEmbedder(
  // Nothing of the overlay's stands in this page: every node and every change is its own.
  { changes: () => true, own: () => false },
  (event) => {
    answers().then(
      (answer) => answer(event),
      (error: unknown) => {
        // The next ask loads it again. CawCo's own failure, never the page's: no fault of its artifact's.
        answering = undefined;
        console.error("[cawco] what reads this preview didn't load:", error);
      }
    );
  }
);
