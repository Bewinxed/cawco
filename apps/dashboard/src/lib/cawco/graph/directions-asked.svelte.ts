/**
 * The direction each design's graph is asked to bring in front, by the
 * artifact's id, its key (core `directionKey`) kept until the graph has
 * (DesignGraph). A pick card's open asks it (direction-open.svelte.ts); the
 * graph reads it alone, so a pane draws a graph without the app's code that
 * opens one.
 */
import { SvelteMap } from "svelte/reactivity";

export const directionsAsked = new SvelteMap<string, string>();
