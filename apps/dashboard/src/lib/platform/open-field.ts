import { flushSync } from "svelte";

/** Puts the caret after what an editable box holds: focused by script, one starts at its words' head. An input or a textarea keeps its own. */
export function caretToEnd(field: HTMLElement): void {
  if (field.isContentEditable) {
    const caret = getSelection();
    caret?.selectAllChildren(field);
    caret?.collapseToEnd();
  }
}

/**
 * A field a press opens has the keys as the press ends. iOS raises the
 * keyboard only for a focus made inside the tap's own event, and Svelte's
 * `tick()` ends on a later frame or timer (its async mode), so a field
 * focused after one had the focus and no keyboard, and a second tap raised it
 * (27.3 Simulator, 2026-12-25). `open` is drawn at once, and `field`, read
 * once it stands, takes the focus, with `options` as `focus` takes them.
 * Called from the press's own handler.
 */
export function openField(
  open: () => void,
  field: () => HTMLElement | null | undefined,
  options?: FocusOptions
): void {
  flushSync(open);
  const opened = field();
  opened?.focus(options);
  if (opened) {
    caretToEnd(opened);
  }
}
