/**
 * The size a view of a design reserves from its first paint, the one rule
 * every surface that shows a design reads (a decision page's Preview, a
 * reply's block, the composer's parked pick, all through Preview.svelte),
 * and the width its frame's window stands at. Read off the page's media:
 * the build's measured sizes and each story's own width (stage-build.ts),
 * else the shapes views said and the stage drew (stage.ts `CanvasShapes`).
 */

import { type CanvasShapes, storiesKey } from "./stage";
import { type MediaBuild, storiesHeld } from "./stage-build";

/** A shape a view reserves: its stories one under another, and its widest's width (null: none of its own, the view's). */
export interface ReservedShape {
  parts: { h: number; w: number | null }[];
  w: number | null;
}

/**
 * What a view of `stories` (`Story` or `file:Story`; none: every one) at
 * `width` (null: each story's own), with a direction's `args` over them,
 * reserves from its first paint, the one rule every surface that shows a
 * design reads (a decision page's Preview, a reply's block and the
 * composer's parked pick, all through Preview.svelte): each story's size
 * as its build drew it, where the build drew it at that width with no args
 * over it; else the shape a view of these stories at that width with these
 * args last said (`shapes.said`); else each story as the stage last drew
 * it at that width (`shapes.drawn`), with no args; else null, and the view
 * stands at its viewport's until it draws.
 */
export const reservedShape = (
  media: { build?: MediaBuild; shapes?: CanvasShapes } | null | undefined,
  stories: readonly string[],
  width: number | null,
  args?: Readonly<Record<string, unknown>>
): ReservedShape | null => {
  const bare = !args || Object.keys(args).length === 0;
  const build = bare && media?.build?.state === "built" ? media.build : null;
  const held = build ? storiesHeld(build.stories, stories) : [];
  const sized = held.map((one) => build?.sizes?.[one.file]?.[one.story]);
  // Measured at its own width: a story of none, which lays out at its view's, has no size of the build's, and a view that names another width gets none.
  const ownWidth = (one: { file: string; story: string }) =>
    build?.widths?.[one.file]?.[one.story];
  if (
    held.length > 0 &&
    held.every((one) => typeof ownWidth(one) === "number") &&
    sized.every((one) => one !== undefined) &&
    (width === null || held.every((one) => ownWidth(one) === width))
  ) {
    const parts = sized.flatMap((one) => (one ? [{ h: one.h, w: one.w }] : []));
    const widths = parts.flatMap((one) => (one.w === null ? [] : [one.w]));
    return { parts, w: widths.length > 0 ? Math.max(...widths) : null };
  }
  const said = media?.shapes?.said[storiesKey(stories, width, args)];
  if (said) {
    return { parts: [said], w: said.w };
  }
  if (!bare) {
    return null;
  }
  // The stage drew each story at its own width: a shape of another width than the one named is none of this view's.
  const parts: { h: number; w: number }[] = [];
  for (const one of stories) {
    const shape = media?.shapes?.drawn[one];
    if (!shape || (width !== null && shape.w !== width)) {
      return null;
    }
    parts.push(shape);
  }
  return parts.length > 0
    ? { parts, w: Math.max(...parts.map((one) => one.w)) }
    : null;
};

/**
 * The width a view of `stories` lays them out in (`width`, the view's
 * named one, else the widest of their own widths as the build holds
 * them): its frame's window is that wide whatever part of it the frame
 * shows, so a story cut to one element (core stage.ts `StoryCrop`) lays
 * out as at its own viewport, its floating parts placed against that
 * window. Null where none is known: the frame's window is its picture's.
 */
export const storiesRoom = (
  media: { build?: MediaBuild } | null | undefined,
  stories: readonly string[],
  width: number | null
): number | null => {
  if (width !== null) {
    return width;
  }
  const build = media?.build?.state === "built" ? media.build : null;
  const own = build
    ? storiesHeld(build.stories, stories).flatMap((one) => {
        const at = build.widths?.[one.file]?.[one.story];
        return typeof at === "number" ? [at] : [];
      })
    : [];
  return own.length > 0 ? Math.max(...own) : null;
};
