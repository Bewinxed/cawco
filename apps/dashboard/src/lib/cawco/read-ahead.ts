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
 * Each landing on a link to a conversation in `doc` reads it ahead, once
 * the frame the landing drew (its press tint) has painted. One whose tab is
 * open behind another is reached for as its tab's own press reaches for it
 * (warm.svelte.ts): its pane, built, is laid out in the tap, so the switch
 * the click makes only paints it. One no group holds a tab of is built once
 * its click has opened its tab, and, pressed in the phone's sidebar, once
 * the sheet's slide is the compositor's (PaneHost, drag `surfaceLeaving`):
 * built under the finger, its build held the lift, and the click and the
 * sheet's slide with it, 150-500ms on a phone, for messages drawn no sooner
 * (Chromium at 4x CPU: the sheet set out 1.0-1.1s after the finger landed,
 * and now 0.2s, the messages on screen at 0.76-0.85s, now 0.88-0.96s;
 * Linux WebKit: 0.44-0.48s, now 0.08-0.10s, the messages at 0.68-0.95s,
 * now 0.80-0.84s). Answers what stops it.
 */
export function readAtLanding(doc: Document): () => void {
  let reached: { leafId: string; id: string } | null = null;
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
