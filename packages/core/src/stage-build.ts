/**
 * A design graph built once and drawn from that build wherever a person
 * sees it: its graph in a panel ({@link BuiltCanvas}), a Preview on a
 * decision page or in a reply's block. The project's own Vite builds the
 * artifact's states files (`build`, development mode, the stage's own
 * plugins and config, agent stage-host host.ts `buildCanvas`) into a few
 * content-hashed files, which the hub keeps and its preview server answers
 * on the artifact's origin as `immutable`; so every frame after a page's
 * first takes them from the browser's cache, and opening one starts no
 * compiler. The dev server (`createServer`, hot reload) is for a design
 * being edited: Tune, and an edit made while its panel is open.
 *
 * Built as its agent works: when the artifact is made, changed or read,
 * when a page showing it goes out, and as a turn in its workspace ends. A
 * view of it only looks ({@link StageBuild} `look`): the daemon keeps what
 * each build read (agent stage-build.ts) and answers whether an edit has
 * moved any of it, off the files alone, so opening a design starts no
 * stage; an edit found so, as it is open, is built then. Its files go once nothing
 * can show them: the hub's and the machine's both when the artifact is
 * deleted ({@link STAGE_BUILD_DROP}), the machine's with its workspace when
 * that retires; the last build stands while the artifact lives.
 *
 * The daemon's reader (agent stage-render.ts: render reports, pictures,
 * layout and measured moves) stays on the live stage. It is the agent's
 * editing view, the design's own rule for which view gets the dev server:
 * it follows each save through Vite's hot update in under a second, where a
 * build of the calls page takes 9 to 10 s; and it reads any states files an
 * agent names, with or without an artifact to key a build.
 */

import { isRecord } from "./is-record";
import type { SectionPlan } from "./section-plan";

/** What the daemon asks a build's process for (agent stage-host host.ts `answerBuild`): the states files (from the toolchain root), the folder it builds into, and the address its files are served under. */
export interface CanvasBuildAsk {
  /** The address every file of the build is served under, `/` at both ends ({@link builtFilesBase}). */
  base: string;
  files: string[];
  /** The build's folder under the stage's own `.cawco/stage/builds/`: the artifact's id. */
  name: string;
}

/** The interface between CawCo's canvas and a build's width document, by number: a canvas draws the builds of the number it knows, and any other is made again. */
export const CANVAS_CONTRACT = 1;

/**
 * What a design graph is drawn from without its stage: the project's part
 * of the canvas alone. The canvas page itself (the graph's states, widths,
 * guides and messages, agent canvas/built.ts) is CawCo's, served by the
 * preview server at its current version, so a build as old as its design
 * still opens in the graph of today.
 */
export interface BuiltCanvas {
  contract: number;
  /** The page of a width's document (agent canvas/frame-doc.ts), its entry handing the canvas the adapter, the app's styles and each states file. */
  document: string;
  /** What each states file's load needs at once, by its file, and what every one stands on: asked for as the canvas page is served, so its document waits on one round of requests. */
  loads: { ground: string[]; sections: Record<string, string[]> };
  /** Each states file's plan (section-plan.ts), which names its section before it loads. */
  plans: Record<string, SectionPlan>;
  /** The toolchain root it was built at. */
  root: string;
  /** The file holding each states file's sheet with its components' props (stage.ts `SheetRead`), by the states file. */
  sheets: Record<string, string>;
}

/** What a stage's build wrote, from its output folder ({@link CanvasBuildAsk}). */
export interface CanvasBuildOutput {
  /** What the design graph is drawn from. */
  canvas: BuiltCanvas;
  /** The canvas page, its scripts and sheets at their built addresses. */
  document: string;
  /** Every file the build wrote but the page, from its output folder. */
  files: string[];
  /** Every file the build read (absolute): a build whose inputs moved is made again. */
  inputs: string[];
  /** What a page draws the stories in itself by. */
  page: BuiltForPage;
  /** Every file all its stories stand on, whichever one is drawn: the app's global styles and its preview file. */
  shared: string[];
  /** What its stories' stylesheets do to one another's drawings in one document. */
  sheets: BuiltSheets;
  /** Each states file's stories, by their export names, each with its own files: its chunk, what it imports statically, and their sheets. */
  stories: Record<string, Record<string, string[]>>;
  /** The window each states file's stories are laid out in (stage.ts `storyWindow`). */
  widths: Record<string, Record<string, number>>;
}

