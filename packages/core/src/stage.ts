/**
 * Live components (Projects spec D29, `2026-10-16-live-components.md`): a
 * component exists once, as the project's real file, and its states file is
 * a CSF 3 story file beside it (`Who.stories.ts`), or at the same path in
 * the folder a project keeps its mock files in outside git (ui-mocks.ts).
 * One stage per workspace's
 * Vite root runs the project's own dev toolchain inside the workspace's
 * boundary with CawCo's plugin added (agent `stage.ts`, `stage-host/`), and
 * serves the design graph at {@link CANVAS_PATH}: every story mounted
 * live in every interaction state its CSS reaches; the hub shows it as a
 * `component` artifact through the workspace's port preview. These are the shapes every hop speaks: the
 * daemon's answer to {@link STAGE_ENSURE}, the {@link StageFrame} it sends on
 * each change, and the state the hub keeps in the sheet's doc (`meta.stage`).
 * A workspace preview's server ({@link ServeSpec}) runs on the same
 * supervision, and its preview's doc keeps its state the same way.
 */

import { canonicalJson } from "./canonical-json";
import { type CanvasDial, canvasDialsOf } from "./canvas-dial";
import { everyOf } from "./every-of";
import type { LayoutBox, LayoutRead } from "./layout-guides";
import type {
  PreviewDown,
  PreviewSource,
  PreviewUnavailable,
  ServerBack,
} from "./preview/protocol";
import { FRAMED_PARAM } from "./preview/routes";
import type { SectionPlan } from "./section-plan";
import type { MediaBuild } from "./stage-build";
import type { PartRead } from "./stage-graph";
import type { MeasureAsk, MeasureRead } from "./stage-measure";
import type { TuneKeep, TuneWritten } from "./stage-tune";
import { withoutUndefined } from "./without-undefined";
import { workspaceIdKindOf } from "./workspace-id";

/**
 * The frameworks a stage mounts a component with, each with its own adapter
 * (stage-host host.ts). The daemon hands its host those the project has
 * (agent stage.ts, `CAWCO_STAGE_FRAMEWORKS`), and each story is drawn by its
 * component's own (stage-host frameworks.ts).
 */
const STAGE_FRAMEWORKS = ["svelte", "vue", "react", "solid", "preact"] as const;
export type StageFramework = (typeof STAGE_FRAMEWORKS)[number];
/** `value` as one of the {@link StageFramework}s, or undefined when it is none. */
export const stageFrameworkOf = (value: unknown): StageFramework | undefined =>
  STAGE_FRAMEWORKS.find((one) => one === value);

/**
 * Where a stage serves a design graph: `?file=<states file, from the
 * toolchain root>`, once per section, and `spec=<CanvasSpec JSON>`. Outside
 * the hub's own `/__cawco/`, after Vite's `/@vite/`.
 */
export const CANVAS_PATH = "/@cawco/canvas";

/**
 * Where a stage serves a canvas page's modules, at its generation:
 * `/@cawco/m/<key>/<the module's own address>` (stage-host host.ts
 * `serveKeyed`). A page's stack names a module there; its place in the
 * project is the address after the key.
 */
export const MODULES_PATH = "/@cawco/m/";

/** A keyed module's address as its own: `/@cawco/m/<key>/src/A.svelte` is `/src/A.svelte`; any other as it is. */
export const unkeyedPath = (path: string): string => {
  if (!path.startsWith(MODULES_PATH)) {
    return path;
  }
  const cut = path.indexOf("/", MODULES_PATH.length);
  return cut === -1 ? path : path.slice(cut);
};

/** A states file's `.stories.<ext>`. */
const STORIES_EXT = /\.stories\.[cm]?[jt]sx?$/u;

/**
 * A section's name in plain words: its states file's `title` (its last
 * part: Storybook's `Kit/Badge` is a Badge in the Kit group), else the
 * component's name, else the file's without `.stories.<ext>`.
 */
export const sectionName = (
  title: string | null,
  component: string | null,
  file: string
): string =>
  title?.split("/").at(-1)?.trim() ||
  component ||
  (file.split("/").at(-1) ?? file).replace(STORIES_EXT, "");

/**
 * A canvas framed by a view that only shows it (a build's page in a
 * Preview, agent canvas/preview-page.ts; a drawn canvas on a decision page):
 * the message it posts to the page holding it, `{ type, height, width }` in
 * CSS px, so its frame is as big as what it draws, with how a build's
 * stories stand ({@link EmbedStands}).
 */
export const CANVAS_EMBED_SIZE = "cawco:embed-size";

/**
 * A build's story mounted, its play about to run (agent canvas/mount.ts):
 * the message its page posts to the page holding it, `{ type }`. It says its
 * shape once the play has landed, which takes frames, and a browser draws a
 * frame out of view none: so its view keeps its cover on, and lets the
 * page's next frame boot.
 */
export const CANVAS_EMBED_PLAYING = "cawco:embed-playing";

/**
 * A design's pick answered in its one live story ({@link answersOf}): the
 * message the page drawing it (a build's, the design graph's stage) posts to
 * the page holding it as the story calls `answer`, `{ type, value }`. The
 * page runs its agent's own code, so the word alone picks nothing: the
 * dashboard takes it for the person's only where the browser says they
 * pressed in that frame (dashboard platform/frame-press.ts).
 */
export const STORY_ANSWER = "cawco:answer";

/**
 * How a build's stories stand as their page says its shape. Until they rest
 * it is the shape their entrance ends at, whatever it passes through:
 * - `mounted`: mounted and laid out with their fonts. A Preview shows them
 *   from here where that is the size it remembers;
 * - `steady`: their pictures in, and a frame drawn in which nothing moved
 *   that shape: they rest at it, their entrance still to play or playing;
 * - `arriving`: whether they rest at it can't be told: the browser draws no
 *   frame of them out of view, or they still lay themselves out;
 * - `rest`: settled, before the person acted in them: the one shape kept for
 *   the next Preview's first paint ({@link CanvasShapes});
 * - `moved`: as they lay out since the person acted in them.
 */
export const EMBED_STANDS = [
  "mounted",
  "steady",
  "arriving",
  "rest",
  "moved",
] as const;
export type EmbedStands = (typeof EMBED_STANDS)[number];

/**
 * A whole screen framed by another page (a decision page's Preview of a dev
 * server's or a folder's preview): the message its overlay posts to the page
 * holding it, `{ type }`, once, when the page has loaded and shows something
 * of its own (a word, a picture, a drawing): its app has mounted. Its Preview
 * holds the page's turn until then (dashboard decisions host embed-turns.ts),
 * so the next screen loads only once this one has painted.
 */
export const EMBED_DRAWN = "cawco:embed-drawn";

/**
 * A whole screen framed by another page that shows nothing of its own yet
 * while its server is still sending it the code and files it loads (a
 * script, a module, a style sheet, a font, a picture: never its own data
 * calls, a `fetch` or an XHR): the message its overlay posts to the page
 * holding it, `{ type }`, at most once a second while they arrive, until
 * {@link EMBED_DRAWN}. A dev server woken from sleep answers the document at
 * once and compiles the app's modules as the page asks for them, for tens
 * of seconds on a cold start; its Preview counts its 30 s for a page that
 * shows nothing from the last of these, so a page still arriving is still
 * opening, never one that "showed nothing" (dashboard decisions host
 * Preview.svelte `DRAW_MS`).
 */
export const EMBED_ARRIVING = "cawco:embed-arriving";

/**
 * A framed page's overlay is there: the message it posts to the page holding
 * it, `{ type }`, carrying nothing, as each document of the frame starts and
 * before anything else it says ({@link EMBED_DRAWN} among them). A Preview
 * hears it as a new document in its frame (a dev server's reload after an
 * edit or a restart, the app's own reload), which shows nothing of its own
 * until its overlay says {@link EMBED_DRAWN} again.
 */
export const EMBEDDED = "cawco:embedded";

/**
 * A decision page's Preview of a page, which stands on its own origin, apart
 * from the decision page's (hub artifact-documents.ts `storedPiece`), asks
 * the page's overlay how it is laid out: `{ type }`, to its frame, as the
 * frame loads. Its overlay answers {@link PAGE_EMBED_LAID} to the origin
 * that asked, and again as it moves.
 */
export const PAGE_EMBED_MEASURE = "cawco:page-measure";

/**
 * A framed page's layout, its overlay's answer to {@link PAGE_EMBED_MEASURE}:
 * `{ type, height, above, below }`, its document's height in CSS px and
 * whether more of it is above or below what its frame shows, told again as
 * any of them moves. Its Preview stands as tall as it (under the media cap)
 * and fades the edge more stands past.
 */
export const PAGE_EMBED_LAID = "cawco:page-laid";

/**
 * A canvas embed that can't draw what its Preview names, in place of its
 * shape: `{ type, why }`, why in plain words (a story that threw as it
 * mounted, a states file that didn't load). The Preview says it in its own
 * place, so it never stands as an empty frame (dashboard decisions host
 * Preview.svelte).
 */
export const CANVAS_EMBED_FAILED = "cawco:embed-failed";

/**
 * A canvas frame's pane put away (`away: true`) or brought back
 * (`away: false`), `{ type, away }`: the message the page holding the frame
 * posts it, from the dashboard's own pane-away path (motion/rest.ts
 * `holdSkipped`), relayed by a decision page to its Previews. A canvas holds
 * its stories' animation-frame callbacks while away (agent canvas runtime):
 * WebKit runs a frame's rAF at full rate under a `content-visibility:
 * hidden` pane (1,245 a 20 s, where Chromium runs none), and nothing in
 * the frame can tell it is skipped.
 */
export const CANVAS_AWAY = "cawco:away";

/** A canvas embed's shape as it said it (`CANVAS_EMBED_SIZE`), CSS px: its height, and its widest story's width (null where none says one). */
export interface EmbedShape {
  h: number;
  w: number | null;
}

/**
 * What draws a view, as far as it changes how big a story is, each part
 * after the one that changes it more ({@link viewerSays}):
 * - `pointer`: a finger's rules, larger text and controls among them, are
 *   asked by `pointer: coarse` (this dashboard's own body is 17px under
 *   one and 16px on a desk);
 * - `text`: the browser's own text size, px, and iOS's where the person set
 *   it (Dynamic Type), which a page set in `rem` or the system's face follows;
 * - `engine`: its faces' metrics and its form controls;
 * - `ratio`: device pixels a CSS px, which a hairline is rounded to.
 *
 * What it leaves out (the machine's own faces, a browser's own setting) is
 * found when the story says its size, which stands over any remembered.
 */
export interface Viewer {
  engine: string;
  pointer: "coarse" | "fine";
  ratio: number;
  text: string;
}

/** Viewer `of` as a shape names who drew it. */
export const viewerSays = ({ engine, pointer, ratio, text }: Viewer): string =>
  `${pointer} ${text} ${engine} ${ratio}`;

/** A shape a view heard its stories say at rest: who drew them ({@link viewerSays}), and the build it drew them from, by their keys in it ({@link CanvasShapes}). */
export interface SaidShape extends EmbedShape {
  built: string;
  by: string;
}

/**
 * A design graph's shapes as a decision page's media carries them, so a
 * Preview's skeleton stands at its picture's own shape from its first paint
 * (dashboard decisions host Preview.svelte):
 * - `said`: what an embed of it said at rest, by who drew it, the
 *   stories its Preview names and the width it names ({@link saidKey}), as a
 *   Preview heard it and told beside its page
 *   (`/__cawco/page/<page>/shape`);
 * - `drawn`: each story's rest frame as the stage's render report has it,
 *   for a Preview no embed has said yet.
 */
