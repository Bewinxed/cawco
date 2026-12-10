/**
 * The body-size dial of the parts page (the owner's go, 2026-12-10, on
 * Butterick's screen sizes): a states file's decorator that stands each
 * story in a box setting the desk's body size (`--body-size`, theme.css)
 * from the story's `bodySize` arg, so every type role, its leading and the
 * row follow it, a phone's step over the desk's with them. The box reads
 * the story's own args as the stage passes them (stage-host host.ts: a
 * Svelte story's props are one `$state` object its dials write to), so a
 * turn of the dial restyles the live story, never mounts it again.
 */
import TypeDial from "./TypeDial.svelte";

/** A decorator the stage calls with the story it wraps: the box round it, reading its args. */
export const withTypeDial = (
  story: () => { props?: Record<string, unknown> }
) => ({
  Component: TypeDial,
  props: { args: story().props ?? {} },
});