/** What a stage's build of a design folder wrote (stage.ts `designOf`): its own pages, which no story or state is read from. */
export interface PagesBuildOutput {
  /** Every file the build wrote but its pages, from its output folder. */
  files: string[];
  /** Every file it was built from (absolute): the folder's, but what an install or a stage makes there. */
  inputs: string[];
  /** Each page's document, its scripts and sheets at their built addresses, by its file. */
  pages: Record<string, string>;
}

/** The daemon's control method that builds a design graph, or answers that the build the hub holds still stands ({@link StageBuild}). */
export const STAGE_BUILD = "stageBuild";

/** What {@link STAGE_BUILD} is asked: the artifact, its states files (from the clone's root), and the build the hub holds of it. */
export interface StageBuild {
  artifact: string;
  /** Built only where a file it was built from has moved, or, where its last build failed for its code, where anything was written in its folder since: build `have`, or that failure, stands else, whichever version of CawCo made it. What a turn's end asks of every design its session has. */
  edited?: true;
  files: string[];
  /** The key of the build the hub holds; none when it holds none. */
  have?: string;
  /** A view's look, which builds nothing: whether build `have` still draws the design's files as they are, or they have `moved`. */
  look?: true;
  /** A build nobody waits on (hub design-backfill.ts): it takes its turn in the machine's heavy-work line (heavy-slots.ts) and is made at the lowest priority, answered `busy`, nothing built, when no turn came. With `read`, a read behind such a build: made at once, and work done in what the machine has to spare goes on beside it (agent spare-turns.ts `waitedOn`). */
  quiet?: true;
  /** Asks build `have` with these of its stories (`file:Story`) read at rest: drawn now where they aren't yet ({@link storiesUnread}), and the build answered with what each read came to ({@link StageBuilt} `sizes`, `threw`, `unreadable`), one that threw drawn again; `fresh` where another build stands on its machine. */
  read?: string[];
  /** Asks build `have` which of these of its stories (`file:Story`) draw the same whichever stood before ({@link StageBuilt} `steady`), found where they aren't known: minutes on a busy machine, so nobody waits on it. Done in what the machine has to spare (agent spare-turns.ts); `quiet`, for no view of the design, and so never on its battery. `busy` where no turn for it came. With a `read` of none, which a CawCo older than 2026-12-27 answers with the build as it stands. */
  steady?: string[];
}

/** A design graph's build as the hub keeps it and its pages read it. */
export interface StageBuilt {
  /** When it was built, ms since the epoch. */
  at: number;
  /** What its design graph is drawn from; none in a build kept from before it was written, whose graph its stage draws until it is made again. */
  canvas?: BuiltCanvas;
  /** The canvas page. */
  document: string;
  /** Each file but the page, by its path under {@link builtFilesBase}: its content's hash (sha256, hex) and size. */
  files: Record<string, { hash: string; size: number }>;
  /** The whole build's key: the stage host that made it, the page's and every file's content. */
  key: string;
  /** How long the build took, ms. */
  ms: number;
  /** What a page draws its stories in itself by; none in a build kept from before it was written, whose stories stand in frames. */
  page?: BuiltForPage;
  /** A design folder's build: each page's document, by its file; none of states files. */
  pages?: Record<string, string>;
  /** What its stories' stylesheets do to one another's drawings in one document; none in a build kept from before it was written, whose stories share none. */
  sheets?: BuiltSheets;
  /** Each story read at rest, as its build draws it ({@link BuiltSizes}): the stories a view was asked to show, read by name after the build is answered ({@link StageBuild} `read`). A story with none is unread, threw, or is `unreadable`. */
  sizes?: BuiltSizes;
  /** Whether each story (`file:Story`) of its graph draws the same whichever of them stood in its document before ({@link StorySteady}); one it doesn't name isn't known to, and is given a document of its own. */
  steady?: Record<string, StorySteady>;
  /** Each states file's stories ({@link BuiltStories}). */
  stories: BuiltStories;
  /** What each story (`file:Story`) that threw as a browser read it threw, in the error's own words. One read by a CawCo older than 2026-12-27 is among the `unreadable` instead. */
  threw?: Record<string, string>;
  /** The stories (`file:Story`) a browser read and got no size of: one that said none in time, or whose crop names nothing it draws. Not read again in this build. */
  unreadable?: string[];
  /** On a build kept before 2026-12-25 alone: the stories asked for that got no size, whether a browser read them or its machine had none. Unread by {@link storiesUnread}, so each is read once more (hub stage-builds.ts `readAsked`) and then has a size or is `unreadable`. */
  unsized?: string[];
  /** The window each story is laid out in ({@link BuiltWidths}). None in a build kept before it was written. */
  widths?: BuiltWidths;
}