export interface CanvasShapes {
  drawn: Record<string, { h: number; w: number }>;
  said: Record<string, SaidShape>;
}

/**
 * An artifact a decision page's Canvas or Preview names, as the hub serves it
 * in the page (`cawco-media`, hub server.ts `program`) and the page reads it
 * (dashboard decisions host page.svelte.ts `takeServed`, which drops a whole
 * media script that doesn't parse); null when it is gone.
 */
export type DecisionMedia = {
  /** A dev server's preview or a sheet: the address of the origin the hub opened for it. */
  embed?: string;
  /** Why the hub opened no origin for it as it served the page (every preview port in use), in its words (hub preview-ports.ts, `preview-ports-taken`). */
  unopened?: string;
  /** The version the page draws: the artifact's newest, a next version its owner's panel has not opened yet included (hub artifacts service `newestVersion`). */
  id: string;
  kind: string;
  /** That version's revision: its frame loads again when it moves. */
  revision: number;
  /** What brings its server back once it stops, which the Preview's down state says; none for a version no server serves. */
  server?: ServerBack;
  /** A design graph's shapes as embeds said them and as its stage drew its stories: a Preview's skeleton stands at them. */
  shapes?: CanvasShapes;
  /** A design graph's build, which its Previews draw from (stage-build.ts); none for a design folder, or anything else the hub builds nothing of. */
  build?: MediaBuild;
  /** The address its build's files are loaded from, kept between loads of the page (hub preview-server/serve.ts `keptAt`); none, the page's own origin (stage-build.ts `builtFilesBase`). */
  files?: string;
  /** What a design with directions asks, which heads them where a kept block draws them side by side; none on a decision page, which names nothing of a piece's own. */
  asks?: string;
  /** The stories of it the page draws in its own document, each as `file:Story` (hub artifacts/drawn-in-page.ts); the rest stand in frames. None in any other view. */
  inPage?: string[];
  /**
   * Why the hub knows this version can't be shown now (hub
   * preview-unavailable.ts): the Preview draws it in its place, and the hub
   * opened no origin for it (no `embed`). The page's media are served
   * again as it moves (artifacts service `versionMoved`).
   */
  unavailable?: PreviewUnavailable;
} | null;

/**
 * What a Preview draws, as the key of its at-rest shape: its stories, in the order it names
 * them (empty for every story), the width it names (`@1280`; none where it
 * names none), and the args a direction sets over them (`#` and their JSON; none where
 * it sets none), which may draw it at another size.
 */
export const storiesKey = (
  stories: readonly string[],
  width: number | null,
  args?: Readonly<Record<string, unknown>> | null
): string =>
  `${stories.join("|")}${width === null ? "" : `@${width}`}${args && Object.keys(args).length > 0 ? `#${JSON.stringify(args)}` : ""}`;

/** The key a shape viewer `by` drew is kept by ({@link CanvasShapes}). */
export const saidKey = (
  by: string,
  ...of: Parameters<typeof storiesKey>
): string => `${by} ${storiesKey(...of)}`;

/** Whether `value` is a shape an embed could say: a height past 0 and a width past 0 or none, finite, within reason. Ours: 20,000 px. */
export const isEmbedShape = (value: unknown): value is EmbedShape => {
  const px = (n: unknown) =>
    typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 20_000;
  return (
    typeof value === "object" &&
    value !== null &&
    "h" in value &&
    px(value.h) &&
    "w" in value &&
    (value.w === null || px(value.w))
  );
};

/** The most a viewer's name takes ({@link viewerSays}). Our call: past any browser's. */
export const VIEWER_MOST = 64;

/**
 * Where a design folder's page stands on its origin (`embed`, as the hub
 * answers it in a view's media): the document its canvas frames
 * ({@link designPagePath}), framed bare. The page `stories` names by its file
 * (`file:Page`, a direction's), else the design's first.
 */
export const designPageUrl = (
  embed: string,
  stories: readonly string[]
): string => {
  const { files } = canvasOf(embed);
  const named = stories.map((one) => storyRefOf(one).file);
  const file = files.find((one) => named.includes(one)) ?? files[0] ?? "";
  const page = new URL(designPagePath(file), embed);
  const framed = new URL(embed).searchParams.get(FRAMED_PARAM);
  if (framed !== null) {
    page.searchParams.set(FRAMED_PARAM, framed);
  }
  return page.href;
};

/** The id of the canvas page's `<script type="application/json">` holding each states file's {@link SectionPlan}, by file. */
export const CANVAS_PLAN_ID = "cawco-plan";

/** Where the stage's own page of a canvas posts its {@link RenderReport} (`POST`), beside the page. */
export const RENDERED_PATH = "/@cawco/rendered";

/**
 * Where a canvas page reads a states file's whole {@link SheetRead}, its
 * components' props too (`?file=…`), beside the page as {@link RENDERED_PATH}
 * is: once it has drawn, for the pane's inspector. A section's module
 * carries only its {@link SectionSheet}, so no draw waits on docgen.
 */
export const SHEET_PATH = "/@cawco/sheet";

/**
 * Where a canvas page reads what a states file's stories hold of their own
 * (`?file=…`), beside the page as {@link SHEET_PATH} is: the modules each
 * of its stories with a `beforeEach` evaluates in its own Vite
 * `ModuleRunner`, and where their code stands (stage-own.ts); told how many
 * such stories the page found (`stories`), nothing; asked for a place in
 * one's code (`module`, `etag` and code-place.ts `PLACE_PARAM`), that place
 * in the code Vite serves (stage-host canvas own.ts).
 */
export const OWN_PATH = "/@cawco/own";

/**
 * Where a canvas page asks what the stage says of a load that failed,
 * beside the page as {@link SHEET_PATH} is: of a states file (`?file=…`), of
 * each held one drawn from a module (`?module=…`, its address), or of what
 * every story stands on (neither). The stage keeps a module's error before
 * it answers that module's request, so the answer holds it.
 */
export const SAID_PATH = "/@cawco/said";

/**
 * Where a live page asks whether what it draws is behind its files
 * ({@link StageBehind}), beside the page: `edition`, the one it draws
 * ({@link EDITION_META}), and `file`, each states file it draws; none, every
 * file the stage has read (a design folder's page).
 */
export const BEHIND_PATH = "/@cawco/behind";
export interface StageBehind {
  behind: boolean;
  /** The edition the files stand at: one that isn't behind draws it. */
  edition: number;
}

/** What a look's `moved` (core stage-build.ts `StageBuildAnswer`) starts with where no file has moved since the machine's last build and the hub holds an older one: that build's key follows. No edit: the hub is still taking that build, or it didn't draw. */
export const BUILT_SINCE = "built ";
/** A look's `moved` on a machine with no word of what the build the hub holds was made from: nobody can say whether its files have changed, until one is made there. */
export const UNRECORDED = "unrecorded";

/** Where a page a person uses tells its live stage what it met drawing a story ({@link StageMet}, `POST`), beside the page. */
export const MET_PATH = "/@cawco/met";
/**
 * What such a page met on a live stage: `error`, what story `story` of
 * states file `file` threw, or why the file didn't load (`story` null); an
 * `error` of null, that it draws now. The stage keeps it among its own
 * problems, so its agent hears it once, whichever page met it first.
 */
export interface StageMet {
  error: PageError | null;
  file: string;
  /** Which page says so, the same one through its reloads: one browser drawing a story says nothing of what it throws in another. */
  page: string;
  story: string | null;
}
/** The stage's word on one states file: the problem of its own that stops it (missing, or a module that doesn't compile), null when it served every module of it. */
export interface StageSaid {
  error: StageError | null;
  /** From the toolchain root; null for what every story stands on. */
  file: string | null;
}

/** Where the daemon reads a canvas's newest {@link RenderReport} (`?file=…` per section), next to the stage. */
export const REPORT_PATH = "/__cawco/report";

/**
 * The daemon's control method that reads a canvas in the machine's browser
 * (agent `stage-render.ts`): its kept page of the canvas, which reads each
 * save as it lands, answers the report once it holds a draw of the files
 * as they stand; a picture or a measurement is drawn on a page of its own.
 */
export const STAGE_RENDER = "stageRender";

/** One state a render is asked for: its story and interaction, how it is drawn, and what of it is read. */
export interface RenderState {
  /** The direction it is drawn in, by its key ({@link directionKey}), where the design's directions are arg values over its states file. */
  direction?: string;
  interaction?: Interaction;
  /** One piece of it: named and placed in the answer's `part`, its picture cut to it. */
  part?: PartAsk;
  /** Drawn as for a person who asks for less motion (the page's `motion=reduce`, the panel's Reduce motion). */
  reducedMotion?: boolean;
  scheme?: "light" | "dark";
  /** Its story's name, or `file:Story` where two of the canvas's states files name one story alike. */
  story: string;
  /** Its motion ({@link StripRead}) pictured at these points of its run, percent, side by side. */
  strip?: number[];
  width?: number;
}

/**
 * One piece of a frame as a read names it: a component by its name in the
 * frame's `parts`, else a CSS selector, either with `#2` after it for the
 * second of several; or what stands at a point of the frame's picture, CSS
 * px from its corner.
 */
export type PartAsk = string | { x: number; y: number };

/** The piece {@link PartAsk} named, as it stands in the frame. */
export interface PartStood {
  /** Its box in the frame's picture, CSS px. */
  box: LayoutBox;
  /** The project's component that draws it; null for the story's own markup. */
  component: PartUse | null;
  /** Its element, as a selector a person reads: a component's first. */
  el: string;
  /** Where that element is written in the project, `file:line:column`; a package's element, where the project calls the package. */
  source: string | null;
  /** Its first words. */
  text: string;
}

/** One animation of a strip: what it runs on, when, and each value it moves at each point pictured. */
export interface StripClip {
  duration: number;
  easing: string;
  el: string;
  /** It never ends: pictured from where in its round it stood, `duration` one run of it. */
  loops?: true;
  /** Its keyframes' name, or the property a transition runs on. */
  name: string;
  source: string | null;
  /** When it sets off, ms after the motion does, its delay counted. */
  start: number;
  values: { at: string[]; property: string }[];
}

/**
 * A state's motion posed at points of its run: its story's play's, run from
 * its `from`; an interaction's from rest; else the loops the state runs.
 */
export interface StripRead {
  clips: StripClip[];
  /** How many of its animations ran on what had left the drawing by its end, which nothing can pose; absent when none. */
  gone?: number;
  /** How long it runs, ms: a loop's one round. 0 where nothing moves. */
  length: number;
  /** Where each picture stands in it, ms. */
  points: number[];
}

/** A strip's motion held at one point, as the stage's page answers the daemon picturing it. */
export interface StripStand {
  /** The room the window lacks to hold the drawing as it stands then, CSS px. */
  lacks: { h: number; w: number };
  /** The asked part's box then, in the frame's picture; null for none asked, or one with no box then. */
  part: LayoutBox | null;
  /** Each clip's values then, by the clip and its property. */
  values: string[][];
}

/** What {@link STAGE_RENDER} is asked: the canvas's states files, and a picture of one state, or of the stage in view. The stage's page reads each file whole, whatever stories a person's graph names (the hub keeps those, {@link namedKept}). */
export interface RenderAsk {
  /** The design's directions set by their args over its states files: the page draws every story in each, and a state in one of them. */
  directions?: CanvasDirection[];
  files: string[];
  /** The alignment guides (core layout-guides.ts) laid over `state`'s picture, and their read answered. */
  layout?: boolean;
  /** One move measured on `state`'s story (core stage-measure.ts): the page draws that state alone, reads nothing for the report, and the answer carries `measured`. */
  measure?: MeasureAsk;
  /** `state`'s parts as Compare matches them (stage-graph.ts `PartRead`), read off it as it stands posed. */
  parts?: boolean;
  /** A picture: of `state` when it names one, else of every story at rest on one sheet. */
  png?: boolean;
  state?: RenderState;
}

