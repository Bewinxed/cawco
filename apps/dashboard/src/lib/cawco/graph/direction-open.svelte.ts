/**
 * A design's pick opened at full size on its design graph, from a pick
 * card (the composer's parked pick, graph/DirectionPick): the card's one
 * open on an enlarged pick, and each option's expand on a quick one. The
 * one path both take: the artifact comes to the front of its panel
 * (reference-open.svelte.ts `openReference`), and, for an option, its graph
 * brings that direction in front once it stands (DesignGraph).
 */
import { SvelteMap } from "svelte/reactivity";
import { openReference } from "../reference-open.svelte";

/** The direction each artifact's graph is asked to bring in front, by its key (core `directionKey`), until it has. */
export const directionsAsked = new SvelteMap<string, string>();

/**
 * Design `artifactId` opened at full size on its graph, at direction `key`
 * (none: as it stands), on the panel of `here`, the conversation the pick
 * stands in: a delegate's design opens beside its parent's conversation on
 * screen, not on the delegate's own panel off screen. Why it was not, in
 * words, else null.
 */
export function openDirection(
  artifactId: string,
  key: string | null,
  here: string
): Promise<string | null> {
  if (key === null) {
    directionsAsked.delete(artifactId);
  } else {
    directionsAsked.set(artifactId, key);
  }
  return openReference(artifactId, { top: true }, here);
}
