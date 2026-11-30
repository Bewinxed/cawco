/**
 * A change of a status glyph (SessionStatus, StopTray): the new glyph
 * cross-fades over the old one at the control tier. An icon never scales,
 * so the fade is the whole motion, and it runs with less motion too. Its own
 * module, so a component that swaps a glyph imports no session state with it.
 */
import type { TransitionConfig } from "svelte/transition";
import { dur, easeOut } from "./curves.svelte";

export function glyphFade(_node: Element): TransitionConfig {
  return {
    duration: dur("--duration-control"),
    easing: easeOut,
    css: (t) => `opacity: ${t}`,
  };
}
