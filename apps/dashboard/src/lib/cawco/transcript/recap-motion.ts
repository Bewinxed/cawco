/**
 * How the card of the person's return comes and goes over the composer
 * (SessionPane `recap`): it rises in as it fades, and goes down behind what
 * it stands on, the conversation's rows coming down after it into its room
 * (SendSlides `slideFoot`), one movement on one clock. The card itself goes,
 * as it was read and scrolled, never a copy of it (motion/rows
 * `departure`): a copy starts its scroll over at the top and plays its
 * entrance again. With less motion it fades.
 */
import type { TransitionConfig } from "svelte/transition";
import {
  dur,
  easeInOut,
  easeOut,
  motionOk,
} from "#lib/platform/motion/curves.svelte.js";
import { BLEED } from "#lib/platform/motion/rows.svelte.js";

/** The card's slot (Composer `cards`) cut at its foot, where the card goes under; its shadow and rim drawn past the other three sides. */
const CUT = `inset(${-BLEED}px ${-BLEED}px 0px)`;

/** The card arriving. One the server drew is there from the first paint, and never arrives. */
export function recapIn(node: HTMLElement): TransitionConfig {
  const slot = node.parentElement;
  if (slot) {
    slot.style.clipPath = "";
  }
  const travel = motionOk.current;
  return {
    duration: dur("--duration-slow"),
    easing: easeOut,
    css: (t) =>
      travel
        ? `opacity: ${t}; transform: translateY(calc(var(--spacing-space-2) * ${1 - t}))`
        : `opacity: ${t}`,
  };
}

/** The card leaving: down by its slot's height, the room the rows come down into. */
export function recapOut(node: HTMLElement): TransitionConfig {
  const slot = node.parentElement;
  if (!(slot && motionOk.current && node.checkVisibility())) {
    return {
      duration: dur("--duration-fast"),
      easing: easeOut,
      css: (t) => `opacity: ${t}`,
    };
  }
  const by = slot.offsetHeight;
  slot.style.clipPath = CUT;
  return {
    duration: dur("--duration-slow"),
    easing: easeInOut,
    css: (t, u) => `opacity: ${t}; transform: translateY(${u * by}px)`,
  };
}
