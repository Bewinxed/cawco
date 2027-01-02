/**
 * Conversations read before they are opened, so the pane a press opens
 * stands on rows this page already holds (transcript-reads `readAhead`)
 * instead of asking the hub once it is built: a round trip and the page's
 * bytes after the pane's build, a phone's slowest second.
 *
 * Two moments come ahead of a press. A finger or a pointer landing on a
 * link to a conversation (`readAtLanding`), a tap's length before its click.
 * And the phone's sidebar standing open (`readInView`): the conversations
 * whose rows stand in view are read one after another, top first, each once
 * a page's life (not under the finger pulling it out, whose drag the
 * answers' work would hold still). That is a screen of rows, about a
 * dozen newest pages of up to ~130 KB each as sent, so 1-2 MB on the
 * sheet's first opening in a page's life, and afterwards only a row not
 * read yet, one scrolled to included; the rows stay in the page's memory as
 * a tab's do.
 */

import { pressTiming } from "#lib/platform/press-timing.js";
import { readAhead } from "./stores/transcript-reads.svelte";
import { layoutPolicy } from "./workspace/layout-policy.svelte";
import { isSessionTab, tabOfPath } from "./workspace/tabs";
import { afterPaint, warm } from "./workspace/warm.svelte";
import { workspace } from "./workspace/workspace.svelte";

/** The conversation a link on this page opens, if it opens one. */
function sessionOf(target: EventTarget | null): string | null {
  const link =
    target instanceof Element
      ? target.closest<HTMLAnchorElement>("a[href]")
      : null;
  if (!link || link.origin !== location.origin) {
    return null;
  }
  const tab = tabOfPath(link.pathname);
  return tab && isSessionTab(tab) ? tab : null;
}

/**
 * How long a finger stays put on a link before its press is taken for a tap
 * and the conversation's pane is built ahead, ms. Our call: a finger setting
 * out to scroll has moved past the browser's slop by then, its press called
 * off (`pointercancel`), and a tap's finger is still down for 40-110ms more.
 */
const STILL_MS = 40;

/**
 * Each landing on a link to a conversation in `doc` reads it ahead, once
 * the frame the landing drew (its press tint) has painted. One whose tab is
 * open behind another is reached for as its tab's own press reaches for it
 * (warm.svelte.ts): its pane, built, is laid out in the tap, so the switch
 * the click makes only paints it. On a deck, one no group holds a tab of has
 * its pane built ahead (`warm.ahead`) once the finger has stayed put
 * `STILL_MS`, or lifts sooner, so the click that opens it docks a built pane
 * and its frame draws the messages. A deck's group in front fills the
 * surface, as the pen a pane is built in does (PaneHost), so the pane docks
 * at the size it was laid out at. A grid's group is some part of it: a pane
 * built there was laid out again as it docked, and the click it held back
 * drew it no sooner (1440 at 4x CPU, a first press: 1.3s against 1s). A finger that sets out to scroll instead is called
 * off before then and builds nothing; the sidebar's list scrolls by the
 * browser's own hand, so a build already under way holds no scroll still.
 * Answers what stops it.
 */
export function readAtLanding(doc: Document): () => void {
  let reached: { leafId: string; id: string } | null = null;
  let still: { id: string; timer: ReturnType<typeof setTimeout> } | null = null;
  /** The conversation whose press is timed (press-timing.ts), until the finger lifts or scrolls. */
  let timed: string | null = null;
  const landed = (event: PointerEvent) => {
    const id = sessionOf(event.target);
    if (!id) {
      return;
    }
    afterPaint(() => readAhead(id));
    const leaf = workspace.leafOf(id);
    if (layoutPolicy.deck) {
      timed = id;
      pressTiming.conversation(event, id, leaf !== null);
    }
    if (leaf && leaf.active !== id) {
      reached = { leafId: leaf.id, id };
      warm.reach(leaf.id, id);
    } else if (!leaf && layoutPolicy.deck) {
      still = { id, timer: setTimeout(() => warm.ahead(id), STILL_MS) };
    }
  };
  const ended = (tapped: boolean) => {
    if (reached) {
      warm.leave(reached.leafId, reached.id);
      reached = null;
    }
    if (timed !== null && !tapped) {
      pressTiming.cancelled(timed);
    }
    timed = null;
    if (still) {
      clearTimeout(still.timer);
      if (tapped) {
        warm.ahead(still.id);
      }
      still = null;
      warm.ahead(null);
    }
  };
  const lifted = () => ended(true);
  const cancelled = () => ended(false);
  const heard = { capture: true, passive: true };
  doc.addEventListener("pointerdown", landed, heard);
  doc.addEventListener("pointerup", lifted, heard);
  doc.addEventListener("pointercancel", cancelled, heard);
  return () => {
    doc.removeEventListener("pointerdown", landed, heard);
    doc.removeEventListener("pointerup", lifted, heard);
    doc.removeEventListener("pointercancel", cancelled, heard);
  };
}

/**
 * The conversations whose links stand in view in `scroller` read ahead, one
 * after another, top first as it opens and then as each is scrolled to, each
 * once the one before has landed, so a press's own read shares the network
 * with one at most. One scrolled past before its turn is not read. Found as
 * the list's layout shows them (an observer, so nothing lays the page out to
 * find them). Answers what stops it: a read out goes on, no other starts.
 */
export function readInView(scroller: HTMLElement): () => void {
  let stopped = false;
  let reading = false;
  /** In view and not read yet, in the order they came. */
  const waiting = new Set<string>();
  const next = (): void => {
    const [id] = waiting;
    if (stopped || reading || id === undefined) {
      return;
    }
    waiting.delete(id);
    reading = true;
    const ended = () => {
      reading = false;
      next();
    };
    readAhead(id).then(ended, ended);
  };
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        const id = sessionOf(target);
        if (id && isIntersecting) {
          waiting.add(id);
        } else if (id) {
          waiting.delete(id);
        }
      }
      next();
    },
    { root: scroller }
  );
  for (const link of scroller.querySelectorAll("a[href]")) {
    if (sessionOf(link)) {
      observer.observe(link);
    }
  }
  return () => {
    stopped = true;
    observer.disconnect();
  };
}
