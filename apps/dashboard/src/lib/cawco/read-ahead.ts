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
 * read yet; the rows stay in the page's memory as a tab's do. A row
 * scrolled to later is read as the finger lands on it.
 */

import { readAhead } from "./stores/transcript-reads.svelte";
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
 * the click makes only paints it. Answers what stops it.
 */
export function readAtLanding(doc: Document): () => void {
  let reached: { leafId: string; id: string } | null = null;
  const landed = ({ target }: PointerEvent) => {
    const id = sessionOf(target);
    if (!id) {
      return;
    }
    afterPaint(() => readAhead(id));
    const leaf = workspace.leafOf(id);
    if (leaf && leaf.active !== id) {
      reached = { leafId: leaf.id, id };
      warm.reach(leaf.id, id);
    }
  };
  const lifted = () => {
    if (reached) {
      warm.leave(reached.leafId, reached.id);
      reached = null;
    }
  };
  const heard = { capture: true, passive: true };
  doc.addEventListener("pointerdown", landed, heard);
  doc.addEventListener("pointerup", lifted, heard);
  doc.addEventListener("pointercancel", lifted, heard);
  return () => {
    doc.removeEventListener("pointerdown", landed, heard);
    doc.removeEventListener("pointerup", lifted, heard);
    doc.removeEventListener("pointercancel", lifted, heard);
  };
}

/**
 * The conversations whose links stand in view in `scroller` read ahead, one
 * after another in the list's order, each once the one before has landed,
 * so a press's own read shares the network with one at most. Found as the
 * list's layout first shows them (an observer, so nothing lays the page out
 * to find them). Answers what stops it: a read out goes on, no other starts.
 */
export function readInView(scroller: HTMLElement): () => void {
  let stopped = false;
  const observer = new IntersectionObserver(
    (entries) => {
      observer.disconnect();
      const ids = entries
        .filter((entry) => entry.isIntersecting)
        .map((entry) => sessionOf(entry.target))
        .filter((id): id is string => id !== null);
      const next = (): void => {
        const id = ids.shift();
        if (!stopped && id) {
          readAhead(id).then(next, next);
        }
      };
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
