import type { TransitionConfig } from "svelte/transition";

/**
 * An `in:` that plays nothing itself: it marks the node as arriving
 * (`data-arrives`) for the stylesheet to bring in (design.css `arrives`).
 *
 * `@starting-style` plays on every node drawn for the first time: one that
 * mounts with everything round it, one shown again after `display: none`, one
 * a keyed list moved (Svelte moves it with `insertBefore`). Svelte calls an
 * `in:` only for a node its own block brings in, so the mark is on those
 * alone, and it goes as the entrance ends, so a later move plays nothing.
 */
export function arrives(node: HTMLElement): TransitionConfig {
  const ended = (event: AnimationEvent) => {
    if (event.target === node) {
      node.removeEventListener("animationend", ended);
      delete node.dataset.arrives;
    }
  };
  node.dataset.arrives = "";
  node.addEventListener("animationend", ended);
  return {};
}
