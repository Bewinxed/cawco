/**
 * The part of the screen the reader can see, read from the visual viewport
 * alone, and the field they type in kept inside it.
 *
 * A software keyboard on iOS leaves the layout viewport whole and shrinks
 * the visual viewport. Measured in iOS 27.2's Simulator, standalone
 * (2026-12-04): the keyboard's coming and its going each send one `resize`
 * with the final height (the going about 80ms after the field lets go, a
 * field in a page's frame included), and a field the keyboard would cover
 * is revealed by a pan that scrolls the window and the visual viewport
 * together (`scrollY` and `offsetTop` both 396). So the app's shell is a
 * fixed box as tall as the visible area, standing at its `top` (the visual
 * viewport's offset from the box fixed elements stand in), measured in the
 * frame after any of those events, and the window's own scroll is never
 * read: added to `offsetTop`, it counted that pan twice, and an in-flow
 * shell moved down by it made the page tall enough for WebKit to keep the
 * pan after the keyboard had gone, the whole app standing 300px down the
 * screen.
 *
 * A pan is WebKit's, and the shell follows it. A contenteditable (the
 * composer, New Session's prompt) is always panned to: WebKit centres a
 * focused element whenever it shows its form accessory bar (on a phone,
 * for a textarea and a contenteditable alike: WKContentViewInteraction
 * `requiresAccessoryView`, passed to WKWebView `_zoomToFocusRect` as
 * `forceScroll`), and only a textarea already in view was left where it
 * stood. Raising the composer to where the keyboard would leave it before
 * the focus still drew a 156px pan in every tap, the composer jumping up at
 * the tap and the app again with the keyboard; left where it stands, the
 * composer rides up on the keyboard and the shell takes the area as it
 * lands.
 */
import { flushSync } from "svelte";
import { frameObserver } from "./frame-observer";

/**
 * The visible area: `top`, from the top of the box fixed elements stand in
 * (the layout viewport), and `height`, 0 until it is measured; `covered`,
 * how much of that box's foot a keyboard covers, which is 0 once a pan has
 * brought its foot into view. Under a pinch zoom it is the whole box.
 */
export const visible = $state({ top: 0, height: 0, covered: 0 });

/** Room kept between a revealed field and the visible area's edges. */
const MARGIN = 12;
/** The least of the screen a keyboard covers; less is a toolbar. */
const COVERS = 100;
/** Inputs that raise no keyboard. */
const KEYLESS =
  /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/u;
const SCROLLS = /(auto|scroll)/u;
/** How far a finger moves before its drag's axis is read, in CSS pixels. */
const AXIS_SLOP = 2;

const isField = (node: Element | null): node is HTMLElement =>
  node instanceof HTMLElement &&
  (node.isContentEditable ||
    node instanceof HTMLTextAreaElement ||
    (node instanceof HTMLInputElement && !KEYLESS.test(node.type)));

/** A field a tap brings the software keyboard up for. */
export const raisesKeyboard = (node: Element | null): boolean =>
  isField(node) &&
  node.inputMode !== "none" &&
  !(
    (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) &&
    (node.readOnly || node.disabled)
  );

const orientation = (): string =>
  screen.orientation.type.startsWith("landscape") ? "landscape" : "portrait";

/**
 * Where the visible area starts in the page's own coordinates, those of
 * `getBoundingClientRect`: WebKit measures a box from where the window has
 * scrolled to and counts its pan to a field as that scroll, Chromium from
 * the layout viewport, and the visual viewport's page offset less the
 * window's is the area's top in both.
 */
const clientTop = (viewport: VisualViewport): number =>
  Math.max(viewport.pageTop - window.scrollY, 0);

/** The visible area's foot in the page's own coordinates (`clientTop`). */
export function visibleFoot(): number {
  const viewport = window.visualViewport;
  return viewport && visible.height > 0
    ? clientTop(viewport) + visible.height
    : innerHeight;
}