/**
 * Which page a canvas page is, by its `by` query: a person's panel (the
 * default), or the stage's render (the stage's one drawing).
 */
export type PageBy = "panel" | "stage";

/** The page a canvas page's query says it is ({@link PageBy}): a person's panel unless it names another. */
export const pageByOf = (params: URLSearchParams): PageBy =>
  params.get("by") === "stage" ? "stage" : "panel";

/** The canvas page's query that opens it to measure a move (core stage-measure.ts): the state's section loaded alone, nothing read in the rig or played for the report. */
export const MEASURE_PARAM = "measure";

/** The canvas page's query that serves it as a width's document (agent canvas frame-doc.ts): the stories' document, not the canvas's own page. */
export const WIDTH_DOCUMENT_PARAM = "frame";

/** The canvas page's query that asks for its live stage where a build would draw it: a design being tuned, or edited while its panel is open. */
export const LIVE_PARAM = "live";

/** On the address of a design folder's page framed from its build (agent canvas/pages.ts): what it asks for by a path of its own is answered from the folder the hub keeps, never its stage. */
export const BUILT_PARAM = "built";

/**
 * Where a stage serves a pack of a width's document's modules (agent
 * stage-host link.ts), by its content's hash: kept by a browser for good.
 * `?at=<line>:<column>` answers the place in the module's own code that a
 * place in it came from, for an error's stack (agent canvas measure.ts).
 */
export const PACKS_PATH = "/@cawco/pack/";

/**
 * A width's document's query naming its canvas page's module key (the
 * stage's generation the page was served at), and the page's meta that
 * carries it: the page and its width's documents run one generation's code,
 * whatever is edited between the two.
 */
export const GENERATION_PARAM = "generation";

/**
 * The meta of a width's document, naming its edition: how many saves the stage had taken when it gathered the
 * document's code, so every module in it is at least that new. The stage
 * alone writes it, as it serves the document, and nothing moves it after.
 */
export const EDITION_META = "cawco-edition";

/** The canvas page's query naming the one state a stage's render is asked for (`Story`, or `file:Story`): the page sweeps that state's section alone ({@link sweptFiles}). */
export const RENDER_STATE_PARAM = "state";

/** A story as an agent names it: `Story`, or `file:Story` naming the states file that exports it ({@link filesNamed}). */
export const storyRefOf = (
  name: string
): { file: string | undefined; story: string } => {
  const cut = name.lastIndexOf(":");
  return cut > 0
    ? { file: name.slice(0, cut), story: name.slice(cut + 1) }
    : { file: undefined, story: name };
};

/** Story `story` named with the states file that exports it (`file` from the toolchain root), as {@link storyRefOf} reads it back. */
export const fileStoryRef = (file: string, story: string): string =>
  `${file}:${story}`;

/**
 * The states files of `files` that `named` names, a `file:Story`'s file
 * ({@link storyRefOf}): the one at that path; else each whose path ends in
 * it, whole folders and a whole file name (`Card.stories.ts`,
 * `ui/Card.stories.ts`); every one where a bare `Story` names none.
 */
export const filesNamed = (
  files: readonly string[],
  named: string | undefined
): string[] => {
  if (named === undefined) {
    return [...files];
  }
  return files.includes(named)
    ? [named]
    : files.filter((file) => file.endsWith(`/${named}`));
};

/** The states files of `files` whose plan has story `name` (`Story`, or `file:Story`, {@link filesNamed}). */
export const holdersOf = (
  files: readonly string[],
  plans: Record<string, SectionPlan>,
  name: string
): string[] => {
  const { file, story } = storyRefOf(name);
  return filesNamed(files, file).filter(
    (one) => plans[one]?.stories.some((each) => each.name === story) ?? false
  );
};

/**
 * The sections a stage's render sweeps, in order: the one section holding
 * the state it is asked for (`state`, by the page's plans), else every one.
 * A state no section holds, or two hold alike, sweeps none: the page's read
 * of it refuses in its own words, with nothing drawn first.
 */
export const sweptFiles = (
  files: readonly string[],
  plans: Record<string, SectionPlan>,
  state: string | null
): string[] => {
  if (state === null) {
    return [...files];
  }
  const holders = holdersOf(files, plans, state);
  return holders.length === 1 ? holders : [];
};

/** A step of a stage's sweep of one section: its module loaded, its frames' first draw, its states probed, a move played, its report posted. */
export type SweepStep = "load" | "draw" | "probe" | "move" | "post";

/** Where a stage's sweep of a canvas stands: the section's states file, its step, and the story a move plays. */
export interface SweepAt {
  file: string;
  step: SweepStep;
  story?: string;
}

/**
 * A section a stage's render did not draw: its states file, whether the
 * render's sweep took it (a state read takes its own section alone), where
 * the sweep stood in it when the limit came (null: not begun), and its
 * first story, whose state read draws this section alone.
 */
export interface SectionUndrawn {
  asked: boolean;
  at: SweepAt | null;
  file: string;
  first: string | null;
}

/**
 * A daemon's render of a canvas ({@link STAGE_RENDER}): the stage's report,
 * every section as its last draw left it; the sections this render did not
 * draw before its limit; and the state's picture when one was asked.
 */
export interface StageRendered {
  /** Every problem the stage kept as it answered `report`: what a state read before the draw said of a save since mended is no longer so. Unsaid by a daemon of before. */
  errors?: StageError[];
  /** The state's layout as its alignment guides read it, when `layout` was asked. */
  layout?: LayoutRead;
  /** The move `measure` asked for, measured. */
  measured?: MeasureRead;
  /** The piece `state.part` names. */
  part?: PartStood;
  /** `state`'s parts, when `parts` was asked. */
  parts?: PartRead[];
  /** The size of `state`'s picture in CSS px, and where its drawing's own corner stands in it (unsaid by a daemon of before: at the picture's), when `parts` was asked: what it stands at beside the drawing it is compared with. */
  pictured?: { h: number; start?: { x: number; y: number }; w: number };
  /** True when the page's plan (each states file's first story) could not be read: no section's `first` is known, which is not the same as none having one. */
  plansUnread?: true;
  png?: string;
  report: RenderReport;
  /** `state`'s motion at each point `state.strip` asked, as `png` lays them out. */
  strip?: StripRead;
  undrawn: SectionUndrawn[];
}

/** The {@link Interaction}s, in the order the canvas draws them. */
export const INTERACTIONS = ["rest", "hover", "focus", "pressed"] as const;
/** The states the canvas derives from a component's CSS, never authored: `rest` is the story as mounted. */
export type Interaction = (typeof INTERACTIONS)[number];

/** `value` as one of the {@link INTERACTIONS}, or undefined when it is none. */
export const interactionOf = (value: unknown): Interaction | undefined =>
  INTERACTIONS.find((one) => one === value);

export type Scheme = "light" | "dark";

/** The width presets a frame takes when its story names no viewport of its own. Ours, DESIGN.md's breakpoints. */
export type FormName = "phone" | "tablet" | "desk";
export const FORMS = {
  phone: 390,
  tablet: 768,
  desk: 1280,
} as const satisfies Record<FormName, number>;
/**
 * The window a story is laid out in, px across, wherever it is drawn: the
 * graph, its render, and every view outside it (the composer, a reply's
 * block, a decision page). Its own (`parameters.viewport`), else the desk's.
 */
export const storyWindow = (own: number | null | undefined): number =>
  own ?? FORMS.desk;
const FORM_NAMES = [
  "phone",
  "tablet",
  "desk",
] as const satisfies readonly FormName[];
/** `value` as one of the {@link FORMS}' names, or undefined when it is none. */
export const formNameOf = (value: unknown): FormName | undefined =>
  FORM_NAMES.find((one) => one === value);
/** The {@link FORMS} name of a width that is one's, or undefined. */
export const formNamed = (width: number): FormName | undefined =>
  FORM_NAMES.find((one) => FORMS[one] === width);

/** The widths the design graph's View draws a frame at, each with the device it stands for: what the person switches between, and what an agent reads each frame at. Ours. */
export const GRAPH_WIDTHS = [
  { value: 390, device: "phone" },
  { value: 768, device: "tablet" },
  { value: 1440, device: "desk" },
  { value: 1920, device: "wide" },
] as const;
/** A device the design graph's View draws at ({@link GRAPH_WIDTHS}). */
export type GraphDevice = (typeof GRAPH_WIDTHS)[number]["device"];
/** The device a frame `width` px wide is drawn for: the graph's width nearest it. */
export const deviceNearest = (width: number): GraphDevice =>
  GRAPH_WIDTHS.reduce((best, one) =>
    Math.abs(one.value - width) < Math.abs(best.value - width) ? one : best
  ).device;
/** The design graph's widths as a sentence names them: "390, 768, 1440, 1920". */
export const GRAPH_WIDTHS_SAID = GRAPH_WIDTHS.map((one) => one.value).join(
  ", "
);

/** A screen's height over its width: an upright iPhone's 390×844, an upright iPad's 768×1024, a desk window's 16:10. Ours. */
const SCREEN_SHAPE = {
  phone: 844 / FORMS.phone,
  tablet: 1024 / FORMS.tablet,
  desk: 10 / 16,
} as const;

/**
 * A whole screen's height at its layout `width`, px: a phone's upright under
 * {@link FORMS}' tablet, a tablet's upright under its desk, a desk window's
 * from there up.
 */
export const screenHeight = (width: number): number => {
  if (width < FORMS.tablet) {
    return Math.round(width * SCREEN_SHAPE.phone);
  }
  return Math.round(
    width * (width < FORMS.desk ? SCREEN_SHAPE.tablet : SCREEN_SHAPE.desk)
  );
};

/** A story's form: a preset's name and width, or a width of its own (`custom`). */
export interface Form {
  name: FormName | "custom";
  /** The story stands at this width alone: narrower, what it is about isn't there (a card a mouse opens from a rail no phone shows). */
  only?: true;
  width: number;
}

/**
 * What the stage's own page drew of one frame: `unseen` until it drew it
 * since its file last changed; `empty` a frame that drew nothing.
 */
type FrameState = "drawn" | "empty" | "failed" | "unseen";

/** Where a page's code threw, 1-based, the file from the toolchain root when it is the project's. */
export interface PageError {
  column: number | null;
  file: string | null;
  line: number | null;
  message: string;
}

/** One animation the engine ran, as `getAnimations()` reports it: ms, CSS easing. */
export interface AnimationRead {
  delay: number;
  duration: number;
  easing: string;
  kind: "transition" | "animation" | "web";
  /** Its CSS property, or its keyframes' properties, or its `@keyframes` name. */
  property: string;
  /** Since the move began, ms. */
  start: number;
  /** The element it ran on, as `tag.class` with its source when the dev build marks it. */
  target: string;
}

/** What the stage calls the component it mounts each Svelte story in: no part of the story. */
export const STAGE_BOUNDARY = "cawco-boundary.svelte";

/** One element whose computed style changed between rest and a forced state. */
export interface StyleDelta {
  changed: Record<string, [string, string]>;
  selector: string;
  /** Its source, `file:line:column` from the toolchain root, when the dev build marks it. */
  source: string | null;
}