/**
 * Each story's size as its build draws it in its own window, cropped
 * (core stage.ts `StoryCrop`), measured once on its machine: by states file,
 * then story. What every view of the story stands at from its first paint
 * (reserved-shape.ts `reservedShape`): a page, a quick pick and a reply's
 * design are the person's only once the stories they show are read (hub
 * stage-builds.ts `standing`), so none changes in front of them.
 */
export type BuiltSizes = Record<string, Record<string, BuiltSize>>;

/**
 * What a page needs of a build to draw its stories in its own document
 * (agent canvas/mount.ts `mountStory`), and what its states files say of a
 * story that keeps one in a window of its own.
 */
export interface BuiltForPage {
  /** Whether its files work loaded from another origin than the page's: it starts no worker and reads nothing else a browser gives the page's own origin alone. None in a build kept from before this was written: they are loaded from the page's own. */
  anyOrigin?: boolean;
  /** The file that exports `mountStory`, by its path under {@link builtFilesBase}. */
  mount: string;
  /** Each story whose `parameters` name a viewport, as `file:Story`: a whole screen, or a layout judged at a width. */
  screens: string[];
  /** Each states file that seeds state (`beforeEach`, `loaders`): two of its stories in one document write over each other's. */
  seeds: string[];
}

/**
 * What a stylesheet reaches past the component it was written for, as its
 * compiled text says (agent stage-host css-reach.ts). A mark is what a
 * selector names of its component: a class, an id, an attribute or a tag of
 * its own, or a custom property a rule sets.
 */
export interface BuiltSheet {
  /** Each rule's marks, all of which an element stands among where it hits; one with none hits any element there is. */
  hits: string[][];
  /** The cascade layers it names, in order: a document takes each layer's place from the sheet that names it first. */
  layers: string[];
  /** The marks it speaks of, and the custom properties it reads: what another sheet's rule may hit by. Empty for a sheet every story of its build loads: what a rule does through it is weighed as it is built. */
  marks: string[];
  /** What it gives a name the document holds one of (keyframes, a font family, a registered property), by the name: a hash of what it gives it. */
  names: Record<string, string>;
}

/** What a build's stylesheets do to one story of it, each by its key. */
interface StorySheets {
  /** Those it doesn't load that would hit its drawing: some rule's marks are all said in the story's own code or its own sheets. */
  hitBy: string[];
  /** Those it loads, at once or later on a press, the ones every story loads first. */
  loads: string[];
}

/** The stylesheets of a build by their source's key, one source the same in every build of its workspace, and what they do to each story, by its states file. */
export interface BuiltSheets {
  read: Record<string, BuiltSheet>;
  stories: Record<string, Record<string, StorySheets>>;
}

/** A story's drawn size, CSS px, laid out in its own window ({@link BuiltWidths}). */
export interface BuiltSize {
  /** Whether the person meets something of it at rest that its window places, not where it stands: in the top layer, fixed, or portalled out of it, and seen there or taking presses (agent canvas/layers.ts `standsOverPage`), as an open menu's, sheet's or dialog's layer is and an empty toast region isn't. None in a size read before this was written: unknown, never "no". */
  floats?: boolean;
  h: number;
  /** The rules its scripts put in the document at rest that hit any element there is (a CSS-in-JS library's global styles, a `<style>` it draws), as a hash of them: "" for none. Two stories share a document where theirs are the same. None in a size read before this was written: unknown, never "none". */
  restyles?: string;
  /** Whether what the person types in a field beside it arrives whole: typed by the browser itself, past where CawCo's own part of a page ends (house-edge.ts), as its build is read. False for one whose listener cancels it on the window or the document in capture, or that takes the focus back. None in a size read before this was written: unknown, never "yes". */
  typable?: boolean;
  w: number | null;
}

