/**
 * The size a view of a design reserves from its first paint, the one rule
 * every surface that shows a design reads (a decision page's Preview, a
 * reply's block, the composer's parked pick, all through Preview.svelte),
 * and the width its frame's window stands at. Read off the page's media:
 * the build's measured sizes and each story's window (stage-build.ts),
 * else the shapes views said and the stage drew (stage.ts `CanvasShapes`).
 */

import {
  type CanvasShapes,
  fileStoryRef,
  storiesKey,
  storyWindow,
} from "./stage";
import {
  type BuiltStories,
  type BuiltWidths,
  type MediaBuild,
  namesStory,
  storiesHeld,
} from "./stage-build";

/** A shape a view reserves: its stories one under another, and its widest's width (null: none of its own, the view's). */
export interface ReservedShape {
  parts: { h: number; w: number | null }[];
  w: number | null;
}

/**
 * What a view of `stories` (`Story` or `file:Story`; none: every one) at
 * `width` (null: each in its own window), with a direction's `args` over
 * them, reserves from its first paint, the one rule every surface that
 * shows a design reads (a decision page's Preview, a reply's block and the
 * composer's parked pick, all through Preview.svelte): each story's size as
 * its build drew it, where the build drew it at that width; else as the
 * stage last drew it there (`shapes.drawn`). With args over them, which may
 * draw them at another size, the shape a view of these stories with these
 * args last said (`shapes.said`) comes first; with none it stands between
 * the two. Null where none is known, and the view stands at its viewport's
 * until it draws. It is what the view expects: once its frame says its
 * shape, the view stands at that.
 */
export const reservedShape = (
  media: { build?: MediaBuild; shapes?: CanvasShapes } | null | undefined,
  stories: readonly string[],
  width: number | null,
  args?: Readonly<Record<string, unknown>>
): ReservedShape | null => {
  const said = media?.shapes?.said[storiesKey(stories, width, args)];
  const asSaid = said ? { parts: [said], w: said.w } : null;
  const asBuilt = builtShape(media?.build, stories, width);
  const bare = !args || Object.keys(args).length === 0;
  return (
    (bare ? (asBuilt ?? asSaid) : (asSaid ?? asBuilt)) ??
    drawnShape(media?.shapes, stories, width)
  );
};

/** The shape of `parts`, one under another: as wide as the widest. */
const stacked = (parts: { h: number; w: number | null }[]): ReservedShape => {
  const widths = parts.flatMap((one) => (one.w === null ? [] : [one.w]));
  return { parts, w: widths.length > 0 ? Math.max(...widths) : null };
};

/** `stories` as build `build` drew them, each in the window it holds for it; null where it measured one of them at none, or at another than `width`. */
const builtShape = (
  build: MediaBuild | undefined,
  stories: readonly string[],
  width: number | null
): ReservedShape | null => {
  if (build?.state !== "built") {
    return null;
  }
  const parts: { h: number; w: number | null }[] = [];
  for (const { file, story } of storiesHeld(build.stories, stories)) {
    const size = build.sizes?.[file]?.[story];
    if (!size || (width !== null && build.widths?.[file]?.[story] !== width)) {
      return null;
    }
    parts.push({ h: size.h, w: size.w });
  }
  return parts.length > 0 ? stacked(parts) : null;
};

/** `stories` as the stage last drew each; null where it drew one of them never, or at another width than `width`. */
const drawnShape = (
  shapes: CanvasShapes | undefined,
  stories: readonly string[],
  width: number | null
): ReservedShape | null => {
  const parts: { h: number; w: number }[] = [];
  for (const one of stories) {
    const shape = shapes?.drawn[one];
    if (!shape || (width !== null && shape.w !== width)) {
      return null;
    }
    parts.push(shape);
  }
  return parts.length > 0 ? stacked(parts) : null;
};

/** Stories a view draws at one width, one under another: a document of a build each (stage-build.ts `builtUrl`). */
export interface StoryRun {
  /** Each story's key in the build: the run is drawn anew when one moves. */
  keys: string[];
  /** Each as `file:Story`. */
  stories: string[];
  width: number;
}

/**
 * The documents a view of `stories` (`Story` or `file:Story`; none: every
 * one) draws from `build`, in the order it names them: a run of stories laid
 * out in one window shares one, that wide whatever part of it the view
 * shows, so a story cut to one element (core stage.ts `StoryCrop`) lays out
 * as in its graph, its floating parts placed against that window. It is the
 * width the view names (`width`), else the window the build holds for the
 * story, the graph's own (stage.ts `storyWindow`).
 */
export function storyRuns(
  build: { stories: BuiltStories; widths?: BuiltWidths },
  stories: readonly string[],
  width: number | null
): StoryRun[] {
  const held = storiesHeld(build.stories, stories);
  const files = [...new Set(held.map((one) => one.file))];
  const drawn =
    stories.length === 0
      ? held
      : files.flatMap((file) =>
          [...new Set(stories)].flatMap((name) =>
            held.filter(
              (one) => one.file === file && namesStory(name, file, one.story)
            )
          )
        );
  const runs: StoryRun[] = [];
  for (const { file, key, story } of new Set(drawn)) {
    const across = width ?? storyWindow(build.widths?.[file]?.[story]);
    let run = runs.at(-1);
    if (run?.width !== across) {
      run = { keys: [], stories: [], width: across };
      runs.push(run);
    }
    run.keys.push(key);
    run.stories.push(fileStoryRef(file, story));
  }
  return runs;
}

/** The names of `stories` that `build` holds no story by. */
export const storiesMissing = (
  build: { stories: BuiltStories },
  stories: readonly string[]
): string[] =>
  stories.filter((name) => storiesHeld(build.stories, [name]).length === 0);
