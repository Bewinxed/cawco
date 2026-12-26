import type { Attachment } from "svelte/attachments";
import { frameObserver } from "#lib/platform/frame-observer.js";

/** The scrollers a head may follow: those marked `head-fade-scroller`, a variant's too. */
export const SCROLLERS = '[class*="head-fade-scroller"]';

/** A length a custom property gives, in px: 0 where it says none. */
const lengthOf = (node: Element, name: string): number =>
  Number.parseFloat(getComputedStyle(node).getPropertyValue(name)) || 0;

/**
 * A head's layers coming in over the first `--head-fade-run` of its
 * scroller's scroll (HeadFade), written from where the scroller stands:
 * each layer's opacity rises with the scroll over that run, and it is
 * hidden (`visibility`) where nothing has scrolled under it. Shown, it takes
 * its pane's visibility (`inherit`), never `visible`: a pane laid out behind
 * the one in front is hidden by `visibility` alone (PaneLeaf
 * `data-pane-settling`), which a descendant's own `visible` undoes, and its
 * fade was drawn over the front pane's glass.
 *
 * The scroller is found as a scroll timeline in scope once was: the nearest
 * box round the head that says `--head-fade-scope` (`head-fade-scope`), and
 * the scroller inside it that says `--head-fade-run`
 * (`head-fade-scroller`). Each is read off its computed style, so a variant
 * (Shell's `under:`) says it only where it holds. Both are found inside the
 * size observer's delivery (no style or layout of their own), again as the
 * head resizes, as a scroller put in the scope since is first scrolled (a
 * file's comes with its bytes, after its head), and as the one it follows
 * leaves the page (the file read again). The one it follows is read again as
 * it changes size and as its marks do: put away for another part of its
 * surface it has no size, or is no longer marked (a sheet's step stands over
 * its form), and nothing is under the head. A head with no scope, or a scope
 * with no scroller yet, stays clear until one scrolls under it.
 *
 * Run on the scroller's named scroll timeline instead, each layer was a
 * scroll-driven animation, and in WebKit one in a page with container
 * queries, finished or not, kept the page re-resolving its style, its
 * container queries and three layouts with them every frame, at rest too
 * (the phone's session page: about 1ms of style and three layouts a frame,
 * about 40% of a core in the iOS 27.2 Simulator with nothing moving).
 */
export const headScrub: Attachment<HTMLElement> = (band) => {
  /** The scroller followed, and the run its head comes in over, in px. */
  let scroller: Element | null = null;
  let run = 0;
  /** What was last written: the layers' share of the run. */
  let shown = -1;
  const layers = () =>
    band.querySelectorAll<HTMLElement>(':scope > [data-slot="layer"]');
  const write = (top: number) => {
    const share = run > 0 ? Math.min(1, Math.max(0, top / run)) : 0;
    if (share === shown) {
      return;
    }
    shown = share;
    for (const layer of layers()) {
      layer.style.opacity = share > 0 ? String(share) : "";
      layer.style.visibility = share > 0 ? "inherit" : "";
    }
  };
  /** Where the scroller stood, read in the delivery. */
  let at = 0;
  /** How far the scroller followed stands scrolled under the head: 0 while it is put away (it has no box) or not marked. */
  const under = () => (scroller?.matches(SCROLLERS) ? scroller.scrollTop : 0);
  /** The scrollers the last look passed over, and any met scrolling since: none is a reason to look again. */
  let met = new WeakSet<Element>();
  const sizes = frameObserver(() => write(at), {
    read: () => {
      let scope: Element | null = band.parentElement;
      while (
        scope &&
        getComputedStyle(scope).getPropertyValue("--head-fade-scope") === ""
      ) {
        scope = scope.parentElement;
      }
      const before = scroller;
      scroller = null;
      run = 0;
      const candidates = scope?.querySelectorAll(SCROLLERS) ?? [];
      met = new WeakSet(candidates);
      for (const candidate of candidates) {
        const length = lengthOf(candidate, "--head-fade-run");
        if (length > 0) {
          scroller = candidate;
          run = length;
          break;
        }
      }
      at = under();
      if (scroller !== before) {
        leaving.disconnect();
        own.disconnect();
        marks.disconnect();
        if (scroller) {
          leaving.observe(scroller);
          own.observe(scroller);
          marks.observe(scroller, { attributeFilter: ["class"] });
        }
      }
    },
  });
  /** The scroller followed, put away or brought back. */
  const own = frameObserver(() => write(at), {
    read: () => {
      at = under();
    },
  });
  /** The scroller followed, marked or not since. */
  const marks = new MutationObserver(() => own.readNext());
  /** The scroller followed is gone: the head looks for the one in its place. */
  const leaving = new IntersectionObserver(() => {
    if (!scroller?.isConnected) {
      sizes.readNext();
    }
  });
  sizes.observe(band);
  sizes.readNext();
  // Scroll events do not bubble: heard from above, in their capture. Where
  // the scroller stands is read in the event and the layers written in the
  // frame's callbacks, after every scroll listener, so none of them reads
  // the page under the layers' new style.
  let drawing = 0;
  const onscroll = (event: Event) => {
    if (scroller && event.target === scroller) {
      at = under();
      drawing ||= requestAnimationFrame(() => {
        drawing = 0;
        write(at);
      });
    } else if (
      event.target instanceof Element &&
      !met.has(event.target) &&
      event.target.matches(SCROLLERS)
    ) {
      met.add(event.target);
      sizes.readNext();
    }
  };
  document.addEventListener("scroll", onscroll, {
    capture: true,
    passive: true,
  });
  return () => {
    document.removeEventListener("scroll", onscroll, { capture: true });
    cancelAnimationFrame(drawing);
    leaving.disconnect();
    own.disconnect();
    marks.disconnect();
    sizes.disconnect();
  };
};