/**
 * The window each story is laid out in, px across, as its graph lays it out
 * (stage.ts `storyWindow`), by states file then story; null only in a build
 * made before every story had one, for a story that named none.
 */
export type BuiltWidths = Record<string, Record<string, number | null>>;

/**
 * Whether a story draws the same whichever of its build's stories stood in
 * its document before it, found by drawing them so (agent stage-steady.ts):
 * `true`, or how it was found not to (`apart`), and the story it was drawn
 * `after`.
 */
export type StorySteady = true | { after?: string; apart: string };

/**
 * Each states file of a build (from the toolchain root), each of its
 * stories by its export name with its key: the stage host that made it, the
 * files every story stands on and the story's own. A Preview loads its stories at their
 * keys, so it loads again only when one of them was built anew.
 */
export type BuiltStories = Record<string, Record<string, string>>;

/**
 * What {@link STAGE_BUILD} answers: the hub's build still stands, its files
 * have `moved` from what it was built from (a `look`'s answer alone, naming
 * how they stand now, so two looks that differ had an edit between them), a
 * new one, why none could be made (`inCode`, where the design's own code is
 * why: said by the machine alone, so a failure that doesn't say it, an older
 * agent's among them, is never told a session as its code's; `routeless`,
 * said by an agent older than 2026-12-26 alone, which builds no Astro or Nuxt
 * project: it is asked again once it is updated), or
 * that its tree no longer stands on the machine or is being put away
 * (`gone`: its workspace or stage clone retired), which a look never cuts or
 * brings back: the hub's last build stands, as for a machine away.
 */
export type StageBuildAnswer =
  | { fresh: true }
  | { moved: string }
  | { busy: true }
  | { built: StageBuilt }
  | { failed: string; inCode?: true; routeless?: true }
  | { gone: string };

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

/** The daemon's control method that removes an artifact's build from its machine ({@link StageBuildDrop}), never waking a stage: asked as the artifact is deleted. */
export const STAGE_BUILD_DROP = "stageBuildDrop";

/** What {@link STAGE_BUILD_DROP} is asked: the artifact, and its states files (from the clone's root), which say whose stage built it. */
export interface StageBuildDrop {
  artifact: string;
  files: string[];
}

/** What {@link STAGE_BUILD_DROP} answers: whether a build of it stood on the machine and is gone now. */
export interface StageBuildDropped {
  dropped: boolean;
}

/**
 * Where a preview origin answers an artifact's build:
 * `/__cawco/built/<artifact>/f/<file>` its files (immutable),
 * `/__cawco/built/<artifact>/<key>/` its page.
 */
export const BUILT_PATH = "/__cawco/built/";

/** The address a build's files are served under on its artifact's origin, and on that of a page that shows it. */
export const builtFilesBase = (artifact: string): string =>
  `${BUILT_PATH}${artifact}/f/`;

/**
 * What a decision page's media says of a design graph's build: the one
 * standing (each states file's key and stories), its first still being
 * made, or why none could be made. A build that stands stays shown while a
 * newer one is made, and when one fails.
 */
export type MediaBuild =
  | {
      page?: BuiltForPage;
      sizes?: BuiltSizes;
      state: "built";
      stories: BuiltStories;
      widths?: BuiltWidths;
    }
  | { state: "building" }
  | { state: "failed"; why: string };

/** Each story `stories` names (`Story` or `file:Story`; none: every one) as the build holds it, by its states file, in the build's order. */
export const storiesHeld = (
  built: BuiltStories,
  stories: readonly string[]
): { file: string; key: string; story: string }[] =>
  Object.entries(built).flatMap(([file, own]) =>
    Object.entries(own).flatMap(([story, key]) =>
      stories.length === 0 ||
      stories.some((name) => namesStory(name, file, story))
        ? [{ file, key, story }]
        : []
    )
  );