/** A component of the project's that a frame drew: its name, its file and where it is used. */
export interface PartUse {
  /** Where the project calls it, `file:line:column`; null when it is the story's own, or a package's component calls it. */
  at: string | null;
  file: string;
  name: string;
}

/** One frame: a story drawn at one point of interaction × scheme × width. */
export interface FrameRender {
  /** Its box on the canvas, unscaled. */
  box: { h: number; w: number; x: number; y: number };
  /** The forced state's computed-style delta from rest, the transitions it fired with it; rest has none. */
  delta?: {
    animations: AnimationRead[];
    changed: StyleDelta[];
    /** How many more elements changed than `changed` lists; absent when none. */
    more?: number;
  };
  /** The direction it is drawn in, by its key ({@link directionKey}), where the design's directions are arg values over its states file; absent otherwise. */
  direction?: string;
  /** The elements its body held and the first of them its reading walked, when it held more than a reading walks (agent canvas measure.ts `ELEMENTS_READ`); absent when it read them all. */
  elements?: { of: number; read: number };
  error?: PageError;
  form: string;
  interaction: Interaction;
  label: string | null;
  /**
   * What it draws, as a fingerprint of its elements, their attributes,
   * words, form values, boxes and 2D canvases' pixels (agent canvas
   * measure.ts `lookOf`): two rest frames of one width and scheme with the
   * same look draw the same picture. Absent when its interaction is not
   * rest, or it holds what such a reading can't see (a WebGL canvas, a
   * video, a frame, a shadow root), so it is never said to match another.
   */
  look?: string;
  /** The component files whose elements it drew, each with its call site. */
  parts: PartUse[];
  scheme: Scheme;
  state: FrameState;
  story: string;
  /** Its first words, at most 80 characters. */
  text: string;
  /** The width it is laid out at, whatever its `box` shows of it (a crop, the layers its story opened). */
  width: number;
}

/** A flow move as a browser played it: the animations it fired, or why it did not run. */
export interface MoveRender {
  animations: AnimationRead[];
  /** The direction it was played in ({@link directionKey}), where the design's directions are arg values over its states file. */
  direction?: string;
  error?: PageError;
  from: string;
  /** How many of its animations were still running when the wait for them ended; absent when none were. */
  stillRunning?: number;
  to: string;
}

/** One states file's section of a canvas, as a browser drew it. */
export interface SectionRender {
  /**
   * When a browser drew this section's content and which one: the stage
   * stamps it as it answers a draw it holds of the files as they stand.
   * Absent when it holds none (its frames `unseen`, or `failed` with the
   * stage's problem): no browser drew this content since the stage started,
   * or the files changed since one did.
   */
  drawn?: { at: string; by: RenderedBy };
  file: string;
  frames: FrameRender[];
  /** The content hash of the states file and every file of the project's its frames are drawn from, as they stood when the stage kept the report: an edit since the draw loads the section again, which draws and reports again. */
  hash: string;
  moves: MoveRender[];
  /** What the canvas could not draw as asked: interaction selectors it could not force (§7.1), whose columns are not drawn. */
  notForced: string[];
  title: string;
}

/**
 * One states file's last draw as the hub keeps it past the stage (hub
 * db/schema.ts `artifactDraws`, artifacts/component.ts `drawsHeld`): the
 * section, when and by whom, and the page's errors with it.
 */
export interface DrawnKept {
  at: string;
  by: RenderedBy;
  errors: PageError[];
  section: SectionRender;
}

/**
 * Which page drew a canvas's report: the stage's own (`by=stage`, the
 * daemon's headless page of the canvas), the one page that reads and
 * posts. No page a person uses posts a report.
 */
export type RenderedBy = "stage";

/**
 * What the stage's own page drew of a canvas: the page's own errors, each
 * section drawn, and the stories with no doc comment. Posted by that page
 * to {@link RENDERED_PATH}; the stage keeps the newest per states file and
 * answers it at {@link REPORT_PATH}, every frame `unseen` once the file or
 * a component it mounts changed since.
 */
export interface RenderReport {
  at: string;
  by: RenderedBy;
  /** Each story whose label holds a word of code (`isOpen`, `open_record`, a backticked span, an export's name), with that word. Optional on the wire, as `widthOnly`. */
  codeNamed?: { story: string; word: string }[];
  /**
   * The states files a browser said it is drawing now (its sweep has not
   * reached them, or a read of them is under way): a section of them whose
   * frames are `unseen` is drawn within moments, not left undrawn. Absent
   * when none.
   */
  drawing?: string[];
  /**
   * Each story of the report's states files, as `File:Story`, to the story
   * its move starts from (`from`); null for a resting story. The stage
   * reads it off the files; optional on the wire, as `widthOnly`. The hub
   * reads a person's graph's named stories against it ({@link namedKept}).
   */
  froms?: Record<string, string | null>;
  page: { errors: PageError[] };
  sections: SectionRender[];
  /** `File:Story` of each story with no doc comment: drawn by its export name alone. */
  unnamed: string[];
  /**
   * Stories of one states file that differ in nothing but their
   * `parameters.viewport`, each group as `File:Story`s: a width the
   * canvas's own presets draw, written as states. The stage reads it off
   * the file; optional on the wire, for a stage from before it.
   */
  widthOnly?: string[][];
}

/**
 * The states files of `report` holding content the stage's own page has
 * not read: a frame `unseen` (its files changed since that page last read
 * them, or it never did), or, where the design's `directions` are arg
 * values over a file, no frame of it in one of them (a page that drew the
 * file as written, without them). What the hub asks the daemon's reader
 * for on any read of a design graph, and what that reader waits on (agent
 * stage-render.ts): one rule on both sides.
 */
export const readerOwed = (
  report: RenderReport,
  directions: readonly CanvasDirection[] = []
): string[] =>
  report.sections
    .filter(
      (section) =>
        section.frames.some((frame) => frame.state === "unseen") ||
        directions.some(
          (one) =>
            one.args !== undefined &&
            one.file === section.file &&
            !section.frames.some(
              (frame) => frame.direction === directionKey(one)
            )
        )
    )
    .map((section) => section.file);

/** Rest frames of one states file that draw the same picture at one width and scheme: {@link framesAlike}. */
export interface FramesAlike {
  /** `File:Story` of each. */
  stories: string[];
  width: number;
}

/**
 * The rest frames of `sections` that draw the same picture (each frame's
 * `look`): per states file, width and scheme, the stories that share one.
 * A group the light scheme already said is not said again for the dark.
 */
export function framesAlike(sections: readonly SectionRender[]): FramesAlike[] {
  const found = new Map<string, FramesAlike>();
  for (const section of sections) {
    const byPlace = new Map<string, Map<string, Set<string>>>();
    for (const frame of section.frames) {
      if (
        frame.interaction !== "rest" ||
        frame.state !== "drawn" ||
        !frame.look
      ) {
        continue;
      }
      const place = `${frame.width}/${frame.scheme}`;
      const looks = byPlace.get(place) ?? new Map<string, Set<string>>();
      looks.set(
        frame.look,
        (looks.get(frame.look) ?? new Set()).add(frame.story)
      );
      byPlace.set(place, looks);
    }
    for (const [place, looks] of byPlace) {
      const width = Number.parseInt(place, 10);
      for (const stories of looks.values()) {
        if (stories.size > 1) {
          const named = [...stories].map((story) => `${section.file}:${story}`);
          found.set(`${width}|${named.join(",")}`, { stories: named, width });
        }
      }
    }
  }
  return [...found.values()];
}

/** A section whose module the page could not load, with the browser's own error for it. */
export interface SectionUnloaded {
  error: PageError;
  /** Its states file, from the toolchain root. */
  file: string;
}

/**
 * What a canvas page posts to {@link RENDERED_PATH}: its report, and each
 * section whose module didn't load in the page, which posts no section of
 * its own. The stage keeps each as that section's `page` problem.
 */
/**
 * A story whose drawing threw on the page (as it mounted, or after: an edit
 * its framework applied in place, an effect): the stage keeps it as a
 * `page` error of its states file until a post draws the story, so its
 * agent is told as of a section's error (hub marks.ts `errorsOwed`).
 */
export interface StoryThrew {
  error: PageError;
  /** Its states file, from the toolchain root. */
  file: string;
  /** Its export's name. */
  story: string;
}

export interface PostedReport extends PageReport {
  /** The arg directions the page drew every story in ({@link directionsDrawnKey}); "" for none: the stage keeps a report for each. */
  directions?: string;
  /** The states files the page is still drawing: their sections post once read. */
  drawing: string[];
  /**
   * The edition ({@link EDITION_META}) of the one document its sections were
   * drawn in: the stage keeps none whose files were saved since, and names
   * it in its answer ({@link PostedAnswer}).
   */
  edition: number;
  /** Each story of a posted section whose drawing threw. */
  threw: StoryThrew[];
  unloaded: SectionUnloaded[];
  /** The width and scheme the page drew every story at ({@link viewDrawnKey}); "" for a read that names neither: the stage keeps a report for each. */
  view?: string;
}

/** What the stage answers a post: the states files it kept nothing of, saved since the document they were drawn in was served, which the page draws again in a new one. */
export interface PostedAnswer {
  again: string[];
}

/** A section as its page drew it: the stage stamps its content hash as it keeps it ({@link SectionRender} `hash`), and when it was drawn as it answers it (`drawn`). */
export type PageSection = Omit<SectionRender, "drawn" | "hash">;

/** A report as the canvas page reads it of itself, before the stage keeps it: its sections unstamped ({@link PageSection}), and none of what the stage reads off the states files (`widthOnly`, `codeNamed`, `froms`). */
export interface PageReport extends Omit<
  RenderReport,
  "sections" | "widthOnly" | "codeNamed" | "froms"
> {
  sections: PageSection[];
}

/**
 * The stage's answer at {@link REPORT_PATH}: the report, and every problem
 * the stage host keeps as of answering (a states file the ask named and
 * found missing among them), which the daemon keeps as the stage's
 * `errors` before it states the stage.
 */
export interface ReportAnswer extends RenderReport {
  errors: StageError[];
}

/**
 * A frame's body as it stands on its canvas's page, read for its picture:
 * what the canvas answers (stage-host canvas runtime.ts `picture`) and the
 * agent's frame-picture.ts holds a picture to.
 */
export interface FramePictureRead {
  /** Its own border-box size from layout, CSS px, unrounded and before any transform. */
  own: { h: number; w: number };
  /** Its box on the page, CSS px. */
  rect: { h: number; w: number; x: number; y: number };
  /** Device pixels per CSS px. */
  scale: number;
  /** Where the drawing's own corner stands in it, CSS px: in by what it paints over its top and before its start. */
  start: { x: number; y: number };
  /** Where the canvas stands, in words, for a refusal. */
  view: string;
  /** Whether it stands whole in the canvas and the window. */
  whole: boolean;
}

/** A layout edge an agent declares between two frames (by story, `file:Story` when the canvas has several sections). */
export interface CanvasEdge {
  from: string;
  label?: string;
  to: string;
}

/** The canvas page's address on its stage: each states file (from the toolchain root), slashes kept, and its spec. */
export const canvasPath = (files: string[], spec: CanvasSpec): string => {
  const query = files
    .map((file) => `file=${encodeURIComponent(file).replaceAll("%2F", "/")}`)
    .join("&");
  return `${CANVAS_PATH}?${query}&spec=${encodeURIComponent(JSON.stringify(spec))}`;
};

