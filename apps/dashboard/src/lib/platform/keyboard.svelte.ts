/**
 * The software keyboard, read once for everything that stands over the
 * conversation and rides it: the composer and the card grown out of it, a
 * preview's comment sheet, its tool pill, the transcript over them.
 *
 * What it covers. How much of the window's foot the keyboard covers (its
 * form accessory bar, the glass row with ↑ ↓ ✓, included) past the room the
 * platform made, read off the visual viewport. WebKit takes the visual
 * viewport's foot from the keyboard's end frame as the keyboard starts to
 * move, rising or falling (WKWebViewIOS `_keyboardChangedWithInfo`, on its
 * will-show, will-change-frame and will-hide), so the figure is the whole
 * motion's, known in its first frame. Where the platform makes the room
 * itself (`interactive-widget=resizes-content`, app.html: Chrome and Firefox
 * for Android) the window shrinks, the shell's foot comes up with it, and
 * the figure is 0.
 *
 * Where it goes. On the boxes on the screen's foot that hold the field being
 * typed in, and on the boxes beside them that stand clear of what stands on
 * that foot (`data-keyboard-clear`: the transcript), as `--keyboard-overlap`,
 * with `data-on-keyboard` on the boxes that hold the field: design.css pads
 * such a box by that figure (its `--safe-bottom`), eased on the keyboard's
 * own curve (`--ease-keyboard`) from the keyboard's first frame, so it rides
 * the keyboard's rise and its fall. A box is held from the focus until the
 * keyboard says it has gone, so it falls with the keyboard rather than a
 * frame ahead of it, behind the keys. Until a keyboard is read the figure is
 * the screen's own inset, so a box keeps its place in the frames between the
 * focus and the keyboard's first (it fell by the home indicator's room
 * there, then rose); where the platform made the room it is 0, the keyboard
 * standing over the home indicator.
 *
 * Safari's pan. On an iPhone Safari scrolls the page to the field taking the
 * focus, even one in full view (WKWebViewIOS `_zoomToFocusRect`, forced
 * where a form accessory bar stands), on a scroll of its own that trails the
 * keyboard: the composer rode that scroll behind the keys, and the top bar
 * and a card's head went off the top. A box that stands on the keyboard by
 * itself says so (`data-keyboard-rides`), and a field in it takes the focus
 * with no scroll: taken by a tap or by script, it is focused again with
 * `preventScroll` inside the focus event, which WebKit takes as the focus's
 * own options while its keyboard is not yet up (WebPage `elementDidRefocus`
 * replaces the focus update it has not yet sent), so
 * `_zoomToRevealFocusedElement` scrolls nothing for it; a focus already held
 * fires no events. Elsewhere a field keeps the platform's scroll, and the
 * figure is what that scroll leaves.
 *
 * The VirtualKeyboard API (Chromium's) reports the keyboard only where the
 * page gives up the platform's room (`overlaysContent`), which Chrome for
 * Android makes whole already, so it is not read.
 */
import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { raisesKeyboard } from "./raises-keyboard";

const VAR = "--keyboard-overlap";
const ON = "data-on-keyboard";
/** Until a keyboard is read: the screen's inset, where the box stood. */
const UNREAD = "env(safe-area-inset-bottom)";

/** The boxes on the screen's foot that hold `field`, innermost first. */
function footBoxes(field: Element | null): HTMLElement[] {
  const boxes: HTMLElement[] = [];
  for (
    let box = field?.closest<HTMLElement>("[data-safe-bottom]");
    box;
    box = box.parentElement?.closest<HTMLElement>("[data-safe-bottom]")
  ) {
    boxes.push(box);
  }
  return boxes;
}

/** The field a focus landed in, if it rides the keyboard by itself. */
const riding = (node: EventTarget | null): HTMLElement | null =>
  node instanceof HTMLElement &&
  raisesKeyboard(node) &&
  node.closest("[data-keyboard-rides]")
    ? node
    : null;

/** The keys are taken: by a field, by a page's frame (a field in it), or held for a field a keyboard is still going with. */
const keysTaken = (): boolean =>
  raisesKeyboard(document.activeElement) ||
  document.activeElement instanceof HTMLIFrameElement ||
  softKeyboard.holder !== null;

/** What has the focus, the page itself left out. */
const focusedNow = (): Element | null =>
  document.activeElement === document.body ? null : document.activeElement;

class SoftKeyboard {
  /** The keyboard's height over the window, px, wherever the page stands under it; 0 with none. */
  height = $state(0);
  /** How much of the window's foot the keyboard covers past the platform's room, px; 0 with none. */
  inset = $state(0);
  /** The platform made the keyboard's room itself: the window shrank while the keys were taken. */
  roomed = $state(false);
  /** What has the focus: a field, or the frame a page's own field is in. */
  focused = $state.raw<Element | null>(null);
  /** The field the keys were last taken for, held until the keyboard has gone with it. */
  holder = $state.raw<Element | null>(null);
  /** The visual viewport's foot, in the coordinates fixed boxes stand in, px: where a keyboard's top stands. */
  foot = $state(0);

