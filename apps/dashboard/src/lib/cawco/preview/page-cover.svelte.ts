/**
 * What the host's chrome covers of the page, and the room it takes at the page's foot and top, told to the page.
 */
import { untrack } from "svelte";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { numberOf } from "#lib/platform/motion/curves.svelte.js";
import { track } from "#lib/platform/track.js";
import { theme } from "#lib/theme.svelte.js";
import type { ChangeTour } from "./change-tour.svelte";
import type { PaneLayout } from "./pane-layout.svelte";
import type { PinComposer } from "./pin-composer.svelte";
import type { PinThread } from "./pin-thread.svelte";
import type { PreviewFrame } from "./preview-frame.svelte";

/** The ground drawn in `el`: its own, else the first painted box's round it. */
function groundIn(el: Element | undefined): string {
  for (let at: Element | null = el ?? null; at; at = at.parentElement) {
    const { backgroundColor } = getComputedStyle(at);
    if (!CLEAR.test(backgroundColor)) {
      return backgroundColor;
    }
  }
  return "";
}
/** A computed colour that paints nothing. */
const CLEAR = /^transparent$|^rgba\(.*,\s*0\)$|\/\s*0\)$/u;

export interface PageCoverDeps {
  readonly changeTour: ChangeTour;
  /** The room a design graph's tools need under its drawing, px (DesignGraph `foot`); 0 outside one, and where the drawing ends above them. */
  readonly graphFoot: () => number;
  readonly inset: () => boolean;
  readonly paneLayout: PaneLayout;
  readonly pinComposer: PinComposer;
  readonly pinThread: PinThread;
  readonly previewFrame: PreviewFrame;
  /** The split's handle is being dragged across the page's frame (Split `resizing`). */
  readonly resizing: () => boolean;
}
export class PageCover {
  readonly #deps: PageCoverDeps;

