/**
 * A field a press opens has the keys as the press ends. iOS raises the
 * keyboard only for a focus made inside the tap's own event, and Svelte's
 * `tick()` ends on a later frame or timer (its async mode), so a field
 * focused after one had the focus and no keyboard, and a second tap raised it
 * (27.3 Simulator, 2026-12-25). `open` is drawn at once, and `field`, read
 * once it stands, takes the focus, with `options` as `focus` takes them.
 * Called from the press's own handler.
 */
import { flushSync } from "svelte";

export function openField(
  open: () => void,
  field: () => HTMLElement | null | undefined,
  options?: FocusOptions
): void {
  flushSync(open);
  field()?.focus(options);
}