/** A canvas address's states files and spec, as {@link canvasPath} wrote them. */
export function canvasOf(path: string): { files: string[]; spec: CanvasSpec } {
  const query = new URL(path, "http://stage").searchParams;
  let spec: CanvasSpec = {};
  try {
    spec = canvasSpecOf(JSON.parse(query.get("spec") ?? "{}"));
  } catch {
    spec = {};
  }
  return { files: query.getAll("file"), spec };
}

/**
 * Where a design's files stand in its artifact's folder under the hub's
 * artifacts root: the toolchain root its stage runs on, its pages and code
 * as the agent gave them, and the package.json and Vite config the hub
 * completes them with (hub design-folder.ts).
 */
export const DESIGN_FOLDER = "design";

/** A design's page: an HTML document its stage serves, framed on the graph as one state. */
export const PAGE_FILE = /\.html$/u;

/**
 * A design folder (the owner's pick on graph-general-canvas, 2026-11-22):
 * a component artifact served from a design tree (core workspace-id.ts), each
 * canvas file one of its pages, opened on the design graph like a live
 * story. Its canvas address is its source's `path`. Null for any other
 * artifact, a component on a workspace's stage among them.
 */
export const designOf = (row: {
  kind: string;
  source: PreviewSource;
}): { files: string[]; path: string; spec: CanvasSpec; tree: string } | null =>
  row.kind === "component" &&
  "port" in row.source &&
  row.source.workspace !== undefined &&
  workspaceIdKindOf(row.source.workspace) === "design" &&
  row.source.path
    ? {
        ...canvasOf(row.source.path),
        path: row.source.path,
        tree: row.source.workspace,
      }
    : null;

/** Page `file` of a design (from the toolchain root) at its own address on its stage, as Vite serves it: the document its canvas frames (agent canvas/pages.ts `show`). */
const designPagePath = (file: string): string =>
  `/${file.split("/").map(encodeURIComponent).join("/")}`;

/**
 * A design folder's pages as a browser opens each on its own, with no
 * graph around it ({@link designPagePath}): the first direction's page
 * first, or its one page. `directions` names each direction's page, in
 * the design's order, when it has directions.
 */
export const designPages = (design: {
  files: string[];
  spec: CanvasSpec;
}): { directions?: { name: string; path: string }[]; path: string } => {
  const directions = (design.spec.directions ?? []).map((one) => ({
    name: one.name,
    path: designPagePath(one.file),
  }));
  const [first] = directions;
  if (first) {
    return { path: first.path, directions };
  }
  return { path: designPagePath(design.files[0] ?? "") };
};

/**
 * One direction of a design (the design graph's directions): its name as
 * the person reads it, the agent's one line on what it tries, and what
 * draws it. A direction is a state of the design's one states file set
 * another way: its `args`, set over every story of `file`, so the live
 * instance takes them in place and a flip is a re-render. Directions that
 * differ in code are each a states file of their own, with no `args`. A
 * canvas with two or more opens them as one design, a switch between them
 * in the panel's head. Directions that stand inside one live story are each
 * an `answer` it gives ({@link answersOf}): the story is drawn once, and the
 * person's press in it picks one.
 */
export interface CanvasDirection {
  /** The value the design's one story calls its `answer` with to pick it; none for a direction drawn of its own. */
  answer?: string;
  /** The args it sets over every story of its states file; none for a direction that is a states file of its own. */
  args?: Record<string, unknown>;
  /** Its states file, from the toolchain root, as the canvas's files name it. */
  file: string;
  /** What it tries, in one line. */
  line: string;
  name: string;
  /** The agent recommends it, the one of its design: drawn as the Recommended badge beside its name, never said in its words. */
  recommended?: boolean;
}

/** `directions` each once by its key ({@link directionKey}), the first kept: a spec written before keys named two stories of one file as two directions (tsk-613). */
export const distinctDirections = <T extends CanvasDirection>(
  directions: readonly T[]
): T[] =>
  directions.filter(
    (one, at) =>
      directions.findIndex(
        (other) => directionKey(other) === directionKey(one)
      ) === at
  );

/** The directions of `spec` set by their args over states file `file`, in the design's order: each story of it is drawn in each. */
export const argDirectionsOf = (
  spec: CanvasSpec,
  file: string
): (CanvasDirection & { args: Record<string, unknown> })[] =>
  (spec.directions ?? []).flatMap((one) =>
    one.file === file && one.args ? [{ ...one, args: one.args }] : []
  );

/**
 * What names the set of arg directions a stage's page draws every story
 * in ({@link argDirectionsOf}): each one's key, in order; "" for none. The
 * stage keeps a report of a states file for each such set, so a page that
 * draws it as written never stands over one that draws it in directions.
 */
export const directionsDrawnKey = (
  directions: readonly CanvasDirection[] | undefined
): string => {
  const keys = (directions ?? []).flatMap((one) =>
    one.args ? [directionKey(one)] : []
  );
  return keys.length > 0 ? canonicalJson(keys) : "";
};

/** The canvas's report query naming the set of arg directions its frames are drawn in ({@link directionsDrawnKey}). */
export const REPORT_DIRECTIONS_PARAM = "directions";

/**
 * What names the width, scheme and motion a stage's page draws every story
 * at: "" for a read that names none, each story at its own width, else the
 * desk's ({@link FORMS}), in light, its motion whole. The stage keeps a
 * report for each, so a read that names a width never stands over one that
 * names none.
 */
export const viewDrawnKey = ({
  reducedMotion = false,
  scheme = "light",
  width,
}: {
  reducedMotion?: boolean;
  scheme?: Scheme;
  width?: number;
}): string =>
  width === undefined && scheme === "light" && !reducedMotion
    ? ""
    : `${width ?? ""}/${scheme}${reducedMotion ? "/reduce" : ""}`;

/** {@link viewDrawnKey} of the report `ask` is answered with: its state's; "" where it measures, which reads nothing for a report. */
export const viewAskedKey = (
  ask: Pick<RenderAsk, "measure" | "state">
): string => (ask.measure || !ask.state ? "" : viewDrawnKey(ask.state));

/** The canvas's report query naming the width and scheme its frames are drawn at ({@link viewDrawnKey}). */
export const REPORT_VIEW_PARAM = "view";

/**
 * The key a direction is told apart by ({@link CanvasDirection}): the
 * answer that picks it; else its states file, with its args where it sets
 * them. A design's pick (`picked`) and a pin's direction name it so.
 */
export const directionKey = (
  direction: Pick<CanvasDirection, "answer" | "args" | "file">
): string => {
  if (direction.answer !== undefined) {
    return direction.answer;
  }
  return direction.args
    ? `${direction.file}?${canonicalJson(direction.args)}`
    : direction.file;
};

/**
 * The values one live story answers a design's pick with: its `directions`'
 * answers, in order; none where each direction is drawn of its own. A design
 * with any is one story, drawn once, handed `answer(value)` wherever it is
 * drawn (agent stage-host canvas/answer.ts).
 */
export const answersOf = (
  directions: readonly Pick<CanvasDirection, "answer">[] | undefined
): string[] => (directions ?? []).flatMap((one) => one.answer ?? []);

/**
 * What a design folder holds besides a screen, as its agent marks it (the
 * owner's pin on graph-general-canvas#content, 2026-11-22): a document, a
 * chart or a slide deck, each read at its own size. A design that names none
 * is a screen, which the graph draws at its widths and in either scheme.
 */
const DESIGN_CONTENTS = ["document", "chart", "deck"] as const;
export type DesignContent = (typeof DESIGN_CONTENTS)[number];

/** What an agent may mark a design folder as: a screen (the default, marked to undo another mark) or one of {@link DESIGN_CONTENTS}. */
export const DESIGN_MARKS = ["screen", ...DESIGN_CONTENTS] as const;
export type DesignMark = (typeof DESIGN_MARKS)[number];

/** The content a mark names on the canvas's spec: none for a screen. */
export const designContentOf = (
  mark: DesignMark | undefined
): DesignContent | undefined => DESIGN_CONTENTS.find((one) => one === mark);

/** What a canvas page is told besides its files: the agent's edges and groups, its dials, its directions. */
export interface CanvasSpec {
  /**
   * A design folder's content ({@link DESIGN_CONTENTS}): the graph frames
   * it at the stage's own width in the panel's scheme, with no width or
   * scheme to choose; none for a screen.
   */
  content?: DesignContent;
  dials?: CanvasDial[];
  /** The directions of one design: arg values over its one states file, or states files of their own. */
  directions?: CanvasDirection[];
  edges?: CanvasEdge[];
  /** Story → the parent story or section heading it groups under. */
  group?: Record<string, string>;
  name?: string;
  /**
   * A graph made for the person: the stories its agent named, by their
   * states file from the toolchain root, each file's in the order named.
   * The graph loads those, the moves into and out of them, and no other
   * story of the file ({@link namedKept}); its steps are the named stories
   * alone. A file it names none of loads whole, as an agent's own reading
   * does.
   */
  named?: Record<string, string[]>;
  /** Its directions are there to compare: none of them is put to the person to pick ({@link directionsPut}). None where they are a pick. */
  pick?: "none";
  /** A design folder's title ({@link designOf}): the name its one page shows by on the graph, where no direction names it. */
  title?: string;
}

/*
 * Reading back what this module wrote into a page or an address, without a
 * schema library: the dashboard and the canvas page load this module, and a
 * page carries no validator of its own. Each reads a value as the JSON it was
 * written as, and keeps what is that shape.
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
const numberOf = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined;
const textsOf = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((one) => typeof one === "string")
    ? value
    : undefined;
const edgeOf = (value: unknown): CanvasEdge | undefined => {
  if (!isRecord(value)) {
    return;
  }
  const from = textOf(value.from);
  const to = textOf(value.to);
  return from && to
    ? { from, to, ...withoutUndefined({ label: textOf(value.label) }) }
    : undefined;
};

const directionOf = (value: unknown): CanvasDirection | undefined => {
  if (!isRecord(value)) {
    return;
  }
  const file = textOf(value.file);
  const name = textOf(value.name);
  return file && name
    ? {
        file,
        name,
        line: textOf(value.line) ?? "",
        ...(typeof value.answer === "string" ? { answer: value.answer } : {}),
        ...(isRecord(value.args) ? { args: value.args } : {}),
        ...(value.recommended === true ? { recommended: true } : {}),
      }
    : undefined;
};

/** `value`, the JSON a {@link CanvasSpec} was written as, read back: what of it is a spec's. */
export const canvasSpecOf = (value: unknown): CanvasSpec => {
  if (!isRecord(value)) {
    return {};
  }
  const group = isRecord(value.group)
    ? Object.fromEntries(
        Object.entries(value.group).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string"
        )
      )
    : undefined;
  return withoutUndefined({
    content: DESIGN_CONTENTS.find((one) => one === value.content),
    dials: canvasDialsOf(value.dials),
    directions: Array.isArray(value.directions)
      ? value.directions.flatMap((one) => directionOf(one) ?? [])
      : undefined,
    edges: Array.isArray(value.edges)
      ? value.edges.flatMap((one) => edgeOf(one) ?? [])
      : undefined,
    group,
    named: isRecord(value.named)
      ? Object.fromEntries(
          Object.entries(value.named).flatMap(([file, stories]) => {
            const names = textsOf(stories);
            return names ? [[file, names]] : [];
          })
        )
      : undefined,
    name: textOf(value.name),
    pick: value.pick === "none" ? value.pick : undefined,
    title: textOf(value.title),
  });
};

/** The directions of `spec` the person picks between; none for a design whose directions are there to compare ({@link CanvasSpec} `pick`). */
export const directionsPut = (
  spec: Pick<CanvasSpec, "directions" | "pick">
): readonly CanvasDirection[] =>
  spec.pick === "none" ? [] : (spec.directions ?? []);

