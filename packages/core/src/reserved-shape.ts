/**
 * The size a view of a design reserves from its first paint, the one rule
 * every surface that shows a design reads (a decision page's Preview, a
 * reply's block, the composer's parked pick, all through Preview.svelte),
 * and the width its frame's window stands at. Read off the page's media:
 * the shapes views said and the stage drew (stage.ts `CanvasShapes`), and
 * the build's measured sizes and each story's window (stage-build.ts).
 *
 * It is what CSS's `contain-intrinsic-size: auto` does, kept past the page:
 * the size a box last rendered at stands over the one written for it. The
 * platform's own is forgotten with the document and reads into no frame of
 * another origin, and `frame-sizing: content-height` (Chromium alone) makes
 * a frame's window as tall as its content, where a story's is its screen.
 */

import {
  type CanvasShapes,
  ENGINES,
  type Engine,
  fileStoryRef,
  saidKey,
  storyWindow,
} from "./stage";
import {
  type BuiltStories,
  type BuiltWidths,
  builtKeys,
  type MediaBuild,
  namesStory,
  storiesHeld,
} from "./stage-build";

/** The engine that measures a build on its machine (agent stage-render.ts `measureBuilt`). */
const MEASURED_BY: Engine = "chromium";

/** Stories one under another, each at its size, and their widest's width (null: none of its own, the view's). */
interface Stacked {
  parts: { h: number; w: number | null }[];
  w: number | null;
}

/** A shape a view reserves. */
export interface ReservedShape extends Stacked {
  /** The view's own engine drew it, from the build that stands: the drawing rests at it. Another engine's may be some px off. */
  own: boolean;
}

/** What a view draws, and in which engine. */
export interface Viewed {
  /** The args a direction sets over the stories. */
  args?: Readonly<Record<string, unknown>> | undefined;
  /** The view's engine; null for a reader that draws nothing (the hub). */
  engine: Engine | null;
  /** `Story` or `file:Story`; none: every one. */
  stories: readonly string[];
  /** The width the view names; null: each story in its own window. */
  width: number | null;
}

/**
 * What a view reserves from its first paint, the first of these known:
 * - the shape a view in its own engine last said at rest, of the build that
 *   stands (`shapes.said`);
 * - each story's size as its build measured it, where that is at the width
 *   asked, or the shape a view in another engine said: with args over the
 *   stories, which may draw them at another size, what the view said first;
 * - each story as the stage last drew it there (`shapes.drawn`).
 *
 * Null where none is known, and the view stands at its viewport's until it
 * draws.
 */
export const reservedShape = (
  media: { build?: MediaBuild; shapes?: CanvasShapes } | null | undefined,
  { args, engine, stories, width }: Viewed
): ReservedShape | null => {
  const build = media?.build;
  const saidBy = (by: Engine): Stacked | null => {
    const said = media?.shapes?.said[saidKey(by, stories, width, args)];
    return said &&
      (build?.state !== "built" ||
        said.built === builtKeys(build.stories, stories))
      ? { parts: [{ h: said.h, w: said.w }], w: said.w }
      : null;
  };
  const own = engine && saidBy(engine);
  if (own) {
    return { ...own, own: true };
  }
  const bare = !args || Object.keys(args).length === 0;
  const measured = builtShape(build, stories, width);
  if (bare && measured) {
    return { ...measured, own: engine === MEASURED_BY };
  }
  const other =
    ENGINES.map(saidBy).find((one) => one !== null) ??
    measured ??
    drawnShape(media?.shapes, stories, width);
  return other && { ...other, own: false };
};

/** The shape of `parts`, one under another: as wide as the widest. */
const stacked = (parts: Stacked["parts"]): Stacked => {
  const widths = parts.flatMap((one) => (one.w === null ? [] : [one.w]));
  return { parts, w: widths.length > 0 ? Math.max(...widths) : null };
};

/** `stories` as build `build` drew them, each in the window it holds for it; null where it measured one of them at none, or at another than `width`. */
const builtShape = (
  build: MediaBuild | undefined,
  stories: readonly string[],
  width: number | null
): Stacked | null => {
  if (build?.state !== "built") {
    return null;
  }
  const parts: Stacked["parts"] = [];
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
): Stacked | null => {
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