/** The boxes that scroll `node`, innermost first, the document's own left out. */
function scrollers(node: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (
    let parent = node.parentElement;
    parent && parent !== document.body && parent !== document.documentElement;
    parent = parent.parentElement
  ) {
    if (SCROLLS.test(getComputedStyle(parent).overflowY)) {
      found.push(parent);
    }
  }
  return found;
}

/**
 * Whether a box from `node` up to the document's body scrolls along `axis`:
 * one that may scroll that way and has more to show that way.
 */
function scrollsAlong(node: Element | null, axis: "x" | "y"): boolean {
  for (
    let box = node;
    box && box !== document.body && box !== document.documentElement;
    box = box.parentElement
  ) {
    const style = getComputedStyle(box);
    const more =
      axis === "y"
        ? box.scrollHeight > box.clientHeight
        : box.scrollWidth > box.clientWidth;
    if (
      more &&
      SCROLLS.test(axis === "y" ? style.overflowY : style.overflowX)
    ) {
      return true;
    }
  }
  return false;
}

/** Whether `node` stands in a selection the finger may be dragging the handles of. */
function selecting(node: Element | null): boolean {
  if (!node) {
    return false;
  }
  const field = document.activeElement;
  if (
    (field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement) &&
    field.contains(node) &&
    (field.selectionStart ?? 0) < (field.selectionEnd ?? 0)
  ) {
    return true;
  }
  const selection = window.getSelection();
  return Boolean(
    selection && !selection.isCollapsed && selection.containsNode(node, true)
  );
}

/**
 * Scrolls `field` into [from, to] (the page's own coordinates) inside the
 * boxes that scroll it, clear of each box's scroll-padding (a sticky
 * footer's room, a sheet's head).
 */
function reveal(field: HTMLElement, from: number, to: number): void {
  for (const box of scrollers(field)) {
    const area = box.getBoundingClientRect();
    const style = getComputedStyle(box);
    const upper =
      Math.max(
        area.top + (Number.parseFloat(style.scrollPaddingTop) || 0),
        from
      ) + MARGIN;
    const lower =
      Math.min(
        area.bottom - (Number.parseFloat(style.scrollPaddingBottom) || 0),
        to
      ) - MARGIN;
    const place = field.getBoundingClientRect();
    if (place.bottom > lower) {
      // A field taller than the area shows its top.
      box.scrollTop += Math.min(place.bottom - lower, place.top - upper);
    } else if (place.top < upper) {
      box.scrollTop -= upper - place.top;
    }
  }
}

/**
 * Attachment for a footer stuck to the bottom of its scroller (`position:
 * sticky; bottom: 0`: a step's Back and Continue, an editor's Save): it
 * stays above a keyboard and keeps the field being typed in clear of itself.
 * A scroller whose foot a keyboard covers (one not in the shell, which is
 * as tall as the visible area) lifts the footer by as much of it as the
 * keyboard covers; Brave shrinks the layout, and there the offset stays 0.
 * Only the scroller is measured: the footer's own box, read the frame the
 * layout changed, still stood where it was stuck before, and a lift taken
 * from it threw the footer to the top.
 *
 * The fields scroll in `covers` (by default the footer's own scroller, which
 * it stands in), and that box's scroll-padding-bottom is how much of it the
 * footer stands over, so the browser's own focus scrolling, and `reveal`
 * here, stop above the footer. A footer below its fields' box (an editor's
 * commit row) stands over none of it until a keyboard lifts it.
 */