/**
 * The stories of a states file a graph loads, in the file's order: with
 * `named` (the person's graph, {@link CanvasSpec} `named`), those stories,
 * each move from one of them (a story whose `from` names it), and the
 * stories a named move plays from, back to where its chain starts; with
 * none, every one.
 */
export const namedKept = <T extends { from: string | null; name: string }>(
  stories: readonly T[],
  named: readonly string[] | undefined
): T[] => {
  if (named === undefined) {
    return [...stories];
  }
  const fromOf = new Map(stories.map((one) => [one.name, one.from]));
  const kept = new Set(named);
  for (const story of named) {
    let from = fromOf.get(story) ?? null;
    while (from !== null && !kept.has(from)) {
      kept.add(from);
      from = fromOf.get(from) ?? null;
    }
  }
  return stories.filter(
    (one) =>
      kept.has(one.name) || (one.from !== null && named.includes(one.from))
  );
};

/** `value`, the JSON the stage wrote each states file's {@link SectionPlan} as, read back by file. */
export const sectionPlansOf = (value: unknown): Record<string, SectionPlan> =>
  isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).flatMap(([file, plan]) => {
          if (!(isRecord(plan) && Array.isArray(plan.stories))) {
            return [];
          }
          const name = textOf(plan.name);
          const stories = plan.stories.flatMap((story) => {
            const storyName = isRecord(story) ? textOf(story.name) : undefined;
            return isRecord(story) && storyName
              ? [
                  {
                    label: textOf(story.label) ?? null,
                    name: storyName,
                    width: storyWindow(numberOf(story.width)),
                  },
                ]
              : [];
          });
          return name === undefined
            ? []
            : [[file, { name, seeds: plan.seeds === true, stories }]];
        })
      )
    : {};

/** Where the daemon reads a sheet's stories next to the stage; never through the hub. */
export const STORIES_PATH = "/__cawco/stories";

/** Where the daemon writes a story's args into its file (`POST`, a {@link SheetWrite}), next to the stage: under the hub's own prefix, so no preview reaches it. */
export const WRITE_PATH = "/__cawco/write";

/** Where the daemon reads a sheet's {@link SheetWeight} (`?file=<story file>`), next to the stage; under the hub's own prefix, so no preview reaches it. */
export const WEIGHT_PATH = "/__cawco/weight";

/**
 * What a sheet loads, read from the stage's Vite module graph from its story
 * file: the project's modules (its source and any package Vite serves file
 * by file) and Vite's prebundled deps apart, which the browser keeps by
 * their `?v=` address. `heaviest` is the story file's imports that bring
 * the most project code, each with all it brings that no earlier import
 * did: the import to cut. Vite transforms a module when a page asks for it,
 * so a sheet has a weight once a view has loaded it.
 */
export interface SheetWeight {
  /** Project code: its modules and their transformed bytes. */
  bytes: number;
  deps: { bytes: number; modules: number };
  heaviest: SheetImport[];
  measuredAt: string;
  modules: number;
}

/** One of a story file's imports, as its sheet's weight names it. */
export interface SheetImport {
  /** The modules it imports directly that bring the most, each with all it brings: where its weight enters. */
  brings: { bytes: number; file: string; modules: number }[];
  bytes: number;
  /** The module it resolves to, from the toolchain root. */
  file: string;
  modules: number;
  /** As the story file writes it, like `#lib/cawco/client.svelte`. */
  specifier: string;
  /**
   * The modules under it where most of its weight enters, from the toolchain
   * root, each bringing at least half of the one before: a fixture's
   * `home/CawPanel.svelte`, then what that brings. Empty when it is its own
   * weight or spreads it evenly.
   */
  via: string[];
}

/** The daemon's control method that writes a sheet's story file through its stage ({@link SheetWrite}). */
export const STAGE_WRITE = "stageWrite";

/** The daemon's control method that lists a workspace's components, read from source (agent design-map). */
export const STAGE_COMPONENTS = "stageComponents";

/** The stage's own answer that it serves; read every {@link STAGE_HEALTH_MS} by the daemon next to it. */
export const HEALTH_PATH = "/__cawco/health";

/** The daemon's control method that starts a workspace's stage or wakes it, and answers a sheet's stories. */
export const STAGE_ENSURE = "stageEnsure";

/** What {@link STAGE_ENSURE} is asked of a stage: its first states file, or (`{ file, files }`) every states file whose report it reads, `opening` as the canvas is made. */
export type StageEnsure =
  string | { file?: string; files?: string[]; opening?: boolean };

/**
 * The daemon's control method that starts a design folder's stage or wakes
 * it ({@link designOf}) and looks at its pages ({@link DesignLook}).
 */
export const STAGE_DESIGN = "stageDesign";

/**
 * What a write of a design's folder moved (hub design-folder.ts), each by
 * its path from the folder: told its stage's Vite as its watcher would tell
 * it, so a second write of one file a few milliseconds after the first,
 * which the watcher folds into the first, still reaches the page.
 */
export interface DesignMoved {
  added: string[];
  changed: string[];
  removed: string[];
}

/** What {@link STAGE_DESIGN} is asked: the design's pages, from its folder, and what the write before it moved. */
export interface DesignLook {
  files: string[];
  moved?: DesignMoved;
}

/**
 * The stage's own path that compiles a design's pages (`file=…`, from the
 * toolchain root) as a browser loading them would ask for each module, and
 * answers {@link PagesLooked}: Vite's own transform of each, no page drawn.
 */
export const PAGES_PATH = "/__cawco/pages";

/** What {@link PAGES_PATH} answers: every problem the stage keeps standing after the look. */
export interface PagesLooked {
  errors: StageError[];
}

/** The daemon's answer to {@link STAGE_DESIGN}: the stage's port and root, and its state after its pages were looked at. */
export interface DesignOpened {
  /** The toolchain root, from the design's folder: `.`. */
  dir: string;
  port: number;
  state: StageState;
}

/**
 * The daemon's control method that warms one stage for a design graph the
 * person is to open ({@link StageWarm}): answered at once, the warm-up run
 * after.
 */
export const STAGE_WARM = "stageWarm";

/**
 * A stage warmed for a design graph waiting on the person in its panel, or
 * as they come to something that opens it: started or woken, and each canvas's page asked of it as the panel asks
 * for it, which compiles its module graph before the person opens it. A
 * decision page's Previews draw from the design's build instead
 * (stage-build.ts).
 */
export interface StageWarm {
  /** What warms it, as the stage's use log names it. */
  by: string;
  /** Each canvas's states files, from the clone's root, every one on this stage. */
  canvases: string[][];
}

/**
 * A preview's server: `command`, run by the stage of the workspace or place
 * it was made in, inside that stage's boundary (a place's in its stage
 * clone, agent stage-clone.ts), in `cwd` (from the clone's root, or a
 * place's folder), with `PORT` set to `port`, which it serves on the
 * boundary's loopback. Supervised as a sheet's
 * Vite is: up once the port listens, looked at every {@link STAGE_HEALTH_MS},
 * started again {@link STAGE_RESTARTS} times, asleep after
 * {@link STAGE_IDLE_MS} with no viewer, stopped with its artifact and its
 * workspace. It never depends on the shell or session that asked for it.
 */
export interface ServeSpec {
  command: string;
  cwd: string;
  port: number;
}

/** The daemon's control method that starts a preview's server or wakes it ({@link ServeSpec}) in the workspace or place its ref names, answering its state. */
export const STAGE_SERVE = "stageServe";

/**
 * The daemon's control method that stops a preview's server (agent stage.ts
 * `stopServed`): `[workspace, port]`, the workspace or place it runs in
 * and its port, once no artifact is served from it. Answers whether one
 * ran. Its tree stays, and retires by the workspace sweep once nothing runs
 * in it.
 */
export const STAGE_SERVE_STOP = "stageServeStop";

/**
 * The daemon's control method that takes the pins whose files the hub has
 * yet to move into its own keeping, `[pins]`, as the machine registers: a
 * pin is a copy of a folder preview its machine made before the hub kept
 * each one's files itself (hub artifacts/folder-move.ts). Every other pin
 * it holds is let go (agent stage.ts `keepPins`). Answers how many went.
 */
export const STAGE_PINS = "stagePins";

/**
 * The daemon's control method that draws a served preview's page as its
 * author has it now, for the author's `artifact_read` with `png` ({@link
 * ServedPicture}): `[ref, ask]`, the workspace's own server, the one the
 * person is served, started or woken, and its page drawn in the machine's
 * own Chromium (agent stage.ts `drawServed`).
 */
export const STAGE_PICTURE = "stagePicture";

/** What {@link STAGE_PICTURE} draws: the server, the page on it, at what width, and the artifact's name for its words. */
export interface ServedPicture {
  name: string;
  path: string;
  serve: ServeSpec;
  width: number;
}

/** The daemon's control method that lets a design folder's tree go once its artifact is gone (hub `dropDesign`): its stages stopped, its stage's own files removed. */
export const STAGE_UNPIN = "stageUnpin";

/** How long a stage has to answer once started. The spec's number. */
export const STAGE_READY_MS = 60_000;

/** How long a place's stage clone's git may take, each cut or step (agent `stage-clone.ts`). Ours: a fetch from the same disk of what the object pool it borrows from lacks, or of one commit where none lends. */
export const STAGE_CLONE_GIT_MS = 60_000;

/**
 * The most a copy of a folder in no repository may hold, measured before it
 * is made (agent `stage-clone.ts` `copyBounded`): a place's stage clone of
 * such a folder. Past either limit, the copy is refused.
 * Ours: cockpit, a large monorepo with its fonts and images, copies as
 * 275 MiB in 7,834 files once what an install remakes is left out
 * (2026-11-22); this holds about four times that, and stays near 2% of the
 * 42 GB the hub's disk had free that day.
 */
export const STAGE_COPY_LIMIT = {
  // @limit measured: the largest place the fleet works in tracks 7,116 files of 238 MiB (cockpit, 2026-11-26)
  bytes: 1024 ** 3,
  // @limit measured: the largest place the fleet works in tracks 7,116 files of 238 MiB (cockpit, 2026-11-26)
  files: 50_000,
} as const;

/** How long a stage's install of its project inside its boundary may take (agent `stage-install.ts` `installProject`), before it starts. Ours. */
export const STAGE_INSTALL_MS = 180_000;

/** How long a place's stage clone may take before its stage starts (agent `stage-clone.ts`): its git, then its project's install (`installStage`). */
export const STAGE_CLONE_MS = STAGE_CLONE_GIT_MS + STAGE_INSTALL_MS;

/** How often the daemon asks a running stage whether it serves. The spec's number. */
export const STAGE_HEALTH_MS = 15_000;

/** How long a stage runs with no viewer and no agent read before it sleeps. The spec's number. */
export const STAGE_IDLE_MS = 30 * 60_000;

/** Starts a failed stage gets before it stays in `error`. The spec's number. */
export const STAGE_RESTARTS = 3;

/**
 * The dev toolchains a stage runs (spec §2): the project's own Vite, or
 * Astro's or Nuxt's, each started by its programmatic API with the stage's
 * plugins added; or, for a project with none of them (Next, Rsbuild, a page
 * with no build), `tune`: the stage answers Tune alone, and draws no sheet.
 */
export const STAGE_TOOLCHAINS = ["vite", "astro", "nuxt", "tune"] as const;
export type StageToolchain = (typeof STAGE_TOOLCHAINS)[number];
/** `value` as one of the {@link StageToolchain}s, or undefined when it is none. */
export const stageToolchainOf = (value: unknown): StageToolchain | undefined =>
  STAGE_TOOLCHAINS.find((one) => one === value);

