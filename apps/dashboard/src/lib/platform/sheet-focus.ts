import { raisesKeyboard } from "./raises-keyboard";

/**
 * A sheet holds the focus where nothing in it does, as it does when it opens
 * with no field to go to. The ✓ over an iPhone's keyboard puts the keyboard
 * away by taking the focus off the field, onto nothing: a screen reader and
 * a keyboard's next key were left on the page behind the sheet (27.3
 * Simulator, 2026-12-26). On the sheet's `focusout`; the page losing the
 * focus to another window keeps the field its own.
 */
export function holdSheetFocus(
  event: FocusEvent & { currentTarget: HTMLElement }
): void {
  const { currentTarget: sheet, relatedTarget, target } = event;
  if (relatedTarget || !(target instanceof Element && raisesKeyboard(target))) {
    return;
  }
  // Once the focus has gone: a press that takes it elsewhere, or a step that
  // takes the field away and hands the focus on, has done so by then.
  setTimeout(() => {
    if (
      document.hasFocus() &&
      document.activeElement === document.body &&
      sheet.isConnected &&
      sheet.dataset.state !== "closed"
    ) {
      sheet.focus({ preventScroll: true });
    }
  });
}