export function aboveKeyboard(covers?: () => HTMLElement | null | undefined) {
  return (node: HTMLElement): (() => void) => {
    const [box] = scrollers(node);
    // Where its CSS does not stick it (a wide screen), it is in the flow.
    if (
      !box ||
      visible.height === 0 ||
      getComputedStyle(node).position !== "sticky"
    ) {
      return () => undefined;
    }
    const fields = covers?.() ?? box;
    const inside = fields.contains(node);
    const bottom = visibleFoot();
    const place = () => {
      const area = box.getBoundingClientRect();
      // Brave shrinks the layout viewport before the boxes in it are laid
      // out again: a scroller still reaching past it has not taken the
      // keyboard yet, and a lift taken from it threw the footer to the top.
      // The observer below places it once it has its new size.
      if (area.bottom > document.documentElement.clientHeight + 1) {
        return;
      }
      const lift = Math.max(0, Math.round(area.bottom - bottom));
      node.style.bottom = lift > 0 ? `${lift}px` : "";
      const over = standsOver(lift);
      fields.style.scrollPaddingBottom = over > 0 ? `${over}px` : "";
    };
    /** How much of the fields' box the footer stands over at this lift. */
    const standsOver = (lift: number): number => {
      if (inside) {
        return node.offsetHeight + lift;
      }
      if (lift === 0) {
        return 0;
      }
      // Lifted, its top is the visible area's bottom less its height.
      return Math.max(
        0,
        Math.round(
          fields.getBoundingClientRect().bottom - (bottom - node.offsetHeight)
        )
      );
    };
    // Placed a frame later, and again whenever the scroller takes a new size.
    // biome-ignore lint/style/noRestrictedGlobals: writes the footer's sticky offset and the fields' scroll padding, a place and a scroll, never a size; it lifts with the keyboard in the frame the scroller took it
    const resized = new ResizeObserver(place);
    resized.observe(box);
    const frame = requestAnimationFrame(place);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      node.style.bottom = "";
      fields.style.scrollPaddingBottom = "";
    };
  };
}

