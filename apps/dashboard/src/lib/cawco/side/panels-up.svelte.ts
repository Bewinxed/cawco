/**
 * The cards beside a page that are drawn now (SideSurface: an artifact, the
 * library, a task). What is pressed in one stands to the window's foot,
 * where a toast would cover it: one that can wait for the panel to shut does
 * (notify-ask.svelte.ts).
 */
import { SvelteSet } from "svelte/reactivity";

const up = new SvelteSet<object>();

export const panelsUp = (): boolean => up.size > 0;

/** One stands from now until the returned call. */
export const panelUp = (): (() => void) => {
  const panel = {};
  up.add(panel);
  return () => up.delete(panel);
};
