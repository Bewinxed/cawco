import type { Attachment } from "svelte/attachments";
import { frameObserver } from "#lib/platform/frame-observer.js";

/** The scroller the head reads (`scroll-timeline-transcript-head`), within the box naming its timeline in scope. */
const SCROLLER = ".scroll-timeline-transcript-head";
const SCOPE = ".timeline-scope-transcript-head";

/**
 * A head's layers coming in over the first `--head-fade-run` of its
 * scroller's scroll (HeadFade), written from where the scroller stands: each
 * layer's opacity rises with the scroll over that run, and it is hidden
 * (`visibility`) where nothing has scrolled under it. The scroller is the
 * one in the head's scope (`timeline-scope-transcript-head`) marked
 * `scroll-timeline-transcript-head`; a head with no scope, or a scope with
 * no scroller yet, stays clear until one scrolls.
 *
 * Run on the scroller's named scroll timeline instead, each layer was a
 * scroll-driven animation, and in WebKit one stood in every pane: a
 * scroll-driven animation, finished or not, kept the page re-resolving its
 * style, its container queries and three layouts with them every frame, at
 * rest too (the phone's session page: about 1ms of style and three layouts a
 * frame, about 40% of a core in the iOS 27.2 Simulator with nothing moving).
 */
export const headScrub: Attachment<HTMLElement> = (band) => {
  const scope = band.closest(SCOPE);
  if (!scope) {
    return;
  }
  /** The run the layers come in over, in px (`--head-fade-run`). */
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
      layer.style.visibility = share > 0 ? "visible" : "";
    }
  };
  /** Where the scroller stood, read in the delivery (no layout of its own). */
  let at = 0;
  const sizes = frameObserver(() => write(at), {
    read: () => {
      const [first] = layers();
      run = first
        ? Number.parseFloat(
            getComputedStyle(first).getPropertyValue("--head-fade-run")
          ) || 0
        : 0;
      at = scope.querySelector<HTMLElement>(SCROLLER)?.scrollTop ?? 0;
    },
  });
  sizes.observe(band);
  sizes.readNext();
  const onscroll = (event: Event) => {
    const { target } = event;
    if (target instanceof HTMLElement && target.matches(SCROLLER)) {
      at = target.scrollTop;
      write(at);
    }
  };
  scope.addEventListener("scroll", onscroll, { capture: true, passive: true });
  return () => {
    scope.removeEventListener("scroll", onscroll, { capture: true });
    sizes.disconnect();
  };
};