  /**
   * What the sheet covers told again as it comes to rest (ThreadSheet's and
   * PinFloat's `onmoved`): measured as it mounts it stood below the well, covering
   * nothing, so no pin was lifted clear of it.
   */
  sayCovered: (() => void) | null = null;
  constructor(deps: PageCoverDeps) {
    this.#deps = deps;
    /**
     * What the host's chrome covers of the page, told to its overlay
     * (`cawco:covered`, the page's viewport px): on a phone, the thread or the
     * composer standing at the well's foot; at every width, Changed since you
     * looked floating at the foot. A pin the pane opens is brought out from
     * under them (pins.ts `reveal`). Told again as any resizes or the page's
     * frame does, as one moved by a transform says it stands (`sayCovered`),
     * and as nothing once none stands. A sheet
     * covers all the page under its top: raised on a keyboard, the keyboard
     * stands under it. The rail's foot sheet holding its list is a
     * layer over the page that never moves it, so no pin is brought out from
     * under it; holding a thread (`threadPushed`), it is told, so that
     * thread's pin is.
     */
    $effect(() => {
      const frame = this.#deps.previewFrame.iframe;
      const floating = this.#deps.paneLayout.floatSheet
        ? (this.#deps.pinThread.cardFloat ??
          this.#deps.pinComposer.composerFloat ??
          null)
        : null;
      const sheetCard = this.#deps.pinThread.threadPushed
        ? (this.#deps.pinThread.railSurface ?? null)
        : floating;
      if (!(frame && this.#deps.previewFrame.connected)) {
        return;
      }
      const covering = [sheetCard, this.#deps.changeTour.changesTag].filter(
        (el): el is HTMLElement => !!el
      );
      if (covering.length === 0) {
        this.#deps.previewFrame.post({ type: "cawco:covered", boxes: [] });
        return;
      }
      // Said in the next frame (frameObserver), whatever moved it, and only
      // when the boxes differ from the last ones said to this frame: a
      // split's drag resizes the frame on every frame and moves none of them.
      let told = "";
      const sayNow = () => {
        // On its way between two stops it covers what it will not at rest:
        // said then, a pin was carried off the page's top.
        const slides = sheetCard?.closest('[data-slot="drawer-content"]');
        if (slides && slides.getAnimations().length > 0) {
          sized.request();
          return;
        }
        const framed = frame.getBoundingClientRect();
        const left = framed.left + frame.clientLeft;
        const top = framed.top + frame.clientTop;
        // A thread's sheet at its whole room leaves none of the page to bring
        // a pin to: the page stays as it stood, and is there as the sheet
        // goes back down.
        const head = this.#deps.paneLayout.headRoom ?? 0;
        if (sheetCard && sheetCard.getBoundingClientRect().top - top <= head) {
          return;
        }
        const boxes = covering.map((el) => {
          const r = el.getBoundingClientRect();
          const foot =
            el === sheetCard ? Math.max(r.bottom, framed.bottom) : r.bottom;
          return {
            x: r.left - left,
            y: r.top - top,
            w: r.width,
            h: foot - r.top,
          };
        });
        const said = JSON.stringify(boxes);
        if (said === told) {
          return;
        }
        told = said;
        this.#deps.previewFrame.post({ type: "cawco:covered", boxes });
      };
      const sized = frameObserver(sayNow);
      for (const el of covering) {
        sized.observe(el);
      }
      sized.observe(frame);
      sized.request();
      this.sayCovered = sayNow;
      return () => {
        this.sayCovered = null;
        sized.disconnect();
      };
    });
    /**
     * Room under the page's foot while Changed since you looked, or a design
     * graph's tools, float over it (`cawco:foot-room`, px): from their top to
     * the frame's foot and a gap, so the page scrolls that much further and
     * its last line comes clear of them, as iOS insets content under a
     * floating bottom bar; none once they go. Under a design it is painted in
     * the pane's own ground: past the design's foot the panel begins.
     */
    $effect(() => {
      const frame = this.#deps.previewFrame.iframe;
      const tag = this.#deps.changeTour.changesTag;
      const under = this.#deps.graphFoot();
      track(theme.resolved);
      if (!(frame && this.#deps.previewFrame.connected)) {
        return;
      }
      const ground = under > 0 ? groundIn(this.#deps.paneLayout.well) : "";
      if (!tag) {
        this.#deps.previewFrame.post({
          type: "cawco:foot-room",
          px: under,
          ground,
        });
        return;
      }
      const gap = numberOf("--spacing-items");
      // Said only when the room differs from the last said to this frame: a
      // split's drag resizes the frame across, which leaves the room as it was.
      let told = -1;
      const sayNow = () => {
        const foot = frame.getBoundingClientRect().bottom - frame.clientTop;
        const px = Math.max(
          under,
          Math.ceil(foot - tag.getBoundingClientRect().top + gap)
        );
        if (px === told) {
          return;
        }
        told = px;
        this.#deps.previewFrame.post({ type: "cawco:foot-room", px, ground });
      };
      const sized = frameObserver(sayNow);
      sized.observe(tag);
      sized.observe(frame);
      sized.request();
      return () => sized.disconnect();
    });
    /**
     * The split's handle dragged across the page's frame, told to its
     * overlay (`cawco:resizing`) as it begins and as it is let go: the
     * overlay reads the page after a resize once the drag ends
     * (steady-frame.ts). The steps of a drag come 40 to 240 ms apart, so
     * the overlay could not tell a step's pause from the drag's end. A page
     * that loads mid-drag is told it as it connects.
     */
    $effect(() => {
      if (!(
        this.#deps.previewFrame.iframe &&
        this.#deps.previewFrame.connected &&
        this.#deps.resizing()
      )) {
        return;
      }
      this.#deps.previewFrame.post({ type: "cawco:resizing", resizing: true });
      return () =>
        this.#deps.previewFrame.post({
          type: "cawco:resizing",
          resizing: false,
        });
    });
    /**
     * The head's room over the page's top as the head is laid out now
     * (`cawco:head-room`, px, the pane layout's `headRoom`), said again as it
     * changes size (a finger's taller controls): a page's content starts
     * clear of it (overlay `takeHeadRoom`).
     */
    $effect(() => {
      const px = this.#deps.paneLayout.headRoom;
      if (
        this.#deps.previewFrame.iframe &&
        this.#deps.previewFrame.connected &&
        px !== null &&
        !this.#deps.inset()
      ) {
        untrack(() =>
          this.#deps.previewFrame.post({ type: "cawco:head-room", px })
        );
      }
    });
  }
}
