// house/click-stop-follows-link's planted mistakes (scripts/lint/design/click-stop.mjs).
import { on } from "svelte/events";

const PRESSES = ["mousedown", "click"] as const;

export function planted(node: HTMLElement): void {
  node.addEventListener("click", (event) => {
    event.stopPropagation();
  });
  const keep = (event: Event) => {
    event.stopImmediatePropagation();
  };
  PRESSES.map((type) => on(node, type, keep));
  // Prevented: the press is meant to do nothing.
  node.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  // Another event's.
  node.addEventListener("keydown", (event) => {
    event.stopPropagation();
  });
}