/** Keeps `visible` current and the focused field in it. Returns the cleanup. */
export function trackVisibleViewport(): () => void {
  const viewport = window.visualViewport;
  if (!viewport) {
    return () => undefined;
  }
  const root = document.documentElement;
  let frame = 0;
  /** The visible height last read with no keyboard up, and its orientation. */
  let rest = { height: 0, orientation: "" };

  /** What the area is measured from: the layout viewport's height and the visual viewport's. */
  const read = () => ({
    layout: root.clientHeight,
    scale: viewport.scale,
    height: viewport.height,
    offsetTop: viewport.offsetTop,
  });

  /** The area from a reading, written where it changed, and the field being typed in kept inside it. */
  const take = (reading: ReturnType<typeof read>) => {
    const { layout } = reading;
    const zoomed = reading.scale > 1.01;
    const height = zoomed ? layout : Math.min(reading.height, layout);
    const top = zoomed
      ? 0
      : Math.min(Math.max(reading.offsetTop, 0), layout - height);
    const covered = Math.max(0, layout - top - height);
    const turned = orientation();
    if (rest.orientation !== turned) {
      rest = { height, orientation: turned };
    }
    // A keyboard covers the screen's foot: Safari's leaves the layout
    // viewport whole, Brave's resizes it, so both are read.
    const keyboard =
      !zoomed && (covered >= COVERS || rest.height - height >= COVERS);
    // A toolbar or the status bar moves the resting height by less than a
    // keyboard: a launch from the home screen read 874px, then 812px.
    if (!(keyboard || zoomed)) {
      rest.height = height;
    }
    if (keyboard !== root.hasAttribute("data-keyboard")) {
      root.toggleAttribute("data-keyboard", keyboard);
      guardDocument(keyboard);
    }
    if (
      top !== visible.top ||
      height !== visible.height ||
      covered !== visible.covered
    ) {
      // The shell and the sheets take the area now, so the field below is
      // revealed in their new boxes.
      flushSync(() => {
        visible.top = top;
        visible.height = height;
        visible.covered = covered;
      });
    }
    const field = document.activeElement;
    if (isField(field)) {
      const from = clientTop(viewport);
      reveal(field, from, from + height);
    }
  };

  const measure = () => {
    frame = 0;
    take(read());
  };

  const request = () => {
    frame ||= requestAnimationFrame(measure);
  };

  /**
   * While a keyboard covers the screen, a drag that nothing on the page
   * scrolls along is no drag at all. With the visual viewport shorter than
   * the layout viewport, Safari lets a finger pan the document whatever its
   * `overflow` says ("We allow scrolling when the visual viewport is smaller
   * than the layout viewport", WebKit bug 236561 comment 3; WebKit bug
   * 240860), and the pan reaches the page a scroll event at a time, 50 to
   * 60px apart, so the shell following it shook under the finger.
   * `overscroll-behavior` stops a scroller's drag at its end, but not on a
   * box with nothing to scroll (WebKit bug 243452); this stops the drag no
   * scroller takes: its axis is read at its first move, and when no box
   * from the finger up to the document scrolls along it, each move is
   * cancelled, as react-aria's usePreventScroll cancels them under a modal
   * (`preventScrollMobileWebKit`: "Prevent default on `touchmove` events
   * that are not in a scrollable element"). Pointer events still come, so a
   * sheet's own drag goes on. Two fingers (a pinch), a zoomed page, a
   * slider, and a drag over selected text (its handles) are left to the
   * browser. Attached only while the keyboard is up: a listener that may
   * cancel a move makes every touch wait on the page's script before it
   * scrolls.
   */
  let drag: { x: number; y: number; cancel: boolean | null } | null = null;
  const dragStart = (event: TouchEvent) => {
    const [touch] = event.touches;
    drag =
      event.touches.length === 1 && touch
        ? { x: touch.clientX, y: touch.clientY, cancel: null }
        : null;
  };
  const dragMove = (event: TouchEvent) => {
    const [touch] = event.touches;
    if (!(drag && touch) || event.touches.length !== 1) {
      return;
    }
    if (drag.cancel === null) {
      const dx = Math.abs(touch.clientX - drag.x);
      const dy = Math.abs(touch.clientY - drag.y);
      if (Math.max(dx, dy) < AXIS_SLOP) {
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      drag.cancel =
        viewport.scale <= 1.01 &&
        !target?.closest('input[type="range"]') &&
        !selecting(target) &&
        !scrollsAlong(target, dy >= dx ? "y" : "x");
    }
    if (drag.cancel && event.cancelable) {
      event.preventDefault();
    }
  };
  const guardDocument = (on: boolean) => {
    drag = null;
    if (on) {
      document.addEventListener("touchstart", dragStart, {
        capture: true,
        passive: true,
      });
      document.addEventListener("touchmove", dragMove, {
        capture: true,
        passive: false,
      });
    } else {
      document.removeEventListener("touchstart", dragStart, { capture: true });
      document.removeEventListener("touchmove", dragMove, { capture: true });
    }
  };

  // The first measure is taken in the first frame's delivery after mount,
  // on the layout that frame has just done, and written before it paints.
  // Read as it mounted, `clientHeight` laid out the page the hydration was
  // still building (30ms at 1x in Chromium, a desk load). Until then the
  // shell and the sheets stand on their CSS (`100dvh`, the visible area's
  // own fallbacks), which is the area itself: the first paint's height is
  // never this measure's.
  const first = frameObserver(null, {
    first: () => {
      const reading = read();
      return () => {
        first.disconnect();
        take(reading);
      };
    },
  });
  first.observe(root);
  viewport.addEventListener("resize", request);
  viewport.addEventListener("scroll", request);
  window.addEventListener("resize", request);
  // A field taking the focus with a keyboard up is revealed in the area.
  document.addEventListener("focusin", request);
  return () => {
    first.disconnect();
    cancelAnimationFrame(frame);
    root.removeAttribute("data-keyboard");
    guardDocument(false);
    viewport.removeEventListener("resize", request);
    viewport.removeEventListener("scroll", request);
    window.removeEventListener("resize", request);
    document.removeEventListener("focusin", request);
  };
}
