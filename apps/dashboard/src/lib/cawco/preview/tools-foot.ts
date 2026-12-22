/**
 * How far up from the foot of what they float over the panel's tools stand
 * (PreviewTools), px, told to the pane that holds them, a design graph's
 * tools and a page's alike: a comment's card keeps clear of them
 * (pin-place.svelte.ts `Room`). 0 once they go. A surface with no pane
 * round it hears nothing.
 */
import { createContext } from "svelte";

export const [toolsFootHere, provideToolsFoot, hasToolsFoot] =
  createContext<(px: number) => void>();
