/**
 * The overlay's entry, in every document the preview proxy serves but one
 * a page frames only to show it (framed.ts); core `injectOverlay` puts
 * it before every script of the page's. It
 * puts the page's frames and timers through the hold (hold.ts), applies the
 * proxy's address patches and sets this window's mark (boot.ts), then
 * decides whether the overlay runs here:
 *
 * Tune's probe properties are registered here too, before any element is
 * styled (tune-cascade-names.ts `registerProbes`).
 *
 * Its witness comes first of all (witness.ts): it takes the page's write key
 * off the tag before anything, and starts the doc's worker with it where
 * the overlay runs; a frame that stands down lets it go.
 *
 * - a same-origin parent carries the mark: the overlay above reaches this
 *   frame (frames.ts), so this one stands down, with no element, listener
 *   or socket of its own, and hands the overlay above the in-place
 *   navigations its history patch sees. The parent's overlay ran before any
 *   of its own scripts, so its mark stands before any frame of its exists;
 * - otherwise (the top document, a frame of another origin's page, the
 *   preview inside the dashboard's pane, or an artifact embedded in a page
 *   whose tag says so, `data-embed`: a decision page's Canvas, which joins
 *   its own doc): the overlay runs (page.ts), the page's faults heard from
 *   here on (faults.ts).
 *
 * page.ts is reached only through `import()`, which the IIFE bundle keeps
 * lazy, so a frame that stands down never evaluates it. Where it runs, it
 * starts in the microtask after this script, before the parser goes on.
 */
// First of all: the witness takes what it reads, and the page's write key, before any script of the page's runs.

import { keepObservers } from "@cawco/core/realm";
import {
  here,
  holdPlace,
  mark,
  parentMark,
  setMark,
  takeOwnAddress,
  watchHistory,
  watchMedia,
} from "./boot";
import { faultThrown, watchFaults } from "./faults";
import { hold, installHold } from "./hold";
import { watchLaidOut } from "./laid-out";
import { watchDebts } from "./listener-debts";
import { registerProbes } from "./tune-cascade-names";
import { witness } from "./witness";

// First, before any script of the page's can put a class of its own in their place: the window's own observer classes, which every observer of the overlay's is made from (core realm.ts `keepObservers`).
keepObservers(window);
setMark();
// Before any script of the page's adds a listener, and with the window's own frames, which the hold below would hold: in a framed WebKit document, which elements hold the listener-region debt Tune never pays (listener-debts.ts).
watchDebts(window);
// Then, before any script of the page's asks for a frame or a timer.
installHold();
// The overlay's frame-step reads heard before the page's own resize observers (laid-out.ts).
watchLaidOut();
// Tune's probe properties, in every document, frames included, before the page is first styled: a registration restyles the whole document in every engine, and here there is nothing to restyle yet (tune-cascade-names.ts).
registerProbes(window);
here.tag = document.currentScript as HTMLScriptElement | null;
// Before the history watch and any script of the page's: the page never reads them as its own.
takeOwnAddress();
watchHistory();
// After its own address is taken: from here on a decision page goes nowhere the person or CawCo doesn't take it.
holdPlace();
watchMedia();

const above = here.tag?.dataset.embed === undefined ? parentMark() : null;
if (above) {
  witness.standDown();
  // A frame loaded inside a held page is held with it.
  if (above.held()) {
    hold(true);
  }
  here.navigated = () => above.frameChanged();
  mark.frameChanged = () => above.frameChanged();
} else {
  // The doc's worker, holding the page's write key, before any script of the page's.
  witness.begin();
  // Before any script of the page's: what it meets as it draws is heard from its start.
  watchFaults();
  import("./page").catch(faultThrown);
}
