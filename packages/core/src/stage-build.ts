/**
 * A design graph built for the views that only show it: a Preview on a
 * decision page or in a reply's block. The project's own Vite builds the
 * artifact's states files once (`build`, development mode, the stage's own
 * plugins and config, agent stage-host host.ts `buildCanvas`) into a few
 * content-hashed files, which the hub keeps and its preview server answers
 * on the artifact's origin as `immutable`; so every frame after a page's
 * first takes them from the browser's cache. The dev server (`createServer`,
 * hot reload) serves only the design graph a person has open in a panel.
 *
 * Built when the artifact is made or changed and when a page showing it
 * goes out; again when its inputs move while a page showing it is open
 * (the hub's look, hub stage-builds.ts); and before such a page is served
 * when they moved while nobody looked. The daemon keeps what each build
 * read (agent stage-build.ts), so a look answers from its files' stamps
 * without starting the stage.
 */

/**
 * The stage's own route that builds a canvas (`POST`, a
 * {@link CanvasBuildAsk}), answered with a {@link CanvasBuildOutput}: asked
 * by the daemon next to it, never through a preview.
 */
export const BUILD_PATH = "/__cawco/build";

/** What the daemon asks its stage to build: the states files (from the toolchain root), the folder it builds into, and the address its files are served under. */
export interface CanvasBuildAsk {
  /** The address every file of the build is served under, `/` at both ends ({@link builtFilesBase}). */
  base: string;
  files: string[];
  /** The build's folder under the stage's own `.cawco/stage/builds/`: the artifact's id. */
  name: string;
}

/** What a stage's build wrote, from its output folder ({@link CanvasBuildAsk}). */
export interface CanvasBuildOutput {
  /** The canvas page, its scripts and sheets at their built addresses. */
  document: string;
  /** Every file the page loads before any states file: the entry and what it imports, statically. */
  entry: string[];
  /** Every file the build wrote but the page, from its output folder. */
  files: string[];
  /** Every file the build read (absolute): a build whose inputs moved is made again. */
  inputs: string[];
  /** Each states file's stories, by their export names, each with its own files: its chunk, what it imports statically, and their sheets. */
  stories: Record<string, Record<string, string[]>>;
}

/** The daemon's control method that builds a design graph, or answers that the build the hub holds still stands ({@link StageBuild}). */
export const STAGE_BUILD = "stageBuild";

/** What {@link STAGE_BUILD} is asked: the artifact, its states files (from the clone's root), and the build the hub holds of it. */
export interface StageBuild {
  artifact: string;
  files: string[];
  /** The key of the build the hub holds; none when it holds none. */
  have?: string;
}

/** A design graph's build as the hub keeps it and its pages read it. */
export interface StageBuilt {
  /** When it was built, ms since the epoch. */
  at: number;
  /** The canvas page. */
  document: string;
  /** Each file but the page, by its path under {@link builtFilesBase}: its content's hash (sha256, hex) and size. */
  files: Record<string, { hash: string; size: number }>;
  /** The whole build's key: the page's and every file's content. */
  key: string;
  /** How long the build took, ms. */
  ms: number;
  /** Each states file's stories ({@link BuiltStories}). */
  stories: BuiltStories;
}

/**
 * Each states file of a build (from the toolchain root), each of its
 * stories by its export name with its key: the content of the page, the
 * entry's files and the story's own. A Preview loads its stories at their
 * keys, so it loads again only when one of them was built anew.
 */
export type BuiltStories = Record<string, Record<string, string>>;

/** What {@link STAGE_BUILD} answers: the hub's build still stands, a new one, or why none could be made. */
export type StageBuildAnswer =
  { fresh: true } | { built: StageBuilt } | { failed: string };

/** The daemon's control method that reads files of a build the hub doesn't hold yet ({@link StageBuildFilesAsk}). */
export const STAGE_BUILD_FILES = "stageBuildFiles";

/** What {@link STAGE_BUILD_FILES} is asked: files of the artifact's build `key`, by their paths; its states files say whose stage built it. */
export interface StageBuildFilesAsk {
  artifact: string;
  files: string[];
  key: string;
  names: string[];
}

/** What {@link STAGE_BUILD_FILES} answers: each file asked, base64; none of a build the daemon no longer holds. */
export interface StageBuildFiles {
  files: Record<string, string>;
}

/**
 * Where a preview origin answers an artifact's build:
 * `/__cawco/built/<artifact>/f/<file>` its files (immutable),
 * `/__cawco/built/<artifact>/<key>/` its page.
 */
export const BUILT_PATH = "/__cawco/built/";

/** The address a build's files are served under on its artifact's origin. */
export const builtFilesBase = (artifact: string): string =>
  `${BUILT_PATH}${artifact}/f/`;

/**
 * What a decision page's media says of a design graph's build: the one
 * standing (each states file's key and stories), its first still being
 * made, or why none could be made. A build that stands stays shown while a
 * newer one is made, and when one fails.
 */
export type MediaBuild =
  | { state: "built"; stories: BuiltStories }
  | { state: "building" }
  | { state: "failed"; why: string };

/** Each story `stories` names (`Story` or `file:Story`; none: every one) as the build holds it, by its states file, in the build's order. */
const storiesHeld = (
  built: BuiltStories,
  stories: readonly string[]
): { file: string; key: string; story: string }[] =>
  Object.entries(built).flatMap(([file, own]) =>
    Object.entries(own).flatMap(([story, key]) =>
      stories.length === 0 ||
      stories.some((name) => {
        const cut = name.lastIndexOf(":");
        return cut > 0
          ? name.slice(0, cut) === file && name.slice(cut + 1) === story
          : name === story;
      })
        ? [{ file, key, story }]
        : []
    )
  );

/**
 * A Preview's page of a build: on its artifact's origin (`embed`, as the
 * page's media answers it, whose query keeps its `spec`), at the keys of
 * the stories it shows, so it loads again only when one of them was built
 * anew; `by=embed`, the states files that hold them, a `story` per name and
 * the width it names. Null where the build holds no story it names.
 */
export const builtUrl = (
  embed: string,
  artifact: string,
  built: BuiltStories,
  stories: readonly string[],
  width: number | null
): string | null => {
  const held = storiesHeld(built, stories);
  if (held.length === 0) {
    return null;
  }
  const url = new URL(embed);
  url.pathname = `${BUILT_PATH}${artifact}/${held.map((one) => one.key).join(".")}/`;
  url.searchParams.set("by", "embed");
  url.searchParams.delete("file");
  for (const file of new Set(held.map((one) => one.file))) {
    url.searchParams.append("file", file);
  }
  url.searchParams.delete("story");
  for (const one of stories) {
    url.searchParams.append("story", one);
  }
  if (width === null) {
    url.searchParams.delete("width");
  } else {
    url.searchParams.set("width", String(width));
  }
  return url.href;
};