/** The words for a project or component no stage shows: the owner's decision, an HTML page on the project's CSS (spec §10). */
export const AS_PAGE =
  "Show its components as an HTML page artifact (artifact_create kind page) that loads the project's built CSS.";

/**
 * The code a stage's refusal of a section carries when its states file isn't
 * there (Vite's `pluginCode`, which it sends the page with the error): the
 * canvas says the file isn't there yet, not that it doesn't compile.
 */
export const SECTION_MISSING = "cawco-section-missing";

/**
 * The stage's word to its pages (Vite's `hot.send`, a custom event) that a
 * states file a section found missing is written now, with its file from
 * the toolchain root: the page loads that section again. Vite has no module
 * of it to update, its load having failed.
 */
export const SECTION_WRITTEN = "cawco:section-written";

/**
 * The stage's word to its pages that a module failed to compile as a page
 * asked for it, its error with it, with the states files
 * (from the toolchain root) whose sections are drawn from that module: each
 * such section a page has drawn says so in its own place, its last drawing
 * taken down, until its next save that compiles draws it again.
 */
export const SECTION_BROKEN = "cawco:section-broken";

/**
 * The stage's word to its pages that a module whose compile error broke
 * sections ({@link SECTION_BROKEN}) compiles now, with the states files
 * that error broke and no other error breaks: each such section a page
 * drew is drawn again. Sent as Vite's update fetches the module, so its
 * framework has the new code in place by the time the page hears it. A
 * module outside the toolchain root updates no section's own module, so
 * this word is what draws it again.
 */
export const SECTION_MENDED = "cawco:section-mended";

/**
 * The stage's word to its pages that a file sections are drawn from was
 * saved and its framework's HMR swaps it in place (a component a states
 * file mounts, or a file it imports), with those states files from the
 * toolchain root. The drawing stays mounted, and its sheet is asked for again.
 * Sent just ahead of Vite's update, so the page asks once the update has
 * applied.
 */
export const SECTION_SWAPPED = "cawco:section-swapped";

/**
 * The stage's word to its own page (agent canvas rig.ts) that a file these
 * states files' sections are drawn from was saved, and the save's edition
 * ({@link EDITION_META}): each not drawn in a document at least that new is
 * drawn again in one that is.
 */
export const SECTION_SAVED = "cawco:section-saved";

/**
 * The stage's word to one page alone that a section it has just loaded is
 * drawn from a file saved after the page's code was gathered
 * ({@link EDITION_META}) and before its socket to the stage was open, which
 * no update told it of: the page loads that section again, which is then
 * of the edition said with it.
 */
export const SECTION_BEHIND = "cawco:section-behind";

/** What {@link SECTION_SAVED} carries. */
export interface SectionSaved {
  edition: number;
  files: string[];
}

/** A CSF story file: `Who.stories.ts`, `Card.stories.tsx`, `Page.stories.js`. */
export const STORY_FILE = /\.stories\.[cm]?[jt]sx?$/u;

/**
 * A states file as a design graph's create names it: the file alone (an
 * agent's own reading, which loads it whole), or `file:Story` naming one
 * story the person judges (the person's graph, {@link CanvasSpec} `named`).
 */
export const STATES_ENTRY = /\.stories\.[cm]?[jt]sx?(?::[A-Z][A-Za-z0-9_]*)?$/u;

/** A design graph's states entry ({@link STATES_ENTRY}) read: its file, and the story it names, if any. */
export const statesEntryOf = (
  entry: string
): { file: string; story: string | undefined } => {
  const cut = entry.lastIndexOf(":");
  return cut > 0 && STORY_FILE.test(entry.slice(0, cut))
    ? { file: entry.slice(0, cut), story: entry.slice(cut + 1) }
    : { file: entry, story: undefined };
};

/**
 * Where a stage is: `starting` its first start, `waking` a start after
 * sleep, `live` serving, `error` it could not start or failed its restarts,
 * `asleep` stopped for want of a viewer, started again on the next open.
 */
export type StageStatus = "starting" | "waking" | "live" | "error" | "asleep";

/**
 * What a canvas's section can't draw for, as the stage host keeps it until
 * it clears: the canvas page's own failure kinds (stage-host canvas
 * runtime.ts `SectionFailure`). `missing`: the states file isn't there,
 * cleared once it is written. `compile`: a module the stage couldn't
 * compile, cleared once it compiles again. `page`: its module didn't load
 * in the page (an import that names an export its module lacks, a throw as
 * it ran), as the page posted it ({@link PostedReport} `unloaded`), cleared
 * once a page loads it or its section module is served again.
 */
export type StageErrorKind = "missing" | "compile" | "page";
/** Every {@link StageErrorKind}. */
export const STAGE_ERROR_KINDS: readonly StageErrorKind[] =
  everyOf<StageErrorKind>()(["missing", "compile", "page"]);

/**
 * A section's problem as the stage host keeps it (its kind), and the doc's
 * `meta.stage.errors` carries it to the panel and the agent's read alike:
 * the file from the toolchain root (a missing states file, or the module
 * that doesn't compile), 1-based line and column when Vite's payload has
 * them, the stage's words (a missing file's) or Vite's message and code
 * frame, and the states files whose section it stops, which the hub files
 * it under.
 */
export interface StageError {
  column: number | null;
  file: string;
  frame: string | null;
  /** Always sent; optional on the wire, so an app built from this reads a hub from before it. */
  kind?: StageErrorKind;
  line: number | null;
  message: string;
  /** The states files (from the toolchain root) whose section it stops: a missing one itself, else each whose sheet imports the module. */
  sheets: string[];
  /** Met by a page a person uses alone, never by the stage's own reader: that page takes its saves in its own time, so it may be of code since changed. The agent is told of it once; a read of what was drawn leaves it out ({@link StageMet}). */
  viewer?: true;
}

/** A toolchain's summary line over the errors it lists ("Transform failed with 1 error:", Rolldown's "Build failed with 2 errors:"), which names none of them. */
const ERRORS_SUMMARY = /^\S.* failed with \d+ errors?:$/u;

/**
 * The line of a stage error's message that names what is wrong: its first
 * line that holds words, past a toolchain's summary line. Rolldown's
 * compile error opens "Transform failed with 1 error:" and says its reason
 * two lines down ("[PARSE_ERROR] Expected `>` but found `<`"), its own
 * diagnostic drawing under it; a message of one line is that line.
 */
export const stageErrorReason = (message: string): string => {
  const lines = message
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  return lines.find((line) => !ERRORS_SUMMARY.test(line)) ?? lines[0] ?? "";
};

/**
 * One named export of a story file: a story, by its export's 1-based place,
 * with its `args` as the file writes them. A literal arg (a string, number,
 * boolean, null, or an array or object of those) is its value; any other
 * (a fixture import, a function) is in `code`, its source text, and the
 * inspector shows it read-only.
 */
export interface Story {
  args: Record<string, unknown>;
  /** Args whose value is code, not a literal: their source text. */
  code: Record<string, string>;
  column: number;
  /** The story's own component, from the toolchain root, when it names one apart from the meta's. */
  component: string | null;
  /** The element its frame shows (`parameters.crop`, the story's, else the meta's; {@link StoryCrop}); null for the whole drawing. */
  crop: StoryCrop | null;
  /** Its CSF `name`, the name it is shown by where its export can't hold it (an apostrophe); null when it writes none. */
  display: string | null;
  /** Its form, from `parameters.viewport` (the story's, else the meta's); null when it names none. */
  form: Form | null;
  /** Why its `parameters.viewport` can't be read from its states file (an imported const, code), naming the story; null when it reads or names none. Its frames say it as their failure. */
  formUnread: string | null;
  /** The story its flow move starts from (`from`), when it declares one with a `play`. */
  from: string | null;
  /** Its doc comment in plain words, the frame's label; null when it has none (`unnamed`). */
  label: string | null;
  line: number;
  name: string;
  /** Whether it has a `play`: with `from`, a flow move. */
  play: boolean;
  /**
   * Why the inspector can't write this story's args, when it can't; null
   * when it can. `read` false: the story file builds it with code the
   * reader can't follow (an imported helper, a computed value), so
   * `component` and `args` say nothing of it, though it mounts all the same;
   * `reason` says its props can't be read and why. `read` true: its
   * component and args were read through a spread or a local helper,
   * shared code a pin changes. Its words are core words/story-read.ts.
   */
  readOnly: { read: boolean; reason: string } | null;
  /** Its CSF `tags`, as the file writes them (`failure`: an error state). */
  tags: string[];
}

/**
 * What a story's frame shows of its drawing (`parameters.crop`): the story
 * is laid out at its own width, as on its screen, and its frame cut
 * exactly to the border box of the element `selector` names (several: the
 * box round all of them), `pad` px round it for its shadow or what stands
 * beside it. Every reading of the frame is that box: the design graph, a
 * Preview, the render report, the picture. A selector that finds nothing
 * draws the whole story.
 */
export interface StoryCrop {
  pad: number;
  selector: string[];
}

/** A story's `parameters.crop` as its states file writes it, read; null where it is no crop (`{ selector: string | string[], pad?: number }`). */
export function storyCropOf(value: unknown): StoryCrop | null {
  if (typeof value !== "object" || value === null || !("selector" in value)) {
    return null;
  }
  const named = value.selector;
  const selector = (Array.isArray(named) ? named : [named]).filter(
    (one): one is string => typeof one === "string" && one.trim() !== ""
  );
  const pad = "pad" in value ? value.pad : 0;
  return selector.length > 0
    ? { selector, pad: typeof pad === "number" && pad > 0 ? pad : 0 }
    : null;
}

/** What a story file's default export says every story shares: its args, and the component each mounts unless it names its own. */
interface SheetMeta {
  args: Record<string, unknown>;
  code: Record<string, string>;
  /** The component, from the toolchain root; null when the meta names none the stage could resolve. */
  component: string | null;
  /** CSF's `title`, the section's path (`Settings/Pairing`); null when it has none. */
  title: string | null;
}

/**
 * A prop's type in Storybook's SBType names (`argTypes[name].type.name`),
 * which decides its control: `enum` the variant control, `boolean`,
 * `string` and `number` their fields, `slot` content that is a pin
 * (`Snippet`, `ReactNode`, a Vue slot), the rest read-only. A `token-*`
 * kind is a prop typed with one of the design system's generated token
 * types ({@link TOKEN_TYPES}): its options are the system's names.
 */
export type PropKind =
  | "string"
  | "number"
  | "boolean"
  | "enum"
  | TokenKind
  | "slot"
  | "function"
  | "object"
  | "array"
  | "other";

/** A prop whose type is a design system's colour, size or font names. */
export type TokenKind = "token-color" | "token-size" | "token-font";

/**
 * The type aliases a prop takes a design system's token names with, and the
 * kind docgen reads a prop typed with each as (the owner, 2026-10-16: "a
 * component that wants suggestions types its prop with one"): a DTCG
 * system's generated `tokens.ts` exports each as a string-literal union of
 * its names (packages/design-tokens/src/design-tokens.ts `tokenTypes`); a
 * project whose tokens are its Tailwind theme declares each itself, as a
 * template literal over Tailwind's namespaces (`--color-${string}`,
 * design-tokens tailwind-theme.ts `TOKEN_NAMESPACES`). Only a prop so typed
 * is offered token names.
 */
export const TOKEN_TYPES = {
  TokenColor: "token-color",
  TokenSize: "token-size",
  TokenFont: "token-font",
} as const satisfies Record<string, TokenKind>;
export type TokenType = keyof typeof TOKEN_TYPES;

