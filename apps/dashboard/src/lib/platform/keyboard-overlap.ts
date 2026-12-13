/**
 * How much of the window's foot a software keyboard still covers once the
 * platform has made its own room, read off the visual viewport, and handed
 * to the boxes on the screen's foot that hold the field being typed in
 * (design.css: their `--safe-bottom` is `--keyboard-overlap` while the
 * field has the focus), and to the boxes beside it that stand clear of
 * what stands on that foot (`data-keyboard-clear`: the edge pulls, which
 * end over the composer).
 *
 * The platform's room falls short on an iPhone: Safari's pan to the
 * composer (iOS 27.2) left its foot behind the form accessory bar (the
 * glass row with ↑ ↓ ✓) that stands on the keyboard (the owner's phone,
 * nightly 9370, 2026-12-13). The visual viewport ends at the top of that
 * bar: WebKit takes its unobscured rect from the keyboard's frame, the
 * accessory view included (WKWebViewIOS `_keyboardChangedWithInfo`). Where
 * the platform's own room is whole (`interactive-widget=resizes-content`
 * read, a pan that reaches the foot, no keyboard) the overlap is 0 and this
 * moves nothing.
 *
 * The figure follows WebKit's visual viewport events, which come after the
 * keyboard's own motion; the boxes ease to it (design.css transition), and
 * let it go in the frame the field loses the focus, since the gate is the
 * focus itself, so a keyboard going never leaves a box lifted.
 */
import type { Attachment } from "svelte/attachments";
import { raisesKeyboard } from "./raises-keyboard";

const VAR = "--keyboard-overlap";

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

/**
 * On the shell, a fixed box as tall as the window: its foot is the foot
 * every box standing on the window's foot stands on, measured against the
 * visual viewport's foot. Both are in the coordinates fixed boxes stand in:
 * `offsetTop` is the visual viewport's offset from the layout viewport.
 */
export const keyboardOverlap: Attachment<HTMLElement> = (shell) => {
  const viewport = window.visualViewport;
  if (!viewport) {
    return;
  }
  let overlap = 0;
  let holding: HTMLElement[] = [];

  const write = () => {
    const field = document.activeElement;
    const boxes = raisesKeyboard(field)
      ? [
          ...footBoxes(field),
          ...document.querySelectorAll<HTMLElement>("[data-keyboard-clear]"),
        ]
      : [];
    for (const box of holding) {
      if (!boxes.includes(box)) {
        box.style.removeProperty(VAR);
      }
    }
    for (const box of boxes) {
      box.style.setProperty(VAR, `${overlap}px`);
    }
    holding = boxes;
  };

  const measure = () => {
    // A pinch zoom shrinks the visual viewport with no keyboard.
    const zoomed = Math.abs(viewport.scale - 1) > 0.01;
    const foot = viewport.offsetTop + viewport.height;
    const next = zoomed
      ? 0
      : Math.max(0, Math.round(shell.getBoundingClientRect().bottom - foot));
    if (next !== overlap) {
      overlap = next;
      write();
    }
  };

  const refocus = () => {
    measure();
    write();
  };

  viewport.addEventListener("resize", measure);
  viewport.addEventListener("scroll", measure);
  window.addEventListener("resize", measure);
  document.addEventListener("focusin", refocus);
  document.addEventListener("focusout", refocus);
  measure();
  return () => {
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
    window.removeEventListener("resize", measure);
    document.removeEventListener("focusin", refocus);
    document.removeEventListener("focusout", refocus);
    for (const box of holding) {
      box.style.removeProperty(VAR);
    }
  };
};
