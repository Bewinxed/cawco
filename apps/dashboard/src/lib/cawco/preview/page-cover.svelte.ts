/**
 * What the host's chrome covers of the page, and the room it takes at the page's foot and top, told to the page.
 */
import { untrack } from "svelte";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { softKeyboard } from "#lib/platform/keyboard.svelte.js";
import { hostOf } from "#lib/platform/lone-frame.svelte.js";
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
  /** The room a design graph's tools need under its drawing, px (DesignGraph `foot`): 0 where the drawing ends above them; null outside one. */
  readonly graphFoot: () => number | null;
  /** How much of the frame's top the head covers, px (PageHead `covers`). */
  readonly headCovers: () => number;
  readonly inset: () => boolean;
  readonly paneLayout: PaneLayout;
  readonly pinComposer: PinComposer;
  readonly pinThread: PinThread;
  readonly previewFrame: PreviewFrame;
  /** The split's handle is being dragged across the page's frame (Split `resizing`). */
  readonly resizing: () => boolean;
  /** A card of the page is being written on, in the composer over it (card-writing.svelte.ts). */
  readonly writing: () => boolean;
}
export class PageCover {
  readonly #deps: PageCoverDeps;

  /**
   * What the sheet covers told again as it comes to rest (ThreadSheet's and
   * PinFloat's `onmoved`): measured as it mounts it stood below the well, covering
   * nothing, so no pin was lifted clear of it.
   */
  sayCovered: (() => void) | null = null;
  /** How much of the page's foot the keyboard covers while a card of it is written on, px; 0 with none. */
  keys = $state(0);
  constructor(deps: PageCoverDeps) {
    this.#deps = deps;
    /**
     * The keyboard over the page while its card is written on: the composer
     * stands in the card, so what the keyboard covers is room at the page's
     * foot (below), and the page scrolls the card clear of it. Read again as
     * the panel's sheet, raised to its whole room for the keyboard, comes to
     * stand.
     */
    $effect(() => {
      const frame = this.#deps.previewFrame.iframe;
      track(softKeyboard.foot);
      if (!(frame && softKeyboard.up && this.#deps.writing())) {
        this.keys = 0;
        return;
      }
      const read = frameObserver(null, {
        inside: () => {
          const px = Math.round(
            frame.getBoundingClientRect().bottom - softKeyboard.foot
          );
          return () => {
            this.keys = Math.max(0, px);
          };
        },
      });
      read.observe(frame);
      if (!read.readInFrame()) {
        read.readNext();
      }
      const slid = () => read.readNext();
      document.addEventListener("transitionend", slid);
      document.addEventListener("animationend", slid);
      return () => {
        read.disconnect();
        document.removeEventListener("transitionend", slid);
        document.removeEventListener("animationend", slid);
      };
    });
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
        const head = this.#deps.headCovers();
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
      // The frame at rest again, moved beneath the head or back (PageHead).
      const host = hostOf(frame);
      host.addEventListener("transitionend", sized.request);
      return () => {
        this.sayCovered = null;
        host.removeEventListener("transitionend", sized.request);
        sized.disconnect();
      };
    });
    /**
     * Room under the page's foot while the pane's tools float over it, Changed
     * since you looked among them (`cawco:foot-room`, px): from their top to
     * the page's own foot bar, or the frame's foot, and a gap, so the page
     * scrolls that much further and its last line comes clear of them, as iOS
     * insets content under a floating bottom bar; none once they go. While a
     * card is written on, a keyboard's cover is that room (`keys`). An app
     * on a preview takes none of it (overlay `takesRoom`). Under a
     * design it is painted in the pane's own ground: past the design's foot
     * the panel begins.
     */
    $effect(() => {
      const graph = this.#deps.graphFoot();
      const over =
        Math.max(this.#deps.paneLayout.toolsFoot, this.keys) -
        (this.#deps.changeTour.pageFoot ?? 0);
      track(theme.resolved);
      if (!(
        this.#deps.previewFrame.iframe && this.#deps.previewFrame.connected
      )) {
        return;
      }
      const tools = over > 0 ? over + numberOf("--spacing-items") : 0;
      this.#deps.previewFrame.post({
        type: "cawco:foot-room",
        px: graph ?? tools,
        ground: graph ? groundIn(this.#deps.paneLayout.well) : "",
      });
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
     * How much of the frame's top the head covers now (`cawco:head-room`,
     * px), said again as the head changes size (a finger's taller controls)
     * and as the frame moves beneath it (PageHead): a page's content starts
     * clear of it (overlay `takeHeadRoom`).
     */
    $effect(() => {
      const px =
        this.#deps.paneLayout.headRoom === null
          ? null
          : this.#deps.headCovers();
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
