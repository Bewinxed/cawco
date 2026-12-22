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
  fileStoryRef,
  saidKey,
  storyWindow,
  viewerSays,
} from "./stage";
import {
  type BuiltForPage,
  type BuiltStories,
  type BuiltWidths,
  builtKeys,
  type MediaBuild,
  namesStory,
  storiesHeld,
} from "./stage-build";

/** Who measures a build: its machine's Chromium (agent stage-render.ts `measureBuilt`). */
const MEASURED_BY = viewerSays({
  engine: "chromium",
  pointer: "fine",
  ratio: 1,
  text: "16",
});

/** Stories one under another, each at its size, and their widest's width (null: none of its own, the view's). */
interface Stacked {
  parts: { h: number; w: number | null }[];
  w: number | null;
}

/** A shape a view reserves. */
export interface ReservedShape extends Stacked {
  /** A viewer named alike drew it, from the build that stands; another's may be some px off. */
  own: boolean;
}

/** What a view draws, and in what. */
export interface Viewed {
  /** The args a direction sets over the stories. */
  args?: Readonly<Record<string, unknown>> | undefined;
  /** Who draws it (stage.ts `viewerSays`); null for a reader that draws nothing (the hub), answered as the build's own machine. */
  by: string | null;
  /** `Story` or `file:Story`; none: every one. */
  stories: readonly string[];
  /** The width the view names; null: each story in its own window. */
  width: number | null;
}

/** Whether viewer `a` is nearer `to` than `b` is: alike in the first part they differ in, the part that changes a size the most first. */
const nearer = (to: string, a: string, b: string): boolean => {
  const [want, mine, other] = [to, a, b].map((one) => one.split(" "));
  const at = want?.findIndex(
    (part, index) => (mine?.[index] === part) !== (other?.[index] === part)
  );
  return at !== undefined && at >= 0 && mine?.[at] === want?.[at];
};

/**
 * What a view reserves from its first paint, while it waits for its stories
 * to say their size: what they say stands from then on, whatever this was.
 * The size the nearest viewer to this one last drew them at from the build
 * that stands ({@link nearer}): a view's, as it said it (`shapes.said`), or
 * the build's machine's, where that is at the width asked and no args stand
 * over the stories, which may draw them at another. Else as the build
 * measured them without those args, else each as the stage last drew it
 * there (`shapes.drawn`). Null where none is known, and the view stands at
 * its viewport's until it draws.
 */
export const reservedShape = (
  media: { build?: MediaBuild; shapes?: CanvasShapes } | null | undefined,
  { args, by, stories, width }: Viewed
): ReservedShape | null => {
  const build = media?.build;
  const measured = builtShape(build, stories, width);
  const bare = !args || Object.keys(args).length === 0;
  const viewer = by ?? MEASURED_BY;
  let best = bare && measured ? { by: MEASURED_BY, shape: measured } : null;
  for (const [key, said] of Object.entries(media?.shapes?.said ?? {})) {
    if (
      key === saidKey(said.by, stories, width, args) &&
      (build?.state !== "built" ||
        said.built === builtKeys(build.stories, stories)) &&
      // This viewer's own over the machine's that is named alike: it is the later word.
      (!best || said.by === viewer || nearer(viewer, said.by, best.by))
    ) {
      best = {
        by: said.by,
        shape: { parts: [{ h: said.h, w: said.w }], w: said.w },
      };
    }
  }
  const shape =
    best?.shape ?? measured ?? drawnShape(media?.shapes, stories, width);
  return shape && { ...shape, own: best?.by === viewer };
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

/** Stories a view draws at one width, one under another, in a document of a build (stage-build.ts `builtUrl`); or one story, drawn in the page itself. */
export interface StoryRun {
  /** Drawn in the page's own document. */
  inPage: boolean;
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
 * story, the graph's own (stage.ts `storyWindow`). A story of a states file
 * that seeds state has a document of its own: two there would share what
 * they seed. So has one the page draws in itself (`inPage`, each as
 * `file:Story`), whose run is itself.
 */
export function storyRuns(
  build: { page?: BuiltForPage; stories: BuiltStories; widths?: BuiltWidths },
  stories: readonly string[],
  width: number | null,
  inPage: readonly string[] = []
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
  /** The run the next story may join. */
  let run: StoryRun | undefined;
  for (const { file, key, story } of new Set(drawn)) {
    const across = width ?? storyWindow(build.widths?.[file]?.[story]);
    const ref = fileStoryRef(file, story);
    const here = inPage.includes(ref);
    const alone = here || !!build.page?.seeds.includes(file);
    if (alone || run?.width !== across) {
      run = { inPage: here, keys: [], stories: [], width: across };
      runs.push(run);
    }
    run.keys.push(key);
    run.stories.push(ref);
    if (alone) {
      run = undefined;
    }
  }
  return runs;
}

/** The names of `stories` that `build` holds no story by. */
export const storiesMissing = (
  build: { stories: BuiltStories },
  stories: readonly string[]
): string[] =>
  stories.filter((name) => storiesHeld(build.stories, [name]).length === 0);