/**
 * One prop of a component as its framework's docgen reads it, in
 * Storybook's argTypes/PropertyMeta shape (spec §6): Svelte's by
 * svelte2tsx and TypeScript's checker, Vue's by vue-component-meta,
 * React's by react-docgen (react-docgen-typescript where a type is past
 * it).
 */
export interface PropMeta {
  /** Its default as the source writes it, like `"neutral"`; null when it has none. */
  defaultValue: string | null;
  description: string | null;
  name: string;
  /** An enum's values, or a token kind's names, in the order its type lists them. */
  options?: (string | number)[];
  required: boolean;
  type: { name: PropKind; raw: string };
}

/**
 * The element's pass-through props a component names in its own props
 * (`class?: string` beside `HTMLAttributes`, React's `className`): they
 * restyle it from outside and make none of its states. An inspector lists
 * one only where the story sets it (the owner, 2026-11-05). `id`, `aria-*`
 * and `data-*` stay out: one only the element's types declare is already
 * dropped by docgen, and one the component names itself carries a meaning
 * of its own (ToolChips' `id` prefixes its popovers' ids, NsPopover's
 * `aria-label` names it, StickyFoot's `data-slot` is its parent's hook).
 */
const PASS_THROUGH_PROPS: ReadonlySet<string> = new Set([
  "class",
  "className",
  "style",
]);

/**
 * The props an inspector lists for a story: every one, a pass-through one
 * ({@link PASS_THROUGH_PROPS}) only where `sets(name)` says the story's
 * drawing takes it, so nothing that changes the drawing is hidden.
 */
export const inspectedProps = (
  props: PropMeta[],
  sets: (name: string) => boolean
): PropMeta[] =>
  props.filter((prop) => !PASS_THROUGH_PROPS.has(prop.name) || sets(prop.name));

/** Whether a story's file sets prop `name` for it: in its own args, literal or code, or in the meta's. */
export const fileSets = (
  name: string,
  story: Pick<Story, "args" | "code">,
  meta: Pick<SheetMeta, "args" | "code">
): boolean =>
  name in story.args ||
  name in story.code ||
  name in meta.args ||
  name in meta.code;

/**
 * A component's props as the stage read them. `types` says how: `checked`
 * by the TypeScript checker or a docgen of its own, `unknown` when nothing
 * could read them, with `note` saying why. `jsdoc`, from JSDoc and PropTypes
 * alone, is an older machine's, whose stages had only the project's compiler.
 */
export interface ComponentDoc {
  /** From the toolchain root. */
  file: string;
  name: string;
  note?: string;
  props: PropMeta[];
  types: "checked" | "jsdoc" | "unknown";
}

/** A sheet as its stage reads it: its stories, its meta, and the props of each component they mount. */
export interface SheetRead {
  components: ComponentDoc[];
  meta: SheetMeta;
  stories: Story[];
}

/**
 * A change to a story file through its stage: one story's `args` (`values`
 * set, `unset` dropped back to the meta's or the component's default), or a
 * story added (from args), duplicated, removed or moved. CawCo writes only
 * these (the owner, 2026-10-16); everything else in a sheet is a pin.
 *
 * `files` are the canvas's states files, each a direction of its design
 * or a section of it. The write is made in the one that exports the story
 * it names (`args.story`, or the op's `add`, `duplicate`, `remove` or
 * `move`): `file:Story` ({@link storyRefOf}) names that file outright, a
 * bare `Story` is the one file exporting it. A story added names its file
 * so, unless the canvas has one states file.
 *
 * `tune` is a kept Tune change (core stage-tune.ts `TuneKeep`): the
 * person's values written into the source lines that set them, on Save's
 * path. `dir` is the stage's toolchain root, or a folder under it, from the
 * clone's root (a design graph's stage, a served preview's folder).
 */
export type SheetWrite =
  | {
      args: {
        story: string;
        unset?: string[];
        values: Record<string, unknown>;
      };
      files: string[];
    }
  | { files: string[]; story: StoryOp }
  | { dir: string; tune: TuneKeep };

/** What a write through the stage did: a story file's write, or a keep's ({@link SheetWrite}'s `tune`). */
export type StageWritten = SheetWritten | TuneWritten;

/** A story export added, duplicated, removed, or moved before another (`before: null` to the end). */
export type StoryOp =
  | { add: string; args?: Record<string, unknown> }
  | { as: string; duplicate: string }
  | { remove: string }
  | { before: string | null; move: string };

/** What a write did: the story file's lines it changed (1-based, as written), and the sheet as it reads after. */
export interface SheetWritten {
  file: string;
  /** The project's formatter that shaped the changed statement, like "prettier 3.9.10"; null when the project has none. */
  formatted: string | null;
  lines: { from: number; to: number };
  sheet: SheetRead;
}

/**
 * What `design_map` asks (design graph §4): the components under `dir`
 * (from the workspace's root; omitted, every toolchain root's source
 * folder), those whose name holds `query`, or the one card of `component`
 * (a file); `limit` at a time from `cursor`, each a count line or
 * (`detailed`) its card.
 */
export interface DesignQuery {
  component?: string;
  cursor?: string;
  detailed?: boolean;
  dir?: string;
  limit?: number;
  query?: string;
}

/** Where a component is used, or what it renders: the other component, and its first call site (`file:line`) where its markup names it. */
export interface DesignLink {
  at: string | null;
  file: string;
  name: string;
}

/** A component in the library, as the map answers it: counts, or its card. Every file is from the workspace's root. */
export interface DesignCard {
  file: string;
  madeOf: number | DesignLink[];
  /** Flow moves its states files declare (`from` + `play`), detailed only. */
  moves?: { from: string; to: string }[];
  name: string;
  /** Its props as its source declares them, for one component's card only. */
  props?: PropMeta[];
  /** What the props read could not follow (a type imported from elsewhere, a rest of an element's attributes), one sentence; card only. */
  propsNote?: string;
  /** Stories across its states files. */
  states: number;
  /** Its states files, detailed only. */
  statesFiles?: string[];
  stories?: { label: string | null; name: string }[];
  usedIn: number | DesignLink[];
}

/** A toolchain root a map read: its folder from the workspace's root, its toolchain, and how many components it holds under the map's folder. */
export interface DesignRoot {
  components: number;
  dir: string;
  toolchain: StageToolchain;
}

/** A page of the design map. */
export interface DesignMap {
  components: DesignCard[];
  /** The folder the page covers, from the workspace's root. */
  dir: string;
  has_more: boolean;
  next_cursor: string | null;
  roots: DesignRoot[];
  /** What to do when the page was cut, one sentence. */
  steer?: string;
  total: number;
}

/**
 * An author's read of its design graph that couldn't reach its
 * workspace's stage (hub component.ts `stageRead`): the hop that failed, in
 * the preview proxy's kinds, and why, in the hub's words. Said in that read
 * alone: the person's panel loads the same stage, and its own load says
 * what it meets.
 */
export interface StageUnreached {
  down: PreviewDown;
  why: string;
}

/** What every stage's state says: where it is, where it runs, why it failed when it did, the compile errors standing now. */
interface StageStateOf {
  at: string;
  /** Where it runs from the clone's root ("." for the root itself): a sheet's toolchain root, a server's `cwd`. */
  dir: string;
  errors: StageError[];
  /** Why it is in `error`, one sentence; none otherwise. */
  message?: string;
  status: StageStatus;
}

/** A sheet's stage: the project's own dev toolchain on its toolchain root. */
interface SheetStageState extends StageStateOf {
  runs: "sheet";
  toolchain: StageToolchain;
}

/**
 * How a preview's server was started, for Tune's stamp (agent
 * preview-stamp.ts): CawCo's start of its toolchain, its own command
 * stamped through its environment, or its own command unstamped, with why.
 */
export interface ServerStart {
  /** `cawco`: CawCo started its dev toolchain itself, the stamp added in memory; `own`: its own command runs. */
  by: "cawco" | "own";
  /** How it runs and how its elements are placed, in words (core words/preview-start.ts). */
  words: string;
}

/** A workspace preview's server: the command its preview names (`serve`). */
interface ServerStageState extends StageStateOf {
  runs: "serve";
  /** How it was started, from its first start on. */
  start?: ServerStart;
}

/**
 * A stage as the hub keeps it in each of its artifacts' docs (`meta.stage`),
 * as the daemon states it: a sheet's, with the toolchain it runs, or a
 * workspace preview's server's.
 */
export type StageState = SheetStageState | ServerStageState;

/** The daemon's word on each change of a stage: every artifact of the workspace's that previews its port hears it. */
export interface StageFrame {
  kind: "stage";
  /** The port it serves on, in the workspace's network: a sheet's stage's or a preview's server's. */
  port: number;
  state: StageState;
  workspace: string;
}

/**
 * Every stage the daemon holds, sent as the hub acknowledges its register:
 * the machine's whole account of its stages, so one it doesn't name is over
 * (hub machine-stages.ts). An agent's end stops every stage and says nothing,
 * and a change told while no connection was open was dropped.
 */
export interface StagesFrame {
  kind: "stages";
  stages: StageFrame[];
}

/**
 * The daemon's word that a place's stage clone (agent `stage-clone.ts`) is
 * cut and in step, sent on each use: the hub files it as a workspace of the
 * stage kind (schema `workspaces.stageFor`), which its retire sweep settles
 * once the place's stage sleeps.
 */
export interface StageCloneFrame {
  /** The clone's workspace id (core workspace-policy.ts `stageCloneId`). */
  id: string;
  kind: "stage-clone";
  /** The clone's root. */
  path: string;
  /** The place whose sheets' stage runs in it. */
  place: string;
  /** The repository root of the checkout it was cut from. */
  repoRoot: string;
  /** Its scratch dir, its commands' `TMPDIR`. */
  tmp: string;
}

/** The daemon's answer to {@link STAGE_ENSURE}: the stage's port, root and state, and the sheet as it reads. */
export interface StageOpened {
  /** The toolchain root, from the clone's root. */
  dir: string;
  /** The sheet's story file, from the toolchain root. */
  file: string;
  port: number;
  /** What a browser last drew of the canvas's states files, each `unseen` since its file or a component it mounts changed. */
  report: RenderReport;
  sheet: SheetRead;
  state: StageState;
  /** What the sheet loads; null until a view has loaded it. */
  weight: SheetWeight | null;
}

/**
 * What the canvas page tells the pane on each run and each props refresh
 * (`cawco:sheet`, through the overlay): the section in view, as the stage
 * read it.
 */
export interface SheetOnPage extends SheetRead {
  /** Why its section can't be drawn now, the card the stage says it on standing; its stories are then those last read, none if it never loaded. Absent while it draws. */
  failed?: StageErrorKind;
  file: string;
}

/** A states file's sheet as its section's module carries it: its stories and meta, no props (those are read at {@link SHEET_PATH}). */
export type SectionSheet = Omit<SheetOnPage, "components" | "failed">;

/** The most characters a story's name has. */
export const STORY_NAME_LENGTH = 100;
/** A story's export name in a CSF file: `Roomy`. */
export const STORY_NAME = new RegExp(
  `^[A-Z][A-Za-z0-9_]{0,${STORY_NAME_LENGTH - 1}}$`,
  "u"
);
/** A story as a write or a read names it ({@link storyRefOf}): its export, or `file:Story` with its states file ({@link filesNamed}). */
export const STORY_REF = new RegExp(
  `^(?:[^:]+\\.stories\\.[cm]?[jt]sx?:)?${STORY_NAME.source.slice(1)}`,
  "u"
);
