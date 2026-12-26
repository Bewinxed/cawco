import { untrack } from "svelte";
import { softKeyboard } from "#lib/platform/keyboard.svelte.js";

/** A sheet that rests at more than one height, as its holder keeps its stop. */
interface Stopped<Stop> {
  /** The stop it is at. */
  at: () => Stop;
  /** Takes it to `stop`. */
  go: (stop: Stop) => void;
  /** The sheet as drawn. */
  node: () => HTMLElement | null;
  /** Its highest stop. */
  whole: Stop;
}

/**
 * A SHEET STANDS WHOLE OVER A KEYBOARD. While a field in it has a keyboard up,
 * a sheet with a lower stop is at its highest, as an iPhone's own sheets are,
 * and as every sheet of one height is already: at its lower stop the keyboard
 * and what stands on it left 27px of the page a comment is about. It goes
 * back as the keyboard falls, unless a hand has moved it since.
 *
 * It answers whether the sheet's move now is the keyboard's rise, which all
 * that stands on a keyboard takes in one step (platform/keyboard.svelte.ts,
 * "How it gets there"). Called as its component starts.
 */
export function wholeOverKeys<Stop>(sheet: Stopped<Stop>): () => boolean {
  const typing = $derived(
    softKeyboard.up && !!sheet.node()?.contains(softKeyboard.holder)
  );
  let before: { stop: Stop } | null = null;
  $effect.pre(() => {
    const up = typing;
    untrack(() => {
      const whole = sheet.at() === sheet.whole;
      if (up && !whole) {
        before = { stop: sheet.at() };
        sheet.go(sheet.whole);
      } else if (!up && before) {
        const { stop } = before;
        before = null;
        if (whole) {
          sheet.go(stop);
        }
      }
    });
  });
  return () => untrack(() => typing && softKeyboard.rising);
}