/** Each story `stories` names (none: every one) that `built` holds and that was never read at rest: neither sized, nor known to throw, nor `unreadable`. Each as `file:Story`. */
export const storiesUnread = (
  built: Pick<StageBuilt, "sizes" | "stories" | "threw" | "unreadable">,
  stories: readonly string[]
): string[] =>
  storiesHeld(built.stories, stories).flatMap(({ file, story }) => {
    const ref = `${file}:${story}`;
    return built.sizes?.[file]?.[story] ||
      built.threw?.[ref] !== undefined ||
      built.unreadable?.includes(ref)
      ? []
      : [ref];
  });

/** The stories of `steady` that may follow one another in one document, each as `file:Story`. */
export const storiesSteady = (steady: StageBuilt["steady"]): string[] =>
  Object.entries(steady ?? {}).flatMap(([ref, is]) =>
    is === true ? [ref] : []
  );

/** The build a view of `stories` draws them from, as a shape it says names it (core stage.ts `SaidShape`): their keys in it, so a story built anew keeps nothing its old one said. */
export const builtKeys = (
  built: BuiltStories,
  stories: readonly string[]
): string =>
  storiesHeld(built, stories)
    .map((one) => one.key)
    .join(".");

/** Whether `name` (`Story`, or `file:Story`) names story `story` of states file `file`. */
export const namesStory = (
  name: string,
  file: string,
  story: string
): boolean => {
  const cut = name.lastIndexOf(":");
  return cut > 0
    ? name.slice(0, cut) === file && name.slice(cut + 1) === story
    : name === story;
};

/** What one document of a build draws: stories one under another, laid out `width` px wide, with the args a direction sets over each. */
export interface BuiltDrawing {
  /** The values its story may answer the design's pick with (stage.ts `answersOf`): it is handed `answer(value)`. None for a design picked any other way. */
  answers?: readonly string[] | undefined;
  args?: Readonly<Record<string, unknown>> | undefined;
  /** Each as `file:Story`, in order. */
  stories: readonly string[];
  width: number;
}

/**
 * The address of a build's page drawing `drawing`: on its artifact's origin
 * (`embed`, as a view's media answers it), at the keys of the stories it
 * draws (`keys`), so a frame loads again only when one of them was built
 * anew.
 *
 * `by=embed` and each states file (`file`) are read by the builds the hub
 * keeps from before 2026-12-22 alone, whose page is the canvas page's: a
 * design keeps showing its last build once its workspace has retired, and
 * that one is never made again. They go once the hub keeps none.
 */
export const builtUrl = (
  embed: string,
  artifact: string,
  keys: readonly string[],
  { answers, args, stories, width }: BuiltDrawing
): string => {
  const url = new URL(`${BUILT_PATH}${artifact}/${keys.join(".")}/`, embed);
  for (const one of stories) {
    url.searchParams.append("story", one);
  }
  url.searchParams.set("width", String(width));
  url.searchParams.set("by", "embed");
  for (const file of new Set(
    stories.map((one) => one.slice(0, one.lastIndexOf(":")))
  )) {
    url.searchParams.append("file", file);
  }
  if (args && Object.keys(args).length > 0) {
    url.searchParams.set("args", JSON.stringify(args));
  }
  for (const one of answers ?? []) {
    url.searchParams.append("answer", one);
  }
  return url.href;
};

/** What a build's page is asked to draw, read back off its address's query ({@link builtUrl}); null where it names no story or no width. */
export function drawingAsked(search: string): BuiltDrawing | null {
  const query = new URLSearchParams(search);
  const stories = query.getAll("story");
  const width = Number(query.get("width"));
  if (stories.length === 0 || !(width > 0)) {
    return null;
  }
  let args: unknown;
  try {
    args = JSON.parse(query.get("args") ?? "null");
  } catch {
    // Args that don't read set none.
  }
  const answers = query.getAll("answer");
  return {
    stories,
    width,
    ...(isRecord(args) ? { args } : {}),
    ...(answers.length > 0 ? { answers } : {}),
  };
}
