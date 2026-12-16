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
  ease,
  easeOut,
  motionOk,
} from "#lib/platform/motion/curves.svelte.js";
import { BLEED } from "#lib/platform/motion/rows.svelte.js";

/** The card's slot (Composer `cards`) cut at its foot, where the card goes under; its shadow and rim drawn past the other three sides. */
const CUT = `inset(${-BLEED}px ${-BLEED}px 0px)`;

/** What the card's height is worked out from (theme.css `--spacing-recap-room`): what it stands on, and what stands over it. */
const ROOM = ["--recap-rise", "--recap-over"];

/** The name the card's leaving goes by, so one that stands again takes it back. */
const LEAVING = "recap-leaving";

/** The card arriving. One the server drew is there from the first paint, and never arrives. */
export function recapIn(node: HTMLElement): TransitionConfig {
  const slot = node.parentElement;
  if (slot) {
    slot.style.clipPath = "";
    slot.style.translate = "";
    slot.style.transition = "";
  }
  for (const name of ROOM) {
    node.style.removeProperty(name);
  }
  for (const run of node.getAnimations()) {
    if (run.id === LEAVING) {
      run.cancel();
    }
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

/**
 * The card leaving: down by its slot's height, the room the rows come down
 * into. It goes from where it stands, as tall as it stands: the question
 * under it takes its room in the same frame (GrownAsk `#takeRoom`), and a
 * card that rode up on it (Composer `recapRise`) climbed and shrank as it
 * left. Its run is made here, in the frame the rows' are: Svelte makes a
 * transition's own a frame later, behind the rows.
 */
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
  const stood = getComputedStyle(slot);
  for (const name of ROOM) {
    node.style.setProperty(name, stood.getPropertyValue(name));
  }
  slot.style.translate = stood.translate;
  slot.style.transition = "none";
  slot.style.clipPath = CUT;
  const duration = dur("--duration-slow");
  node.animate([{ opacity: 0, transform: `translateY(${by}px)` }], {
    id: LEAVING,
    duration,
    easing: ease("--ease-in-out"),
    fill: "forwards",
  });
  return { duration };
}
