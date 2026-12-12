/**
 * A sheet's or a drawer's `pointer-events` (floating-presence `pressable`):
 * auto while open; closing, none from the frame its exit starts in, so a
 * press on the place it is leaving lands on the page under it. Under an
 * open scrim shown over it since (ui/top-layer `underScrim`), it stays
 * auto: every press there lands on that scrim, and the value is inherited,
 * so writing it restyled all the surface holds in the tap that opened what
 * covers it (the phone's sidebar under New Session: 217 elements, 35-40ms
 * at 4x CPU in Chromium). `inert` restyles more (527 elements, 49ms), and
 * `pointer-events` on the surface alone with its children's taken away
 * restyles as much (215 elements, 32-36ms).
 */
import { untrack } from "svelte";
import { underScrim } from "./top-layer.js";

export function passThrough(
  open: () => boolean,
  node: () => HTMLElement | null
): { readonly value: "auto" | "none" } {
  // Mounted shut (a sheet kept in the page), it passes presses from the start.
  let through = $state(!untrack(open));
  $effect(() => {
    const surface = node();
    if (open()) {
      through = false;
      return;
    }
    if (!surface) {
      return;
    }
    // Read once the floats the same press opened stand in the top layer.
    const frame = requestAnimationFrame(() => {
      through = !underScrim(surface);
    });
    return () => cancelAnimationFrame(frame);
  });
  return {
    get value() {
      return through ? "none" : "auto";
    },
  };
}
