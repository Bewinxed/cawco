/**
 * The spacing draft's two directions on one story: a states file's decorator
 * that reads the story's `spacing` arg, which the design graph's directions
 * set, and stands the story in that scale (SpacingScale.svelte). The
 * components are the product's own in both.
 */
import SpacingScale from "./SpacingScale.svelte";

/** A decorator the stage calls with the story it wraps: the scale round it, reading its args. */
export const withSpacingScale = (
  story: () => { props?: Record<string, unknown> }
) => ({
  Component: SpacingScale,
  props: { args: story().props ?? {} },
});