  /** A keyboard stands over the window's foot, or took its room. */
  get up(): boolean {
    return this.height > 0 || this.roomed;
  }

  /**
   * `--keyboard-overlap` as written: the figure read, the platform's room's
   * 0, or the screen's inset until a keyboard is read.
   */
  get overlap(): string {
    if (this.inset > 0) {
      return `${this.inset}px`;
    }
    return this.roomed ? "0px" : UNREAD;
  }

  /** {@link overlap} in px, over the screen's inset as `rest` read it: where a box on the keyboard comes to stand. */
  overlapOver(rest: number): number {
    if (this.inset > 0) {
      return this.inset;
    }
    return this.roomed ? 0 : rest;
  }
}

export const softKeyboard = new SoftKeyboard();

/**
 * On the shell, a fixed box as tall as the window: its foot is the foot
 * every box standing on the window's foot stands on, measured against the
 * visual viewport's foot. Both are in the coordinates fixed boxes stand in:
 * `offsetTop` is the visual viewport's offset from the layout viewport.
 */
export const keyboardRoom: Attachment<HTMLElement> = (shell) => {
  const viewport = window.visualViewport;
  if (!viewport) {
    return;
  }
  /** The boxes that hold the field the keys were last taken for. */
  let on: HTMLElement[] = [];
  /** Those and the boxes that stand clear of them: each carries the figure. */
  let holding: HTMLElement[] = [];
  /** The window's height as the keys were taken, a keyboard not yet up. */
  let rest = window.innerHeight;

  const write = () => {
    const field = document.activeElement;
    const typing = raisesKeyboard(field);
    // Let go once the field is and the keyboard is gone, in the frame the
    // keyboard sets out, so the boxes fall with it; or once the keys went
    // elsewhere (a page's frame).
    if (typing) {
      on = footBoxes(field);
      softKeyboard.holder = field;
    } else if (!softKeyboard.up || focusedNow() !== null) {
      on = [];
      softKeyboard.holder = null;
    }
    const boxes =
      on.length > 0
        ? [
            ...on,
            ...document.querySelectorAll<HTMLElement>("[data-keyboard-clear]"),
          ]
        : [];
    for (const box of holding) {
      if (!boxes.includes(box)) {
        box.style.removeProperty(VAR);
        box.removeAttribute(ON);
      }
    }
    const value = softKeyboard.overlap;
    for (const box of boxes) {
      box.style.setProperty(VAR, value);
      box.toggleAttribute(ON, on.includes(box));
    }
    holding = boxes;
  };

  const measure = () => {
    // A pinch zoom shrinks the visual viewport with no keyboard.
    const zoomed = Math.abs(viewport.scale - 1) > 0.01;
    const foot = viewport.offsetTop + viewport.height;
    softKeyboard.foot = Math.round(foot);
    const height = zoomed
      ? 0
      : Math.max(0, Math.round(window.innerHeight - viewport.height));
    const inset = zoomed
      ? 0
      : Math.max(0, Math.round(shell.getBoundingClientRect().bottom - foot));
    const roomed = keysTaken() && window.innerHeight < rest;
    if (
      inset !== softKeyboard.inset ||
      roomed !== softKeyboard.roomed ||
      height !== softKeyboard.height
    ) {
      softKeyboard.height = height;
      softKeyboard.inset = inset;
      softKeyboard.roomed = roomed;
      write();
    }
  };

  /** The focus moved: on the document, or into a page's frame, which is told on the window alone. */
  const taken = () => {
    if (!softKeyboard.up) {
      rest = window.innerHeight;
    }
    softKeyboard.focused = focusedNow();
    measure();
    write();
  };

  const refocus = (event: FocusEvent) => {
    const field = riding(event.target);
    if (field && event.type === "focusin") {
      // Taken again with the scroll left out (see above).
      field.focus({ preventScroll: true });
    }
    taken();
  };

  viewport.addEventListener("resize", measure);
  viewport.addEventListener("scroll", measure);
  window.addEventListener("resize", measure);
  window.addEventListener("blur", taken);
  window.addEventListener("focus", taken);
  document.addEventListener("focusin", refocus);
  document.addEventListener("focusout", refocus);
  // Read and written outside the attachment's own run, which would run
  // again on what it writes.
  untrack(() => {
    softKeyboard.focused = focusedNow();
    measure();
  });
  return () => {
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
    window.removeEventListener("resize", measure);
    window.removeEventListener("blur", taken);
    window.removeEventListener("focus", taken);
    document.removeEventListener("focusin", refocus);
    document.removeEventListener("focusout", refocus);
    for (const box of holding) {
      box.style.removeProperty(VAR);
      box.removeAttribute(ON);
    }
    untrack(() => {
      softKeyboard.holder = null;
      softKeyboard.height = 0;
      softKeyboard.inset = 0;
      softKeyboard.roomed = false;
    });
  };
};
