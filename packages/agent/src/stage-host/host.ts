/**
 * A workspace's stage (live components, core `stage.ts`): the project's own
 * dev toolchain started by its own programmatic API from the project's own
 * config (spec §2): Vite's `createServer`, Astro's `dev()`, Nuxt Kit's
 * `loadNuxt` and `buildNuxt`; each with CawCo's plugins added to the Vite
 * inside it ({@link cawcoStage}, {@link stamp}) and nothing written into the
 * project. The daemon (agent `stage.ts`) writes this file, bundled, to
 * `<toolchain root>/.cawco/stage/host.mjs` and runs it there inside the
 * workspace's boundary on the machine's own bun (agent user-bun.ts: the first
 * on the agent's PATH, never the runtime a binary install embeds), a
 * process of its own, so the project's toolchain never meets CawCo's process
 * (the spike: the compiled binary's own module graph can't load a project's
 * Vite, `Cannot find module 'rolldown/parseAst'`).
 *
 * Its environment: `CAWCO_STAGE=1`, which a config reads to know it runs on
 * a stage (as Storybook's `STORYBOOK`); `CAWCO_STAGE_PORT`, the port it
 * listens on, on the boundary's loopback; `CAWCO_STAGE_FRAMEWORKS`, those the
 * project has, comma between, each story drawn by its component's own
 * (frameworks.ts); `CAWCO_STAGE_DESIGN=1` for a design folder's (agent stage-design.ts),
 * whose canvas frames its pages; `CAWCO_STAGE_KIT=1` for SvelteKit;
 * `CAWCO_STAGE_TOOLCHAIN`, which toolchain it starts. With
 * `CAWCO_STAGE_BUILD=1` it is no stage but one build's own process
 * ({@link answerBuild}), and with `CAWCO_STAGE_COMPILES=1` one that compiles
 * a project's designs and draws none ({@link makeCompiles}).
 *
 * It speaks to the daemon in JSON lines on stdout, each `{"cawco": <word>}`:
 * `ready` with its port once it serves, `errors` with every section's
 * problem standing (a states file that isn't written, a compile error)
 * whenever that changes, `beat`
 * every {@link BEAT_MS}, and `fatal`
 * with why it could not start (the daemon leaves such a stage in error, never
 * starting it again on its own). Vite's own words go to stderr (its logger at
 * "warn"). Once nothing reads its stdout (the daemon is gone), a beat's
 * write fails and the stage ends. Astro's and Nuxt's own words go to stderr
 * too (their `logLevel` at `warn`).
 *
 * Next to it, never through a preview (the hub answers `/__cawco/` itself
 * on every preview origin), the daemon reads a sheet ({@link STORIES_PATH}:
 * its stories, args and props), writes one ({@link WRITE_PATH}: a story's
 * args, a story added, duplicated, removed or moved), reads what it loads
 * ({@link WEIGHT_PATH}).
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  type Dirent,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
} from "node:fs";
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import {
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { json as streamJson } from "node:stream/consumers";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { QUIET_MS } from "@cawco/core/bounded";
import { type CodePlace, placeAskedIn } from "@cawco/core/code-place";
import { intoHead } from "@cawco/core/html-head";
import { isRecord } from "@cawco/core/is-record";
import {
  forcedFolders,
  linkedFolder as linkedFolderFrom,
  linkedRebundle,
  packageFiles,
} from "@cawco/core/linked-rebundle";
import { madeKept } from "@cawco/core/made-once";
import type { SectionPlan } from "@cawco/core/section-plan";
import { hostEnvironment } from "@cawco/core/session-env";
import {
  AS_PAGE,
  BEHIND_PATH,
  CANVAS_PATH,
  CANVAS_PLAN_ID,
  type ComponentDoc,
  canvasOf,
  EDITION_META,
  fileStoryRef,
  filesNamed,
  GENERATION_PARAM,
  HEALTH_PATH,
  MET_PATH,
  MODULES_PATH,
  OWN_PATH,
  PACKS_PATH,
  PAGE_FILE,
  PAGES_PATH,
  type PageError,
  type PageSection,
  type PagesLooked,
  type PostedAnswer,
  type PostedReport,
  RENDER_STATE_PARAM,
  RENDERED_PATH,
  REPORT_DIRECTIONS_PARAM,
  REPORT_PATH,
  REPORT_VIEW_PARAM,
  type RenderReport,
  type ReportAnswer,
  SAID_PATH,
  SECTION_BEHIND,
  SECTION_BROKEN,
  SECTION_MENDED,
  SECTION_MISSING,
  SECTION_SAVED,
  SECTION_SWAPPED,
  SECTION_WRITTEN,
  type SectionRender,
  type SectionSaved,
  type SectionSheet,
  type SectionUnloaded,
  SHEET_PATH,
  type SheetImport,
  type SheetRead,
  type SheetWeight,
  type SheetWrite,
  STAGE_BOUNDARY,
  STORIES_PATH,
  STORY_FILE,
  type StageBehind,
  type StageError,
  type StageFramework,
  type StageMet,
  type StageSaid,
  type StageToolchain,
  type StageWritten,
  type StoryOp,
  type StoryThrew,
  sectionName,
  stageFrameworkOf,
  stageToolchainOf,
  storyRefOf,
  storyWindow,
  sweptFiles,
  WEIGHT_PATH,
  WIDTH_DOCUMENT_PARAM,
  WRITE_PATH,
} from "@cawco/core/stage";
import {
  type BuiltCanvas,
  CANVAS_CONTRACT,
  type CanvasBuildAsk,
  type CanvasBuildOutput,
  type PagesBuildOutput,
} from "@cawco/core/stage-build";
import { FOLLOWS, LISTENING } from "@cawco/core/stage-graph";
import {
  OWN_CODE_PATH,
  type OwnAnswer,
  type OwnCode,
  type OwnModuleCodes,
} from "@cawco/core/stage-own";
import { TUNE_PATH, tuneAskOf } from "@cawco/core/stage-tune";
import {
  PostedReportSchema,
  SheetWriteSchema,
  StageMetSchema,
} from "@cawco/core/stored-shapes";
import { otherStatesName } from "@cawco/core/ui-mocks";
import { lastLines } from "@cawco/core/words/helpers";
import { sheetWords } from "@cawco/core/words/sheet";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";
import { Cache, Duration, Effect, Exit } from "effect";
import { init as lexerReady } from "es-module-lexer";
import type {
  Connect,
  ErrorPayload,
  HotPayload,
  InferCustomEventPayload,
  ViteDevServer,
} from "vite";
import { runPromise, runSync } from "../daemon-runtime";
import { fromPromise, type Rejected } from "../rejected";
import { APP_CHILD, answerApp, appEnded, relayToApp } from "./app-server";
import {
  builtSheets,
  noSheets,
  SHEET_MODULE,
  sheetReader,
} from "./build-sheets";
import {
  compiledOnce,
  preprocessedWhereTaken,
  type ResolvedConfig,
} from "./compiled-once";
import { answerDocgen, DOCGEN_CHILD, holdCheckers, propsOf } from "./docgen";
import { compiledRead, frameworkOf, JSX_FILE } from "./frameworks";
import {
  type ImportLiteral,
  importLiterals,
  unanalysed,
} from "./import-literals";
import {
  type GraphModule,
  generationIn,
  holdLink,
  linked,
  linkedKey,
  linkedModule,
  linkHead,
  packServed,
  REGISTRY_ADDRESS,
  releaseLinks,
} from "./link";
import { confirmedAsk } from "./place-confirm";
import { type StampKind, stampedModule } from "./stamp";
import {
  loadedNuxt,
  type Nuxt,
  type NuxtKit,
  nuxtApp,
  nuxtConfigModule,
} from "./nuxt-app";
import { publicFiles } from "./public-files";
import {
  codeWordOf,
  readStoryFile,
  StoryRefusal,
  storiesIn,
  storyNames,
  storyOnly,
  storyStatement,
  writeArgs,
  writeStoryOp,
} from "./story-file";
import { syncPipes } from "./sync-pipes";
import { tailwindRenewed } from "./tailwind-renewed";
import { type BundlerResolve, bundlerResolver } from "./tune/bundler-resolve";
import {
  preloadTune,
  tuneMoved,
  tuneTraced,
  tuneWarmCss,
} from "./tune/host-trace";
import { tuneWritten } from "./tune/write";
import {
  STYLESHEET,
  sheetImports,
  statesFileAt,
  statesNamesOf,
  uiMocks,
} from "./ui-mocks";
import { type VueParse, vueRead } from "./vue-sfc";

/** What the stage uses of a module node in Vite's graph. */
interface ModuleNode {
  file: string | null;
  id: string | null;
  importedModules: Set<ModuleNode>;
  importers: Set<ModuleNode>;
  /** Whether it takes its own updates (a component), so an edit under it goes no further up; undefined while Vite has not read its code. */
  isSelfAccepting?: boolean;
  /** When it was last changed under a page (Vite's HMR), whose importers then ask for it with `?t=`; 0 when never. */
  lastHMRTimestamp: number;
  /** Its code as last served; null until a page asked for it. */
  transformResult: { code: string; map?: unknown } | null;
  url: string;
}

/** A module as Vite's transform serves it: its code, its source map, and the ETag its middleware answers with. */
interface Transformed {
  code: string;
  etag?: string;
  map?: unknown;
}

/** What the stage uses of the project's dev server: Vite's own API, its Environment API from Vite 6 on. */
interface DevServer {
  close: () => Promise<void>;
  /** Its resolved config: what Vite starts again for when it moves (its `handleHMRUpdate`), besides its base. */
  config: {
    base: string;
    configFile?: string;
    configFileDependencies: string[];
    /** The dir its env files are read from; `false` (Vite 7 on) reads none. */
    envDir: string | false;
    mode: string;
  };
  environments: {
    client: {
      config: { optimizeDeps?: { include?: string[] } };
      /** Vite's optimizer of the project's dependencies: its `browserHash` names the deps it last built (each served at `?v=<hash>`); each dependency found since, with the build that bundles it while it runs. */
      depsOptimizer?: {
        metadata: {
          browserHash: string;
          discovered: Record<string, { processing?: Promise<void> }>;
          /** Each dependency built, with where it stands and the file it was built from. */
          optimized?: Record<string, { file: string; src?: string }>;
        };
      } | null;
      /** Vite's HMR channel to the pages: the stage's own events ({@link SECTION_HELD}, {@link SECTION_WRITTEN}) are typed by the augmentation of its `CustomEventMap` below. */
      hot: ViteDevServer["environments"]["client"]["hot"];
      pluginContainer: {
        /** What every module Vite reads goes through, whichever plugin answers it. */
        load: (id: string, ...rest: unknown[]) => Promise<unknown>;
        resolveId: (
          id: string,
          importer?: string,
          options?: { custom?: Record<string, unknown> }
        ) => Promise<{ id: string } | null>;
        /** Every plugin's hook of a file the watcher reports. */
        watchChange: (
          file: string,
          change: { event: "create" | "delete" | "update" }
        ) => Promise<void>;
      };
      /** Vite's own transform of `url` ahead of a page's ask (its `warmupRequest`): kept in its graph, an error logged and passed by. */
      warmupRequest: (url: string) => Promise<void>;
      /** Vite's transform of `url` as its middleware asks it for a page (`environment.transformRequest`): what a request's error is thrown from. */
      transformRequest: (
        url: string,
        ...rest: unknown[]
      ) => Promise<Transformed | null>;
      /** Its start: Vite's optimizer reads the project's dependencies, once the server that was is closed. */
      listen: (server: unknown) => Promise<void>;
      /** Its end; a server that failed to start is closed unlistened. */
      close: () => Promise<void>;
      moduleGraph: {
        getModuleById: (id: string) => ModuleNode | undefined;
        getModuleByUrl: (url: string) => Promise<ModuleNode | undefined>;
        getModulesByFile: (file: string) => Set<ModuleNode> | undefined;
        idToModuleMap: Map<string, ModuleNode>;
        invalidateModule: (mod: ModuleNode, ...rest: unknown[]) => void;
        /** What Vite does with a file its watcher saw change: each of its modules, and their importers, let go of. */
        onFileChange: (file: string) => void;
      };
    };
  };
  httpServer: { address: () => { port: number } | string | null } | null;
  listen: () => Promise<unknown>;
  middlewares: {
    use: (
      handle: (
        req: Connect.IncomingMessage,
        res: ServerResponse,
        next: (error?: unknown) => void
      ) => void
    ) => void;
  };
  /** Vite's start of its whole server again, its own answer to a config or env file's change and what a plugin calls for its own. */
  restart: (forceOptimize?: boolean) => Promise<void>;
  /** Vite's SSR transform (its `ssrTransform`, exported as `moduleRunnerTransform`): code in the shape a `ModuleRunner` evaluates, its map from the code it was handed, and what that imports statically. */
  ssrTransform: (
    code: string,
    inMap: null,
    url: string,
    originalCode: string
  ) => Promise<{ code: string; deps?: string[]; map?: unknown } | null>;
  transformIndexHtml: (
    url: string,
    html: string,
    originalUrl?: string
  ) => Promise<string>;
  /** Vite's file watcher (chokidar): a `change` on it is what Vite's HMR runs on. */
  watcher: {
    add: (paths: string[]) => unknown;
    emit: (event: "add" | "change" | "unlink", file: string) => boolean;
    on: (
      event: "add" | "change" | "unlink",
      listener: (file: string) => void
    ) => unknown;
  };
}

/** What the stage uses of a Vite logger (vite.dev/guide/api-javascript `createLogger`). */
interface ViteLogger {
  error: (message: string, options?: object) => void;
}

/** The project's own Vite, as the stage uses it. */
interface Vite {
  createLogger: (level: "warn") => ViteLogger;
  createServer: (config: object) => Promise<DevServer>;
}

/** What Vite's logger says as a config file fails to load, before it throws the load's own error (Vite 8.3 `loadConfigFromFile`). */
const CONFIG_UNREAD = "failed to load config from";

/** The project's own Astro, as the stage uses it: its programmatic `dev()` (docs.astro.build/en/reference/programmatic-reference/). */
interface Astro {
  dev: (config: object) => Promise<{
    address: { port: number };
    stop: () => Promise<void>;
  }>;
}

/** What the stage uses of the project's `astro/config`: the Vite config its Astro runs on. */
interface AstroConfigs {
  getViteConfig: (
    vite: object,
    astro: object
  ) => (env: {
    command: "build";
    mode: string;
  }) => Promise<Record<string, unknown>>;
}

/** A toolchain once it serves: its port, what it is, how it ends, and the files it starts again for. */
interface Started {
  close: () => Promise<void>;
  port: number;
  /**
   * The files, from the root, whose move Vite answers by starting its server
   * again ({@link restartsOn}): its restart closes every connection it holds,
   * a request it is answering among them. None for Astro and Nuxt, which no
   * design runs on.
   */
  restartsOn: string[];
  version: string;
}

/** How often the stage tells the daemon it is alive. The daemon's health look is the spec's; this only ends a stage nobody reads. */
const BEAT_MS = 15_000;
/** A states file's section module: `cawco:sheet/<file>.js`. */
const VIRTUAL = "cawco:sheet/";
/** The canvas's own modules: its entry, runtime, adapter, Svelte props holder and Vite's module runner. */
const VIRTUAL_STAGE = "cawco:stage/";

/**
 * Bundled in by build.ts: the canvas's browser runtime (canvas/runtime.ts,
 * every page a person uses), the stage's own page's runtime with its reader
 * (canvas/reader.ts, `by=stage` alone), CawCo's tokens and the house faces.
 */
declare const __CANVAS_RUNTIME__: string;
declare const __CANVAS_READER__: string;
/** Bundled in by build.ts: what a build mounts its stories with (canvas/story.ts). */
declare const __CANVAS_STORY__: string;
/** Bundled in by build.ts: what a build runs a story's play with (canvas/played.ts). */
declare const __CANVAS_PLAY__: string;
declare const __CANVAS_TOKENS__: string;
declare const __CANVAS_FACES__: string;
declare const __CANVAS_FACE_FILES__: Record<string, string>;
/** Bundled in by build.ts: a design folder's canvas (canvas/pages.ts). */
declare const __PAGES_STAGE__: string;
const CANVAS_RUNTIME = __CANVAS_RUNTIME__;
const CANVAS_READER = __CANVAS_READER__;
const CANVAS_STORY = __CANVAS_STORY__;
const CANVAS_PLAY = __CANVAS_PLAY__;
const PAGES_STAGE = __PAGES_STAGE__;
const CANVAS_TOKENS = __CANVAS_TOKENS__;
const CANVAS_FACES = __CANVAS_FACES__;
const root = process.cwd();
/** Where states file `file` (from the root) stands: at the name given, else at its other one (core ui-mocks.ts). Every section is kept and answered under the name it was asked by. */
const storyAt = (file: string): string => statesFileAt(root, file);
const port = Number(process.env.CAWCO_STAGE_PORT);
const kit = process.env.CAWCO_STAGE_KIT === "1";
/** The stage's own folder: this file, its caches and its builds, no part of the project ({@link ownUnwatched}, build.ts `writeStageHost`). */
const OWN_DIR = resolve(root, ".cawco/stage");
/**
 * The toolchain's caches, beside this file in the stage's own git-excluded
 * dir, never in `node_modules`: a place's `node_modules` (a symlink, a
 * workspace's hoisted to a folder above the place) can be read-only in its
 * boundary (EROFS). Vite's `cacheDir` "Default: `node_modules/.vite` … an
 * absolute file system path or a path relative to project root"
 * (vite.dev/config/shared-options); Astro's own "Default:
 * `./node_modules/.astro`" (docs.astro.build/en/reference/
 * configuration-reference/); Nuxt keeps "Explicit `vite.cacheDir` values"
 * (github.com/nuxt/nuxt/pull/35626). Vite's watcher ignores its `cacheDir`.
 * Its prebundle (`deps/`) is made again where a dependency patch changed
 * (core linked-rebundle.ts).
 */
const CACHE_DIR = join(OWN_DIR, "cache");
/** Nuxt's global CSS (`css` in its config) and source dir, once it has loaded. */
let nuxtOptions: Nuxt["options"] | undefined;

const say = (word: string, rest: object = {}) => {
  process.stdout.write(`${JSON.stringify({ cawco: word, ...rest })}\n`);
};
// Nobody reads the stage's words any more: its daemon is gone, and so is it.
process.stdout.on("error", () => process.exit(0));

/** `value` of the environment variable `name`; the stage's `fatal` word, and its end, where it names none. */
const environed = <T>(value: T | undefined, name: string): T => {
  if (value === undefined) {
    say("fatal", { message: `${name} names nothing the stage runs.` });
    process.exit(1);
  }
  return value;
};
/** A design folder's stage (`CAWCO_STAGE_DESIGN=1`, agent stage-design.ts): its canvas frames its pages ({@link servePages}). */
const design = process.env.CAWCO_STAGE_DESIGN === "1";
/** Every framework the project has. */
const frameworks: StageFramework[] = (process.env.CAWCO_STAGE_FRAMEWORKS ?? "")
  .split(",")
  .flatMap((one) => stageFrameworkOf(one) ?? []);
const toolchain = environed(
  stageToolchainOf(process.env.CAWCO_STAGE_TOOLCHAIN),
  "CAWCO_STAGE_TOOLCHAIN"
);

/** An export map entry's file for an ES import: a string, or its `import` (then `default`) condition's. */
const importOf = (entry: unknown): string | undefined => {
  if (typeof entry === "string") {
    return entry;
  }
  if (typeof entry !== "object" || entry === null) {
    return undefined;
  }
  const imported = "import" in entry ? entry.import : undefined;
  const fallback = "default" in entry ? entry.default : undefined;
  return importOf(imported ?? fallback);
};

/** An export map's entry for `subpath`; undefined where the map is none. */
const exportedAs = (exports: unknown, subpath: string): unknown =>
  typeof exports === "object" && exports !== null
    ? Reflect.get(exports, subpath)
    : undefined;

/** A package's file for an ES import of its `subpath`, by its manifest's export map, else its `module` or `main` for its root. */
function entryOf(
  manifest: { exports?: unknown; main?: string; module?: string },
  subpath: string
): string | undefined {
  const { exports } = manifest;
  // `"exports": "./x.js"` or a conditions object: sugar for `".": …`.
  const sugar =
    typeof exports === "string" ||
    (exports &&
      !Object.keys(exports).some((key: string) => key.startsWith(".")));
  if (subpath !== ".") {
    return sugar ? undefined : importOf(exportedAs(exports, subpath));
  }
  return (
    importOf(sugar ? exports : exportedAs(exports, ".")) ??
    manifest.module ??
    manifest.main
  );
}

/** Package `name`'s folder as code in `from` finds it, its links followed: from there up, as Node walks (a workspace's packages hoist; Node takes `import.meta.resolve`'s parent only behind a flag, so the walk is the stage's own). */
function packageFolder(from: string, name: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    const folder = join(dir, "node_modules", name);
    if (existsSync(join(folder, "package.json"))) {
      return realpathSync(folder);
    }
    if (dirname(dir) === dir) {
      throw new Error(`${name} is not installed under ${from}`);
    }
  }
}

/** What an ES import of the package in `folder` (its `subpath` export: `nuxt/kit` is `nuxt`'s `./kit`) loads, and its version. */
function packageEntry(
  folder: string,
  subpath = "."
): { href: string; version: string } {
  const manifest = JSON.parse(
    readFileSync(join(folder, "package.json"), "utf8")
  );
  const entry = entryOf(manifest, subpath);
  if (!entry) {
    throw new Error(`${manifest.name} exports no ${subpath} in ${folder}`);
  }
  return {
    href: pathToFileURL(join(folder, entry)).href,
    version: String(manifest.version),
  };
}

/** The packages each toolchain runs its Vite through, each found from the one before it, the first from the project, which may not list the Vite itself. */
const VITE_THROUGH: Record<StageToolchain, string[]> = {
  vite: [],
  astro: ["astro"],
  nuxt: ["nuxt", "@nuxt/vite-builder"],
};
/** The Vite the project's toolchain runs. */
const toolchainVite = (): { href: string; version: string } =>
  packageEntry(
    packageFolder(
      VITE_THROUGH[toolchain].reduce<string>(packageFolder, root),
      "vite"
    )
  );

/** The project's own copy of `name`, found from the toolchain root. */
const projectPackage = (
  name: string,
  subpath?: string
): { href: string; version: string } =>
  packageEntry(packageFolder(root, name), subpath);

/** Package `name`'s real folder when it is linked (core linked-rebundle.ts `linkedFolder`), found from the project's root up. */
const linkedFolder = (name: string): string | null =>
  linkedFolderFrom(root, name);

/** Whether module `mod` is a script a page was handed an import of (an importer of it served) that has no code served: its transform threw. */
const failedServe = (mod: ModuleNode): boolean =>
  mod.transformResult === null &&
  !mod.url.includes("?") &&
  [...mod.importers].some((importer) => importer.transformResult !== null);

/** Whether `file` is a package's own manifest outside `node_modules`: the project's, or a linked workspace package's. */
const isManifest = (file: string): boolean =>
  file.endsWith(`${sep}package.json`) &&
  !file.includes(`${sep}node_modules${sep}`);

/** The manifests of the project's linked workspace packages (`workspace:*`), each in its real folder. */
function linkedManifests(): string[] {
  const own = join(root, "package.json");
  if (!existsSync(own)) {
    return [];
  }
  const manifest: unknown = JSON.parse(readFileSync(own, "utf8"));
  const names = DEPENDENCY_FIELDS.flatMap((field) => {
    const deps: unknown =
      manifest && typeof manifest === "object"
        ? Reflect.get(manifest, field)
        : undefined;
    return deps && typeof deps === "object" ? Object.keys(deps) : [];
  });
  return [...new Set(names)]
    .map(linkedFolder)
    .filter((dir): dir is string => dir !== null)
    .map((dir) => join(dir, "package.json"));
}
const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];

/**
 * A manifest edit reaches Vite's resolver as a file created. Vite 8
 * resolves imports in Rolldown's native resolver (`builtin:vite-resolve`),
 * which caches every package.json it reads and clears that cache on a
 * watched file created or deleted, never on one changed (rolldown 1.2.12
 * `vite_resolve_plugin.rs` `watch_change`: "WatcherChangeKind::Create |
 * WatcherChangeKind::Delete => { self.resolvers.clear_cache(); }
 * WatcherChangeKind::Update => {}"; the same on main). An export added to
 * `@cawco/core` while the stage ran stayed "not exported under the
 * conditions" until a restart, and a linked package's manifest was not
 * even watched: Vite watches "the `root`" (vite.dev/config/server-options
 * `server.watch`) and its JS resolver's own manifests, which the native
 * resolver never reads through. So each linked package's manifest is
 * watched, and a change to any manifest is handed to Vite's watcher as an
 * `add`, its own path for a file created: every environment's plugins hear
 * it (`watchChange` with `create`: the native resolver clears its cache,
 * Vite's `vite:watch-package-data` drops its package data), then its HMR
 * runs with it ({@link cawcoStage}'s `hotUpdate` loads each section whose
 * module failed again). Nothing restarts.
 */
function relinkOnManifestChange(dev: DevServer): void {
  dev.watcher.add(linkedManifests());
  dev.watcher.on("change", (file) => {
    if (isManifest(file)) {
      dev.watcher.emit("add", file);
    }
  });
}

/** Field `name` of a thrown value, read by name: an Error's own `message` is no enumerable property, so a spread of it leaves the message out. */
const fieldOf = (from: unknown, name: string): unknown =>
  typeof from === "object" && from !== null
    ? Reflect.get(from, name)
    : undefined;

/**
 * A compile error of Vite 8's that gathers others (Vite's `transformWithOxc`
 * and Rolldown's own: "Transform failed with 1 error:", each gathered one
 * in `errors`) made to say its first as its own. The gathering error's
 * message names none of them on its first line, its own `loc` is where Vite
 * threw it from, a line of Vite's code (line 7669 of a one-line App.tsx,
 * Vite 8.3.6), and its `frame` is empty. A gathered error's message is its
 * reason on its first line ("[PARSE_ERROR] Unexpected token") over its
 * diagnostic drawn around the place (its header names the file from where
 * Vite runs), and its `loc` that place, the file absolute. Its message
 * becomes the gathered reasons, one a line, the first's first; its place
 * the first's; its frame the first's own, else one drawn from the file at
 * that place ({@link codeFrame}), as Vite draws its own. Vite's
 * page error (`prepareError`) and the stage's keep ({@link keepSent}) then
 * read the module's own words and place, on every path a transform throws by.
 */
function gatheredSaid(error: unknown): void {
  const errors: unknown = fieldOf(error, "errors");
  if (!(error instanceof Object && Array.isArray(errors))) {
    return;
  }
  const first: unknown = errors[0];
  const said = errors
    .map((one: unknown) => fieldOf(one, "message"))
    .filter((one): one is string => typeof one === "string");
  if (said.length === 0) {
    return;
  }
  const reasons = said.map((one) => one.trim().split("\n")[0] ?? "");
  const own = fieldOf(first, "frame");
  const loc = fieldOf(first, "loc");
  const file = fieldOf(loc, "file");
  const line = fieldOf(loc, "line");
  const column = fieldOf(loc, "column");
  Reflect.set(error, "message", reasons.join("\n"));
  // Its module's id stays the one Vite gave: the gathered error's may be the bare name.
  if (loc) {
    Reflect.set(error, "loc", loc);
  }
  const placed =
    typeof file === "string" &&
    typeof line === "number" &&
    typeof column === "number";
  const drawn = placed ? codeFrame(resolve(root, file), line, column) : null;
  const frame = typeof own === "string" && own !== "" ? own : drawn;
  if (frame) {
    Reflect.set(error, "frame", frame);
  }
}

/**
 * Each error a page's request for a module throws names that module. Vite
 * sends a page its error with the error's own `id` (`prepareError`: "id:
 * err.id"), which a plugin's transform error carries; the native
 * resolver's throw from inside Vite's import analysis carries neither an
 * `id` nor a `loc` (`"./x" is not exported under the conditions …`,
 * `plugin: "builtin:vite-resolve"`), so the stage kept it under no file
 * and no sheet, and its frames read `unseen`. Vite's middleware asks
 * `environment.transformRequest(url)` for every module a page fetches; an
 * error thrown from it that names no module is given the id of the module
 * at `url`, the one whose transform threw, and goes on as Vite's own:
 * kept by `keepSent` under that module, with its sheets. An error that
 * gathers others ({@link gatheredSaid}) says them as its own first. A
 * transform that succeeds lets go of the errors of modules no page asks
 * for any more ({@link letGoUnasked}).
 *
 * None is made before the server listens ({@link startedOf}).
 */
function nameFailedModules(dev: DevServer): void {
  const env = dev.environments.client;
  const started = startedOf(env);
  const transform = env.transformRequest.bind(env);
  const warm = env.warmupRequest.bind(env);
  env.warmupRequest = async (url) => {
    await started;
    await warm(url);
  };
  env.transformRequest = async (url, ...rest) => {
    await started;
    try {
      const result = await transform(url, ...rest);
      // Its imports are in the graph now: an import it dropped may leave a failed module no page asks for.
      letGoUnasked();
      return result;
    } catch (error) {
      gatheredSaid(error);
      if (fieldOf(error, "code") === UNLOADED) {
        await nameMissedImports(env, url);
      }
      if (error instanceof Object && !Reflect.get(error, "id")) {
        const mod = await env.moduleGraph
          .getModuleByUrl(url)
          .catch(() => undefined);
        if (mod?.id) {
          Reflect.set(error, "id", mod.id);
        }
      }
      throw error;
    }
  };
}

/** Vite's code for a module no plugin and no file gives it. */
const UNLOADED = "ERR_LOAD_URL";

/**
 * A file that went is still asked for by each importer Vite holds compiled,
 * and Vite answers that request 404 and tells no page: the stage had no
 * word on it, and a section said only the browser's "Failed to fetch
 * dynamically imported module". Each importer of the module at `url`, its
 * file gone, is compiled again: its import then fails to resolve, naming the
 * file, and is kept as any compile error is ({@link keepSent}), before the
 * request is answered.
 */
async function nameMissedImports(
  env: DevServer["environments"]["client"],
  url: string
): Promise<void> {
  const missed = await env.moduleGraph
    .getModuleByUrl(url)
    .catch(() => undefined);
  if (!missed?.file || existsSync(missed.file)) {
    return;
  }
  for (const importer of [...missed.importers]) {
    env.moduleGraph.invalidateModule(importer);
    await env.transformRequest(importer.url).catch((error: unknown) => {
      if (!MOVED_ON.has(String(fieldOf(error, "code")))) {
        keepSent(thrownPayload(error));
      }
    });
  }
}

/**
 * Settles once `env` listens, or is closed without. Until then Vite's
 * optimizer knows no dependency, so a module transformed imports a
 * pre-bundled package's source, and that transform is served for as long as
 * the server runs: the dashboard's icons came one module each, 1,400 of
 * them, and its graph drew nothing until another write started Vite again.
 * No page can ask so early; the stage does, its walks of what a sheet draws
 * asking {@link server}, which a restart makes the new one as its plugins
 * are configured, while the old one still answers.
 */
function startedOf(
  env: Pick<DevServer["environments"]["client"], "close" | "listen">
): Promise<void> {
  const started = Promise.withResolvers<void>();
  const listen = env.listen.bind(env);
  const close = env.close.bind(env);
  env.listen = (on) => listen(on).finally(started.resolve);
  env.close = () => {
    started.resolve();
    return close();
  };
  return started.promise;
}

/** The project's dev server, once it stands: what resolves a story's imports and sends its pages HMR words. */
let server: DevServer | undefined;

/** How an import of `importer` (absolute) resolves to a file on disk: null when it resolves to nothing there. */
type Resolve = (source: string, importer: string) => Promise<string | null>;

/** What reading a states file asks of the project's modules: the live stage's dev server ({@link LIVE_MODULES}), or a build's own plugin context, in a process with no dev server. */
interface Modules {
  /** File `file` (absolute) compiled as a page is served it; throws its compile error. */
  compile: (file: string) => Promise<unknown>;
  resolve: Resolve;
}

/** A tune-only stage's resolver (bundler-resolve.ts): made once, its bundler config's aliases read at its start. */
let bundler: Promise<BundlerResolve> | undefined;

/**
 * An import of `importer` (absolute) resolved as the project's own bundler
 * does, from the root; null when it resolves to nothing on disk: by its
 * Vite (its aliases: `#lib`, `$lib`, `@/`), or on a tune-only stage, whose
 * project has no Vite, as its bundler resolves (tune bundler-resolve.ts).
 */
async function resolved(
  source: string,
  importer: string
): Promise<string | null> {
  if (toolchain === "tune") {
    bundler ??= bundlerResolver(root);
    return (await bundler)(source, importer);
  }
  const found = await server?.environments.client.pluginContainer
    .resolveId(source, importer)
    .catch(() => null);
  const file = found?.id.split("?")[0];
  return file && existsSync(file) ? file : null;
}

const LIVE_MODULES: Modules = {
  compile: async (file) =>
    await server?.environments.client.transformRequest(addressOf(file)),
  resolve: resolved,
};

/**
 * A story file's sheet without its props: its stories (each its export's
 * name, 1-based place and args) and its meta, and each component its stories
 * mount, by its file, under the name the file imports it by. What a
 * section's module carries ({@link sectionModule}): no draw waits on docgen.
 * Its imports resolved by `modules`.
 */
async function sheetOf(
  file: string,
  text?: string,
  modules: Modules = LIVE_MODULES
): Promise<{
  mounted: Map<string, string>;
  sheet: Omit<SheetRead, "components">;
}> {
  const abs = storyAt(file);
  const read = readStoryFile(abs, text ?? readFileSync(abs, "utf8"));
  // Each name a story or the meta mounts, resolved once however many name it.
  const named = [
    ...new Set([
      read.meta.component,
      ...read.stories.map((story) => story.component),
    ]),
  ];
  const files = new Map(
    await Promise.all(
      named.map(async (name) => {
        const source = name ? read.imports.get(name) : undefined;
        return [
          name,
          source ? await modules.resolve(source, abs) : null,
        ] as const;
      })
    )
  );
  const fileOf = (name: string | null): string | null =>
    files.get(name) ?? null;
  const metaFile = fileOf(read.meta.component);
  const owns = read.stories.map((story) => fileOf(story.component));
  // An Astro component renders on the server only: no mount adapter puts one in a frame.
  const astro = [metaFile, ...owns].find((one) => one && ASTRO_FILE.test(one));
  if (astro) {
    throw new StoryRefusal({
      message: `${relative(root, astro)} is an Astro component, which renders only on the server, so no sheet mounts it; a sheet mounts the project's Svelte, Vue, React, Solid or Preact components. ${AS_PAGE}`,
    });
  }
  const stories = read.stories.map((story, at) => {
    const own = owns[at];
    return { ...story, component: own ? relative(root, own) : null };
  });
  const names = new Map<string, string>();
  if (metaFile && read.meta.component) {
    names.set(metaFile, read.meta.component);
  }
  read.stories.forEach((story, at) => {
    const own = owns[at];
    if (own && story.component) {
      names.set(own, story.component);
    }
  });
  return {
    mounted: names,
    sheet: {
      stories,
      meta: {
        args: read.meta.args,
        code: read.meta.code,
        component: metaFile ? relative(root, metaFile) : null,
        title: read.meta.title,
      },
    },
  };
}

/** The framework of file `file` (absolute), by the one rule (frameworks.ts). */
const ownFramework = (
  file: string,
  modules: Modules
): Promise<StageFramework> =>
  frameworkOf(file, {
    ...modules,
    config: `${toolchain}.config`,
    frameworks,
    named: (one) => relative(root, one),
  });

/** The lines of a section's module that say which framework's adapter draws each story of `sheet`, states file `file`'s: its component's own ({@link frameworkOf}), and, for one that names none, the states file's. */
async function storyMounts(
  file: string,
  { meta, stories }: Omit<SheetRead, "components">,
  modules: Modules
): Promise<string> {
  const by = await Promise.all(
    stories.map(async ({ component, name }) => {
      const drawn =
        component ?? meta.component ?? relative(root, storyAt(file));
      return [
        name,
        await ownFramework(resolve(root, drawn), modules).catch(
          (error: unknown) => {
            throw new StoryRefusal({
              message: error instanceof Error ? error.message : String(error),
            });
          }
        ),
      ] as const;
    })
  );
  const imports = [...new Set(by.map(([, framework]) => framework))].map(
    (framework) =>
      `import { mountStory as ${framework} } from "${VIRTUAL_STAGE}adapter-${framework}.js";`
  );
  const mounts = by.map(
    ([name, framework]) =>
      `${JSON.stringify(name)}: { framework: "${framework}", mount: ${framework} }`
  );
  return `import { drawnBy } from "${VIRTUAL_STAGE}adapter.js";
${imports.join("\n")}
drawnBy(${JSON.stringify(file)}, { ${mounts.join(", ")} });
`;
}

/**
 * The project's preview file as a page stands every story in it. Its
 * decorators are written for one framework, and in a project with several
 * they wrap that one's stories alone: a React provider holds no Svelte
 * component. A preview file that reaches no component, or several
 * frameworks', says none, and its decorators wrap every story.
 */
async function previewModule(modules: Modules): Promise<string | null> {
  const file = previewFile();
  if (!file) {
    return null;
  }
  const framework =
    frameworks.length > 1
      ? await ownFramework(file, modules).catch(() => null)
      : null;
  return `import * as module from ${JSON.stringify(file)};
import { decoratesOnly } from "${VIRTUAL_STAGE}adapter.js";
const preview = module.default ?? module;
decoratesOnly(${JSON.stringify(framework)}, preview.decorators);
export default preview;
`;
}

/**
 * A story file as its stage reads it: its sheet ({@link sheetOf}) and the
 * props of each component its stories mount, by each framework's docgen
 * (docgen.ts). A component the stage could not resolve has no props, and
 * says so.
 */
async function sheetRead(file: string, text?: string): Promise<SheetRead> {
  const { mounted, sheet } = await sheetOf(file, text);
  const components: ComponentDoc[] = await Promise.all(
    [...mounted].map(([component, name]) => propsOf(component, name))
  );
  return { ...sheet, components };
}

/** The component files a states file mounts (its meta's and its stories' own), absolute: what its frames are drawn from. */
async function mountedFiles(abs: string, text: string): Promise<string[]> {
  const read = readStoryFile(abs, text);
  const names = [
    read.meta.component,
    ...read.stories.map((story) => story.component),
  ].filter((name): name is string => !!name);
  const files = await Promise.all(
    [...new Set(names)].map((name) => {
      const source = read.imports.get(name);
      return source ? resolved(source, abs) : Promise.resolve(null);
    })
  );
  return files.filter((file): file is string => !!file);
}

/** A module another imports, as Vite's graph holds it: its address (the dev server's base off), its file, and whether the import is an `import()`. */
interface Imported {
  dynamic: boolean;
  file: string | null;
  url: string;
}

/** Each served module's imports, by the transform that wrote them, read once (`Effect.cached`) and kept while the transform lives: read again once Vite transforms the module again. */
const importsKept = new WeakMap<object, Effect.Effect<Imported[], Rejected>>();

/**
 * What module `url` (an address of Vite's graph, no base) imports, as Vite
 * serves it: its code as a page gets it (Vite's transform, run here when no
 * page has asked for it yet), each import read by es-module-lexer
 * ({@link importLiterals}), the lexer Vite's own import analysis reads it
 * with: static, `import("…")` of a literal, and a glob, which Vite's
 * transform writes out as an import of each file it finds
 * (`import.meta.glob`, and an `import()` of a template through its
 * dynamic-import-vars). None for a module that doesn't transform or lex:
 * the page says what is wrong with it.
 */
async function importsOf(url: string): Promise<Imported[]> {
  const result = await server?.environments.client
    .transformRequest(url)
    .catch(() => null);
  if (!result) {
    return [];
  }
  let kept = importsKept.get(result);
  if (!kept) {
    const { code } = result;
    kept = runSync(Effect.cached(fromPromise(() => importedBy(code))));
    importsKept.set(result, kept);
  }
  return runPromise(kept);
}

/** The modules `code` (as Vite serves it) imports, each found in Vite's graph, which its import analysis filled as it wrote them. */
async function importedBy(code: string): Promise<Imported[]> {
  const dev = server;
  let literals: ImportLiteral[];
  try {
    literals = importLiterals(code);
  } catch {
    return [];
  }
  if (!dev) {
    return [];
  }
  const found = await Promise.all(
    literals.map(async (one) => {
      const mod = await dev.environments.client.moduleGraph
        .getModuleByUrl(graphAddress(one.value, dev.config.base))
        .catch(() => undefined);
      return mod
        ? [{ url: mod.url, file: mod.file, dynamic: one.dynamic }]
        : [];
    })
  );
  return found.flat();
}

/** The address Vite's graph holds file `file` (absolute) at: under the root, its path from it; else Vite's `/@fs/`. */
const addressOf = (file: string): string =>
  file.startsWith(`${root}${sep}`)
    ? `/${relative(root, file).split(sep).join("/")}`
    : `/@fs${file}`;

/** The project files module `file` (absolute) imports, as Vite serves it ({@link importsOf}); a stylesheet's, as it names them, since what Vite serves of it is one sheet. */
const importedFiles = async (file: string): Promise<string[]> =>
  STYLESHEET.test(file)
    ? await sheetImports(file, readFileSync(file, "utf8"), resolved)
    : (await importsOf(addressOf(file))).flatMap((one) =>
        one.file ? [one.file] : []
      );

/** What every story of the project stands in, by its files: the app's global styles ({@link globalStyles}) and its preview file. */
async function standsIn(): Promise<string[]> {
  const preview = previewFile();
  const styles = await Promise.all(
    globalStyles().map((one) =>
      isAbsolute(one) && existsSync(one)
        ? one
        : resolved(one, join(root, "index.html"))
    )
  );
  return [
    ...(preview ? [preview] : []),
    ...styles.filter((one) => one !== null),
  ];
}

/** A file an edit may reach: no installed package's, and none the stage makes in its own folder ({@link OWN_DIR}), the packages Vite pre-bundles there among them ({@link bundledFrom}). A linked workspace package's is one, outside the toolchain root where the project's own are. */
const editedFile = (file: string): boolean =>
  isAbsolute(file) &&
  !file.includes(`${sep}node_modules${sep}`) &&
  !file.startsWith(`${OWN_DIR}${sep}`);

/** The linked packages Vite bundles ahead for the stage's pages, by their folders (core linked-rebundle.ts): a page draws from the bundle, never from a file of theirs. */
const bundledPackages = (dev: DevServer): string[] => {
  let folders = bundledBy.get(dev);
  if (!folders) {
    folders = forcedFolders(
      root,
      dev.environments.client.config.optimizeDeps?.include
    );
    bundledBy.set(dev, folders);
  }
  return folders;
};
/** Each server's, read once: its config names them for as long as it runs. */
const bundledBy = new WeakMap<DevServer, string[]>();

/** The linked package that `file`, one Vite pre-bundled, was made of; undefined for an installed one's, which no edit reaches. */
const bundledFrom = (dev: DevServer, file: string): string | undefined => {
  const { optimized = {} } =
    dev.environments.client.depsOptimizer?.metadata ?? {};
  const src = Object.values(optimized).find((one) => one.file === file)?.src;
  return src
    ? bundledPackages(dev).find((dir) => src.startsWith(`${dir}${sep}`))
    : undefined;
};

/** A file of the project's own: inside the toolchain root, not a package, nor anything the stage makes there. */
const ownFile = (file: string): boolean =>
  file.startsWith(`${root}${sep}`) && editedFile(file);

/**
 * What a states file's frames are drawn from (absolute paths).
 *
 * `files`, sorted: the states file, the components it mounts, what every
 * story stands in ({@link standsIn}), the files those import that an edit
 * may reach ({@link editedFile}), all the way down ({@link importedFiles}),
 * each linked package Vite bundled that one of them imports, whole ({@link
 * bundledFrom}), and its stories' private modules ({@link ownSet}). Its section's hash is of these
 * files, and a save of any of them reaches the section (the plugin's
 * `hotUpdate`).
 *
 * `reloads`: the states file and its stories' private modules, where the page
 * holds any ({@link ownHolders}): a save whose update reaches one
 * ({@link updateReaches}) loads the section's module again and redraws it.
 * Any other save of `files` (a component, a file it imports) is swapped in
 * place by its framework's own HMR.
 */
interface Drawn {
  files: string[];
  reloads: Set<string>;
}

/** What states file `file` (from the root) is drawn from ({@link Drawn}). */
async function drawnFrom(file: string): Promise<Drawn> {
  const abs = storyAt(file);
  const files = new Set<string>([abs]);
  let level = [
    ...(await mountedFiles(abs, readFileSync(abs, "utf8")).catch(() => [])),
    ...(await standsIn()),
  ];
  /** The linked packages Vite bundled that any of them imports. */
  const bundled = new Set<string>();
  while (level.length > 0) {
    for (const one of level) {
      const made =
        server && one.startsWith(`${CACHE_DIR}${sep}`)
          ? bundledFrom(server, one)
          : undefined;
      if (made) {
        bundled.add(made);
      }
    }
    const fresh = [
      ...new Set(
        level.filter(
          (one) => !files.has(one) && editedFile(one) && existsSync(one)
        )
      ),
    ];
    for (const one of fresh) {
      files.add(one);
    }
    level = (await Promise.all(fresh.map(importedFiles))).flat();
  }
  const own = await ownSetOf(file).catch(() => null);
  const held = (ownHolders.get(file) ?? 0) > 0;
  return {
    files: [
      ...new Set([
        ...files,
        ...(own?.files ?? []),
        ...[...bundled].flatMap(packageFiles),
      ]),
    ].sort(),
    reloads: new Set([abs, ...(held ? (own?.files ?? []) : [])]),
  };
}

/** The event a canvas page sends the stage over Vite's HMR channel as it loads a section: `{ file, key, edition }`, its states file from the root, and the module key and edition its document stands at. */
const SECTION_HELD = "cawco:section-held";

/** The stage's own events over Vite's HMR channel, in Vite's own map of them (`vite/types/customEvent.d.ts`), so `hot.send` and `hot.on` carry their payloads. */
declare module "vite/types/customEvent.d.ts" {
  interface CustomEventMap {
    [SECTION_HELD]: { edition?: number; file: string; key: string };
    [EDITION_SAID]: { now: number; was: number };
    [SECTION_BEHIND]: { edition: number; file: string };
    [SECTION_WRITTEN]: { file: string };
    [SECTION_BROKEN]: { error: StageError; files: string[] };
    [SECTION_MENDED]: { files: string[] };
    [SECTION_SWAPPED]: { files: string[] };
    [SECTION_SAVED]: SectionSaved;
  }
}

/** Each open page's sections: the states files (from the root) its canvas has loaded, by its connection to Vite's HMR (its hot channel's client). */
const pageSections = new Map<object, Set<string>>();

/**
 * The sections an open page holds: each states file by how many pages have
 * loaded it ({@link SECTION_HELD}), let go when the last of them closes
 * (Vite's `vite:client:disconnect`), and with it its files
 * ({@link drawnKept}) and its kept report: the hub holds a canvas's last
 * draws past the stage (hub artifacts/component.ts `drawsHeld`). An edit
 * checks only these. Kept from the section module's load, a stage open all
 * day kept every states file it ever drew, and each edit checked them all.
 * A page with no HMR connection holds none: no edit reaches it either.
 */
const heldSections = new Map<string, number>();

/**
 * The open pages' hold on the docgen's checkers (docgen.ts `holdCheckers`),
 * from the first section held to the last let go: a save's props read again
 * while a graph is open reuses them, and their process ends with the last
 * page, its memory with it.
 *
 * The code Vite served stays, for as long as the stage runs: a graph is
 * closed and opened again all the time (a tab of the panel, a reload, the
 * stage's own render before the person's open), and letting go of it as the
 * last page closed had each such open transform its whole graph again, 5 s
 * of the dashboard's SessionPane's 8 (a reload met its own page's close, so
 * it did too). A stage nobody looks at gives all of it back as it sleeps
 * (agent stage.ts `STAGE_IDLE_MS`).
 */
let checkersHeld: (() => void) | undefined;

/** Page `page` loaded the section of `file`. */
function holdSection(page: object, file: string): void {
  const own = pageSections.get(page) ?? new Set<string>();
  pageSections.set(page, own);
  if (own.has(file)) {
    return;
  }
  own.add(file);
  heldSections.set(file, (heldSections.get(file) ?? 0) + 1);
  checkersHeld ??= holdCheckers();
}

/** Page `page` closed: each section no other page holds is let go. */
function releasePage(page: object): void {
  releaseLinks(page);
  for (const file of pageSections.get(page) ?? []) {
    const left = (heldSections.get(file) ?? 1) - 1;
    if (left > 0) {
      heldSections.set(file, left);
      continue;
    }
    heldSections.delete(file);
    runSync(Cache.invalidate(drawnKept, file));
    for (const key of [...reports.keys()]) {
      if (reportedFile(key) === file) {
        reports.delete(key);
      }
    }
  }
  pageSections.delete(page);
  if (heldSections.size === 0) {
    checkersHeld?.();
    checkersHeld = undefined;
  }
}

/** A kept read's time to live in its {@link Cache}: a read that answered is kept until it is let go; a failed one is read again on the next ask. */
const keptOnceRead = (exit: Exit.Exit<unknown, unknown>): Duration.Duration =>
  Exit.isSuccess(exit) ? Duration.infinity : Duration.zero;

/**
 * Each held section's files ({@link drawnFrom}), read once and kept until
 * one of them changes or a file is created or deleted (the plugin's
 * `hotUpdate`: a failed import may resolve now, a resolved one fail). An
 * edit to a file outside a section's set can't change that set: only an
 * edit to a file in it adds or drops an import. Walked again for every
 * section on every changed file, one edit of `client.svelte.ts` on a stage
 * with the dashboard's 52 states files loaded spent 2 to 9 s in Vite's
 * resolver. Sorted, as {@link drawnFrom} answers them.
 */
const drawnKept = runSync(
  Cache.makeWith(
    (sheet: string) =>
      fromPromise(async () => {
        const { files, reloads } = await drawnFrom(sheet);
        return { files: new Set(files), reloads };
      }),
    { capacity: Number.POSITIVE_INFINITY, timeToLive: keptOnceRead }
  )
);

/** A held section's {@link Drawn}, its files as a set. */
interface DrawnSet {
  files: Set<string>;
  reloads: Set<string>;
}

/** The promise edge of {@link drawnKept}: what held section `sheet` is drawn from, kept. */
function drawnSet(sheet: string): Promise<DrawnSet> {
  return runPromise(Cache.get(drawnKept, sheet));
}

/**
 * Each module a page was handed an import of and that has no code served
 * ({@link failedServe}), invalidated as Vite's HMR invalidates a changed
 * module; answers their served importers, the update that loads each
 * failed section's module again (the plugin's `hotUpdate`, on a manifest
 * taken as created).
 */
function failedImporters(
  graph: {
    idToModuleMap: Map<string, ModuleNode>;
    invalidateModule: (
      mod: ModuleNode,
      seen: Set<ModuleNode>,
      timestamp: number,
      isHmr?: boolean
    ) => void;
  },
  timestamp: number
): ModuleNode[] {
  const failed = [...graph.idToModuleMap.values()].filter(failedServe);
  // Read before the invalidation, which invalidates each importer too.
  const importers = failed.flatMap((mod) =>
    [...mod.importers].filter((one) => one.transformResult !== null)
  );
  for (const mod of failed) {
    // Hard first: the HMR call moves only `lastHMRTimestamp`, and Vite's race guards in transformRequest.ts compare `lastInvalidationTimestamp`, so a transform in flight across it would store its result on a module still soft-invalidated (https://github.com/vitejs/vite/issues/23941). Drop this line once a Vite release ships https://github.com/vitejs/vite/pull/23950.
    graph.invalidateModule(mod, new Set(), timestamp);
    graph.invalidateModule(mod, new Set(), timestamp, true);
  }
  return importers;
}

/**
 * Whether an update of modules `from` reaches one of `files`: each of them,
 * and its importers up to the module that takes the update, as Vite
 * propagates it (its `propagateUpdate`). A story's private module takes none
 * in the page's stead: its framework swaps the page's own copy, which that
 * story does not draw. A module asked for with a query is never private
 * ({@link ownSet}).
 */
function updateReaches(
  from: Iterable<ModuleNode>,
  files: ReadonlySet<string>
): boolean {
  // A set's iterator reaches what is added while it runs.
  const passed = new Set(from);
  for (const mod of passed) {
    if (mod.file && files.has(mod.file) && !mod.url.includes("?")) {
      return true;
    }
    for (const importer of mod.isSelfAccepting ? [] : mod.importers) {
      passed.add(importer);
    }
  }
  return false;
}

/**
 * The held sections a save of `file` reaches (the plugin's `hotUpdate`),
 * `saved` its modules in the page's graph: `reloaded`, the section modules
 * to load again (the save's update reaches its states file or a private
 * module of its stories, or no module of the graph holds the file);
 * `swapped`, the states files drawn from it otherwise, whose framework swaps
 * it in place; `reached`, every one drawn from it, one whose section never
 * loaded among them. Each reached section's files are walked again on its
 * next save: this one may have added or dropped an import.
 */
async function heldReached(
  graph: { getModuleById: (id: string) => ModuleNode | undefined },
  file: string,
  saved: ReadonlySet<ModuleNode>
): Promise<{ reached: string[]; reloaded: ModuleNode[]; swapped: string[] }> {
  const reached: string[] = [];
  const reloaded: ModuleNode[] = [];
  const swapped: string[] = [];
  await Promise.all(
    [...heldSections.keys()].map(async (sheet) => {
      if (!existsSync(storyAt(sheet))) {
        return;
      }
      const { files, reloads } = await drawnSet(sheet);
      if (!files.has(file)) {
        return;
      }
      runSync(Cache.invalidate(drawnKept, sheet));
      reached.push(sheet);
      const mod = graph.getModuleById(sectionIdOf(sheet));
      if (!mod) {
        return;
      }
      if (saved.size === 0 || updateReaches(saved, reloads)) {
        reloaded.push(mod);
      } else {
        swapped.push(sheet);
      }
    })
  );
  return { reached, reloaded, swapped: swapped.sort() };
}

/** The held states files drawn from the module at `address` ({@link SAID_PATH}): the one it is the section module of, else each whose files hold its file. */
async function drawnFromModule(
  dev: DevServer,
  address: string
): Promise<string[]> {
  // Decoded as Vite's middleware takes a request's.
  const mod = await dev.environments.client.moduleGraph.getModuleByUrl(
    decodeURI(graphAddress(address, dev.config.base))
  );
  const section = mod?.id ? sectionOfId(mod.id) : null;
  if (section !== null) {
    return [section];
  }
  const file = mod?.file;
  if (!file) {
    return [];
  }
  const held = await Promise.all(
    [...heldSections.keys()].map((sheet) =>
      drawnSet(sheet).then(
        ({ files }) => (files.has(file) ? [sheet] : []),
        // Taken away, or it doesn't read: its section says that itself.
        (): string[] => []
      )
    )
  );
  return held.flat();
}

/** What the stage says at {@link SAID_PATH}: its own problems (a page's are the page's to say), the newest of those that stop each states file asked after. */
async function saidAsked(
  dev: DevServer,
  asked: URLSearchParams
): Promise<StageSaid[]> {
  const own = [...stageErrors.values()].filter((one) => one.kind !== "page");
  const module = asked.get("module");
  const file = asked.get("file");
  if (module === null && file === null) {
    return [{ error: own.at(-1) ?? null, file: null }];
  }
  const files =
    module === null ? [file ?? ""] : await drawnFromModule(dev, module);
  return await Promise.all(
    files.map(async (one) => {
      const from = existsSync(storyAt(one))
        ? (await contentOf(dev, one)).files
        : new Set<string>();
      return {
        error:
          problemsOf(one, from).findLast((each) => each.kind !== "page") ??
          null,
        file: one,
      };
    })
  );
}

/** The files a states file's frames are drawn from ({@link drawnFrom}; a held section's kept, {@link drawnSet}), and their content's hash. */
interface Content {
  files: ReadonlySet<string>;
  hash: string;
}

/**
 * States file `file`'s content as its files stand now: a report is kept
 * under its hash, and an edit to any of them makes its frames `unseen`
 * until a browser draws them again. Each file is looked at ({@link look})
 * in one step with no wait in it, so a save no watcher has reported yet has
 * taken its edition by the time this answers, and what is asked of the
 * files right after ({@link savedSince}) is asked of these very bytes.
 */
async function contentOf(dev: DevServer, file: string): Promise<Content> {
  const files = heldSections.has(file)
    ? (await drawnSet(file)).files
    : new Set((await drawnFrom(file)).files);
  const hash = createHash("sha256");
  let found = false;
  for (const one of files) {
    lookPast(dev, one);
    if (globMoved(one)) {
      foundOtherwise(dev, one);
      found = true;
    }
    hash
      .update(relative(root, one))
      .update("\0")
      .update(filesKnown.get(one)?.content ?? "")
      .update("\0");
  }
  if (found) {
    // A glob finds another file now, or one fewer: its section is drawn from others than these.
    return await contentOf(dev, file);
  }
  // @limit measured: 16 hex characters are 64 bits of SHA-256; the file sets one stage has hashed, so two collide after about 2^32 names
  return { files, hash: hash.digest("hex").slice(0, 16) };
}

const ASTRO_FILE = /\.astro$/u;

/** The app's page: SvelteKit's `src/app.html`, a Vite app's `index.html`. */
const shellFile = () => resolve(root, kit ? "src/app.html" : "index.html");

const ENTRY_SCRIPT =
  /<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>/iu;

/**
 * The app's root modules, whose style imports are the app's global CSS:
 * SvelteKit's root layout (app.html loads no CSS: `import "../app.css"` is
 * the layout's), a Vite app's `index.html` entry script, an Astro project's
 * layouts (`src/layouts/`, where Astro's docs import global styles in the
 * frontmatter). Nuxt names its global CSS in its config instead.
 */
function rootModules(): string[] {
  if (kit) {
    return [resolve(root, "src/routes/+layout.svelte")];
  }
  if (toolchain === "astro") {
    const layouts = resolve(root, "src/layouts");
    return existsSync(layouts)
      ? readdirSync(layouts)
          .filter((one) => ASTRO_FILE.test(one))
          .map((one) => join(layouts, one))
      : [];
  }
  const shell = shellFile();
  const entry = existsSync(shell)
    ? readFileSync(shell, "utf8").match(ENTRY_SCRIPT)?.[1]
    : undefined;
  return entry ? [resolve(root, entry.replace(LEADING_SLASH, ""))] : [];
}
const LEADING_SLASH = /^\//u;

const STYLE_IMPORT =
  /^\s*import\s+["']([^"']+\.(?:css|scss|sass|less|styl|stylus|pcss|postcss))["'];?/gmu;

/**
 * The app's global CSS: Nuxt's `css`, else the root modules' side-effect
 * style imports, never the modules themselves: their JS (a theme, an
 * onMount) is the app's, not a sheet's.
 */
function globalStyles(): string[] {
  if (nuxtOptions) {
    return nuxtOptions.css;
  }
  const styles = rootModules()
    .filter((file) => existsSync(file))
    .flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(STYLE_IMPORT)].map((m) =>
        m[1].startsWith(".") ? resolve(dirname(file), m[1]) : m[1]
      )
    );
  return [...new Set(styles)];
}

/** The one adapter a page mounts every story through: each section's module says which framework's draws its stories ({@link storyMounts}), found by the states file the page marks the story's body with (canvas body.ts `markBody`); the preview file's decorators are left off the stories of another framework than theirs ({@link previewModule}). */
const ADAPTER = `const stories = new Map();
const only = new Map();
export const drawnBy = (file, by) => { stories.set(file, { ...stories.get(file), ...by }); };
export const decoratesOnly = (framework, decorators) => {
  if (framework && Array.isArray(decorators)) for (const one of decorators) only.set(one, framework);
};
export function mountStory(target, s, failed) {
  const { framework, mount } = stories.get(target.dataset.cawcoFile)[s.context.id];
  const decorators = s.decorators.filter((one) => (only.get(one) ?? framework) === framework);
  return mount(target, { ...s, decorators }, failed);
}
`;

/**
 * Each framework's own mount function, as one `mountStory(target, story,
 * failed)` answering `unmount` and `update(props)`: `update` changes the
 * live instance's props in place, never a re-mount, so the component's own
 * motion plays (a flow move's `play`, a dial on an arg). A story is mounted
 * from its `render` when it has one (the framework's own idiom), else its
 * component with its args, and wrapped in its decorators, the story's
 * innermost and then the meta's, as Storybook's `decorateStory` does: each
 * is `(Story, context)`. A decorator is the story's ancestor as Storybook
 * nests them: what it sets in Svelte's context (`setContext`, a stand-in a
 * states file provides) is the context the story inside it mounts with
 * (`getAllContexts` where its children render, `mount`'s `context`), so
 * each frame's component reads its own decorator's. A module the component
 * imports is the page's one, save where a story's `beforeEach` imports it:
 * that story mounts from its own runner's evaluation of its states file
 * ({@link ownSet}, canvas own.ts), its component and its spec read off it
 * (canvas page.ts `moduleOf`).
 * Svelte's props are a `$state` object
 * (`cawco:stage/svelte-props.js`, compiled by the project's own Svelte),
 * as its docs pass reactive props to `mount`; React's and Preact's render
 * again on the same root; Vue's and Solid's are their own reactive objects.
 * Svelte's `mount` returns with nothing in the page while a component it
 * mounts awaits (`await` in a component, compiled with `experimental.async`:
 * its root keeps the drawing in a fragment until every await in it has
 * answered), so its `arrived` answers once the drawing is in the page: the
 * boundary's own effect, which Svelte runs as it puts it there. Svelte's
 * `settled()` answers before that, as the root's own batch commits.
 */
const ADAPTERS: Record<StageFramework, string> = {
  svelte: `import { createRawSnippet, flushSync, getAllContexts, mount, unmount } from "svelte";
import { reactive } from "${VIRTUAL_STAGE}svelte-props.js";
import Boundary from "${VIRTUAL_STAGE}svelte-boundary.js";
export function mountStory(target, s, failed) {
  const inner = () => (s.render ? s.render(s.args, s.context) : { Component: s.component, props: s.args }) ?? {};
  const props = reactive({ ...(inner().props ?? {}) });
  let result = { ...inner(), props };
  for (const decorator of s.decorators) {
    const wrapped = result;
    const outer = decorator(() => wrapped, s.context);
    result = outer && outer !== wrapped && outer.Component ? { ...outer, child: wrapped } : (outer ?? wrapped);
  }
  const arrival = Promise.withResolvers();
  const undo = mountSvelte(target, result, undefined, {
    arrived: arrival.resolve,
    failed(error) {
      arrival.resolve();
      failed(error);
    },
  });
  return {
    arrived: arrival.promise,
    unmount() {
      arrival.resolve();
      undo();
    },
    update(next) {
      s.args = { ...s.args, ...next };
      s.context.args = s.args;
      const fresh = inner().props ?? {};
      for (const key of Object.keys(props)) if (!(key in fresh) && key !== "children") delete props[key];
      Object.assign(props, fresh);
      flushSync();
    },
  };
}
function mountSvelte(target, { Component, props = {}, child }, context, hears) {
  if (child) {
    props.children = createRawSnippet(() => ({
      render: () => '<div style="display:contents"></div>',
      setup: (el) => mountSvelte(el, child, getAllContexts(), hears),
    }));
    const instance = mount(Component, { target, props, context });
    return () => unmount(instance);
  }
  // The story itself inside its boundary, so what it throws later (an edit applied in place, an effect) is its frame's alone.
  const instance = Boundary
    ? mount(Boundary, { target, props: { Component, props, ...hears }, context })
    : mount(Component, { target, props, context });
  // A Svelte with no boundary has no await in a component either: its drawing is in the page.
  if (!Boundary) hears.arrived();
  return () => unmount(instance);
}`,
  vue: `import { h, reactive } from "vue";
import { mountApp } from "${VIRTUAL_STAGE}vue-app.js";
export function mountStory(target, s, failed) {
  const args = reactive({ ...s.args });
  s.context.args = args;
  let story = () => s.render ? s.render(args, s.context) : { render: () => h(s.component, args) };
  for (const decorator of s.decorators) { const inner = story; story = () => decorator(inner, s.context); }
  return { ...mountApp(story(), target, failed), update(next) { Object.assign(args, next); } };
}`,
  react: `import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
export function mountStory(target, s, failed) {
  const draw = () => {
    let story = () => s.render ? s.render(s.args, s.context) : createElement(s.component, s.args);
    for (const decorator of s.decorators) { const inner = story; story = () => decorator(inner, s.context); }
    return story();
  };
  const root = createRoot(target, { onUncaughtError: failed, onCaughtError: failed });
  flushSync(() => root.render(draw()));
  return {
    unmount: () => root.unmount(),
    update(next) {
      s.args = { ...s.args, ...next };
      s.context.args = s.args;
      flushSync(() => root.render(draw()));
    },
  };
}`,
  solid: `import { createComponent } from "solid-js";
import { heldArgs, mountSolid } from "${VIRTUAL_STAGE}solid.js";
export function mountStory(target, s, failed) {
  const { args, update } = heldArgs({ ...s.args });
  s.context.args = args;
  let story = () => s.render ? s.render(args, s.context) : createComponent(s.component, args);
  for (const decorator of s.decorators) { const inner = story; story = () => decorator(inner, s.context); }
  return { unmount: mountSolid(() => createComponent(story, {}), target, failed), update };
}`,
  preact: `import { Component, h, render } from "preact";
// What the story throws, as it mounts or later (an effect, a state change), is its frame's alone.
class Boundary extends Component {
  componentDidCatch(error) { this.props.failed(error); this.setState({ threw: true }); }
  render({ children }, { threw }) { return threw ? null : children; }
}
export function mountStory(target, s, failed) {
  const draw = () => {
    let story = () => s.render ? s.render(s.args, s.context) : h(s.component, s.args);
    for (const decorator of s.decorators) { const inner = story; story = () => decorator(inner, s.context); }
    return h(Boundary, { failed }, story());
  };
  render(draw(), target);
  return {
    unmount: () => render(null, target),
    update(next) { s.args = { ...s.args, ...next }; s.context.args = s.args; render(draw(), target); },
  };
}`,
};

/**
 * What each major of Solid gives the one adapter: the story's args held
 * reactive, and its mount inside Solid's own error boundary, so what the
 * story throws, as it mounts or later, is its frame's alone (in Solid 2 a
 * throw no boundary catches "halts the reactive system", `render`'s docs).
 * Solid 2 (stable since 17 November 2026) moved `render` to `@solidjs/web`
 * and the stores into `solid-js`, and its store is written through its
 * setter and read once flushed (its MIGRATION.md).
 */
const SOLID_1 = `import { createComponent, ErrorBoundary } from "solid-js";
import { createMutable } from "solid-js/store";
import { render } from "solid-js/web";
export function heldArgs(own) {
  const args = createMutable(own);
  return { args, update(next) { Object.assign(args, next); } };
}
export const mountSolid = (story, target, failed) => render(() => createComponent(ErrorBoundary, {
  fallback: (error) => { failed(error); return null; },
  get children() { return story(); },
}), target);
`;
const SOLID_2 = `import { createComponent, createStore, Errored, flush } from "solid-js";
import { render } from "@solidjs/web";
export function heldArgs(own) {
  const [args, setArgs] = createStore(own);
  return { args, update(next) { setArgs((draft) => { Object.assign(draft, next); }); flush(); } };
}
export const mountSolid = (story, target, failed) => render(() => createComponent(Errored, {
  fallback: (error) => { failed(error()); return null; },
  get children() { return story(); },
}), target);
`;

/** The adapter's Solid half, by the major the project has installed. */
const solidParts = (): string =>
  Number.parseInt(projectPackage("solid-js").version, 10) < 2
    ? SOLID_1
    : SOLID_2;

/** The adapter's Vue half in any project but Nuxt's, whose stories each stand in a Nuxt app ({@link nuxtApp}): a bare Vue app. */
const VUE_APP = `import { createApp } from "vue";
export function mountApp(root, target, failed) {
  const app = createApp(root);
  app.config.errorHandler = (error) => failed(error);
  app.mount(target);
  return { unmount: () => app.unmount() };
}
`;

/**
 * The boundary each Svelte story is mounted in: what the story throws once
 * it stands (Svelte applies an edit to a mounted component in place, and an
 * effect may throw any time) is caught here and handed the canvas
 * (`failed`), which says it in that story's frame, and nothing else of the
 * page goes down with it. Its effect says the story is in the page
 * (`arrived`): Svelte holds it until what the story awaits has answered.
 * `<svelte:boundary>` is Svelte's own since 5.3
 * (svelte.dev/docs/svelte/svelte-boundary): "Boundaries allow you to guard
 * against errors in part of your app from breaking the app as a whole."
 * Compiled by the project's own Svelte.
 */
const SVELTE_BOUNDARY = `<script>
  let { Component, props, arrived, failed } = $props();
  $effect(() => arrived?.());
</script>
<svelte:boundary onerror={(error) => failed?.(error)}><Component {...props} /></svelte:boundary>
`;

/**
 * The project's Svelte compiling the story boundary ({@link SVELTE_BOUNDARY});
 * `null` from a Svelte older than 5.3, which has no boundary: its stories
 * mount bare, and a throw after the mount stands as the page's error.
 */
async function svelteBoundary(dev: boolean): Promise<string> {
  const { href } = projectPackage("svelte", "./compiler");
  const compiler: {
    compile: (
      source: string,
      options: { dev: boolean; filename: string; generate: "client" }
    ) => { js: { code: string } };
  } = await import(href);
  try {
    return compiler.compile(SVELTE_BOUNDARY, {
      dev,
      filename: STAGE_BOUNDARY,
      generate: "client",
    }).js.code;
  } catch {
    return "export default null;";
  }
}

/** The Svelte props holder's source: a `$state` object, which `mount` reads as reactive props. Compiled by the project's own Svelte. */
const SVELTE_PROPS = `export function reactive(value) {
  const props = $state(value);
  return props;
}
`;

/** The project's Svelte compiling the props holder as a runes module, as vite-plugin-svelte compiles a `.svelte.js` file. */
async function svelteProps(dev: boolean): Promise<string> {
  const { href } = projectPackage("svelte", "./compiler");
  // The project's own Svelte, at a path known only now: TypeScript types
  // what a run-time path imports as any, so it is read as what is used of it.
  const compiler: {
    compileModule: (
      source: string,
      options: { dev: boolean; filename: string; generate: "client" }
    ) => { js: { code: string } };
  } = await import(href);
  return compiler.compileModule(SVELTE_PROPS, {
    dev,
    filename: "cawco-props.svelte.js",
    generate: "client",
  }).js.code;
}

/** Storybook's preview file's names, under the project's root: its decorators and parameters apply to every story (storybook.js.org/docs/writing-stories/decorators, "Defining the decorator in the preview file applies it to all stories"). */
const PREVIEW_FILES = ["ts", "tsx", "mts", "js", "jsx", "mjs"].map(
  (ext) => `.storybook/preview.${ext}`
);

/**
 * The project's preview file (Storybook's `.storybook/preview.*`), where
 * what the app's root gives its whole tree is given every story: a
 * provider its components read (the dashboard's tooltip provider), set as
 * a decorator. None where the project has none.
 */
function previewFile(): string | null {
  const found = PREVIEW_FILES.map((one) => resolve(root, one)).find((one) =>
    existsSync(one)
  );
  return found ?? null;
}

/**
 * The canvas's entry, which serves both documents of a canvas (canvas
 * frame-doc.ts): the canvas page, whose runtime (canvas/runtime.ts, or the
 * stage's own page's reader.ts, bundled into this host) draws and reads;
 * and with `frame` in its address, a width's document, in which every
 * story is drawn. A width's document hands the page its entry
 * (`__cawcoFrame`): the adapter, the app's global styles and
 * the project's preview file ({@link previewFile}: its decorators every
 * story's outermost), loaded once as the page asks (`shared`), and each
 * section's module as it is asked for. None is imported statically: a save
 * that breaks one of them would fail the entry, and the page would boot
 * nothing and stand blank, which the panel takes for a page that crashed.
 * Loaded on the page's ask, the break is said in each section's place, and
 * Vite's reload on the next save that compiles draws the page again.
 * It hands out the page's one instance of any other module too
 * (`pageModule`), for the story runners (canvas own.ts), at its address
 * whole, origin and all: Vite's client adds `?import` to an `import()` of a
 * path it can't read, and the module at that address is another instance.
 * Vite's HMR words reach the page as the width's document's window events:
 * `cawco:updates` with the modules an update names, before it applies (a
 * section that failed to load, among them, loads again),
 * `cawco:after-update` after any update, this page's or not (the canvas
 * lays its drawing out), `cawco:reloading` ahead of a load of the document
 * that Vite makes for a file that moved or a server that went (never counted
 * as the story's own, runtime.ts `documentWent`),
 * {@link SECTION_SWAPPED} with the sections a component's save reaches,
 * which its framework swaps in place and the page reads again off screen,
 * {@link SECTION_WRITTEN} with a states file found missing that is written
 * now, whose section loads again, fresh (`?t=`: its failed import is never
 * the browser's to reuse), {@link SECTION_BROKEN} with the sections that
 * error breaks, and {@link SECTION_MENDED} with those a save that compiles
 * draws again. A module an update names that didn't run says so itself
 * (`cawco:update-failed`, {@link hearsFailure}).
 */
function entryModule(runtime: "runtime.js" | "reader.js"): string {
  // The stage's own page holds every section it reads and hears each one's saves itself: the documents it reads them in come and go (canvas rig.ts).
  const saves =
    runtime === "reader.js"
      ? `
    saves: (files, heard) => {
      for (const file of files) import.meta.hot?.send(${JSON.stringify(SECTION_HELD)}, { file, key: BASE.slice(${JSON.stringify(MODULES_PATH)}.length) });
      import.meta.hot?.on(${JSON.stringify(SECTION_SAVED)}, heard);
    },`
      : "";
  return `const BASE = new URL(import.meta.url).pathname.replace(/\\/@id\\/.*$/, "");
const at = (address) => new URL(BASE + address, location.href).href;
let linked;
let updates = [];
const sameModule = (address) => {
  const [path, query = ""] = address.split("?");
  const kept = query.split("&").filter((one) => one && !/^(?:t=\\d+|import=?)$/.test(one));
  return kept.length > 0 ? path + "?" + kept.join("&") : path;
};
if (new URLSearchParams(location.search).has(${JSON.stringify(WIDTH_DOCUMENT_PARAM)})) {
  // Its reload is its page's to follow (runtime.ts \`documentWent\`). A page opened before CawCo 0.1.24 follows none and would stand empty: it loads whole. Goes once no such page can be open.
  if (parent !== window && !parent.${FOLLOWS} && performance.getEntriesByType("navigation")[0]?.type === "reload") parent.location.reload();
  const served = Number(document.querySelector('meta[name="${EDITION_META}"]')?.content);
${followsEdition("served")}
  const hold = (file, fresh) => import.meta.hot?.send(${JSON.stringify(SECTION_HELD)}, { file, key: BASE.slice(${JSON.stringify(MODULES_PATH)}.length), ...(served && !fresh ? { edition: served } : {}) });
  window.__cawcoFrame = import("${VIRTUAL_STAGE}adapter.js").then(({ mountStory }) => ({
    adapter: { mountStory },
    shared: ${sharedLoad()},
    load: (file, fresh) => {
      hold(file, fresh);
      const loading = import(/* @vite-ignore */ BASE + "/@id/__x00__${VIRTUAL}" + encodeURIComponent(file) + ".js" + (fresh ? "?t=" + Date.now() : ""));
      // Read afresh, it is of every save said by then.
      return fresh ? loading.then((mod) => { caughtUp(); return mod; }) : loading;
    },
    live: {
      edition,
      hold,
      // The browser keeps what a module threw at its address, and Vite's client asks for an updated one at its own with the update's stamp.
      failed: (url) => {
        const address = sameModule(url);
        const [path, query] = address.split("?");
        const update = updates.find((one) => sameModule(at(one.path)) === address) ?? updates[0];
        return {
          module: address.slice((location.origin + BASE).length),
          thrown: () => import(/* @vite-ignore */ path + "?" + (update.explicitImportRequired ? "import&" : "") + "t=" + update.timestamp + (query ? "&" + query : "")).then(() => null, (error) => ({ error })),
        };
      },
      moduleRunner: () => import(/* @vite-ignore */ BASE + "/@id/__x00__${VIRTUAL_STAGE}module-runner.js"),
      pageModule: async (address) => {
        // One module that throws as it runs fails the list whole, for good: each is then asked for at its own address.
        linked ??= import(/* @vite-ignore */ at(${JSON.stringify(REGISTRY_ADDRESS)})).then((list) => list.default, () => ({}));
        return (await linked)[address] ?? import(/* @vite-ignore */ at(address));
      },
    },
  }));
  if (import.meta.hot) {
    import.meta.hot.on("vite:beforeUpdate", (payload) => {
      updates = payload.updates;
      dispatchEvent(new CustomEvent("cawco:updates", { detail: updates.map((one) => one.path) }));
    });
    // A reload that names no file it is for (a dependency Vite found and prebundled) may be of the story's own making.
    import.meta.hot.on("vite:beforeFullReload", ({ triggeredBy }) => {
      if (triggeredBy) dispatchEvent(new CustomEvent("cawco:reloading"));
    });
    import.meta.hot.on("vite:ws:disconnect", () => dispatchEvent(new CustomEvent("cawco:reloading")));
    import.meta.hot.on("vite:afterUpdate", () => dispatchEvent(new CustomEvent("cawco:after-update")));
    import.meta.hot.on(${JSON.stringify(SECTION_WRITTEN)}, (data) => dispatchEvent(new CustomEvent(${JSON.stringify(SECTION_WRITTEN)}, { detail: data.file })));
    import.meta.hot.on(${JSON.stringify(SECTION_BEHIND)}, (data) => {
      missed = Math.max(missed, data.edition);
      dispatchEvent(new CustomEvent(${JSON.stringify(SECTION_BEHIND)}, { detail: data.file }));
    });
    import.meta.hot.on(${JSON.stringify(SECTION_BROKEN)}, (data) => dispatchEvent(new CustomEvent(${JSON.stringify(SECTION_BROKEN)}, { detail: data })));
    import.meta.hot.on(${JSON.stringify(SECTION_MENDED)}, (data) => dispatchEvent(new CustomEvent(${JSON.stringify(SECTION_MENDED)}, { detail: data.files })));
    import.meta.hot.on(${JSON.stringify(SECTION_SWAPPED)}, (data) => dispatchEvent(new CustomEvent(${JSON.stringify(SECTION_SWAPPED)}, { detail: data.files })));
  }
} else {
  // It listens once it boots, after its document may be drawn.
  window.${LISTENING} = import("${VIRTUAL_STAGE}${runtime}").then(({ boot }) => boot({
    root: ${JSON.stringify(root)},
    tokens: ${JSON.stringify(CANVAS_TOKENS)},
    faces: ${JSON.stringify(CANVAS_FACES)},${saves}
  }));
}
`;
}

/**
 * What a live document says of the edition of the files it draws (canvas
 * edition.ts `DrawnEdition`), as its script's `edition`: `served`, the one it
 * was served at, then each its stage says once the updates that bring it
 * there have applied ({@link EDITION_SAID}). One said before its page hears
 * its updates (`heard`) is owed (`missed`) until its section is read afresh.
 * One that doesn't follow on its own says it on its window (`cawco:behind`),
 * and so does one whose connection to the stage dropped (`lost`), which hears
 * no update any more. Vite's client would load that document anew where it
 * stands, once the stage answers, and wait with it for whoever hears of the
 * drop (its `handleMessage` awaits them): held there, the drawing stands
 * until its page has opened another behind it.
 */
const followsEdition = (served: string): string => `
  let drawn = ${served};
  let missed = 0;
  let hears = false;
  let lost = false;
  const caughtUp = () => {
    drawn = Math.max(drawn, missed);
    missed = 0;
  };
  const edition = {
    heard: () => {
      hears = true;
      return missed > 0;
    },
    lost: () => lost,
    now: () => drawn,
    reached: (at) => {
      drawn = Math.max(drawn, at);
    },
  };
  import.meta.hot?.on(${JSON.stringify(EDITION_SAID)}, ({ now, was }) => {
    if (missed > 0 || !hears) missed = Math.max(missed, now);
    else if (drawn >= was) drawn = Math.max(drawn, now);
    else dispatchEvent(new CustomEvent("cawco:behind"));
  });
  import.meta.hot?.on("vite:ws:disconnect", () => {
    if (!hears) return;
    lost = true;
    dispatchEvent(new CustomEvent("cawco:behind"));
    return new Promise(() => undefined);
  });`;

/** The script a live page of a design folder says its edition by ({@link followsEdition}), and what the page is served at, on its window: it hears its updates from the first. */
const PAGE_EDITION = "edition.js";
const SERVED_AT = "__cawcoServedAt";
const pageEditionModule =
  (): string => `${followsEdition(`window.${SERVED_AT}`)}
edition.heard();
window.__cawcoEdition = edition;
addEventListener("cawco:behind", () => parent.dispatchEvent(new CustomEvent("cawco:behind")));
`;

/**
 * A width's document's `shared` load, as an entry writes it: the app's
 * global styles in order (a later sheet stands over an earlier one, as the
 * app's own imports stack them), then the project's preview file.
 */
function sharedLoad(): string {
  const styles = globalStyles()
    .map((style) => `      await import(${JSON.stringify(style)});`)
    .join("\n");
  const preview = previewFile();
  return `async () => {
${styles}
${
  preview
    ? `      return (await import("${VIRTUAL_STAGE}preview.js")).default;`
    : "      return {};"
}
    }`;
}

/**
 * One section's module: its states file and its sheet as the stage reads it
 * (stories with their labels, forms and moves; the meta), never its
 * components' props nor its content hash. Both cost a cold stage a second
 * on the first module of a canvas's graph (NeedsCard: docgen 0.5 s, the
 * hash's walk of every import 0.5 s), and nothing drawn needs them: the
 * page reads the props at {@link SHEET_PATH} once it has drawn, for the
 * inspector, and the stage stamps the hash on each report it keeps
 * ({@link keepReport}). It accepts itself: a save of its states file, of
 * a private module of its stories, or of a file no component accepts (the
 * plugin's `hotUpdate`) loads it again, with its sheet read anew, and the
 * runtime remounts that section alone (`cawco:section`) and hands the
 * inspector the new sheet. A story with a
 * `beforeEach` mounts from its own runner's copy of the states file
 * (canvas own.ts), whose private modules ({@link ownSet}) are walked here,
 * ahead of the page's ask for them.
 */
async function sectionModule(file: string): Promise<string> {
  const abs = storyAt(file);
  const read = (await sheetOf(file)).sheet;
  const mounts = await storyMounts(file, read, LIVE_MODULES);
  const sheet: SectionSheet = { ...read, file };
  // The page asks for it once its section has loaded (OWN_PATH); a walk that fails says so then.
  // Ahead of the ask only where one is likely, by the file's own words: the walk reads every module it reaches.
  if (readFileSync(abs, "utf8").includes("beforeEach")) {
    ownSetOf(file).catch(() => undefined);
  }
  return `${mounts}import * as module from ${JSON.stringify(abs)};
export const SHEET = ${JSON.stringify(sheet)};
export { module };
if (import.meta.hot) {
  import.meta.hot.accept((next) => {
    dispatchEvent(next
      ? new CustomEvent("cawco:section", { detail: next })
      : new CustomEvent("cawco:update-failed", { detail: import.meta.url }));
  });
}
`;
}

/** What a page collects before its modules run: the errors a module's evaluation throws, which the runtime reports. Ours, our markup. */
const COLLECTOR = `<script>window.__cawcoErrors=[];addEventListener("error",function(e){window.__cawcoErrors&&window.__cawcoErrors.push({at:Date.now(),error:e.error||e.message})});addEventListener("unhandledrejection",function(e){window.__cawcoErrors&&window.__cawcoErrors.push({at:Date.now(),error:e.reason})});</script>`;

/**
 * The canvas's page: the app's own page (its markup, meta and links) with
 * its placeholders stripped, its inline scripts dropped (they are the app's
 * contract with its root layout, which never mounts on a stage: the
 * dashboard's holds every tap until its layout releases them) and a Vite
 * app's own entry with them; then the error collector and the canvas's
 * entry, a virtual `.js` (a `.svelte` in an id is claimed by
 * vite-plugin-svelte). The project's own HTML transforms run over it, as on
 * any of its pages; Vite's own puts the dev server's base before the entry
 * (Nuxt's is `/_nuxt/`), so it is written without it.
 */
function canvasPage(entry: string): string {
  const main = `<main id="cawco-canvas" class="cawco-canvas"></main>`;
  let html = existsSync(shellFile())
    ? readFileSync(shellFile(), "utf8")
    : "<!doctype html><html><head></head><body></body></html>";
  html = kit
    ? html.replace("%sveltekit.body%", main)
    : intoBody(html.replace(ENTRY_SCRIPT, "").replace(BODY, "$1$2"), main);
  // A phone draws the canvas at its own width, not a desktop's 980px, even where the app's page names no viewport.
  const viewport = VIEWPORT_META.test(html)
    ? ""
    : '<meta name="viewport" content="width=device-width, initial-scale=1" />';
  html = html
    .replace(PLACEHOLDER, "")
    .replace(NO_HREF, "")
    .replace(INLINE_SCRIPT, "");
  // A page in a tab of its own with no icon named asks for /favicon.ico, which a project with none renders its whole app's server to say it has not.
  const icon = ICON_LINK.test(html) ? "" : '<link rel="icon" href="data:,">';
  return intoBody(
    intoHead(html, `${viewport}${icon}${COLLECTOR}`),
    `<script type="module" src="${entry}"></script>`
  );
}

/**
 * A page's markup's places, by its tags: HTML lets a page leave out its
 * `<html>`, `<head>` and `<body>` tags, start and end (the spec's
 * "optional tags", html.spec.whatwg.org/multipage/syntax.html#optional-tags),
 * a parser opening each element on its own.
 */
const BODY_END = /<\/body\s*>/iu;
const HTML_END = /<\/html\s*>/iu;

const HEAD_START = /<head\b[^>]*>/iu;
const FIRST_LOAD = /<(?:script|link)\b/iu;

/** `html` with `markup` ahead of every script and link of it: at its head's start, or, in a page that leaves the tag out, before the first of them. */
const aheadOfModules = (html: string, markup: string): string =>
  HEAD_START.test(html)
    ? html.replace(HEAD_START, (tag) => `${tag}${markup}`)
    : html.replace(FIRST_LOAD, (tag) => `${markup}${tag}`);

/** `html` with `markup` at the end of its body, as Vite puts a plugin's body tags (its `injectToBody`): before `</body>`; with none, before `</html>`; with neither, last. */
function intoBody(html: string, markup: string): string {
  const before = [BODY_END, HTML_END].find((tag) => tag.test(html));
  return before
    ? html.replace(before, (tag) => `${markup}${tag}`)
    : `${html}${markup}`;
}

/**
 * The newest report of each states file, kept by the stage as the daemon's
 * own page of the canvas drew it (`by=stage`, the one page that reads and
 * posts: canvas rig.ts), under the content hash it was drawn from. Held by this process alone: it ends with the
 * stage (asleep, restarted, its daemon or its clone made again), so each
 * section it answers says whether it holds a draw (`drawn`), and the hub
 * keeps a canvas's last draws past it (hub artifacts/component.ts
 * `drawsHeld`).
 */
const reports = new Map<
  string,
  {
    at: string;
    by: RenderReport["by"];
    errors: PageError[];
    section: SectionRender;
  }
>();

/**
 * A kept report's place: its states file, the set of arg directions its
 * page drew every story in (core `directionsDrawnKey`, "" for none) and the
 * width and scheme it drew them at (core `viewDrawnKey`, "" for a read that
 * names neither), so a page that draws a file as written, one that draws it
 * in a design's directions and one that draws it at a width asked each keep
 * their own.
 */
const reportKey = (file: string, directions: string, view: string): string =>
  `${file}\n${directions}\n${view}`;

/** The file a kept report's place names ({@link reportKey}). */
const reportedFile = (key: string): string => key.split("\n")[0] ?? key;

/**
 * The states files a page said it is drawing (its sweep had not reached
 * them, or a read of them was under way), each with when it last said so
 * (`performance.now()`): a report answers them as drawing until that page
 * posts their section, or for the fleet's quiet spell (core bounded.ts
 * `QUIET_MS`) after its last post that named them. Every post a page makes
 * names all it still draws, and it posts again as each section ends, so a
 * page that draws is heard; one closed mid-read says nothing more. Its
 * posts come over HTTP, so no socket of its own says it closed.
 */
const drawingSaid = new Map<string, number>();

/** What a post says of its page's drawing: each section it posts is drawn, each file it names under `drawing` is being drawn now. */
function keepDrawing(
  posted: readonly ({ file?: unknown } | null)[],
  drawing: readonly unknown[]
): void {
  for (const section of posted) {
    if (typeof section?.file === "string") {
      drawingSaid.delete(section.file);
    }
  }
  for (const file of drawing) {
    if (typeof file === "string" && storyFile(file)) {
      drawingSaid.set(file, performance.now());
    }
  }
}

/**
 * Keeps what the stage's own page posted (its body, unchecked until here):
 * each section under its file, stamped with its content hash as its files
 * stand now ({@link contentOf}, read here and never on the page's path).
 *
 * A section whose files were saved since the document it was drawn in was
 * served (`edition`, {@link savedSince}) is not kept, nor its failure or its
 * stories' throws: it would stand as a draw of the files after a save it
 * never saw. It is answered in `again`, and the page draws it in a new
 * document. The page reads each file whole, so a post stands for its
 * section entire.
 */
async function keepReport(
  dev: DevServer,
  body: unknown
): Promise<PostedAnswer> {
  const report: PostedReport = PostedReportSchema.parse(body);
  const { edition } = report;
  const contents = new Map<string, Content>();
  const again = new Set<string>();
  for (const { file } of [
    ...report.sections,
    ...report.unloaded,
    ...report.threw,
  ]) {
    if (!storyFile(file) || contents.has(file) || again.has(file)) {
      continue;
    }
    // A states file taken away since has no content to have drawn.
    const content = existsSync(storyAt(file))
      ? await contentOf(dev, file)
      : null;
    if (
      content &&
      !savedSince(content.files, edition) &&
      !bundleBehind(dev, content.files)
    ) {
      contents.set(file, content);
    } else {
      again.add(file);
    }
  }
  const current = <T extends { file: string }>(all: T[]): T[] =>
    all.filter(({ file }) => contents.has(file));
  const sections = current(report.sections);
  const standing = await metStanding(dev);
  keepUnloaded(current(report.unloaded), sections, standing, edition);
  keepThrew(current(report.threw), sections, standing, edition);
  keepDrawing(sections, [...report.drawing, ...again]);
  for (const drawn of sections) {
    const hash = contents.get(drawn.file)?.hash ?? "";
    const place = reportKey(
      drawn.file,
      report.directions ?? "",
      report.view ?? ""
    );
    reports.set(place, {
      at: report.at,
      by: report.by,
      errors: report.page.errors.map(sourced),
      section: {
        ...drawn,
        hash,
        frames: drawn.frames.map((frame) =>
          frame.error ? { ...frame, error: sourced(frame.error) } : frame
        ),
        moves: drawn.moves.map((move) =>
          move.error ? { ...move, error: sourced(move.error) } : move
        ),
      },
    });
  }
  return { again: [...again] };
}

/**
 * A page's error at its place in the project's source: the browser's stack
 * names the code Vite served (a compiled `.svelte`, a transformed `.tsx`),
 * which Vite's own sourcemap for that module maps back to the line the
 * project wrote. An error with no place, or whose module has no map, is as
 * the page said it.
 */
function sourced(error: PageError): PageError {
  if (!error.file || error.line === null || error.column === null) {
    return error;
  }
  const abs = resolve(root, error.file);
  const map = [
    ...(server?.environments.client.moduleGraph.getModulesByFile(abs) ?? []),
  ].find((one) => one.transformResult?.map)?.transformResult?.map;
  if (!(map && typeof map === "object" && "mappings" in map)) {
    return error;
  }
  let traced: ReturnType<typeof originalPositionFor>;
  try {
    traced = originalPositionFor(new TraceMap(JSON.stringify(map)), {
      line: error.line,
      column: error.column - 1,
    });
  } catch {
    return error;
  }
  if (traced.line === null || traced.column === null) {
    return error;
  }
  const file = traced.source
    ? relative(root, resolve(dirname(abs), traced.source.replace(FILE_URL, "")))
    : error.file;
  return { ...error, file, line: traced.line, column: traced.column + 1 };
}
const FILE_URL = /^file:\/\//u;

/**
 * The state of each frame of states file `file` (from the root), drawn from
 * `files`, no current draw holds: failed with the stage's words for the
 * problem standing on its sheet (a module of it that doesn't compile, or a
 * page that couldn't load its section), else unseen, as is one whose
 * problem was met before a save of them. A states file that isn't written
 * has no frames to say it on.
 */
function unloadedState(
  file: string,
  files: ReadonlySet<string>
): {
  error?: PageError;
  state: "failed" | "unseen";
} {
  // One a person's page alone met is no draw of the reader's: the section is still to be drawn.
  const standing = problemsOf(file, files).find(
    (one) => one.kind !== "missing" && !one.viewer
  );
  return standing
    ? {
        state: "failed",
        error: {
          message: standing.message,
          file: standing.file,
          line: standing.line,
          column: standing.column,
        },
      }
    : { state: "unseen" };
}

/** What states file `file` says that the report names (core `RenderReport`): its stories that differ only by width, its labels that say a word of code, and the story each move starts from. */
function sheetFindings(
  file: string,
  read: ReturnType<typeof readStoryFile>
): Required<Pick<RenderReport, "codeNamed" | "froms" | "widthOnly">> {
  const names = [
    ...read.stories.map((one) => one.name),
    ...read.imports.keys(),
  ];
  return {
    widthOnly: read.widthOnly.map((group) =>
      group.map((story) => `${file}:${story}`)
    ),
    codeNamed: read.stories.flatMap((one) => {
      const word = one.label ? codeWordOf(one.label, names) : null;
      return word ? [{ story: `${file}:${one.name}`, word }] : [];
    }),
    froms: Object.fromEntries(
      read.stories.map((one) => [`${file}:${one.name}`, one.from])
    ),
  };
}

/**
 * The canvas of `files` as the stage knows it: each section's newest
 * report, its frames `unseen` when the file or a component it mounts
 * changed since it was drawn (or no browser ever drew it), `failed` with the
 * page's error when a page couldn't load its section; with every problem the
 * stage keeps but those of `files` met before a save of them, which are of
 * code that is gone ({@link problemsOf}).
 */
async function reportOf(
  dev: DevServer,
  files: string[],
  /** The set of arg directions its frames are drawn in (core `directionsDrawnKey`), "" for none. */
  directions = "",
  /** The width and scheme its frames are drawn at (core `viewDrawnKey`), "" for a read that names neither. */
  view = ""
): Promise<ReportAnswer> {
  const sections: SectionRender[] = [];
  const problems: StageError[] = [];
  const unnamed: string[] = [];
  const widthOnly: string[][] = [];
  const codeNamed: { story: string; word: string }[] = [];
  const froms: Record<string, string | null> = {};
  /** When each was last drawn, and those draws that are of the files as they stand: only theirs are page errors still so. */
  const drawnAt: string[] = [];
  const current: { at: string; errors: PageError[] }[] = [];
  await lookForFound(dev);
  for (const file of files) {
    const abs = storyAt(file);
    // Not written: nothing to draw; its problem is kept beside (`keepMissing`).
    if (!existsSync(abs)) {
      problems.push(...problemsOf(file, new Set()));
      sections.push({
        file,
        title: file,
        hash: "",
        frames: [],
        moves: [],
        notForced: [],
      });
      continue;
    }
    const read = readStoryFile(abs, readFileSync(abs, "utf8"));
    unnamed.push(
      ...read.stories
        .filter((one) => !one.label)
        .map((one) => `${file}:${one.name}`)
    );
    const said = sheetFindings(file, read);
    widthOnly.push(...said.widthOnly);
    codeNamed.push(...said.codeNamed);
    Object.assign(froms, said.froms);
    const { files: from, hash } = await contentOf(dev, file);
    problems.push(...problemsOf(file, from));
    const kept = reports.get(reportKey(file, directions, view));
    if (kept) {
      drawnAt.push(kept.at);
    }
    // A draw of the files as they stand: said with when and by whom, which the hub keeps past this process (hub artifacts/component.ts `drawsHeld`).
    if (kept && kept.section.hash === hash) {
      current.push(kept);
      sections.push({ ...kept.section, drawn: { at: kept.at, by: kept.by } });
      continue;
    }
    const failed = unloadedState(file, from);
    const stale = failed.error ? [] : (kept?.section.frames ?? []);
    sections.push({
      file,
      title: read.meta.title ?? file,
      hash,
      moves: [],
      notForced: kept?.section.notForced ?? [],
      frames:
        stale.length > 0
          ? stale.map((one) => ({
              ...one,
              state: "unseen" as const,
              delta: undefined,
            }))
          : read.stories.map((one) => ({
              story: one.name,
              label: one.label,
              form: one.form
                ? `${one.form.name === "custom" ? "width" : one.form.name} ${one.form.width}`
                : "fit",
              interaction: "rest" as const,
              scheme: "light" as const,
              width: storyWindow(one.form?.width),
              ...failed,
              box: { x: 0, y: 0, w: 0, h: 0 },
              text: "",
              parts: [],
            })),
    });
  }
  return {
    at: drawnAt.toSorted().at(-1) ?? new Date(0).toISOString(),
    by: "stage",
    page: {
      errors:
        current.toSorted((a, b) => a.at.localeCompare(b.at)).at(-1)?.errors ??
        [],
    },
    sections,
    unnamed,
    widthOnly,
    codeNamed,
    froms,
    ...drawingOf(files),
    errors: [...stageErrors.values()].filter(
      (one) =>
        problems.includes(one) ||
        !one.sheets.some((sheet) => files.includes(sheet))
    ),
  };
}

/** The report's `drawing`: those of `files` a page said it is drawing, its last post that named them within the quiet spell ({@link drawingSaid}). */
function drawingOf(files: string[]): Pick<RenderReport, "drawing"> {
  const now = performance.now();
  const drawing = files.filter(
    (file) =>
      now - (drawingSaid.get(file) ?? Number.NEGATIVE_INFINITY) < QUIET_MS
  );
  return drawing.length > 0 ? { drawing } : {};
}

/**
 * The house faces' woff2 pieces (core house-faces.ts, cut from the
 * repository's own Figtree and JetBrains Mono, OFL) the canvas page's
 * `faces` rules name, served beside it at `faces/<file>`.
 */
const CANVAS_ASSETS: Record<string, { body: string | Buffer; type: string }> = {
  ...Object.fromEntries(
    Object.entries(__CANVAS_FACE_FILES__).map(([name, base64]) => [
      `/@cawco/faces/${name}`,
      { body: Buffer.from(base64, "base64"), type: "font/woff2" },
    ])
  ),
};

const BODY = /(<body\b[^>]*>)[\s\S]*(<\/body>)/iu;
/** A link whose address was a placeholder the project's server fills: it names nothing. */
const NO_HREF = /<link\b(?=[^>]*\bhref=(?:""|''))[^>]*>/giu;
/** The page's own icon's link: `icon` a word of its `rel` (`shortcut icon`), never an `apple-touch-icon`. */
const ICON_LINK = /<link\b[^>]*\brel=["'](?:[^"']*\s)?icon["'\s]/iu;
const VIEWPORT_META = /<meta\b[^>]*\bname=["']viewport["']/iu;
/** `%sveltekit.head%`, `%sveltekit.assets%` … and a project's own (`%cawco.tab-icon%`). */
const PLACEHOLDER = /%[\w.-]+%/gu;
const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/giu;
const TRAILING_SLASH = /\/$/u;

/** The stage's own addresses: none is the project's. */
const STAGE_OWN = /^\/(?:@cawco|__cawco)\//u;

/** A JSON answer, never cached. */
const json = (res: ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
};

/**
 * The canvas page's preloads of its own graph, the stage's few modules: the
 * browser fetches each at once, ahead of the entry's import of it. The
 * page's key is put on each as on its scripts ({@link keyedPage}). Its
 * width's documents, which hold the stories' graph, load theirs in packs
 * ({@link widthDocumentLink}).
 */
const graphPreloads = (urls: string[]): string =>
  urls
    .map((url) => `<link rel="modulepreload" href="${escapeAttr(url)}">`)
    .join("");

/** A graph `urls` as the linker takes it (link.ts): each module's address with the transform Vite's graph holds of it. */
const graphModules = (dev: DevServer, urls: string[]): Promise<GraphModule[]> =>
  Promise.all(
    urls.map(async (address) => {
      const mod = await dev.environments.client.moduleGraph
        .getModuleByUrl(graphAddress(address, dev.config.base))
        .catch(() => undefined);
      return {
        address,
        prebundled: PREBUNDLED.test(address),
        result: mod?.transformResult ?? null,
      };
    })
  );

/**
 * The graph a canvas page's width's documents load (canvas frame-doc.ts:
 * the stories' sections and the adapter), listed as the page itself is
 * served, by the page's key and then by its entry and its sections: kept
 * for the last key a page was served at, which its width's documents ask
 * at ({@link GENERATION_PARAM}), so each names the modules of the page's
 * own generation, an edit between the two or none.
 */
let widthGraphs: {
  /** The edition its graphs were gathered at. */
  edition: number;
  graphs: Map<string, GraphModule[]>;
  key: string;
} | null = null;

/** The graph a width's document loads, by its entry and its sections. */
const widthGraphName = (entry: string, loaded: string[]): string =>
  [entry, ...loaded].join("\n");

/**
 * A width's document's graph as its packs hold it (link.ts): its sections',
 * and everything its entry brings in with an `import()` as the page asks for
 * it, at once and always (the adapter, the app's global styles, the preview
 * file; {@link entryModule}), all but the canvas page's own runtime and what
 * the document runs from its own tags: its entry and Vite's client, which
 * holds the page's key.
 */
async function widthClosure(
  dev: DevServer,
  entry: string,
  loaded: string[]
): Promise<GraphModule[]> {
  const env = dev.environments.client;
  const own = graphAddress(entry, dev.config.base);
  await env.warmupRequest(own);
  const code = (await env.moduleGraph.getModuleByUrl(own))?.transformResult
    ?.code;
  const brought = importLiterals(code ?? "")
    .filter(({ dynamic }) => dynamic)
    .map(({ value }) => `/${value.slice(dev.config.base.length)}`)
    .filter(
      (one) => one !== CANVAS_RUNTIME_MODULE && one !== CANVAS_READER_RUNTIME
    );
  const urls = await settledClosureOf(dev, loaded, [entry, ...brought]);
  const tagged = new Set(await closureOf(dev, [], [entry]));
  return graphModules(
    dev,
    urls.filter((one) => !tagged.has(one))
  );
}

/** How long a page may compile unsaid: one whose graph is compiled already takes well under it. */
const SAID_MS = 1000;

/** A canvas page's graph, its runtime's, and its width's documents' ({@link widthGraphs}), at the key the page is served at. */
async function canvasPageGraph(
  dev: DevServer,
  by: string | null,
  entry: string,
  loaded: string[]
): Promise<{ key: string; urls: string[] }> {
  const edition = editions;
  const runtime =
    by === "stage" ? CANVAS_READER_RUNTIME : CANVAS_RUNTIME_MODULE;
  // Nothing is answered until all of it is compiled, 20 s for a whole conversation in a new workspace: said as it begins and ends, so the log names the wait.
  const began = performance.now();
  const slow = setTimeout(() => say("compiling", { files: loaded }), SAID_MS);
  let frames: GraphModule[];
  let urls: string[];
  try {
    frames = await widthClosure(dev, entry, loaded);
    urls = await settledClosureOf(dev, [], [entry, runtime]);
  } finally {
    clearTimeout(slow);
  }
  const ms = Math.round(performance.now() - began);
  if (ms >= SAID_MS) {
    say("compiled", { files: loaded, modules: frames.length, ms });
  }
  // One key for the page's tags and its graph's list, read once its graph has settled.
  const key = generationOf(dev);
  if (widthGraphs?.key !== key) {
    widthGraphs = { edition, key, graphs: new Map() };
  }
  widthGraphs.edition = Math.min(widthGraphs.edition, edition);
  const name = widthGraphName(entry, loaded);
  widthGraphs.graphs.set(name, frames);
  // Linked while the page loads: its width's document asks for it next, and says what went wrong.
  linked(name, frames).catch(() => undefined);
  return { key, urls };
}

/** A width's document's link and the key it stands at: of the graph listed as its canvas page was served, else read now. */
async function widthDocumentLink(
  dev: DevServer,
  pageKey: string | null,
  entry: string,
  loaded: string[],
  /** The edition a document of the stage's own page is drawn at ({@link editionNow}); null for any other's, which is of its page's graph. */
  read: number | null
): Promise<{ head: string; key: string }> {
  const name = widthGraphName(entry, loaded);
  const page = pageKey && widthGraphs?.key === pageKey ? widthGraphs : null;
  const listed = page?.graphs.get(name);
  const edition = read ?? (listed && page ? page.edition : editions);
  const link = await linked(
    name,
    listed ?? (await widthClosure(dev, entry, loaded))
  );
  const key = linkedKey(pageKey || generationOf(dev), link);
  const meta = `<meta name="${EDITION_META}" content="${edition}">`;
  return { head: `${meta}${linkHead(link, key)}`, key };
}

/** The canvas's page, through the project's own HTML transforms. */
async function serveCanvas(
  dev: DevServer,
  req: Connect.IncomingMessage,
  res: ServerResponse,
  next: (error?: unknown) => void
): Promise<void> {
  try {
    const asked = new URL(req.url ?? CANVAS_PATH, "http://stage").searchParams;
    const files = asked.getAll("file");
    // JSON in a script element: no `<` closes it early.
    const plans = planOf(files);
    const plan = JSON.stringify(plans).replaceAll("<", "\\u003c");
    const by = asked.get("by");
    // The sections the page loads at once: a stage's render, every one its sweep takes; a panel's, its first, the others as each nears the view. A Preview's page is a build's (core stage-build.ts), never the live stage's.
    const loaded =
      by === "stage"
        ? sweptFiles(files, plans, asked.get(RENDER_STATE_PARAM))
        : files.slice(0, 1);
    freshen(dev);
    // The stage's own page reads the report: its entry is the reader's; every other page's draws alone.
    const entry = by === "stage" ? CANVAS_READER_ENTRY : CANVAS_ENTRY;
    const width = asked.has(WIDTH_DOCUMENT_PARAM);
    // A document the stage's own page opens is the files' as they stand now, never its page's generation: its edition is read here, before any of its code is gathered.
    const edition =
      width && by === "stage" ? await editionNow(dev, loaded) : null;
    if (edition !== null && bundleBehind(dev, filesKnown.keys())) {
      // Its page is let go with this server (agent stage-render.ts `dropReaders`), and the read made again on the next.
      await dev.restart(true);
      res.destroy();
      return;
    }
    const { key, head } = width
      ? await widthDocumentLink(
          dev,
          edition === null ? asked.get(GENERATION_PARAM) : null,
          entry,
          loaded,
          edition
        )
      : await canvasPageGraph(dev, by, entry, loaded).then(
          ({ key: at, urls }) => ({
            key: at,
            head: `${graphPreloads(urls)}<meta name="${GENERATION_PARAM}" content="${escapeAttr(at)}">`,
          })
        );
    const page = keyedPage(
      await dev.transformIndexHtml(
        req.url ?? CANVAS_PATH,
        intoHead(
          canvasPage(entry),
          `<script id="${CANVAS_PLAN_ID}" type="application/json">${plan}</script>${width ? "" : head}`
        ),
        req.originalUrl
      ),
      key
    );
    // Before any module's tag: an import map stands only ahead of them.
    const html = width ? aheadOfModules(page, head) : page;
    res.setHeader("content-type", "text/html");
    res.setHeader("cache-control", "no-store");
    res.end(html);
  } catch (error) {
    next(error);
  }
}

/**
 * A design graph's states files built for every view a person has of them
 * (core stage-build.ts): the project's own Vite's `build` in development
 * mode, from the project's own config as its toolchain resolves it
 * ({@link BUILD_CONFIGS}) with every one of its plugins but those that make
 * its app alone ({@link APP_ALONE}), and the stage's own: the
 * same plugins, stand-ins and adapter the live stage serves, and stories
 * mounted by the canvas page's own rules, so a story draws from the build as
 * the stage draws it. Three entries: the width document the design graph's
 * canvas opens ({@link frameModule}), each states file whole behind an
 * `import()`; the page a Preview draws in, and the mount that page draws
 * with (canvas/mount.ts), each story behind its own, so the bundler writes a
 * chunk per story and shares the rest; content-hashed files under `base`, written into the stage's own
 * `.cawco/stage/builds/<name>/`, and nothing into the project.
 */
const BUILDS_DIR = join(OWN_DIR, "builds");

/**
 * A toolchain's plugins that make its app and no design, left out of a
 * stage's build by name.
 *
 * SvelteKit's that make the app's own build (its client and server
 * entries, the adapter's output, the service worker) or guard its server
 * modules from that client, as Storybook's SvelteKit framework leaves them
 * out of its own (its preset's `vite-plugin-sveltekit-compile` and
 * `-guard`); Kit's setup, its aliases and virtual modules stay. Read for
 * Kit 3.5's names.
 *
 * Astro's that makes a component of each HTML file and takes Vite's own HTML
 * plugin out of the build, which writes a build's pages (Astro 7.5
 * `vite-plugin-html`).
 *
 * A plugin of the project's own that looks for its app in what is built, and
 * refuses a design's build for having none, is passed over there
 * ({@link LAST_HOOKS}); one that would change what a design draws reads
 * `CAWCO_STAGE` to stand aside, as one does for Storybook's `STORYBOOK`.
 */
const APP_ALONE = new Set([
  "astro:html",
  "vite-plugin-sveltekit-adapter",
  "vite-plugin-sveltekit-compile",
  "vite-plugin-sveltekit-guard",
  "vite-plugin-sveltekit-service-worker",
]);

/**
 * What Kit's app build (its `vite-plugin-sveltekit-compile`, left out)
 * defines for the client's runtime, as its dev server defines them: no page
 * payload (a stage's page is no route Kit rendered, so its client reads
 * `{}`, as in the live stage), and every load hook possible.
 */
const KIT_BUILT = {
  __SVELTEKIT_PAYLOAD__: "undefined",
  __SVELTEKIT_HAS_SERVER_LOAD__: "true",
  __SVELTEKIT_HAS_UNIVERSAL_LOAD__: "true",
  __SVELTEKIT_HAS_REROUTE__: "true",
};

/** SvelteKit's public files' folder. Kit 3 names it to Vite as it sets up; Kit 2 only from its app's own build, left out here ({@link APP_ALONE}), so the project's Svelte config is asked, as Kit asks it. */
async function kitAssets(): Promise<string> {
  const plugin: {
    loadSvelteConfig: (options: {
      root: string;
    }) => Promise<{ kit?: { files?: { assets?: string } } } | undefined>;
  } = await import(projectPackage("@sveltejs/vite-plugin-svelte").href);
  const config = await plugin.loadSvelteConfig({ root });
  return config?.kit?.files?.assets ?? "static";
}

/** A build's own name for its folder: an artifact's id, nothing that leaves the builds folder. */
const BUILD_NAME = /^[\w-]{1,64}$/u;

/** What the stage uses of Vite's `loadConfigFromFile` and `build`. */
interface ViteBuilds {
  build: (config: object) => Promise<unknown>;
  loadConfigFromFile: (
    env: {
      command: "build";
      isPreview: false;
      isSsrBuild: false;
      mode: string;
    },
    configFile: string,
    configRoot: string,
    logLevel: "warn"
  ) => Promise<{
    config: Record<string, unknown>;
    dependencies: string[];
    path: string;
  } | null>;
}

/** A plugin of a config, as Vite takes them: a plugin, a falsy value, a promise of one, or a list of any of these. */
async function flatPlugins(list: unknown): Promise<ConfigPlugin[]> {
  const got = await list;
  if (Array.isArray(got)) {
    return (await Promise.all(got.map(flatPlugins))).flat();
  }
  return got && typeof got === "object" ? [got as ConfigPlugin] : [];
}

/** What a build reads of a config's plugin: its name, and its hooks by theirs. */
type ConfigPlugin = Record<string, unknown>;

/**
 * The hooks a bundler calls once every module is compiled: a plugin counts,
 * checks or cuts what its app came to in them. A design's build holds none
 * of the app's own entries, so one of the project's that finds them missing
 * throws there ("Kit's start entry was not found": 288 of a night's failed
 * builds, 2026-12-26, of designs whose every component had compiled). What
 * it throws is noted and the build goes on without it; a file that doesn't
 * compile fails before, in the hooks that read and transform it.
 */
const LAST_HOOKS = [
  "buildEnd",
  "outputOptions",
  "renderStart",
  "generateBundle",
  "writeBundle",
  "closeBundle",
];

/** `plugin`'s last hooks ({@link LAST_HOOKS}) kept from failing a design's build, in place: this process makes one build and ends. */
function kindAtLast(plugin: ConfigPlugin): ConfigPlugin {
  for (const name of LAST_HOOKS) {
    const hook = plugin[name];
    const own = isRecord(hook) ? hook.handler : hook;
    if (typeof own !== "function") {
      continue;
    }
    const passed = (error: unknown): null => {
      say("note", {
        message: `${String(plugin.name)} is passed over in a design's build: its ${name} says ${error instanceof Error ? error.message : String(error)}`,
      });
      return null;
    };
    const handler = function kept(this: unknown, ...given: unknown[]) {
      try {
        const came: unknown = Reflect.apply(own, this, given);
        return came instanceof Promise ? came.catch(passed) : came;
      } catch (error) {
        return passed(error);
      }
    };
    plugin[name] = isRecord(hook) ? { ...hook, handler } : handler;
  }
  return plugin;
}

/**
 * What a build exports to the pages that show it (canvas/mount.ts):
 * `mountStory`, over the adapter, the app's global styles and
 * preview file, and each story's section reached by a literal `import()`,
 * which the bundler makes a chunk of.
 */
function mountModule(stories: Record<string, string[]>): string {
  const sections = Object.entries(stories)
    .map(([file, names]) => {
      const each = names.map(
        (name) =>
          `      ${JSON.stringify(name)}: () => import(${JSON.stringify(storySectionId(file, name).slice(1))}),`
      );
      return `    ${JSON.stringify(file)}: {\n${each.join("\n")}\n    },`;
    })
    .join("\n");
  return `import { builtStories } from "${VIRTUAL_STAGE}story.js";
export const { drawPage, mountStory } = builtStories({
  adapter: () => import("${VIRTUAL_STAGE}adapter.js"),
  play: () => import("${VIRTUAL_STAGE}play.js"),
  shared: ${sharedLoad()},
  stories: {
${sections}
  },
});
`;
}

/** A build's own page's entry (canvas/preview-page.ts): what its address names, drawn in it by the build's mount ({@link mountModule}). */
const pageModule = `import { drawPage } from "./mount.js";
drawPage();
`;

/**
 * A build's width document's entry (canvas/frame-doc.ts), as
 * {@link entryModule} is a live one's: the adapter, the app's
 * global styles and preview file, and each states file whole, reached by a
 * literal `import()` the bundler makes a chunk of. The canvas that opens it
 * is CawCo's own (core stage-build.ts `BuiltCanvas`), so what this hands it
 * is the interface {@link CANVAS_CONTRACT} numbers.
 */
function frameModule(files: string[]): string {
  const sections = files
    .map(
      (file) =>
        `  ${JSON.stringify(file)}: () => import(${JSON.stringify(sectionIdOf(file).slice(1))}),`
    )
    .join("\n");
  return `import { mountStory } from "${VIRTUAL_STAGE}adapter.js";
const sections = {
${sections}
};
window.__cawcoFrame = Promise.resolve({
  adapter: { mountStory },
  shared: ${sharedLoad()},
  load: (file) => sections[file](),
});
`;
}

/** A story's section in a build: `\0cawco:story/<states file>/<story>.js`, both encoded. */
const VIRTUAL_STORY = "cawco:story/";
const storySectionId = (file: string, story: string): string =>
  `\0${VIRTUAL_STORY}${encodeURIComponent(file)}/${encodeURIComponent(story)}.js`;

/** The states file and story a story's section id names; null for any other module. */
function storyOfId(id: string): { file: string; story: string } | null {
  const bare = pathOfId(id);
  if (!bare.startsWith(`\0${VIRTUAL_STORY}`)) {
    return null;
  }
  const [file = "", story = ""] = bare
    .slice(VIRTUAL_STORY.length + 1, -".js".length)
    .split("/")
    .map(decodeURIComponent);
  return { file, story };
}

/** The query on a states file's address that names the one story its build module keeps ({@link storyOnly}). */
const STORY_QUERY = "cawco-story";

/**
 * A story's section in a build: the section module {@link sectionModule}
 * writes, its states file cut to its meta and that story
 * ({@link storyOnly}), with the one its play starts from, so the bundler makes a chunk of each story's own
 * components and the frame of one story loads no other's. Its sheet's
 * components are resolved and compiled by the build itself (`modules`).
 */
async function storySection(
  file: string,
  story: string,
  modules: Modules
): Promise<string> {
  const problem = sectionProblem(file);
  if (problem) {
    throw new Error(problem);
  }
  const read = (await sheetOf(file, undefined, modules)).sheet;
  const at = storyAt(file);
  const held = storiesIn(at, readFileSync(at, "utf8"), story);
  const mounts = await storyMounts(
    file,
    {
      ...read,
      stories: read.stories.filter(({ name }) => held.includes(name)),
    },
    modules
  );
  const sheet: SectionSheet = { ...read, file };
  const cut = `${at}?${STORY_QUERY}=${encodeURIComponent(story)}`;
  return `${mounts}import * as module from ${JSON.stringify(cut)};
export const SHEET = ${JSON.stringify(sheet)};
export { module };
`;
}

/** What a build's `load` uses of its plugin context (Rolldown's `PluginContext`): an import resolved by the build's own plugins and aliases, a module compiled by them, and a file of its own written beside the build's. */
interface BuildContext {
  emitFile: (file: { name: string; source: string; type: "asset" }) => string;
  load: (module: { id: string }) => Promise<unknown>;
  resolve: (source: string, importer: string) => Promise<{ id: string } | null>;
}

/**
 * A states file's section in a build's width document: the module
 * {@link sectionModule} serves live. Its sheet with its components' props,
 * which the stage answers at {@link SHEET_PATH}, is read into `sheets` while
 * the build goes on: typing the props takes the readers' process seconds,
 * and nothing the section draws turns on them. Props that can't be read
 * leave their component with none, never the design undrawn.
 */
async function builtSection(
  file: string,
  modules: Modules,
  sheets: Map<string, Promise<SheetRead>>
): Promise<string> {
  const { mounted, sheet } = await sheetOf(file, undefined, modules);
  const mounts = await storyMounts(file, sheet, modules);
  sheets.set(
    file,
    Promise.all(
      [...mounted].map(([component, name]) => propsOf(component, name))
    ).then((components) => ({ ...sheet, components }))
  );
  return `${mounts}import * as module from ${JSON.stringify(storyAt(file))};
export const SHEET = ${JSON.stringify({ ...sheet, file } satisfies SectionSheet)};
export { module };
`;
}

/** Code no module is: what a filter reads by until it is set. */
const NEVER = /$./u;
/** A package's module, or one of the stage's own. */
const NOT_ITS_OWN = /[\\/]node_modules[\\/]|cawco:/u;
/** One of the stage's modules as an import names it: a states file's section, a story's, or the canvas's own. */
const STAGE_NAME = /^cawco:(?:sheet|story|stage)\//u;
/** An import by an address from the site's root, a public file's among them: one that is a file on disk was resolved before the stage is asked. */
const FROM_SITE = /^\/[^/]/u;
/** A public file's module: its address in the build after it. */
const PUBLIC_FILE = "cawco:public/";
/** What the stage's plugin for a build serves: its modules, and a states file cut to one story. */
const STAGE_SERVED = /^\0cawco:|[?&]cawco-story=/u;

/**
 * The stage's plugin for a build: its virtual modules (the canvas's own
 * and each states file's section, as {@link cawcoStage} serves them live),
 * and what the build wrote and read, gathered into `out` as it ends.
 */
function builtPlugin(
  ask: CanvasBuildAsk,
  pages: Record<keyof BuiltRead["documents"], string>,
  out: BuiltRead
) {
  /** Each states file's sheet, being read. */
  const sheets = new Map<string, Promise<SheetRead>>();
  /** What the project's own modules are read for: its public files, named once its config says where they are. */
  const publicNamed = {
    filter: { code: NEVER as RegExp, id: { exclude: NOT_ITS_OWN } },
    // Its scripts as their frameworks compiled them, and its stylesheets before Vite makes scripts of them.
    handler(code: string, id: string) {
      if (NOT_ITS_OWN.test(id)) {
        return null;
      }
      const named = out.public.named(code);
      return named === code ? null : { code: named, map: null };
    },
  };
  return {
    name: "cawco:stage-build",
    // After every config hook: the build is served under the artifact's address, whatever base the project names.
    config: {
      order: "post" as const,
      handler: async ({ publicDir }: { publicDir?: string | false }) => {
        // Nuxt serves its layers' itself and gives its Vite none; else as the project's config and its plugins name it, Vite's default where none does.
        const named = publicDir ?? (kit ? await kitAssets() : "public");
        const own = named === false ? [] : [named];
        publicNamed.filter.code = out.public.from(
          nuxtOptions
            ? nuxtOptions._layers.map(({ cwd }) => join(cwd, "public"))
            : own.map((folder) => resolve(root, folder))
        );
        return {
          base: ask.base,
          // None of the bundler's: what the design's code names of it the build holds itself (public-files.ts).
          publicDir: false,
          // For a browser, whatever the app's own build starts with: SvelteKit 2 builds its server first and says so here (`build.ssr`), so its designs were built for that, of the framework's server code, whose `mount` only throws.
          build: { ssr: false },
          // Its page names its files by that address; they name one another by their place beside each other, so they load from whatever address the hub serves them under.
          experimental: {
            renderBuiltUrl: (
              _file: string,
              { hostType }: { hostType: "css" | "html" | "js" }
            ) => (hostType === "html" ? undefined : { relative: true }),
          },
          ...(kit ? { define: KIT_BUILT } : {}),
        };
      },
    },
    transform: publicNamed,
    resolveId: {
      filter: { id: [STAGE_NAME, FROM_SITE] },
      handler(id: string) {
        if (STAGE_NAME.test(id)) {
          return `\0${id}`;
        }
        const address = out.public.imported(id);
        return address === null ? null : `\0${PUBLIC_FILE}${address}`;
      },
    },
    load: {
      filter: { id: STAGE_SERVED },
      handler(this: BuildContext, id: string) {
        const modules: Modules = {
          compile: (component) => this.load({ id: component }),
          resolve: async (source, importer) => {
            const file = (await this.resolve(source, importer))?.id.split(
              "?"
            )[0];
            return file && existsSync(file) ? file : null;
          },
        };
        if (id.startsWith(`\0${PUBLIC_FILE}`)) {
          const address = id.slice(PUBLIC_FILE.length + 1);
          return `export default ${JSON.stringify(address)};`;
        }
        if (id.startsWith(`\0${VIRTUAL_STAGE}`)) {
          return stageModule(
            id.slice(VIRTUAL_STAGE.length + 1),
            modules,
            false
          );
        }
        const refused = (error: unknown): never => {
          out.refused ??= error;
          throw error;
        };
        const named = storyOfId(id);
        if (named) {
          return storySection(named.file, named.story, modules).catch(refused);
        }
        const section = sectionOfId(id);
        if (section !== null) {
          return builtSection(section, modules, sheets).catch(refused);
        }
        const [file = id, query = ""] = id.split("?");
        const story = new URLSearchParams(query).get(STORY_QUERY);
        return story === null
          ? null
          : storyOnly(file, readFileSync(file, "utf8"), story);
      },
    },
    async renderStart(this: Pick<BuildContext, "emitFile">) {
      for (const [file, read] of sheets) {
        const sheet = await read;
        for (const { file: component, note } of sheet.components) {
          if (note) {
            say("note", {
              message: `${file} is built with no props of ${component} to turn: ${note}`,
            });
          }
        }
        const source = JSON.stringify(sheet);
        out.sheets.set(
          file,
          this.emitFile({ type: "asset", name: "sheet.json", source })
        );
      }
    },
    // After Vite's own, which emits the page.
    generateBundle: {
      order: "post" as const,
      handler(
        this: {
          getFileName: (reference: string) => string;
          getModuleIds: () => IterableIterator<string>;
        },
        _options: unknown,
        bundle: Record<string, BuiltOutput>
      ) {
        // What it read of the project's (never the page and entry it writes for itself): one moved, the build is stale.
        for (const id of this.getModuleIds()) {
          const file = pathOfId(id);
          if (
            isAbsolute(file) &&
            !file.startsWith(`${BUILDS_DIR}${sep}`) &&
            existsSync(file)
          ) {
            out.inputs.add(file);
          }
        }
        // Its pages are answered by the hub itself, never as files of the build. They are written all the same, and go once the build has ended ({@link buildCanvas}): a plugin of the project's may open each page Vite wrote.
        const files = { ...bundle };
        for (const [fileName, output] of Object.entries(bundle)) {
          for (const kind of ["canvas", "page"] as const) {
            if (output.type === "asset" && fileName.endsWith(pages[kind])) {
              out.documents[kind] = String(output.source);
              out.written.push(fileName);
              delete files[fileName];
            }
          }
        }
        for (const [file, reference] of out.sheets) {
          out.sheets.set(file, this.getFileName(reference));
        }
        Object.assign(out.bundle, files);
      },
    },
  };
}

/** What the stage reads of a build's output (Rolldown's `OutputChunk` and `OutputAsset`, and Vite's metadata on a chunk). */
type BuiltOutput =
  | {
      code: string;
      dynamicImports: string[];
      facadeModuleId: string | null;
      imports: string[];
      type: "chunk";
      viteMetadata?: { importedAssets: Set<string>; importedCss: Set<string> };
    }
  | { source: string | Uint8Array; type: "asset" };

/** What a build gathers as it ends ({@link builtPlugin}). */
interface BuiltRead {
  bundle: Record<string, BuiltOutput>;
  /** Its pages: the width's document its graph's canvas opens, and the page a Preview draws in. */
  documents: { canvas: string | null; page: string | null };
  inputs: Set<string>;
  /** The public files its code names. */
  public: ReturnType<typeof publicFiles>;
  /** What the first section that couldn't be one threw: said as it is, where the bundler's own error wraps it. */
  refused?: unknown;
  /** The file of each states file's sheet: as it is written, by its reference; once the build ends, by its name. */
  sheets: Map<string, string>;
  /** Its pages' files, from its folder: written for the project's plugins alone. */
  written: string[];
}

/** The files `from` needs as it loads: itself, every chunk it imports statically (`later`: and those it may import later on), and their sheets and assets. */
function closureIn(
  bundle: Record<string, BuiltOutput>,
  from: string,
  later = false
): string[] {
  const seen = new Set<string>();
  const walk = (name: string) => {
    const output = bundle[name];
    if (seen.has(name) || output?.type !== "chunk") {
      return;
    }
    seen.add(name);
    for (const css of output.viteMetadata?.importedCss ?? []) {
      seen.add(css);
    }
    for (const asset of output.viteMetadata?.importedAssets ?? []) {
      seen.add(asset);
    }
    for (const next of [
      ...output.imports,
      ...(later ? output.dynamicImports : []),
    ]) {
      walk(next);
    }
  };
  walk(from);
  return [...seen].sort();
}

/**
 * The states files a build asks for (from the toolchain root), or a design
 * folder's pages, checked: refused for a name that is no build folder, and
 * for a file that is no states file, or no page, or isn't written.
 */
function buildFiles(ask: CanvasBuildAsk): string[] {
  if (!BUILD_NAME.test(ask.name)) {
    throw new StoryRefusal({ message: `${ask.name} names no build folder.` });
  }
  if (design) {
    const missing = ask.files.find(
      (one) =>
        !PAGE_FILE.test(one) ||
        relative(root, resolve(root, one)).startsWith("..") ||
        !existsSync(resolve(root, one))
    );
    if (missing !== undefined) {
      throw new StoryRefusal({ message: `${missing} is no page here.` });
    }
    return ask.files;
  }
  return ask.files.map((one) => {
    const file = storyFile(one);
    const problem = file === null ? notStatesFile(one) : sectionProblem(file);
    if (file === null || problem) {
      throw new StoryRefusal({
        message: problem ?? `${one} is no states file.`,
      });
    }
    return file;
  });
}

/** A Vite config, as a build takes it from its toolchain. */
interface BuildConfig {
  build?: object;
  environments?: Record<string, object>;
  plugins?: unknown;
  [option: string]: unknown;
}

/** What a build is made with: the project's Vite, its config as its toolchain resolves it for a build, and every file that config was read from. */
interface ToolchainBuild {
  bundler: ReturnType<typeof toolchainVite>;
  config: BuildConfig;
  files: string[];
}

const TOOLCHAIN_CONFIG = /^(?:astro|nuxt)\.config\.[cm]?[jt]s$/u;

/** The toolchain's config in each of `folders`: a Nuxt project's layers each have one. */
const toolchainConfigs = (folders: string[]): string[] =>
  folders.flatMap((folder) =>
    readdirSync(folder)
      .filter((name) => TOOLCHAIN_CONFIG.test(name))
      .map((name) => join(folder, name))
  );

/** An import of the file's own project: by its place, or by a name its package.json gives it. */
const isOwnImport = (id: string): boolean =>
  id.startsWith(".") || id.startsWith("#") || isAbsolute(id);

/** An import from a package of the project's own repository, which its lockfile names and never its content. */
const isLinkedImport = (id: string): boolean =>
  linkedFolder(
    id
      .split("/")
      .slice(0, id.startsWith("@") ? 2 : 1)
      .join("/")
  ) !== null;

/**
 * Config `files` and every file they import that `follows` says to follow,
 * for a toolchain that names none: bundled by its own Vite, as Vite reads its
 * own config's (`loadConfigFromFile` answers its `dependencies`), and nothing
 * written.
 */
async function configRead(
  { href, version }: ToolchainBuild["bundler"],
  files: string[],
  follows = isOwnImport
): Promise<string[]> {
  if (files.length === 0) {
    return [];
  }
  const vite: ViteBuilds = await import(href);
  const read = new Set(files);
  await vite.build({
    configFile: false,
    root,
    logLevel: "silent",
    plugins: [
      {
        name: "cawco:config-read",
        buildEnd(this: { getModuleIds: () => IterableIterator<string> }) {
          for (const id of this.getModuleIds()) {
            if (isAbsolute(id) && existsSync(id)) {
              read.add(id);
            }
          }
        },
      },
    ],
    build: {
      ssr: true,
      write: false,
      [Number.parseInt(version, 10) < 8 ? "rollupOptions" : "rolldownOptions"]:
        {
          input: files,
          external: (id: string) => !follows(id),
        },
    },
  });
  return [...read];
}

/**
 * Each toolchain's config for a build of a design into `folder`, in
 * development mode: Vite's own `loadConfigFromFile`; Astro's
 * `getViteConfig` ("Use Astro to generate a fully resolved Vite config",
 * its `astro/config`, what its docs give a test runner), its integrations'
 * plugins among it; and the client's config that Nuxt's builder is about to
 * build, taken as Storybook's Nuxt framework takes it: in the builder's
 * last hook before it runs Vite, which is thrown out of there.
 */
const BUILD_CONFIGS: Record<
  StageToolchain,
  (folder: string) => Promise<ToolchainBuild>
> = {
  async vite() {
    const bundler = toolchainVite();
    const vite: ViteBuilds = await import(bundler.href);
    const configFile = CONFIGS.map((name) => resolve(root, name)).find(
      existsSync
    );
    const loaded = configFile
      ? await vite.loadConfigFromFile(
          {
            command: "build",
            mode: "development",
            isSsrBuild: false,
            isPreview: false,
          },
          configFile,
          root,
          "warn"
        )
      : null;
    return {
      bundler,
      config: loaded?.config ?? {},
      files: loaded ? [loaded.path, ...loaded.dependencies] : [],
    };
  },
  async astro() {
    process.env.ASTRO_TELEMETRY_DISABLED = "1";
    const bundler = toolchainVite();
    const astro: AstroConfigs = await import(
      projectPackage("astro", "./config").href
    );
    const config = await astro.getViteConfig(
      {},
      { root, cacheDir: CACHE_DIR, logLevel: "warn" }
    )({ command: "build", mode: "development" });
    return {
      bundler,
      config,
      files: await configRead(bundler, toolchainConfigs([root])),
    };
  },
  async nuxt(folder) {
    const bundler = toolchainVite();
    const nuxtKit: NuxtKit = await import(projectPackage("nuxt", "./kit").href);
    const nuxt = await loadedNuxt(nuxtKit, root, {
      buildDir: join(folder, "nuxt"),
      cacheDir: CACHE_DIR,
    });
    nuxtOptions = nuxt.options;
    const taken = Promise.withResolvers<BuildConfig>();
    nuxt.hook("vite:configResolved", (resolving, { isClient }) => {
      if (isClient) {
        taken.resolve(resolving);
        throw new Error("Its config is taken: this build is the stage's.");
      }
    });
    nuxtKit
      .buildNuxt(nuxt)
      .then(
        () => taken.reject(new Error("Nuxt built this project without Vite.")),
        taken.reject
      );
    const config = await taken.promise;
    const layers = nuxt.options._layers.map(({ cwd }) => cwd);
    return {
      bundler,
      config,
      files: await configRead(bundler, toolchainConfigs(layers)),
    };
  },
};

/**
 * States files `ask.files` ({@link buildFiles}) built ({@link BUILDS_DIR}):
 * the page, every file written, each section's own files and what the
 * build read. Run only in a build's own process ({@link answerBuild}),
 * whose `NODE_ENV` is development. `watching`: plugins that hear it run and
 * change nothing of it ({@link makeCompiles}).
 */
async function buildCanvas(
  ask: CanvasBuildAsk,
  watching: object[] = []
): Promise<CanvasBuildOutput | PagesBuildOutput> {
  const files = buildFiles(ask);
  if (design) {
    return await buildPages(ask, files);
  }
  const folder = join(BUILDS_DIR, ask.name);
  const source = join(folder, "src");
  const outDir = join(folder, "out");
  rmSync(source, { recursive: true, force: true });
  mkdirSync(source, { recursive: true });
  // A states file that doesn't read fails the build here, so the last one stands: built with none of its stories, it took the place of one that drew them.
  const read = files.map((file) => {
    const path = storyAt(file);
    const text = readFileSync(path, "utf8");
    return { file, seeds: SEEDS.test(text), ...readStoryFile(path, text) };
  });
  const stories = Object.fromEntries(
    read.map((one) => [one.file, one.stories.map((story) => story.name)])
  );
  // Before its entries, which import what a Nuxt's config names as the app's styles.
  const [{ bundler, config, files: configFiles }] = await Promise.all([
    BUILD_CONFIGS[toolchain](folder),
    kitSynced(),
  ]);
  const vite: ViteBuilds = await import(bundler.href);
  await lexerReady();
  writeFileSync(join(source, "mount.js"), mountModule(stories));
  writeFileSync(join(source, "page.js"), pageModule);
  writeFileSync(join(source, "page.html"), canvasPage("./page.js"));
  writeFileSync(join(source, "frame.js"), frameModule(files));
  writeFileSync(join(source, "frame.html"), canvasPage("./frame.js"));
  // The bundler's own options: Vite 8 names them for Rolldown, an older Vite reads `rollupOptions` alone, and given no input there builds the project's index.html.
  const bundlerOptions =
    Number.parseInt(bundler.version, 10) < 8
      ? "rollupOptions"
      : "rolldownOptions";
  const own = (await flatPlugins(config.plugins))
    .filter((one) => !(typeof one.name === "string" && APP_ALONE.has(one.name)))
    .map(kindAtLast);
  const out: BuiltRead = {
    bundle: {},
    documents: { canvas: null, page: null },
    inputs: new Set(),
    public: publicFiles(ask.base),
    sheets: new Map(),
    written: [],
  };
  const sheets = noSheets();
  await vite
    .build({
      ...config,
      // What the app's own environments build (their entries, their folders) is not this build's.
      environments: Object.fromEntries(
        Object.entries(config.environments ?? {}).map(([name, options]) => [
          name,
          { ...options, build: undefined },
        ])
      ),
      configFile: false,
      root,
      mode: "development",
      cacheDir: CACHE_DIR,
      clearScreen: false,
      logLevel: "warn",
      plugins: [
        ...own,
        uiMocks(root),
        svelteKept(),
        stamp(),
        compiledRead(toolchainVite().href, frameworks.length > 1),
        cawcoStandIns(),
        builtPlugin(ask, { canvas: "/frame.html", page: "/page.html" }, out),
        sheetReader(sheets, storyOfId),
        ...watching,
      ],
      build: {
        ...config.build,
        outDir,
        emptyOutDir: true,
        copyPublicDir: false,
        manifest: false,
        sourcemap: false,
        reportCompressedSize: false,
        // Its stylesheets as they are written, as the live stage serves them: for an older browser, a `light-dark()` is written out as rules that ask the system's scheme, never the one a drawing wears.
        cssTarget: "esnext",
        watch: null,
        modulePreload: { polyfill: false },
        [bundlerOptions]: {
          // "avoids compiling unused re-export modules in side-effect-free barrel modules" (rolldown.rs/in-depth/lazy-barrel-optimization): a story of one tooltip compiled every component of bits-ui, 427 of its 742 modules. A barrel not marked so is loaded whole, its side effects run. Rolldown's alone, from 1.0.0-rc.3: every released Vite 8 has it (8.0.0 came with rc.9), and a prerelease may hold an older one, which warns of a key it doesn't know.
          ...(bundlerOptions === "rolldownOptions" &&
          !bundler.version.includes("-")
            ? { experimental: { lazyBarrel: true } }
            : {}),
          input: {
            // By the name of a Nuxt client's own entry, which its builder's plugins look for.
            entry: join(source, "mount.js"),
            page: join(source, "page.html"),
            frame: join(source, "frame.html"),
          },
          // `mountStory` stays exported under its name, for a page beside the build's own to import. Its chunks import one another by their hashed names, so a page that stays open through an edit evaluates again what the edit reached and what imports it, and shares the rest.
          preserveEntrySignatures: "exports-only",
        },
      },
    })
    .catch((error: unknown) => {
      throw out.refused ?? error;
    });
  for (const page of out.written) {
    rmSync(join(outDir, page), { force: true });
  }
  out.public.write(outDir);
  for (const [place, file] of out.public.held) {
    out.inputs.add(file);
    out.bundle[place] = { type: "asset", source: "" };
  }
  // A build of another config is another build.
  for (const file of configFiles) {
    out.inputs.add(resolve(root, file));
  }
  const { mount, ...built } = builtOf(out, stories);
  return {
    ...built,
    canvas: canvasOfBuild(out, files),
    sheets: builtSheets(sheets, stories),
    page: {
      // A public file is named by its address on the page's own origin.
      anyOrigin: out.public.held.size === 0 && worksFromAnyOrigin(out.bundle),
      mount,
      // One whose viewport the reader can't follow names one all the same.
      screens: read.flatMap((one) =>
        one.stories
          .filter((story) => story.form ?? story.formUnread)
          .map((story) => fileStoryRef(one.file, story.name))
      ),
      seeds: read.filter((one) => one.seeds).map((one) => one.file),
    },
    widths: Object.fromEntries(
      read.map((one) => [
        one.file,
        Object.fromEntries(
          one.stories.map((story) => [
            story.name,
            storyWindow(story.form?.width),
          ])
        ),
      ])
    ),
  };
}

/** The environment variable that makes this file the process that compiles a project's designs and draws none ({@link makeCompiles}). */
const COMPILES_ONLY = "CAWCO_STAGE_COMPILES";

/**
 * Every component states files `files` reach compiled, as a build compiles
 * it and as a live stage does, whose compiler options differ: what the agent
 * on the host keeps for every workspace of the project (agent made-store.ts).
 * Nothing is drawn: a build ends as its graph is whole, and a live stage's
 * server is asked for its graph and ends. A states file that no
 * longer builds costs its own compiles, never the rest: the live graph goes
 * round it. It says last each file the project's config is made of, those of
 * the repository's own packages among them, any of which may set what a
 * component is compiled with.
 */
async function makeCompiles(files: string[]): Promise<void> {
  // First: SvelteKit writes what a build of it reads (the tsconfig its project extends) as its server starts.
  if (toolchain === "vite") {
    const dev = await viteServer();
    // Vite bundles the dependencies its graph waits on once it listens.
    await dev.listen();
    await widthClosure(dev, CANVAS_ENTRY, files);
    await dev.close();
  }
  let whole = false;
  const graphAlone = {
    name: "cawco:stage-graph-alone",
    buildEnd(error?: Error) {
      if (!error) {
        whole = true;
        throw new Error("The graph is whole, and no more of it is asked.");
      }
    },
  };
  await buildCanvas({ base: "/", files, name: "compiles" }, [graphAlone]).catch(
    (error: unknown) => {
      if (!whole) {
        console.error(error instanceof Error ? error.message : String(error));
      }
    }
  );
  await madeKept();
  const configs = [
    ...CONFIGS.map((name) => resolve(root, name)).filter(existsSync),
    ...toolchainConfigs([root]),
  ];
  const reads = await configRead(
    toolchainVite(),
    configs,
    (id) => isOwnImport(id) || isLinkedImport(id)
  );
  process.stdout.write(`\n${JSON.stringify({ reads })}\n`);
}

/** What stands in a design folder and is no part of the design: what its install, its stage and Vite make. */
const DESIGN_MADE = new Set(["node_modules", ".cawco", ".vite"]);

/** Every file under `folder`, from it. */
const filesIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true, recursive: true }).flatMap(
    (one) =>
      one.isFile() ? [relative(folder, join(one.parentPath, one.name))] : []
  );

/**
 * A design folder's pages `files` built (core stage.ts `designOf`): the
 * folder's own Vite and config, a page an entry each, every script and sheet
 * a page names bundled at its built address. What a page asks for by a path
 * of its own the hub answers from the folder, which it keeps (preview-server
 * serve.ts `pageFrom`).
 */
async function buildPages(
  ask: CanvasBuildAsk,
  files: string[]
): Promise<PagesBuildOutput> {
  const outDir = join(BUILDS_DIR, ask.name, "out");
  const { href, version } = projectPackage("vite");
  const vite: ViteBuilds = await import(href);
  await vite.build({
    root,
    base: ask.base,
    mode: "development",
    cacheDir: CACHE_DIR,
    clearScreen: false,
    logLevel: "warn",
    plugins: [stamp()],
    build: {
      outDir,
      emptyOutDir: true,
      sourcemap: false,
      reportCompressedSize: false,
      modulePreload: { polyfill: false },
      [Number.parseInt(version, 10) < 8 ? "rollupOptions" : "rolldownOptions"]:
        { input: files.map((file) => resolve(root, file)) },
    },
  });
  const wrote = filesIn(outDir);
  const pages = Object.fromEntries(
    files.map((file) => [file, readFileSync(join(outDir, file), "utf8")])
  );
  return {
    pages,
    files: wrote.filter((one) => !(one in pages)).sort(),
    inputs: readdirSync(root)
      .filter((one) => !DESIGN_MADE.has(one))
      .flatMap((one) => {
        const at = join(root, one);
        return statSync(at).isDirectory()
          ? filesIn(at).map((file) => join(at, file))
          : [at];
      })
      .sort(),
  };
}

/** Code that starts a worker, whose script a browser takes from the page's own origin alone. */
const STARTS_WORKER = /\b(?:Shared)?Worker\s*\(/u;
/** Code that draws an SVG's `<use>`, whose file a browser takes from the page's own origin alone. */
const USES_SPRITE = /["'`<]use["'`\s>]/u;
/** Code that reads a picture's pixels back, which a browser refuses for one of another origin. */
const READS_PIXELS =
  /\b(?:getImageData|toDataURL|toBlob|convertToBlob|createPattern|captureStream|texImage2D)\b/u;
const SVG_FILE = /\.svg$/u;
const SCRIPT_FILE = /\.m?js$/u;
const PICTURE_FILE = /\.(?:avif|gif|jpe?g|mp4|png|svg|webm|webp)$/u;

/** Whether build `bundle`'s files work loaded from another origin than the page's (core stage-build.ts `BuiltForPage`). A worker's script is written as a file of its own that is no chunk. */
function worksFromAnyOrigin(bundle: Record<string, BuiltOutput>): boolean {
  const files = Object.entries(bundle);
  const wrote = (kind: RegExp) =>
    files.some(([name, output]) => output.type === "asset" && kind.test(name));
  const has = (code: RegExp) =>
    files.some(
      ([, output]) => output.type === "chunk" && code.test(output.code)
    );
  return !(
    wrote(SCRIPT_FILE) ||
    has(STARTS_WORKER) ||
    (wrote(SVG_FILE) && has(USES_SPRITE)) ||
    (wrote(PICTURE_FILE) && has(READS_PIXELS))
  );
}

/** A states file that seeds state: a story of it, or its meta, runs a `beforeEach` or a loader before it mounts, or a play that presses what its stories share. */
const SEEDS = /\b(?:beforeEach|loaders)\b|\bplay\s*[:(=,}]/u;

/** The chunk made of the build's own source file `name`. */
const madeOfSource = (
  bundle: Record<string, BuiltOutput>,
  name: string
): string | undefined =>
  Object.entries(bundle).find(
    ([, output]) =>
      output.type === "chunk" &&
      output.facadeModuleId?.startsWith(`${BUILDS_DIR}${sep}`) &&
      output.facadeModuleId.endsWith(`${sep}${name}`)
  )?.[0];

/** The chunk of each states file whole, by its file. */
const sectionChunks = (
  bundle: Record<string, BuiltOutput>
): Map<string, string> =>
  new Map(
    Object.entries(bundle).flatMap(([name, output]) => {
      const file =
        output.type === "chunk" && output.facadeModuleId
          ? sectionOfId(output.facadeModuleId)
          : null;
      return file === null ? [] : [[file, name] as const];
    })
  );

/**
 * What a build's design graph is drawn from (core `BuiltCanvas`): its width
 * document, and the files its canvas asks for ahead. What every states file
 * stands on is what the document's entry loads, at once and as it is asked
 * for its `shared`, less the states files' own.
 */
function canvasOfBuild(
  { bundle, documents, sheets }: BuiltRead,
  files: string[]
): BuiltCanvas {
  const entry = madeOfSource(bundle, "frame.html");
  if (documents.canvas === null || entry === undefined) {
    throw new Error("The build wrote no width document.");
  }
  const chunks = sectionChunks(bundle);
  const own = new Set(chunks.values());
  const started = closureIn(bundle, entry);
  /** What `from` loads as it runs: its scripts and the sheets they link, never a file they only name the address of (a font set's sheet, its faces). */
  const loadedBy = (from: string): string[] =>
    closureIn(bundle, from).flatMap((name) => {
      const output = bundle[name];
      return output?.type === "chunk"
        ? [name, ...(output.viteMetadata?.importedCss ?? [])]
        : [];
    });
  const shared = started.flatMap((name) => {
    const output = bundle[name];
    return output?.type === "chunk"
      ? output.dynamicImports.filter((one) => !own.has(one))
      : [];
  });
  return {
    contract: CANVAS_CONTRACT,
    document: documents.canvas,
    loads: {
      ground: [...new Set([...loadedBy(entry), ...shared.flatMap(loadedBy)])],
      sections: Object.fromEntries(
        [...chunks].map(([file, chunk]) => [
          file,
          [...new Set(loadedBy(chunk))],
        ])
      ),
    },
    plans: planOf(files),
    root,
    sheets: Object.fromEntries(sheets),
  };
}

/** What a build wrote, as the daemon reads it ({@link CanvasBuildOutput}): its page, its files, the one that exports its mount, each story's own files, those every story stands on and what it read. */
function builtOf(
  read: BuiltRead,
  stories: Record<string, string[]>
): Omit<CanvasBuildOutput, "canvas" | "page" | "sheets" | "widths"> & {
  mount: string;
} {
  if (read.documents.page === null) {
    throw new Error("The build wrote no page.");
  }
  const chunkOf = new Map(
    Object.entries(read.bundle).flatMap(([name, output]) => {
      const named =
        output.type === "chunk" && output.facadeModuleId
          ? storyOfId(output.facadeModuleId)
          : null;
      return named ? [[`${named.file}\n${named.story}`, name] as const] : [];
    })
  );
  const madeOf = (name: string) => madeOfSource(read.bundle, name);
  const mount = madeOf("mount.js");
  if (!mount) {
    throw new Error("The build wrote no mount.");
  }
  const files = Object.keys(read.bundle).sort();
  // The two entries, and the chunk of what both hold, are the stage's own code, which the host's key says, and name every story's file, so any story's edit renames them. What else no story reaches, every story stands on.
  const apart = new Set([
    ...[
      mount,
      madeOf("page.html") ?? mount,
      madeOf("frame.html") ?? mount,
    ].flatMap((one) => closureIn(read.bundle, one)),
    // The graph's own: each states file whole, and its sheet, which no Preview loads.
    ...[...sectionChunks(read.bundle).values()].flatMap((one) =>
      closureIn(read.bundle, one, true)
    ),
    ...read.sheets.values(),
    // Named by their content in the code of the stories that show them.
    ...read.public.held.keys(),
    ...[...chunkOf.values()].flatMap((one) =>
      closureIn(read.bundle, one, true)
    ),
  ]);
  return {
    document: read.documents.page,
    files,
    inputs: [...read.inputs].sort(),
    mount,
    shared: files.filter((one) => !apart.has(one)),
    stories: Object.fromEntries(
      Object.entries(stories).map(([file, names]) => [
        file,
        Object.fromEntries(
          names.map((name) => {
            const chunk = chunkOf.get(`${file}\n${name}`);
            return [name, chunk ? closureIn(read.bundle, chunk) : []];
          })
        ),
      ])
    ),
  };
}

/** A build the daemon asked for, its fields checked: the daemon is its one caller, and a field it left out is refused in words. */
function buildAskOf(body: unknown): CanvasBuildAsk {
  const ask = body as Partial<Record<keyof CanvasBuildAsk, unknown>> | null;
  const files = ask?.files;
  if (!(
    ask &&
    typeof ask.base === "string" &&
    typeof ask.name === "string" &&
    Array.isArray(files) &&
    files.every((one) => typeof one === "string")
  )) {
    throw new StoryRefusal({
      message:
        "A build names its states files, its folder and its address (core stage-build.ts `CanvasBuildAsk`).",
    });
  }
  return {
    base: ask.base,
    name: ask.name,
    files,
  };
}

/** The environment variable that makes this file a build's process ({@link answerBuild}) instead of a stage. */
const BUILD_CHILD = "CAWCO_STAGE_BUILD";

/** What SvelteKit writes as its server starts and a build of its modules reads: the tsconfig its project extends, in Kit 3's place and in Kit 2's. */
const KIT_WRITES = [
  "node_modules/$app/tsconfig.json",
  ".svelte-kit/tsconfig.json",
];

/** SvelteKit's own `svelte-kit sync`, where nothing here has written {@link KIT_WRITES} yet: a build starts no server that would. */
const kitSynced = async (): Promise<void> => {
  if (!kit || KIT_WRITES.some((file) => existsSync(join(root, file)))) {
    return;
  }
  const cli = join(packageFolder(root, "@sveltejs/kit"), "svelte-kit.js");
  await once(
    spawn(process.execPath, [cli, "sync"], {
      cwd: root,
      stdio: ["ignore", 2, 2],
    }),
    "exit"
  );
};

/**
 * A build's process, this same file with {@link BUILD_CHILD} set, which the
 * daemon starts for each build in the design's boundary (agent stage.ts
 * `buildAt`) and which ends as the build does: no stage is started for it,
 * and none that is up holds the memory a build leaves in the runtime's
 * allocator (7 GB at rest after three builds in the stage's own process). It
 * runs in development mode, as a stage does: a story draws from its build as
 * the live stage draws it, and each element keeps the place it is written at
 * and the components it stands in, which a pin names. Its answer is the last
 * line it writes.
 */
async function answerBuild(): Promise<void> {
  let answer: { built: object } | { failed: string };
  try {
    const ask = buildAskOf(JSON.parse(process.argv[2] ?? "null"));
    answer = { built: await buildCanvas(ask) };
  } catch (error) {
    answer = { failed: error instanceof Error ? error.message : String(error) };
  }
  // What it compiled is on disk before it ends, for the next build.
  await madeKept();
  process.stdout.write(`\n${JSON.stringify(answer)}\n`, () => process.exit(0));
}

/*
 * A canvas page's modules, at the stage's generation: `/@cawco/m/<key>/<the
 * module's own address>`, Vite's prebundled dependencies too (one of them
 * may import a module of the page's: the stage's `cawco:yjs`, which imports
 * Vite's client). The key is new whenever Vite lets go of a module's
 * served code ({@link rekeyOnInvalidate}: its watcher saw a file change,
 * or a page's load found one it missed, {@link freshen}) or its server
 * starts, and with each build of the dependencies, and an address is kept
 * for good only at its own generation ({@link keyedModule}), so one
 * address always holds one module's code: kept by the browser for good
 * (`immutable`), a decision page's embeds of one states file fetch each
 * module once, where through the hub's preview proxy each fetched all of
 * them again (`no-store`, the only policy Cloudflare leaves a dev server's
 * module: 1,370 of the comment-card page's 3,430 requests). `private`: the
 * project's source is kept by the person's browser, never at a CDN's edge.
 *
 * Every address a keyed module imports is keyed with it, the page's own
 * key, so its graph stays one generation's; a changed module reaches an
 * open page by Vite's HMR, which Vite's client asks for at the page's key
 * with its `?t=`.
 */
const KEPT = "private, max-age=31536000, immutable";
const newGeneration = (): string => randomBytes(9).toString("base64url");
let generation = newGeneration();

/** A new generation: every page loaded from now asks for its modules at new addresses. */
const rekey = () => {
  generation = newGeneration();
  keyedServed.clear();
};

/**
 * Keys anew whenever Vite lets go of a module's served code (its graph's
 * `invalidateModule`): a file a module is read from changed (one the pages
 * import, or one a plugin said a module depends on: Tailwind's every
 * scanned source, by `addWatchFile`), an update reached a module's
 * importers, a file was added that a glob or a failed import now finds, a
 * TypeScript project file changed, or the dependencies were built again
 * (`invalidateAll`). A write Vite serves nothing from (an agent's note, a
 * log) lets go of nothing, and every address stays: the next page reads its
 * modules from the browser's cache.
 */
function rekeyOnInvalidate(dev: DevServer): void {
  const graph = dev.environments.client.moduleGraph;
  const invalidate = graph.invalidateModule.bind(graph);
  graph.invalidateModule = (mod, ...rest) => {
    rekey();
    invalidate(mod, ...rest);
  };
}

/*
 * The saves, counted. Every draw the stage keeps rests on one rule: a file
 * whose content is found changed takes the next edition and has its modules
 * let go of in the same step, with no wait between the two ({@link look}).
 * So whatever the stage serves once it has read the count holds no code from
 * before it, and a document served at an edition is a draw of the files as
 * they stand exactly while none of them has a later one ({@link savedSince}).
 */

/** The first edition of this process: later than any an earlier process of this stage gave, whose documents it knows nothing of. */
const FIRST_EDITION = Date.now();
/** How many saves the stage has taken, counted on from {@link FIRST_EDITION}. */
let editions = FIRST_EDITION;
/** The edition each file was last saved at, by its absolute path. */
const savedAt = new Map<string, number>();
/** The edition at which a file the stage had read was last taken away, or a manifest changed: either may resolve any import otherwise, and a file gone is in no section's files to be asked after. */
let resolvedAt = 0;

/** File `file` takes the next edition. */
const countSave = (file: string): void => {
  editions += 1;
  savedAt.set(file, editions);
};

/** Whether any of `files` was saved after `edition`, or the edition is none of this process's. */
const savedSince = (files: Iterable<string>, edition: number): boolean =>
  edition < FIRST_EDITION ||
  resolvedAt > edition ||
  [...files].some((one) => (savedAt.get(one) ?? 0) > edition);

/**
 * The stage's word to its pages of the edition its updates have brought them
 * to: `now`, and the one last said, `was`. A page at `was` or later is at
 * `now` once it hears this, behind those updates in the one queue Vite's
 * client takes its messages in; one from before `was` missed some.
 */
const EDITION_SAID = "cawco:edition";
/** The saves Vite has heard of and not yet sent the pages, by file, each at its edition. */
const unsent = new Map<string, number>();
/** Those whose hooks have all answered, in the order Vite sends them ({@link sendsHeard}). */
const sending: { edition: number; file: string }[] = [];
let editionSaid = FIRST_EDITION;

/** Tells the open pages the edition they are at now that Vite has sent `sent`'s update: the last before any save still to be sent. */
function sayEdition(
  dev: DevServer,
  sent: { edition: number; file: string } | undefined
): void {
  // One saved again meanwhile has an update of its own to come.
  if (sent && unsent.get(sent.file) === sent.edition) {
    unsent.delete(sent.file);
  }
  const now = Math.min(editions, ...[...unsent.values()].map((one) => one - 1));
  if (now > editionSaid) {
    const was = editionSaid;
    editionSaid = now;
    dev.environments.client.hot.send(EDITION_SAID, { now, was });
  }
}

/** How Vite sends an update to its environments, once every hook of the save has answered (its `server.hotUpdateEnvironments`). */
type SendsUpdate = (
  dev: DevServer,
  send: (environment: object) => Promise<void>
) => Promise<void>;

/** Vite's own sending of an update, or the project's where it has one (`own`), with the pages told their edition behind it. */
const sendsHeard =
  (own: SendsUpdate | undefined): SendsUpdate =>
  async (dev, send) => {
    const sent = sending.shift();
    try {
      if (own) {
        await own(dev, send);
      } else {
        await Promise.all(Object.values(dev.environments).map(send));
      }
    } finally {
      sayEdition(dev, sent);
    }
  };

/** Whether what a page draws at an edition is behind the files as they stand: those of each section it names, or, with none named, any the stage has read. */
async function behindAsked(
  dev: DevServer,
  asked: URLSearchParams
): Promise<StageBehind> {
  const drawn = Number(asked.get("edition"));
  const sections = asked.getAll("file").flatMap((one) => storyFile(one) ?? []);
  if (sections.length === 0) {
    freshen(dev);
    return {
      behind: savedSince(filesKnown.keys(), drawn),
      edition: editions,
    };
  }
  const files = await Promise.all(
    sections.map((one) => contentOf(dev, one).then((of) => [...of.files]))
  );
  return { behind: savedSince(files.flat(), drawn), edition: editions };
}

/** The edition the linked packages stood at as this server began, before Vite bundled any ({@link bundledPackages}). */
let bundledAt = 0;

/** The linked packages' files as this server is about to bundle them. */
function lookAtBundled(dev: DevServer): void {
  for (const file of bundledPackages(dev).flatMap(packageFiles)) {
    if (filesKnown.has(file)) {
      look(dev, file);
    } else {
      filesKnown.set(file, fileNow(file, undefined));
    }
  }
  bundledAt = editions;
}

/** Whether any of `files` is of a linked package saved since Vite bundled it: a page draws from the bundle, so nothing served is of the file as it stands until the server has begun again (core linked-rebundle.ts, once the package's writes settle). */
const bundleBehind = (dev: DevServer, files: Iterable<string>): boolean => {
  const folders = bundledPackages(dev);
  return [...files].some(
    (one) =>
      (savedAt.get(one) ?? 0) > bundledAt &&
      folders.some((dir) => one.startsWith(`${dir}${sep}`))
  );
};

/** A file as the stage last looked at it: its stamp ({@link fileStamp}), and its content's hash; both null for one that is gone. */
interface Looked {
  content: string | null;
  /** Whether it writes an `import.meta.glob` ({@link globsNow}). */
  globs: boolean;
  stamp: string | null;
}

/** Each file the stage has looked at, by its absolute path: just before Vite read it ({@link lookAtReads}), and as each change of it was found since. */
const filesKnown = new Map<string, Looked>();

/** What {@link Looked} says of a file's bytes; those of one that is gone. */
const contentIn = (file: string): Pick<Looked, "content" | "globs"> => {
  try {
    const bytes = readFileSync(file);
    return {
      content: createHash("sha256").update(bytes).digest("base64"),
      globs: bytes.includes("import.meta.glob"),
    };
  } catch {
    return { content: null, globs: false };
  }
};

/** File `file` as it stands now, against `had`: `had` itself where nothing of it moved. */
function fileNow(file: string, had: Looked | undefined): Looked {
  // Read first: a write between it and the content is another stamp on the next look.
  const at = fileStamp(file);
  if (had && had.stamp === at) {
    return had;
  }
  return {
    stamp: at,
    ...(at === null ? { content: null, globs: false } : contentIn(file)),
  };
}

/**
 * Looks at file `file` as it stands now. One whose content changed since the
 * stage last looked, or that it never looked at though Vite may have read it
 * (a stylesheet's `@import`), is a save: it takes the next edition, and its
 * modules and their importers are let go of in Vite's graph (`onFileChange`,
 * which keys the stage anew, {@link rekeyOnInvalidate}) before anything else
 * runs. Vite's own handling of a change lets go of them later, once its
 * plugins' `watchChange` hooks have answered, and a page served in between
 * was served the code from before. A file touched, or written as it was, is
 * no save. Answers whether it was one.
 */
function look(dev: DevServer, file: string): boolean {
  const had = filesKnown.get(file);
  const now = fileNow(file, had);
  if (now === had) {
    return false;
  }
  filesKnown.set(file, now);
  if (had?.content === now.content) {
    return false;
  }
  countSave(file);
  untold.add(file);
  const graph = dev.environments.client.moduleGraph;
  graph.onFileChange(file);
  if (now.content === null) {
    resolvedAt = editions;
    // Vite keeps an importer's transform across its import's change, a glob's list of what it found with it: let go of whole, or a page asks for the file that is gone.
    for (const mod of graph.getModulesByFile(file) ?? []) {
      for (const importer of mod.importers) {
        graph.invalidateModule(importer);
      }
    }
  }
  // The section's module holds the sheet read off the states file, and Vite keeps an importer's transform across its import's change (its soft invalidation): let go of whole, or the old list of stories is served with the new stories.
  for (const name of statesNamesOf(root, file)) {
    const section = graph.getModuleById(sectionIdOf(name));
    if (section) {
      graph.invalidateModule(section);
    }
  }
  return true;
}

/** The saves the open pages' update is still to come of. */
const untold = new Set<string>();
/** Those of them whose new code was read before it ({@link stageFound}). */
const readAhead = new Set<string>();

/** An `import.meta.glob`'s first argument: a pattern, or a list of them; and what follows it, to its options' `base`. */
const GLOBBED =
  /\bimport\.meta\.glob(?:<[\s\S]*?>)?\(\s*(\[[^\]]*\]|["'`][^"'`]*["'`])([^)]*)/gu;
const QUOTED = /["'`]([^"'`]+)["'`]/gu;
const GLOB_BASE = /\bbase\s*:\s*["'`]([^"'`]+)["'`]/u;
/** Where a pattern stops being a plain path. */
const GLOB_STARTS = /[*?{[(]/u;

/** A folder a module's glob looks in: how deep, and what the names it finds end in. */
interface GlobFolder {
  deep: boolean;
  ends: string;
  folder: string;
}

/** What a pattern written after its last star holds, where that is no plain ending. */
const GLOB_ENDS = /[?{}[\]()]/u;

/** Glob `pattern` of module `file`, looking from `from`, placed as Vite places it (its `toAbsoluteGlob`); undefined where it stands nowhere. */
async function globPlaced(
  dev: DevServer,
  file: string,
  from: string,
  pattern: string
): Promise<GlobFolder | undefined> {
  let placed = resolve(from, pattern);
  if (pattern.startsWith("/")) {
    placed = join(root, pattern);
  } else if (!(pattern.startsWith(".") || pattern.startsWith("**"))) {
    const named = await dev.environments.client.pluginContainer
      .resolveId(pattern, file, {
        custom: { "vite:import-glob": { isSubImportsPattern: true } },
      })
      .catch(() => null);
    placed = named?.id ?? pattern;
  }
  const cut = placed.search(GLOB_STARTS);
  if (cut < 0 || !isAbsolute(placed)) {
    return;
  }
  const folder = placed.slice(0, placed.lastIndexOf("/", cut));
  const last = placed.slice(placed.lastIndexOf("*") + 1);
  return {
    folder,
    deep: placed.slice(folder.length + 1).includes("/"),
    ends: GLOB_ENDS.test(last) ? "" : last,
  };
}

/** The folders module `file`'s globs look in. */
async function globFolders(
  dev: DevServer,
  file: string
): Promise<GlobFolder[]> {
  const found: GlobFolder[] = [];
  for (const [, patterns = "", rest = ""] of readFileSync(
    file,
    "utf8"
  ).matchAll(GLOBBED)) {
    const base = rest.match(GLOB_BASE)?.[1];
    const from = base?.startsWith("/")
      ? join(root, base)
      : resolve(dirname(file), base ?? ".");
    for (const [, pattern = ""] of patterns.matchAll(QUOTED)) {
      const placed = pattern.startsWith("!")
        ? undefined
        : await globPlaced(dev, file, from, pattern);
      if (placed) {
        found.push(placed);
      }
    }
  }
  return found;
}

/** The files a glob in `at` may find, by their names from its folder; what is hidden and any `node_modules` left out, as Vite's leaves them. */
function globbed({ deep, ends, folder }: GlobFolder): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter(({ name }) => !name.startsWith(".") && name !== "node_modules")
    .flatMap((entry) => {
      if (!entry.isDirectory()) {
        return entry.name.endsWith(ends) ? [entry.name] : [];
      }
      const under = { deep, ends, folder: join(folder, entry.name) };
      return deep ? globbed(under).map((one) => `${entry.name}/${one}`) : [];
    })
    .sort();
}

/** Each module with a glob: the folders it looks in, and what stood there just before Vite last read it. */
const globsKnown = new Map<string, { folders: GlobFolder[]; found: string }>();

const foundIn = (folders: GlobFolder[]): string =>
  JSON.stringify(folders.map(globbed));

/** Whether what module `file`'s globs may find is other than as last known, which it then is; undefined for one with none. */
function globMoved(file: string): boolean | undefined {
  const known = globsKnown.get(file);
  if (!known) {
    return;
  }
  const found = foundIn(known.folders);
  const moved = found !== known.found;
  known.found = found;
  return moved;
}

/** Module `file` let go of in Vite's graph, whole, and counted a save: what its imports come to is other than when it was read. */
function foundOtherwise(dev: DevServer, file: string): void {
  const graph = dev.environments.client.moduleGraph;
  for (const mod of graph.getModulesByFile(file) ?? []) {
    graph.invalidateModule(mod);
  }
  countSave(file);
  runSync(Cache.invalidateAll(drawnKept));
  runSync(Cache.invalidateAll(ownKept));
}

/** An import that found no file, as Vite's import analysis says it: what was imported, and by which file from where Vite runs. */
const UNFOUND = /Failed to resolve import "([^"]+)" from "([^"]+)"/u;

/**
 * Each kept problem of an import that found no file, asked again: one that
 * finds it now, its file written since, is a save of its importer. Vite's
 * resolver keeps what it didn't find until it hears of a file created, which
 * its watcher tells it in its own time, so it is told here first.
 */
async function lookForFound(dev: DevServer): Promise<void> {
  const { pluginContainer } = dev.environments.client;
  for (const { message } of stageErrors.values()) {
    const [, named, from] = message.match(UNFOUND) ?? [];
    if (!(named && from)) {
      continue;
    }
    const importer = resolve(process.cwd(), from);
    await pluginContainer.watchChange(importer, { event: "create" });
    if (await resolved(named, importer)) {
      foundOtherwise(dev, importer);
    }
  }
}

/** Looks at `file` ahead of Vite's watcher, which is handed the save it has not reported, so the open pages hear it by HMR as they hear any edit. One never looked at before may be no save at all: the pages hear nothing of it. */
function lookPast(dev: DevServer, file: string): void {
  const known = filesKnown.has(file);
  if (look(dev, file) && known) {
    dev.watcher.emit(
      filesKnown.get(file)?.stamp === null ? "unlink" : "change",
      file
    );
  }
}

/**
 * The edition a document of `files`' sections is served at, read once each
 * of their files has been looked at as it stands: all the code gathered for
 * it after this is at least that new.
 */
async function editionNow(dev: DevServer, files: string[]): Promise<number> {
  for (const file of files) {
    if (existsSync(storyAt(file))) {
      // One whose files can't be walked says why as its section loads.
      await contentOf(dev, file).catch(() => undefined);
    }
  }
  return editions;
}

/** Every file the watcher reports that the stage has read, or holds modules of, looked at. One written new is no file any section was drawn from: it is a save once what globbed or failed to find it is let go of ({@link stageFound}). */
function hearSaves(dev: DevServer): void {
  const graph = dev.environments.client.moduleGraph;
  for (const event of ["add", "change", "unlink"] as const) {
    dev.watcher.on(event, (file) => {
      if (filesKnown.has(file) || graph.getModulesByFile(file)) {
        look(dev, file);
      }
      const edition = savedAt.get(file);
      if (edition !== undefined && edition > editionSaid) {
        unsent.set(file, edition);
      }
    });
  }
}

/**
 * A file created or taken away: the modules whose globs match it or that
 * failed to find it, as Vite's own plugins name them, let go of, and the
 * file a save, in one step. Vite lets go of them only after its last hook,
 * so a section's files walked before then were the ones it had; and
 * vite-plugin-svelte 7.3.3 compares each named component's code with its
 * code before, finds the one still held, and drops it from the update, so a
 * file a component's glob finds reached no page. Enforced last, its hook in
 * no order of its own: after Vite's plugins name the modules, and ahead of
 * the frameworks' hooks, which run ordered `post`.
 *
 * A read may have had a save's new code made before its update came
 * ({@link look}), and the same comparison then finds that code on both sides
 * and drops the module: the open pages kept the old. What this hook was
 * handed is kept (`ahead`) and put back after the frameworks'
 * ({@link stageHot}).
 */
const ahead = new Map<string, ModuleNode[]>();
function stageFound() {
  return {
    name: "cawco:stage-found",
    enforce: "post" as const,
    hotUpdate(
      this: { environment: { name: string } },
      {
        type,
        file,
        modules,
      }: {
        type: "create" | "update" | "delete";
        file: string;
        modules: ModuleNode[];
      }
    ) {
      if (!server || this.environment.name !== "client") {
        return;
      }
      untold.delete(file);
      if (type === "update") {
        if (readAhead.delete(file)) {
          ahead.set(file, modules);
        }
        return;
      }
      ahead.set(file, modules);
      runSync(Cache.invalidateAll(drawnKept));
      // One whose glob was already found to come to otherwise is let go of and counted.
      const news = modules.filter(
        (mod) => !mod.file || globMoved(mod.file) !== false
      );
      if (news.length === 0) {
        return;
      }
      for (const mod of news) {
        server.environments.client.moduleGraph.invalidateModule(mod);
      }
      countSave(file);
      if (!existsSync(file)) {
        resolvedAt = editions;
      }
    },
  };
}

/** A file's inode, size and change time; null when there is none. An atomic write (a new file renamed over it) is a new inode. The change time, never the modification time: a copy or an extraction sets that one back to what it was, and nothing sets this one. */
const fileStamp = (file: string): string | null => {
  const at = statSync(file, { throwIfNoEntry: false });
  return at ? `${at.ino}:${at.size}:${at.ctimeMs}` : null;
};

/** The edition each file was last read by Vite at, by its absolute path: what a compile error met in it is of. */
const loadedAt = new Map<string, number>();

/**
 * Looks at each file an edit may reach ({@link editedFile}) just before Vite
 * reads it ({@link filesKnown}), and dates the read ({@link loadedAt}): so
 * what is known is the file before Vite reads it, and a write that lands
 * between the two is found as a save. In front of the one call Vite makes
 * for every module it reads (its plugin container's `load`), never a
 * plugin's hook, which is called for the files its filter names alone.
 */
function lookAtReads(dev: DevServer): void {
  const { pluginContainer } = dev.environments.client;
  const load = pluginContainer.load.bind(pluginContainer);
  pluginContainer.load = async (id, ...rest) => {
    const file = pathOfId(id);
    if (editedFile(file)) {
      if (filesKnown.has(file)) {
        lookPast(dev, file);
      } else {
        const first = fileNow(file, undefined);
        if (first.stamp !== null) {
          filesKnown.set(file, first);
        }
      }
      loadedAt.set(file, editions);
      if (untold.has(file)) {
        readAhead.add(file);
      }
      if (filesKnown.get(file)?.globs) {
        const folders = await globFolders(dev, file);
        globsKnown.set(file, { folders, found: foundIn(folders) });
      } else {
        globsKnown.delete(file);
      }
    }
    return await load(id, ...rest);
  };
}

/**
 * Looks at every file the stage has read ({@link lookPast}), before a page is keyed: the page's key is
 * the stage's files as they stand, never only the watcher's record of them.
 * Vite's watcher (chokidar 3, bundled in Vite 8.3.5) misses some writes:
 * its per-file listener reports a change only when the file's modification
 * time moved or its access time is no later ("if (!at || at <= mt || mt !==
 * prevStats.mtimeMs)", `_handleFile`), so a write that keeps the time (a
 * copy or extraction that preserves it) goes unreported, and it drops an
 * event within 5 ms of the one before (`_throttle(THROTTLE_MODE_WATCH, file,
 * 5)`). A missed write left the stage serving a module's code from before it,
 * at a key that no edit moved on.
 */
function freshen(dev: DevServer): void {
  for (const file of filesKnown.keys()) {
    lookPast(dev, file);
  }
}

/** Whether Vite is starting its server again now. */
let restarting = false;
/** The process's own `fetch`, before any plugin wrapped it. */
const ownFetch = globalThis.fetch;

/**
 * Tells the daemon each time Vite starts its server again, as it begins and
 * once it has ended (agent stage-render.ts `ViteServer`): the old server
 * closes every connection it holds before the new one listens on its port
 * (Vite 8.4 `restartServer`: `_closeServer`, then `listen`), so what the
 * daemon asks between the two is refused by a stage that is well. Asked
 * again while one runs, Vite joins it. A request the old server was
 * answering as it closed is thrown an error that names no module ("The
 * server is being restarted or closed", "socket hang up"), kept as a page's
 * compile error with nothing to mend it: it goes as the restart ends.
 *
 * The new server's plugins find the process's own `fetch`: SvelteKit's
 * wraps the global one each time a dev server starts and never puts it back
 * (Kit 3.5 `exports/vite/dev/index.js`, github.com/sveltejs/kit/issues/18145), so each wrapper kept the server
 * before it, its module graph and all, some 200 MB a restart.
 */
function sayRestarts(dev: DevServer): void {
  const restart = dev.restart.bind(dev);
  dev.restart = (forceOptimize) => {
    globalThis.fetch = ownFetch;
    const run = restart(forceOptimize);
    if (!restarting) {
      restarting = true;
      say("restarting");
      const ended = () => {
        restarting = false;
        letGo([root]);
        say("restarted");
      };
      run.then(ended, ended);
    }
    return run;
  };
}

/** The key a page loaded now asks for its modules under: the files' generation and the dependencies' build. */
const generationOf = (dev: DevServer): string => {
  const deps = dev.environments.client.depsOptimizer?.metadata.browserHash;
  return deps ? `${generation}.${deps}` : generation;
};

/** `url` (an address on the stage) under `key`; another origin's, or a relative one, as it is. */
const keyedUrl = (url: string, key: string): string =>
  url.startsWith("/") && !url.startsWith("//")
    ? `${MODULES_PATH}${key}${url}`
    : url;

/** An import of an address on the stage: what a module with none (a prebundle's chunk) is served without parsing. */
const STAGE_IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*["']\/(?!\/)/u;

/** The page's module scripts and preloads (Vite's client among them) at `key`. */
const MODULE_TAG =
  /(<script\b[^>]*\btype="module"[^>]*\bsrc="|<link\b[^>]*\brel="modulepreload"[^>]*\bhref=")([^"]+)"/gu;
/** A module script written in the page: its tag, and its code. */
const INLINE_MODULE =
  /(<script\b(?![^>]*\bsrc=)[^>]*\btype="module"[^>]*>)([\s\S]*?)(?=<\/script>)/gu;
/**
 * The page with its modules at `key`: each its tags name, and each an inline
 * one imports. A framework's preamble (React's, which installs its refresh
 * hook off `/@react-refresh`) is the page's one copy of what it imports, as
 * every module's is: at its bare address it was another, and no save of a
 * React component was swapped in place.
 */
const keyedPage = (html: string, key: string): string =>
  html
    .replace(
      MODULE_TAG,
      (_whole, head: string, url: string) => `${head}${keyedUrl(url, key)}"`
    )
    .replace(
      INLINE_MODULE,
      (_whole, tag: string, code: string) => `${tag}${keyedImports(code, key)}`
    );

/** Vite's client declares the base its HMR imports a changed module under. */
const CLIENT_BASE = (base: string) => `const base = ${JSON.stringify(base)} ||`;

/** `code` with every stage address it imports from at `key`; as it is where it doesn't lex: the browser says what is wrong with it. */
function keyedImports(code: string, key: string): string {
  if (!STAGE_IMPORT.test(code)) {
    return code;
  }
  let spans: ImportLiteral[];
  try {
    spans = importLiterals(code);
  } catch {
    return code;
  }
  const parts: string[] = [];
  let at = 0;
  for (const { start, end } of spans) {
    const quote = code.charAt(start);
    const url = code.slice(start + 1, end - 1);
    const keyed = keyedUrl(url, key);
    if (keyed !== url) {
      parts.push(code.slice(at, start), quote, keyed, quote);
      at = end;
    }
  }
  parts.push(code.slice(at));
  return parts.join("");
}

/** A keyed module as served: its body, its type, and its source map apart, as Vite holds it (written out only when asked for); null for none. */
interface Keyed {
  body: Uint8Array | string;
  map: object | null;
  type: string;
}

/** Each keyed module as served, by its keyed address: rewritten once a generation. */
const keyedServed = new Map<string, Keyed>();

/** Where a keyed module's source map is asked for: `/@cawco/m/<key>/@cawco-map/<the module's address>`. */
const MAP_AT = "/@cawco-map";

/**
 * Where module `address`'s source map is asked for, as its code names it:
 * beside the module (`/@cawco/m/<key>/@cawco-map/<address>`), never inline.
 * Vite's dev server writes each module's map into it, base64 in a data URL,
 * as large as the code again or more (bits-ui's prebundle, 1.5 MB of code,
 * is served as 4.4 MB with it); a frame decodes and keeps every byte of
 * each script's text, and only DevTools, once open, asks for a map. The map is
 * no part of what a frame draws or reports: an element's place in the
 * source is its framework's own (Svelte's `__svelte_meta`, the stage's
 * `data-insp-path` stamp, canvas measure.ts), and an error's place is
 * mapped on the stage from Vite's own map ({@link sourced}).
 */
const mapComment = (key: string, address: string): string =>
  `\n//# sourceMappingURL=${MODULES_PATH}${key}${MAP_AT}${address}`;

/** A module's source map, where it maps anything (`{ mappings: "" }` is Vite's for none). */
const mapOf = ({ map }: { map?: unknown }): object | null =>
  typeof map === "object" && map !== null && fieldOf(map, "mappings")
    ? map
    : null;

/** A keyed module's answer, and whether it is its address's for good: read at the key the stage serves now. */
interface KeyedAnswer {
  answer: Keyed;
  lasting: boolean;
}

/** Module code as a page at `key` is served it: what it imports at that key, Vite's client's HMR base the page's key, its source map named beside it. */
function keyedScript(
  dev: DevServer,
  key: string,
  address: string,
  { code, map }: { code: string; map: object | null }
): Keyed {
  const { base } = dev.config;
  let body = keyedImports(code, key);
  if (address.split("?")[0] === `${base}@vite/client`) {
    body = body.replace(
      CLIENT_BASE(base),
      CLIENT_BASE(`${MODULES_PATH}${key}${base}`)
    );
  }
  return {
    body: map ? `${body}${mapComment(key, address)}` : body,
    map,
    type: "text/javascript",
  };
}

/**
 * The stage's own answer at `address`, keyed at `key`.
 *
 * A module a page's script imports is read off Vite's graph, which holds it
 * as its page's graph was walked ({@link closureOf}): Vite's middleware
 * would answer the same code, its map written into it in base64, which the
 * stage then took out again, over a request to itself for each of a
 * graph's 1,600. Anything else (a stylesheet's link, a picture, a module
 * not transformed yet, one that doesn't compile) is asked of the stage
 * itself, so Vite answers it in its own way.
 *
 * An address holds one module's code for good only at the generation that
 * wrote it: an answer is kept, and `lasting`, only when `key` is the
 * stage's generation once it is read. At a generation gone (a page loaded
 * before an edit asks for a module it had not loaded yet, or Vite let go of
 * a module while this one was read) Vite holds that generation's code no
 * more: the answer is its code now, kept nowhere, so no cache holds two
 * codes under one address. An error (a module that doesn't compile) is
 * never kept, and is the answer as it came.
 */
async function keyedModule(
  dev: DevServer,
  req: IncomingMessage,
  key: string,
  address: string
): Promise<KeyedAnswer | { failed: Response }> {
  const at = `${MODULES_PATH}${key}${address}`;
  const known = keyedServed.get(at);
  if (known) {
    return { answer: known, lasting: true };
  }
  const held =
    req.headers["sec-fetch-dest"] === "script"
      ? (
          await dev.environments.client.moduleGraph
            .getModuleByUrl(graphAddress(address, dev.config.base))
            .catch(() => undefined)
        )?.transformResult
      : null;
  const answer = held
    ? keyedScript(dev, key, address, { code: held.code, map: mapOf(held) })
    : await askedOfItself(dev, req, key, address);
  if (answer instanceof Response) {
    return { failed: answer };
  }
  const lasting = generationIn(key) === generationOf(dev);
  if (lasting) {
    keyedServed.set(at, answer);
  }
  return { answer, lasting };
}

/** Vite's inline source map at a module's end: its JSON base64 in a data URL (its `getCodeWithSourcemap`). */
const INLINE_MAP =
  /\n\/\/# sourceMappingURL=data:application\/json;(?:charset=utf-8;)?base64,([A-Za-z0-9+/=]+)\s*$/u;

/** The stage's answer at `address` over a request to itself, at the port the whole toolchain serves on (the Vite inside Astro and Nuxt has no server of its own), keyed at `key`; the answer as it came when it is an error. */
async function askedOfItself(
  dev: DevServer,
  req: IncomingMessage,
  key: string,
  address: string
): Promise<Keyed | Response> {
  const headers: Record<string, string> = {};
  for (const name of ["accept", "sec-fetch-dest", "user-agent"]) {
    const value = req.headers[name];
    if (typeof value === "string") {
      headers[name] = value;
    }
  }
  const answer = await fetch(`http://${HOST}:${port}${address}`, {
    headers,
  });
  if (answer.status !== 200) {
    return answer;
  }
  const type = answer.headers.get("content-type") ?? "application/octet-stream";
  if (!type.includes("javascript")) {
    return {
      body: new Uint8Array(await answer.arrayBuffer()),
      type,
      map: null,
    };
  }
  const text = await answer.text();
  const inline = text.match(INLINE_MAP);
  return keyedScript(dev, key, address, {
    code: inline ? text.slice(0, inline.index) : text,
    map: inline
      ? JSON.parse(Buffer.from(inline[1] ?? "", "base64").toString("utf8"))
      : null,
  });
}

/**
 * A module at a key (`/@cawco/m/<key>/<address>`), or its source map
 * (`/@cawco/m/<key>/@cawco-map/<address>`): kept for good when it is its
 * generation's ({@link keyedModule}), `no-store` when its generation is gone.
 */
async function serveKeyed(
  dev: DevServer,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL
): Promise<void> {
  const rest = url.pathname.slice(MODULES_PATH.length);
  const cut = rest.indexOf("/");
  const key = rest.slice(0, cut);
  const asked = `${rest.slice(cut)}${url.search}`;
  const forMap = asked.startsWith(`${MAP_AT}/`);
  const address = forMap ? asked.slice(MAP_AT.length) : asked;
  const packed = forMap ? undefined : linkedModule(key, address);
  if (packed !== undefined) {
    res.setHeader("content-type", "text/javascript");
    res.setHeader("cache-control", KEPT);
    res.end(packed);
    return;
  }
  const read = await keyedModule(dev, req, key, address);
  if ("failed" in read) {
    res.statusCode = read.failed.status;
    res.setHeader(
      "content-type",
      read.failed.headers.get("content-type") ?? "application/octet-stream"
    );
    res.setHeader("cache-control", "no-store");
    res.end(Buffer.from(await read.failed.arrayBuffer()));
    return;
  }
  const { answer, lasting } = read;
  if (forMap && answer.map === null) {
    res.statusCode = 404;
    res.setHeader("cache-control", "no-store");
    res.end();
    return;
  }
  res.statusCode = 200;
  res.setHeader("content-type", forMap ? "application/json" : answer.type);
  res.setHeader("cache-control", lasting ? KEPT : "no-store");
  res.end(forMap ? JSON.stringify(answer.map) : answer.body);
}

/** An attribute's value, its quotes and ampersands written as entities. */
const escapeAttr = (value: string): string =>
  value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/** Code that imports or re-exports anything: what a module with no module syntax (a prebundle's leaf chunk) is passed by without parsing. */
const ANY_IMPORT = /\b(?:import|export)\b/u;
/** Vite's `?import` (its `importQueryRE`), which it takes off an address before it transforms it. */
const IMPORT_QUERY = /(\?|&)import=?(?:&|$)/u;
const TRAILING_SEPARATOR = /[?&]$/u;
/** Vite's address of a module named by its id (`/@id/<id>`, its `wrapId`), and the null byte a virtual id starts with, written out in it. */
const WRAPPED_ID = /^\/@id\//u;
const NULL_BYTE = /^__x00__/u;
/** Vite's HMR stamp on an address (`t=<ms>`, its `timestampRE`), which names no other module. */
const TIME_QUERY = /([?&])t=\d+&?/u;

/** An address a page asks for (the dev server's base in it), as Vite's own middleware takes it: its base off, its `?import` and HMR stamp off, a virtual module's `/@id/` unwrapped (its `unwrapId`). */
const graphAddress = (url: string, base: string): string =>
  (url.startsWith(base) ? `/${url.slice(base.length)}` : url)
    .replace(IMPORT_QUERY, "$1")
    .replace(TIME_QUERY, "$1")
    .replace(TRAILING_SEPARATOR, "")
    .replace(WRAPPED_ID, "")
    .replace(NULL_BYTE, "\0");
/** Each served module's static imports, as its code writes them, by the transform that wrote it. */
const staticKept = new WeakMap<object, string[]>();

/** The addresses `code` imports statically; none where it doesn't parse: the browser fetches what it names, and says what is wrong with it. */
function staticOf(code: string): string[] {
  try {
    return importLiterals(code)
      .filter((one) => !one.dynamic)
      .map((one) => one.value);
  } catch {
    return [];
  }
}

/**
 * The addresses module `url` (as its page asks for it, the dev server's
 * base in it) imports statically, as the page will ask for them: its code
 * as Vite serves it, transformed here when no page has asked for it yet
 * (Vite's own `warmupRequest`), each `import`/`export … from` of it, a
 * relative one (a prebundle's chunks) resolved from it. An `import("…")`
 * is no part of it: the page asks for one only once its code runs.
 */
async function staticImportsOf(dev: DevServer, url: string): Promise<string[]> {
  const env = dev.environments.client;
  const own = graphAddress(url, dev.config.base);
  await env.warmupRequest(own);
  const result = (await env.moduleGraph.getModuleByUrl(own))?.transformResult;
  if (!result) {
    return [];
  }
  let imports = staticKept.get(result);
  if (!imports) {
    imports = ANY_IMPORT.test(result.code) ? staticOf(result.code) : [];
    staticKept.set(result, imports);
  }
  return imports.flatMap((one) => {
    if (one.startsWith(".")) {
      const at = new URL(one, `http://stage${url}`);
      return [`${at.pathname}${at.search}`];
    }
    return one.startsWith("/") && !one.startsWith("//") ? [one] : [];
  });
}

/**
 * Every module a page of `files`' canvas loads before it draws, by the
 * address the page asks for it: Vite's client, the stage's entry, each
 * section's module, and what each imports statically, all the way down
 * ({@link staticImportsOf}), each transformed here first when no page has
 * asked for it yet. The canvas page preloads its own (`modulepreload`),
 * and a width's document takes its graph in packs (link.ts), so
 * no level of imports is a round trip of its own: cold, NeedsCard's 665
 * modules came 21 levels deep, drawn 11.4 s in at 350 ms a request (the
 * hub's preview proxy, as the comment card's trace read it). Nothing a
 * page's code imports only when it runs is here: a frame parses only the
 * modules its stories reach. `files` are the
 * sections the page loads at once ({@link serveCanvas}): each one's
 * dependencies built before the page runs, so none a section finds while
 * the page draws builds them again and reloads it mid-sweep.
 */
async function closureOf(
  dev: DevServer,
  files: string[],
  entries: string[]
): Promise<string[]> {
  const { base } = dev.config;
  const asPage = (address: string) => `${base}${address.slice(1)}`;
  const sections = files
    .filter((file) => sectionProblem(file) === null)
    .map((file) =>
      asPage(`/@id/__x00__${VIRTUAL}${encodeURIComponent(file)}.js`)
    );
  const order: string[] = [];
  const seen = new Set<string>();
  // Each module's imports walked the moment it is transformed, never held for the rest of its level: the section's module (its sheet's docgen and hash, a second cold) holds back only what it imports.
  const visit = async (url: string): Promise<void> => {
    if (seen.has(url)) {
      return;
    }
    seen.add(url);
    order.push(url);
    const imports = await staticImportsOf(dev, url);
    await Promise.all(imports.map(visit));
  };
  await Promise.all(
    [VITE_CLIENT, ...entries].map(asPage).concat(sections).map(visit)
  );
  // A section's module is a dynamic import of an address the runtime builds, which Vite asks for with `?import` first.
  return order.map((url) =>
    sections.includes(url) ? withQuery(url, "import") : url
  );
}

/** How many times a page's graph is walked again when the walk set off a new build of the dependencies. Ours: each new build finds what the walk before it reached. */
const DEPENDENCY_ROUNDS = 3;

/**
 * The page's graph ({@link closureOf}) once the dependencies it names are
 * built: a dependency no page had imported yet, which the walk's own
 * transforms found, is bundled by Vite's optimizer after the walk, and a
 * new build that changes the others (`optimized dependencies changed.
 * reloading`, its `fullReload`) leaves every address the walk read at the
 * old build's `?v=`, each answered 504 "Outdated Optimize Dep" (the React
 * fixture's first canvas). The walk then reads the graph again, at the new
 * build.
 */
async function settledClosureOf(
  dev: DevServer,
  files: string[],
  entries: string[]
): Promise<string[]> {
  const optimizer = () => dev.environments.client.depsOptimizer;
  let urls: string[] = [];
  for (let round = 0; round < DEPENDENCY_ROUNDS; round += 1) {
    const build = optimizer()?.metadata.browserHash;
    urls = await closureOf(dev, files, entries);
    const building = Object.values(optimizer()?.metadata.discovered ?? {})
      .map((one) => one.processing)
      .filter((one): one is Promise<void> => one !== undefined);
    await Promise.all(building);
    if (optimizer()?.metadata.browserHash === build) {
      return urls;
    }
  }
  return urls;
}

/** `url` with `query` added at the start of its query, as Vite's `injectQuery` adds its own: the end of a query says what a sub-request is (`…&lang.css`). */
const withQuery = (url: string, query: string): string => {
  const [path = url, search] = url.split("?");
  return search ? `${path}?${query}&${search}` : `${path}?${query}`;
};

/** The canvas page's entry (the stage's own page's, the reader's), and Vite's client, by the addresses the page asks for them. */
const CANVAS_ENTRY = `/@id/__x00__${VIRTUAL_STAGE}entry.js`;
const CANVAS_READER_ENTRY = `/@id/__x00__${VIRTUAL_STAGE}reader-entry.js`;
/** What the canvas's entry imports in the canvas page alone: its runtime (the stage's own page's, with its reader). */
const CANVAS_RUNTIME_MODULE = `/@id/__x00__${VIRTUAL_STAGE}runtime.js`;
const CANVAS_READER_RUNTIME = `/@id/__x00__${VIRTUAL_STAGE}reader.js`;
const VITE_CLIENT = "/@vite/client";

/** What sets a story up before it mounts, in a states file's text. */
const SETS_UP = /\bbeforeEach\b/u;

/** States file `file`'s {@link SectionPlan} (from the toolchain root), read from the file as it stands, no transform; throws, in its parser's words, where it doesn't read. */
function planRead(file: string): SectionPlan {
  const abs = storyAt(file);
  const text = readFileSync(abs, "utf8");
  const { meta, stories } = readStoryFile(abs, text);
  return {
    name: sectionName(meta.title, meta.component, file),
    seeds: SETS_UP.test(text),
    stories: stories.map((story) => ({
      name: story.name,
      label: story.label,
      width: storyWindow(story.form?.width),
    })),
  };
}

/**
 * Each states file's plan ({@link planRead}): what the canvas page names its
 * section and stands in place while the module loads. A file outside the
 * root, or one that doesn't read, is named by its file with no stories; its
 * module's load says what is wrong with it.
 */
function planOf(files: string[]): Record<string, SectionPlan> {
  return Object.fromEntries(
    files.map((file): [string, SectionPlan] => {
      if (!relative(root, resolve(root, file)).startsWith("..")) {
        try {
          return [file, planRead(file)];
        } catch {
          // Said by its module's load.
        }
      }
      return [
        file,
        { name: sectionName(null, null, file), seeds: false, stories: [] },
      ];
    })
  );
}

/** A request's body, read whole as JSON (Node's `stream/consumers`). */
const bodyOf = (req: IncomingMessage): Promise<unknown> => streamJson(req);

/** Why value `value` does not fit prop `name` of the component, by its schema; null when it fits or the schema can't say. */
function misfit(
  doc: ComponentDoc | undefined,
  name: string,
  value: unknown
): string | null {
  const meta =
    doc?.types === "unknown"
      ? undefined
      : doc?.props.find((one) => one.name === name);
  if (!meta) {
    return null;
  }
  const { name: kind, raw } = meta.type;
  if (kind === "enum") {
    return meta.options?.some((one) => one === value)
      ? null
      : `${name} takes one of ${meta.options?.map((one) => JSON.stringify(one)).join(", ")}; ${JSON.stringify(value)} is none of them.`;
  }
  if (
    kind === "token-color" ||
    kind === "token-size" ||
    kind === "token-font"
  ) {
    return meta.options?.some((one) => one === value)
      ? null
      : `${name} takes one of the design system's ${raw} names; ${JSON.stringify(value)} is none of them.`;
  }
  if (kind === "slot") {
    return `${name} is a slot (${raw}): its content is a pin for the agent, not an arg.`;
  }
  if (kind === "function") {
    return `${name} is a function (${raw}), which is code: edit it in the file.`;
  }
  const scalar: Partial<Record<string, string>> = {
    boolean: "boolean",
    number: "number",
  };
  const wanted = scalar[kind];
  if (wanted && typeof value !== wanted) {
    return `${name} takes a ${wanted} (${raw}); ${JSON.stringify(value)} is not one.`;
  }
  if (
    kind === "string" &&
    !(
      typeof value === "string" ||
      (typeof value === "number" && raw.includes("number"))
    )
  ) {
    return `${name} takes a string (${raw}); ${JSON.stringify(value)} is not one.`;
  }
  return null;
}

/** A write made in one states file, every story it names bare. */
type FileWrite =
  | { args: Extract<SheetWrite, { args: unknown }>["args"]; file: string }
  | { file: string; story: StoryOp };

/** A write to a states file: every `SheetWrite` but a Tune keep. */
type StoryWrite = Exclude<SheetWrite, { tune: unknown }>;

/** The story a write names (core `SheetWrite`): the one whose args it sets, or the one its op adds, duplicates, removes or moves. */
const namedStory = (write: StoryWrite): string => {
  if ("args" in write) {
    return write.args.story;
  }
  const op = write.story;
  if ("add" in op) {
    return op.add;
  }
  if ("duplicate" in op) {
    return op.duplicate;
  }
  return "remove" in op ? op.remove : op.move;
};

/** `write` with the story it names set to `story`. */
const withStory = (
  write: StoryWrite,
  story: string,
  file: string
): FileWrite => {
  if ("args" in write) {
    return { file, args: { ...write.args, story } };
  }
  const op = write.story;
  if ("add" in op) {
    return { file, story: { ...op, add: story } };
  }
  if ("duplicate" in op) {
    return { file, story: { ...op, duplicate: story } };
  }
  return {
    file,
    story: "remove" in op ? { remove: story } : { ...op, move: story },
  };
};

/**
 * The states file a write is made in (core `SheetWrite`), from the
 * toolchain root, and the write with the story it names bare: the file its
 * `file:Story` names, one of the canvas's (core `filesNamed`); else the one of the canvas's
 * files that exports the story, or for a story added the canvas's one
 * file. Refused in words that name the `file:Story` to send where the bare
 * name can't settle it.
 */
function writeTarget(asked: StoryWrite): { file: string; write: FileWrite } {
  const files = asked.files.map((given) => {
    const file = storyFile(given);
    if (!file) {
      throw new StoryRefusal({
        message: `${given} is no story file in ${root}.`,
      });
    }
    return file;
  });
  const { file: named, story } = storyRefOf(namedStory(asked));
  const adding = "story" in asked && "add" in asked.story;
  if (named !== undefined) {
    const own = storyFile(named);
    const [file, ...others] = filesNamed(
      files,
      own && files.includes(own) ? own : named
    );
    if (file === undefined || others.length > 0) {
      throw new StoryRefusal({
        message: file
          ? `${named} is ${others.length + 1} states files of this design graph: name the one to write with more of its path, one of ${[file, ...others].map((one) => `${one}:${story}`).join(", ")}.`
          : `${named} is no states file of this design graph; its states files are ${files.join(", ")}.`,
      });
    }
    return { file, write: withStory(asked, story, file) };
  }
  if (adding) {
    const [only] = files;
    if (only === undefined || files.length > 1) {
      throw new StoryRefusal({
        message: `This design graph has ${files.length} states files: name the one ${story} is added to as file:Story, one of ${files.map((file) => `${file}:${story}`).join(", ")}.`,
      });
    }
    return { file: only, write: withStory(asked, story, only) };
  }
  const stories = files.map((file) => {
    const abs = storyAt(file);
    return {
      file,
      names: existsSync(abs) ? storyNames(file, readFileSync(abs, "utf8")) : [],
    };
  });
  const holders = stories.filter((one) => one.names.includes(story));
  const [holder] = holders;
  if (holder === undefined) {
    throw new StoryRefusal({
      message: `No states file of this design graph has a story ${story}; its stories are ${stories.map((one) => `${one.names.join(", ") || "none"} (${one.file})`).join("; ")}.`,
    });
  }
  if (holders.length > 1) {
    throw new StoryRefusal({
      message: `${story} is a story of ${holders.length} states files on this design graph: name the one to write as file:Story, one of ${holders.map((one) => `${one.file}:${story}`).join(", ")}.`,
    });
  }
  return { file: holder.file, write: withStory(asked, story, holder.file) };
}

/** How many times a write is made again on the file's newer text before it is refused. */
const WRITE_TRIES = 3;

/**
 * Writes a sheet's story file as `write` says (story-file.ts), refused by
 * name when a value doesn't fit its prop's type or the file can't take it.
 * The project's watcher sees the file change and the sheet redraws.
 *
 * A write changes only what it names (an args write sets its values, a
 * story op moves its one statement), so it is made on the file as it stands
 * when it lands: the text it was made from is read again just before the
 * write, and when someone else (the session's agent, an editor) wrote the
 * file meanwhile, the write is made again on their text instead of putting
 * back the text it read. A file that keeps changing is refused, unwritten.
 */
async function written(asked: SheetWrite): Promise<StageWritten> {
  if ("tune" in asked) {
    return await tuneWritten(root, asked.tune);
  }
  const { file, write } = writeTarget(asked);
  const abs = storyAt(file);
  for (let tries = 0; tries < WRITE_TRIES; tries += 1) {
    const text = readFileSync(abs, "utf8");
    const { by, out } = await rewritten(file, abs, write, text);
    if (readFileSync(abs, "utf8") !== text) {
      continue;
    }
    writeFileSync(abs, out.text);
    return {
      file,
      lines: out.lines,
      formatted: by,
      sheet: await sheetRead(file, out.text),
    };
  }
  throw new StoryRefusal({
    message: `Save failed. ${file} kept changing.`,
  });
}

/** Story file `file`'s `text` with `write` made on it, and the formatter that shaped what it printed (none for a write that only moves text). */
async function rewritten(
  file: string,
  abs: string,
  write: FileWrite,
  text: string
): Promise<{
  by: string | null;
  out: { lines: { from: number; to: number }; text: string };
}> {
  let out: { lines: { from: number; to: number }; text: string };
  if ("args" in write) {
    const before = await sheetRead(file, text);
    const story = before.stories.find((one) => one.name === write.args.story);
    const component = story?.component ?? before.meta.component;
    const doc = before.components.find((one) => one.file === component);
    for (const [name, value] of Object.entries(write.args.values)) {
      const problem = misfit(doc, name, value);
      if (problem) {
        throw new StoryRefusal({ message: `${problem} Nothing was written.` });
      }
    }
    out = writeArgs(
      file,
      text,
      write.args.story,
      write.args.values,
      write.args.unset
    );
  } else {
    const op = write.story;
    if ("add" in op) {
      const before = await sheetRead(file, text);
      const doc = before.components.find(
        (one) => one.file === before.meta.component
      );
      for (const [name, value] of Object.entries(op.args ?? {})) {
        const problem = misfit(doc, name, value);
        if (problem) {
          throw new StoryRefusal({
            message: `${problem} Nothing was written.`,
          });
        }
      }
    }
    out = writeStoryOp(file, text, op);
  }
  const printedInto = printedStory(write);
  let by: string | null = null;
  if (printedInto) {
    ({ by, ...out } = await inProjectStyle(file, abs, out.text, printedInto));
  }
  return { by, out };
}

/** The story whose statement a write printed values into: an args write's, an added or duplicated one's; none for a removal or a move, which only move text. */
const printedStory = (write: FileWrite): string | null => {
  if ("args" in write) {
    return write.args.story;
  }
  const op = write.story;
  if ("add" in op) {
    return op.add;
  }
  return "duplicate" in op ? op.as : null;
};

/**
 * Story file `file` (`abs`, its absolute path) with story `story`'s
 * statement formatted by the project's own formatter and spliced back, every
 * other byte of the file as it was; the statement's lines are what changed.
 * The formatter is the project's Prettier where one resolves from the
 * toolchain root (its config and `.editorconfig` for this file,
 * prettier.io/docs/api: `resolveConfig(fileUrlOrPath [, options])`), else
 * its Biome where its config and `@biomejs/biome` are there. With neither,
 * the write is refused: a write in a style the project never chose fails its
 * own checks (a one-line literal, 330 characters, failed Prettier and Biome).
 */
async function inProjectStyle(
  file: string,
  abs: string,
  text: string,
  story: string
): Promise<{ by: string; lines: { from: number; to: number }; text: string }> {
  const { from, to } = storyStatement(file, text, story);
  const shaped = await formatted(abs, text.slice(from, to));
  const styled = shaped.code.trimEnd();
  const out = text.slice(0, from) + styled + text.slice(to);
  const lineAt = (offset: number) => out.slice(0, offset).split("\n").length;
  return {
    by: shaped.by,
    text: out,
    lines: { from: lineAt(from), to: lineAt(from + styled.length) },
  };
}

/** Whether package `name` is installed from the toolchain root up, where {@link projectPackage} finds it. */
const projectInstalled = (name: string): boolean => {
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, "node_modules", name, "package.json"))) {
      return true;
    }
    if (dirname(dir) === dir) {
      return false;
    }
  }
};

/** The biome binary the project installed, from the toolchain root up; none when it has none. */
const projectBiome = (): string | null => {
  for (let dir = root; ; dir = dirname(dir)) {
    const bin = join(dir, "node_modules", ".bin", "biome");
    if (existsSync(bin)) {
      return bin;
    }
    if (dirname(dir) === dir) {
      return null;
    }
  }
};

/** Whether a Biome config (`biome.json`, `biome.jsonc`) stands at the toolchain root or above it. */
const biomeConfigured = (): boolean => {
  for (let dir = root; ; dir = dirname(dir)) {
    if (BIOME_CONFIGS.some((name) => existsSync(join(dir, name)))) {
      return true;
    }
    if (dirname(dir) === dir) {
      return false;
    }
  }
};
const BIOME_CONFIGS = ["biome.json", "biome.jsonc"];

/** `code`, as story file `abs` holds it, formatted by the project's Prettier or Biome, with which; refused in words when it has neither. */
async function formatted(
  abs: string,
  code: string
): Promise<{ by: string; code: string }> {
  // The project's Prettier, from the toolchain root up; none installed, its Biome or none.
  const prettier = projectInstalled("prettier")
    ? projectPackage("prettier")
    : null;
  if (prettier) {
    // The project's own Prettier, at a path known only now (as Svelte's, {@link svelteProps}).
    const api: {
      version: string;
      format: (code: string, options: object) => Promise<string>;
      resolveConfig: (
        file: string,
        options: { editorconfig: boolean }
      ) => Promise<object | null>;
    } = await import(prettier.href);
    const config = await api.resolveConfig(abs, { editorconfig: true });
    return {
      by: `prettier ${api.version}`,
      code: await api.format(code, { ...config, filepath: abs }),
    };
  }
  const biome = biomeConfigured() ? projectBiome() : null;
  if (biome) {
    const ran = spawnSync(biome, ["format", `--stdin-file-path=${abs}`], {
      cwd: root,
      env: hostEnvironment(),
      input: code,
      encoding: "utf8",
    });
    if (ran.status !== 0) {
      throw new StoryRefusal({
        message: `The project's Biome could not format the story it wrote, so nothing was written: ${lastLines(
          (ran.stderr || ran.stdout || `exit ${ran.status}`).trim().split("\n"),
          3,
          " "
        )}`,
      });
    }
    return { by: "biome", code: ran.stdout };
  }
  throw new StoryRefusal({
    message: `Neither Prettier nor Biome resolves from ${root}, so the sheet can't write ${relative(root, abs)} in the project's own style, and nothing was written: add the project's formatter, or edit the story file by hand.`,
  });
}

/** A module Vite prebundled, kept by the browser at its `?v=` address. */
const PREBUNDLED = /\/node_modules\/\.vite\/deps\/|[?&]v=/u;
/** How many of a story file's imports a weight names. The design's number. */
const HEAVIEST = 3;
/** How far a weight's `via` goes down from an import. Ours: past it, the import to cut is named. */
const VIA_DEPTH = 6;

/** What `mod` imports, by address: Vite's own set stands in the order its imports happened to resolve, another on each run. */
const importedInOrder = (mod: ModuleNode): ModuleNode[] =>
  [...mod.importedModules].sort((a, b) => {
    if (a.url === b.url) {
      return 0;
    }
    return a.url < b.url ? -1 : 1;
  });

/**
 * What sheet `file` loads, walked breadth first through Vite's module graph
 * from its story file's node (spec: Vite's own graph, no scanner of ours):
 * each module a page has asked for, counted once, under the import fewest
 * steps from it, the first by address among equals
 * ({@link importedInOrder}), so the same files give the same split on every
 * run; and a private module ({@link ownSet}) once
 * more for each story whose runner evaluates it. Null until a page has
 * loaded the sheet.
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one walk of Vite's graph gives the totals, each import's share, its via, and what it brings
async function weightOf(file: string): Promise<SheetWeight | null> {
  const abs = storyAt(file);
  const dev = server;
  const story = [
    ...(dev?.environments.client.moduleGraph.getModulesByFile(abs) ?? []),
  ].find((one) => one.transformResult && !one.url.includes("?"));
  if (!(dev && story)) {
    return null;
  }
  // Each story that runs in a runner of its own loads its private modules once more (ownSet).
  const held = await ownSetOf(file);
  const ownLoads = ownHolders.get(file) ?? 0;
  const privateUrls = new Set(
    held.urls.map((url) => graphAddress(url, dev.config.base))
  );
  // Each import as the story file writes it, by the file it resolves to.
  const writtenAs = new Map<string, string>();
  const read = readStoryFile(abs, readFileSync(abs, "utf8"));
  await Promise.all(
    [...new Set(read.imports.values())].map(async (source) => {
      const to = await resolved(source, abs);
      if (to) {
        writtenAs.set(to, source);
      }
    })
  );
  // Each module under the story's import it is credited to, and the module that reached it.
  const under = new Map<ModuleNode, ModuleNode>([[story, story]]);
  /** A module reached, with the top import it is under and the module that reached it. */
  interface Reached {
    by: ModuleNode;
    from: ModuleNode;
    mod: ModuleNode;
  }
  const queue: Reached[] = [];
  const reach = (mod: ModuleNode, by: ModuleNode, from: ModuleNode) => {
    if (!under.has(mod) && mod.transformResult) {
      under.set(mod, by);
      queue.push({ mod, by, from });
    }
  };
  for (const top of importedInOrder(story)) {
    reach(top, top, story);
  }
  // Breadth first: an array's iterator reaches what is pushed while it runs.
  for (const { mod, by } of queue) {
    for (const next of importedInOrder(mod)) {
      reach(next, by, mod);
    }
  }
  // Each module's project bytes with all it reached first, leaves up.
  const brought = new Map<ModuleNode, number>();
  const children = new Map<ModuleNode, ModuleNode[]>();
  for (const { mod, from: up } of queue.toReversed()) {
    const own = PREBUNDLED.test(mod.url)
      ? 0
      : (mod.transformResult?.code.length ?? 0);
    const total = own + (brought.get(mod) ?? 0);
    brought.set(mod, total);
    brought.set(up, (brought.get(up) ?? 0) + total);
    children.set(up, [...(children.get(up) ?? []), mod]);
  }
  /** Down from `top` while one module brings at least half of the one above it. */
  const viaOf = (top: ModuleNode): string[] => {
    const path: string[] = [];
    for (let at = top; path.length < VIA_DEPTH;) {
      const [next] = (children.get(at) ?? []).sort(
        (a, b) => (brought.get(b) ?? 0) - (brought.get(a) ?? 0)
      );
      if (!next || (brought.get(next) ?? 0) * 2 < (brought.get(at) ?? 0)) {
        break;
      }
      path.push(relative(root, next.file ?? next.url));
      at = next;
    }
    return path;
  };
  const own = { modules: 0, bytes: 0 };
  const deps = { modules: 0, bytes: 0 };
  const byImport = new Map<ModuleNode, { bytes: number; modules: number }>();
  for (const [mod, top] of under) {
    const bytes = mod.transformResult?.code.length ?? 0;
    if (PREBUNDLED.test(mod.url)) {
      deps.modules += 1;
      deps.bytes += bytes;
      continue;
    }
    // A private module: the page's, and each own story's runner's.
    const loads = privateUrls.has(mod.url) ? 1 + ownLoads : 1;
    own.modules += loads;
    own.bytes += bytes * loads;
    if (top !== story) {
      const sum = byImport.get(top) ?? { modules: 0, bytes: 0 };
      sum.modules += loads;
      sum.bytes += bytes * loads;
      byImport.set(top, sum);
    }
  }
  // Modules under each module, counted where first reached.
  const countUnder = new Map<ModuleNode, number>();
  for (const { mod, from: up } of queue.toReversed()) {
    const mine =
      (countUnder.get(mod) ?? 0) + (PREBUNDLED.test(mod.url) ? 0 : 1);
    countUnder.set(mod, mine);
    countUnder.set(up, (countUnder.get(up) ?? 0) + mine);
  }
  /** What `top` imports directly that brings the most: where its weight enters, no half rule. */
  // @limit external: a sentence names three things and counts the rest, four chunks, what working memory holds (Cowan 2001, https://doi.org/10.1017/S0140525X01003922)
  const bringsOf = (top: ModuleNode) =>
    (children.get(top) ?? [])
      .filter((one) => !PREBUNDLED.test(one.url))
      .sort((a, b) => (brought.get(b) ?? 0) - (brought.get(a) ?? 0))
      .slice(0, HEAVIEST)
      .map((one) => ({
        file: relative(root, one.file ?? one.url),
        bytes: brought.get(one) ?? 0,
        modules: countUnder.get(one) ?? 1,
      }));
  // @limit external: a sentence names three things and counts the rest, four chunks, what working memory holds (Cowan 2001, https://doi.org/10.1017/S0140525X01003922)
  const heaviest: SheetImport[] = [...byImport]
    .sort(([, a], [, b]) => b.bytes - a.bytes)
    .slice(0, HEAVIEST)
    .map(([top, sum]) => {
      const at = top.file ?? top.url;
      return {
        specifier: writtenAs.get(at) ?? relative(root, at),
        file: relative(root, at),
        ...sum,
        via: viaOf(top),
        brings: bringsOf(top),
      };
    });
  return {
    ...own,
    deps,
    heaviest,
    measuredAt: new Date().toISOString(),
  };
}

/** `text` as HTML text or an attribute's value. */
const escapedHtml = (text: string): string =>
  text.replaceAll(/[&<>"]/gu, (char) => HTML_ESCAPES[char] ?? char);
const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

/**
 * A design folder's canvas (canvas/pages.ts, bundled in by build.ts): a
 * document of its own that frames the design's pages one at a time, each
 * page the stage's own (Vite's), so an edit reaches the frame by Vite's
 * HMR. It runs to the window's edges, the frame centred in it, its ground
 * the page's own as drawn in the picked scheme (pages.ts `ground`), else
 * the scheme's canvas. Never kept: the canvas's address names
 * its pages and spec.
 */
function servePages(res: ServerResponse, url: URL): void {
  const title = canvasOf(url.pathname + url.search).spec.title ?? "";
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapedHtml(title)}</title>
<style>
html,body{margin:0;block-size:100%}
body{box-sizing:border-box;overflow:auto;background:Canvas;color:CanvasText}
[data-slot="design-holder"]{margin-inline:auto;overflow:clip}
iframe{display:block;border:0;transform-origin:0 0}
</style>
</head>
<body>
<script>${PAGES_STAGE.replaceAll("</script", "<\\/script")}</script>
</body>
</html>
`);
}

/** Each tag of a page as Vite's HTML transforms leave it. */
const TAG = /<(script|link)\b[^>]*>/giu;
const ATTRIBUTE = /\b([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gu;

/** A tag's attributes, by name, lower-cased. */
const attributesOf = (tag: string): Map<string, string> =>
  new Map(
    [...tag.matchAll(ATTRIBUTE)].map((one) => [
      (one[1] ?? "").toLowerCase(),
      one[2] ?? one[3] ?? one[4] ?? "",
    ])
  );

/** What a page loads through Vite, by the address it asks for each: its module scripts (an inline one Vite's `html-proxy` module) and its stylesheets, Vite's own client left out. */
function pageModules(html: string, page: string): string[] {
  const asked: string[] = [];
  for (const [tag, name] of html.matchAll(TAG)) {
    const at = attributesOf(tag);
    const script = name?.toLowerCase() === "script";
    const loads = script
      ? at.get("type") === "module"
      : at.get("rel") === "stylesheet";
    const src = loads ? at.get(script ? "src" : "href") : undefined;
    if (!src || src.includes("//")) {
      continue;
    }
    const address = new URL(src, `http://stage${page}`);
    if (!address.pathname.startsWith("/@vite/")) {
      asked.push(`${address.pathname}${address.search}`);
    }
  }
  return asked;
}

/**
 * Vite's error from a transform, as its own error payload carries one: its
 * message, module, place and code frame, read by name ({@link fieldOf}).
 */
const thrownPayload = (error: unknown): ErrorPayload["err"] => {
  const text = (value: unknown) =>
    typeof value === "string" ? stripVTControlCharacters(value) : undefined;
  const place = fieldOf(error, "loc");
  const line = fieldOf(place, "line");
  const column = fieldOf(place, "column");
  const file = fieldOf(place, "file");
  const loc =
    typeof line === "number" && typeof column === "number"
      ? { line, column, ...(typeof file === "string" ? { file } : {}) }
      : undefined;
  const id = text(fieldOf(error, "id"));
  const frame = text(fieldOf(error, "frame"));
  const plugin = text(fieldOf(error, "plugin"));
  return {
    // A plugin may throw a plain object with a message (vite-plugin-svelte's compile error).
    message: text(fieldOf(error, "message")) ?? text(String(error)) ?? "",
    stack: "",
    ...(id ? { id } : {}),
    ...(frame ? { frame } : {}),
    ...(plugin ? { plugin } : {}),
    ...(loc ? { loc } : {}),
  };
};

/** Each kind of move a design's write makes, as Vite's watcher names it. */
const MOVES = [
  ["added", "add"],
  ["changed", "change"],
  ["removed", "unlink"],
] as const;

/**
 * What a write of the design's folder moved (core `DesignMoved`, its paths
 * from the root, each inside it), told Vite's watcher as its own events,
 * so Vite's HMR takes each to the open page: the watcher folds a second
 * write of one file a few milliseconds after the first into the first, and
 * the page kept the first (2026-11-22). A move the watcher also saw is
 * taken twice, an update the page takes as it took the first.
 */
function toldMoved(dev: DevServer, asked: URLSearchParams): void {
  for (const [kind, event] of MOVES) {
    for (const named of asked.getAll(kind)) {
      const abs = resolve(root, named);
      if (!relative(root, abs).startsWith("..")) {
        dev.watcher.emit(event, abs);
      }
    }
  }
}

/** Vite's code for what it was asked as its server closed. */
const CLOSED_SERVER = "ERR_CLOSED_SERVER";
/** Vite's codes for a transform it gave up as the server moved on: no fault of the page's. */
const MOVED_ON = new Set(["ERR_OUTDATED_OPTIMIZED_DEP", CLOSED_SERVER]);

/**
 * A design's pages `files` (from the root) compiled as a browser loading
 * them asks for each module: each page through Vite's HTML transforms, then
 * each module it loads and every module those import statically
 * ({@link staticImportsOf}), through Vite's own transform
 * (`transformRequest`, which throws a module's compile error), the
 * prebundled dependencies left to Vite. Each that doesn't compile is kept as Vite's
 * error sent to a page is ({@link keepSent}); one that compiles lets its
 * error go (the plugin's `transform`). Answers every problem kept after.
 */
async function pagesLooked(
  dev: DevServer,
  files: string[]
): Promise<PagesLooked> {
  const env = dev.environments.client;
  const seen = new Set<string>();
  const visit = async (url: string): Promise<void> => {
    if (seen.has(url) || PREBUNDLED.test(url) || url.startsWith("/@vite/")) {
      return;
    }
    seen.add(url);
    try {
      await env.transformRequest(url);
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? error.code
          : undefined;
      if (!(typeof code === "string" && MOVED_ON.has(code))) {
        keepSent(thrownPayload(error));
      }
      return;
    }
    await Promise.all((await staticImportsOf(dev, url)).map(visit));
  };
  for (const file of files) {
    const abs = resolve(root, file);
    if (!(PAGE_FILE.test(file) && existsSync(abs))) {
      continue;
    }
    const page = `/${relative(root, abs).split(sep).join("/")}`;
    const html = await dev.transformIndexHtml(page, readFileSync(abs, "utf8"));
    await Promise.all(pageModules(html, page).map(visit));
  }
  return { errors: [...stageErrors.values()] };
}

/** A refusal's answer: a write the file can't take is the person's or agent's to fix (422); anything else is the stage's. */
const refusedWith = (res: ServerResponse, error: unknown) =>
  json(res, error instanceof StoryRefusal ? 422 : 500, {
    error: error instanceof Error ? error.message : String(error),
  });

/** Tune's trace of a clicked element (core stage-tune `TuneAsk`), each place it names confirmed first (place-confirm.ts): every stage's, Vite's and the tune-only one's. */
const answerTune = (req: IncomingMessage, res: ServerResponse) =>
  bodyOf(req)
    .then((body) => {
      const ask = tuneAskOf(body);
      if (!ask) {
        throw new StoryRefusal({
          message: "A trace is a TuneAsk (core stage-tune.ts).",
        });
      }
      return tuneTraced(root, confirmedAsk(root, ask), {
        resolve: resolved,
        package: projectPackage,
        customElement: () => vueCustomElements,
      });
    })
    .then(
      (done) => json(res, 200, done),
      (error) => refusedWith(res, error)
    );

/**
 * A tune-only stage's paths: its health, Tune's trace and Tune's keep, each
 * as a Vite stage answers it; anything else (a sheet, a canvas, a build)
 * refused, saying why: the project has no toolchain a sheet runs on.
 */
async function serveTune(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const { pathname } = new URL(req.url ?? "/", "http://stage");
  if (pathname === HEALTH_PATH) {
    json(res, 200, { ok: true });
    return;
  }
  if (pathname === TUNE_PATH && req.method === "POST") {
    await answerTune(req, res);
    return;
  }
  if (pathname === WRITE_PATH && req.method === "POST") {
    await bodyOf(req)
      .then((body) => {
        const asked = SheetWriteSchema.parse(body);
        if (!("tune" in asked)) {
          throw new StoryRefusal({ message: sheetWords.tuneOnly });
        }
        return written(asked);
      })
      .then(
        (done) => json(res, 200, done),
        (error) => refusedWith(res, error)
      );
    return;
  }
  json(res, 404, { error: sheetWords.tuneOnly });
}

/**
 * The stage's own paths: the launch-editor endpoint refused, its health, a
 * sheet's page, its read and its writes, and the components; anything else
 * goes on to the project's.
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: the stage's every path in one router, each branch a line or two
async function serveStage(
  dev: DevServer,
  req: IncomingMessage,
  res: ServerResponse,
  next: (error?: unknown) => void
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://stage");
  if (url.pathname.startsWith(MODULES_PATH) && req.method === "GET") {
    await serveKeyed(dev, req, res, url);
    return;
  }
  if (url.pathname.startsWith(PACKS_PATH)) {
    const pack = packServed(url);
    res.statusCode = pack ? 200 : 404;
    res.setHeader("content-type", pack?.type ?? "text/plain");
    res.setHeader("cache-control", pack ? KEPT : "no-store");
    res.end(pack?.body);
    return;
  }
  if (url.pathname.startsWith(OWN_CODE_PATH)) {
    const code = ownCodeServed(url.pathname.slice(OWN_CODE_PATH.length));
    res.statusCode = code === undefined ? 404 : 200;
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", code === undefined ? "no-store" : KEPT);
    res.end(code);
    return;
  }
  const base = dev.config.base.replace(TRAILING_SLASH, "");
  const path = url.pathname.startsWith(base)
    ? url.pathname.slice(base.length)
    : url.pathname;
  if (path === "/__open-in-editor") {
    res.statusCode = 404;
    res.end("Not served on a stage");
    return;
  }
  if (path === HEALTH_PATH) {
    json(res, 200, { ok: true });
    return;
  }
  if (path === TUNE_PATH && req.method === "POST") {
    await answerTune(req, res);
    return;
  }
  if (path === WRITE_PATH && req.method === "POST") {
    await bodyOf(req)
      .then((body) => written(SheetWriteSchema.parse(body)))
      .then(
        (done) => json(res, 200, done),
        (error) => refusedWith(res, error)
      );
    return;
  }
  const asset = CANVAS_ASSETS[path];
  if (asset) {
    res.setHeader("content-type", asset.type);
    res.setHeader("cache-control", "max-age=3600");
    res.end(asset.body);
    return;
  }
  if (path === OWN_PATH) {
    const file = storyFile(url.searchParams.get("file"));
    if (file === null) {
      json(res, 404, {
        error: notStatesFile(url.searchParams.get("file") ?? ""),
      });
      return;
    }
    // The page says how many runners it made once its section has loaded; the code it asks for before.
    const stories = url.searchParams.get("stories");
    const place = placeAskedIn(url.searchParams);
    const answered = (): Promise<object | null> => {
      if (place) {
        const { searchParams: asked } = url;
        return ownPlaceAsked(
          dev,
          asked.get("module") ?? "",
          asked.get("etag"),
          place
        );
      }
      return stories === null
        ? ownAnswer(dev, file)
        : holdOwn(file, Number(stories) || 0).then(() => ({}));
    };
    await answered().then(
      (answer) => json(res, 200, answer),
      (error) => refusedWith(res, error)
    );
    return;
  }
  if (path === BEHIND_PATH) {
    await behindAsked(dev, url.searchParams).then(
      (said) => json(res, 200, said),
      (error) => refusedWith(res, error)
    );
    return;
  }
  if (path === SAID_PATH) {
    await saidAsked(dev, url.searchParams).then(
      (said) => json(res, 200, said),
      (error) => refusedWith(res, error)
    );
    return;
  }
  if (path === MET_PATH && req.method === "POST") {
    await bodyOf(req)
      .then((body) => keepMet(dev, body))
      .then(
        () => json(res, 200, { ok: true }),
        (error) => refusedWith(res, error)
      );
    return;
  }
  if (path === RENDERED_PATH && req.method === "POST") {
    await bodyOf(req)
      .then((body) => keepReport(dev, body))
      .then(
        (answer) => json(res, 200, answer),
        (error) => refusedWith(res, error)
      );
    return;
  }
  if (path === PAGES_PATH) {
    toldMoved(dev, url.searchParams);
    await pagesLooked(dev, url.searchParams.getAll("file")).then(
      (looked) => json(res, 200, looked),
      (error) => refusedWith(res, error)
    );
    return;
  }
  if (
    path !== CANVAS_PATH &&
    path !== STORIES_PATH &&
    path !== SHEET_PATH &&
    path !== WEIGHT_PATH &&
    path !== REPORT_PATH
  ) {
    // An address of the stage's own that it serves nothing at answers so at once: passed on, the project's server answered it, and on the dashboard its first answer started the whole app's server.
    if (STAGE_OWN.test(path)) {
      json(res, 404, { error: `The stage serves nothing at ${path}.` });
      return;
    }
    next();
    return;
  }
  const named = url.searchParams.getAll("file");
  if (design && path === CANVAS_PATH) {
    servePages(res, url);
    return;
  }
  // The canvas's page is its viewer's: each section says what is wrong with
  // its file where its frames would stand (its module's load, `sectionProblem`),
  // never a refusal no page shows.
  if (path === CANVAS_PATH && named.length > 0) {
    await serveCanvas(dev, req, res, next);
    return;
  }
  const mapped = named.map(storyFile);
  const files = mapped.filter((one): one is string => one !== null);
  const [file] = files;
  if (file === undefined || files.length !== mapped.length) {
    json(res, 404, {
      error:
        named.map(notStatesFile).find(Boolean) ??
        "No file is named: a canvas names its states files as file=<path from the toolchain root>.",
    });
    return;
  }
  // A states file that isn't written is its section's problem, kept as the page's load keeps it: the read answers, the problem with it.
  keepMissing(files);
  if (path === REPORT_PATH) {
    await reportOf(
      dev,
      files,
      url.searchParams.get(REPORT_DIRECTIONS_PARAM) ?? "",
      url.searchParams.get(REPORT_VIEW_PARAM) ?? ""
    ).then(
      (report) => json(res, 200, report),
      (error) => refusedWith(res, error)
    );
    return;
  }
  const onDisk = existsSync(storyAt(file));
  if (path === WEIGHT_PATH) {
    await (onDisk ? weightOf(file) : Promise.resolve(null)).then(
      (weight) => json(res, 200, { weight }),
      (error) => refusedWith(res, error)
    );
    return;
  }
  if (!onDisk) {
    json(res, 200, UNWRITTEN_SHEET);
    return;
  }
  await sheetRead(file).then(
    (read) => json(res, 200, read),
    (error) =>
      refusedWith(
        res,
        new StoryRefusal({
          message: error instanceof Error ? error.message : String(error),
        })
      )
  );
}

/** A states file the request names, from the toolchain root, when it is one inside it (written or not); null otherwise. */
function storyFile(named: string | null): string | null {
  return named && !notStatesFile(named)
    ? relative(root, resolve(root, named))
    : null;
}

/** A states file that isn't written, as its read answers it: nothing in it yet. */
const UNWRITTEN_SHEET: SheetRead = {
  components: [],
  meta: { args: {}, code: {}, component: null, title: null },
  stories: [],
};

/**
 * Every section's problem the stage keeps, by the file it is of (absolute):
 * a states file that isn't written (`missing`, keyed by itself), or a module
 * that doesn't compile (`compile`, keyed by that module; one a section's
 * own load refused, by its states file), or a section a page couldn't load
 * (`page`, keyed by its states file: {@link keepUnloaded}). Told to the daemon on each change,
 * which carries it into each canvas's doc (`meta.stage.errors`): the panel
 * and the agent's read say it from there.
 */
const stageErrors = new Map<string, StageError>();
/** The edition of the code each kept problem was met in ({@link savedSince}). */
const metAt = new WeakMap<StageError, number>();

/** The problems kept of states file `file`'s section, drawn from `files`, that are of its code as it stands: none met before a save of any of them. */
const problemsOf = (file: string, files: ReadonlySet<string>): StageError[] =>
  [...stageErrors.values()].filter(
    (one) =>
      one.sheets.includes(file) &&
      (one.kind === "missing" ||
        !savedSince([...files, resolve(root, one.file)], metAt.get(one) ?? 0))
  );
const tellErrors = () => say("errors", { errors: [...stageErrors.values()] });

/** A states file (from the toolchain root) that isn't written, as the stage keeps it: the stage's words, filed under its own section. */
const missingError = (file: string): StageError => ({
  kind: "missing",
  file,
  line: null,
  column: null,
  message: missingWords(file),
  frame: null,
  sheets: [file],
});

/** Every page told that states file `file` (from the toolchain root), missing until now, is written ({@link SECTION_WRITTEN}), and the stage's own that it is a save ({@link SECTION_SAVED}). */
function tellWritten(file: string): void {
  if (!server) {
    return;
  }
  const abs = storyAt(file);
  look(server, abs);
  const { hot } = server.environments.client;
  hot.send(SECTION_WRITTEN, { file });
  hot.send(SECTION_SAVED, {
    edition: savedAt.get(abs) ?? 0,
    files: [file],
  });
}

/**
 * Each of `files` (from the toolchain root) kept missing while it isn't
 * written, and let go once it is: the daemon told of a change, and every
 * page told to load a written one's section again ({@link SECTION_WRITTEN}).
 */
function keepMissing(files: string[]): void {
  let changed = false;
  for (const file of files) {
    const abs = resolve(root, file);
    const kept = stageErrors.get(abs);
    if (existsSync(storyAt(file))) {
      if (kept?.kind === "missing") {
        stageErrors.delete(abs);
        tellWritten(file);
        changed = true;
      }
    } else if (kept?.kind !== "missing") {
      stageErrors.set(abs, missingError(file));
      changed = true;
    }
  }
  if (changed) {
    tellErrors();
  }
}

/** Whether the stage has its own word on states file `file` (at `abs`): missing, or a module that doesn't compile, which stands over any page's. */
const stagesOwn = (file: string, abs: string): boolean =>
  [stageErrors.get(abs), stageErrors.get(storyAt(file))].some(
    (each) => each && each.kind !== "page"
  );

/**
 * Each section a page couldn't load (`unloaded`: an import naming an export
 * its module lacks, a throw as its module ran), kept as its states file's
 * `page` problem in the browser's words, placed in the source where the
 * page's stack names a place; and each a page posted drawn lets its go.
 * Vite never hears of these: it served every module, and the browser
 * refused them as it linked or ran them. The stage's own word on a section
 * (missing, a compile error) stands over a page's, and one a person's page
 * met in the files as they stand (`standing`, {@link metStanding}) is left as
 * that page said it.
 */
function keepUnloaded(
  unloaded: SectionUnloaded[],
  drawn: PageSection[],
  standing: ReadonlySet<string>,
  /** The edition of the document that met them. */
  edition: number
): void {
  let changed = false;
  for (const one of unloaded) {
    const file = storyFile(one.file);
    if (!file) {
      continue;
    }
    const abs = resolve(root, file);
    if (standing.has(abs)) {
      changed = readerToo(abs, edition) || changed;
      continue;
    }
    if (stagesOwn(file, abs)) {
      continue;
    }
    changed = readerSays(abs, edition, pageProblem(file, one.error)) || changed;
  }
  for (const section of drawn) {
    const file = storyFile(section.file);
    const abs = file ? resolve(root, file) : null;
    if (abs && !standing.has(abs) && stageErrors.get(abs)?.kind === "page") {
      changed = readerSays(abs, edition) || changed;
    }
  }
  if (changed) {
    tellErrors();
  }
}

/** Where the stage keeps a story's throw ({@link keepThrew}): under its states file and its export, beside the file's own problem. */
const threwKey = (abs: string, story: string): string => `${abs}#${story}`;

/**
 * Each story a page's drawing threw (`threw`), kept as a `page` problem of
 * its states file naming the story, so its agent is told as of a section's
 * (hub marks.ts `errorsOwed`); and every other story of a section the page
 * posted lets its go, the post having drawn it. One in `standing` is left,
 * as {@link keepUnloaded} leaves it.
 */
function keepThrew(
  threw: StoryThrew[],
  drawn: PageSection[],
  standing: ReadonlySet<string>,
  /** The edition of the document that met them. */
  edition: number
): void {
  const now = new Map(
    threw.flatMap((one) => {
      const file = storyFile(one.file);
      return file
        ? [
            [
              threwKey(resolve(root, file), one.story),
              threwProblem(file, one.story, one.error),
            ] as const,
          ]
        : [];
    })
  );
  let changed = false;
  for (const section of drawn) {
    const file = storyFile(section.file);
    if (!file) {
      continue;
    }
    const prefix = threwKey(resolve(root, file), "");
    for (const key of [...stageErrors.keys()]) {
      if (key.startsWith(prefix) && !(now.has(key) || standing.has(key))) {
        changed = readerSays(key, edition) || changed;
      }
    }
  }
  for (const [key, problem] of now) {
    const moved = standing.has(key)
      ? readerToo(key, edition)
      : readerSays(key, edition, problem);
    changed ||= moved;
  }
  if (changed) {
    tellErrors();
  }
}

/**
 * Each problem a person's page met ({@link keepMet}), by its key in
 * {@link stageErrors}: its states file, and the content it was met in. While
 * that content stands, another page that meets it, or words it in another
 * browser's way, tells nobody again. It is that page's (`page`) to take back
 * while the content stands, since another browser may draw what throws there;
 * once the content moves, any page that draws it lets it go, or the stage's
 * own reader says how it reads.
 */
const met = new Map<string, { file: string; hash: string; page: string }>();

/** The problem a person's page met at `key` met by the stage's own reader too, in a document of `edition`: left as that page said it, and how the section reads from here on. Whether anything changed. */
function readerToo(key: string, edition: number): boolean {
  const kept = stageErrors.get(key);
  if (!kept) {
    return false;
  }
  const { viewer, ...problem } = kept;
  metAt.set(problem, edition);
  stageErrors.set(key, problem);
  return viewer === true;
}

/** The keys of those that stand: the stage's problem there still, met in the files as they are now. */
async function metStanding(dev: DevServer): Promise<Set<string>> {
  const standing = new Set<string>();
  for (const [key, { file, hash }] of [...met]) {
    if (
      stageErrors.get(key)?.kind === "page" &&
      existsSync(storyAt(file)) &&
      (await contentOf(dev, file)).hash === hash
    ) {
      standing.add(key);
    }
  }
  return standing;
}

/** The problem at `key` is the stage's own reader's word now, met in a document of `edition`: kept as `problem`, or let go (none). Whether anything changed. */
function readerSays(
  key: string,
  edition: number,
  problem?: StageError
): boolean {
  met.delete(key);
  if (!problem) {
    return stageErrors.delete(key);
  }
  metAt.set(problem, edition);
  const same = Bun.deepEquals(stageErrors.get(key), problem);
  // Kept anew though it reads the same: it is of newer code than the last.
  stageErrors.set(key, problem);
  return !same;
}

/** Keeps what a person's page met ({@link StageMet}; unchecked until here), where the stage holds no problem there already; or lets go what such a page met, now that one draws it. */
async function keepMet(dev: DevServer, body: unknown): Promise<void> {
  const said: StageMet = StageMetSchema.parse(body);
  const file = storyFile(said.file);
  if (!file) {
    return;
  }
  const abs = resolve(root, file);
  const key = said.story === null ? abs : threwKey(abs, said.story);
  // Most draws: nothing was met there, and no file is read for them.
  if (said.error === null && !met.has(key)) {
    return;
  }
  if (!existsSync(storyAt(file))) {
    // Taken away since: the stage's own word is that it is missing.
    return;
  }
  const { hash } = await contentOf(dev, file);
  const at = editions;
  const kept = met.get(key);
  if (said.error === null) {
    if (!kept || (kept.page !== said.page && kept.hash === hash)) {
      return;
    }
    met.delete(key);
    if (stageErrors.get(key)?.kind === "page") {
      stageErrors.delete(key);
      tellErrors();
    }
    return;
  }
  // The stage's own word stands over a page's, and so does the first page's while the files are as it met them.
  if (
    stagesOwn(file, abs) ||
    (stageErrors.has(key) && (!kept || kept.hash === hash))
  ) {
    return;
  }
  met.set(key, { file, hash, page: said.page });
  const problem: StageError = {
    ...(said.story === null
      ? pageProblem(file, said.error)
      : threwProblem(file, said.story, said.error)),
    viewer: true,
  };
  metAt.set(problem, at);
  stageErrors.set(key, problem);
  tellErrors();
}

/** Story `story` of states file `file` as a page's drawing of it threw. */
function threwProblem(
  file: string,
  story: string,
  error: PageError
): StageError {
  const problem = pageProblem(file, error);
  return {
    ...problem,
    message: stageRenderWords.storyThrew(story, problem.message),
  };
}

/** States file `file`'s (from the toolchain root) section as a page couldn't load it: the page's error, placed in the source and framed where its stack names a place. */
function pageProblem(file: string, said: PageError): StageError {
  const error = sourced(said);
  return {
    kind: "page",
    file: error.file ?? file,
    line: error.line,
    column: error.column,
    message: error.message,
    frame:
      error.file && error.line !== null
        ? codeFrame(
            resolve(root, error.file),
            error.line,
            Math.max(0, (error.column ?? 1) - 1)
          )
        : null,
    sheets: [file],
  };
}

/**
 * A section's module, or why it can't be one, in the stage's words: Vite
 * sends the page the refusal (`vite:error`), which its section says; its
 * code tells a file that isn't there from one that won't compile.
 */
function sectionLoad(file: string): Promise<string> {
  const abs = storyAt(file);
  // Nuxt's watcher passes states files by: the stage's own sees this one written.
  if (
    toolchain === "nuxt" &&
    !notStatesFile(file) &&
    existsSync(dirname(abs))
  ) {
    watchStory(abs);
  }
  const problem = sectionProblem(file);
  if (problem) {
    const missing = !(notStatesFile(file) || existsSync(abs));
    // Kept here: Vite sends this refusal with no id or place to file it by.
    if (missing) {
      keepMissing([file]);
    }
    throw Object.assign(new Error(problem), {
      pluginCode: missing ? SECTION_MISSING : undefined,
    });
  }
  return sectionModule(file).catch((error: unknown) => {
    throw placedAt(error, file);
  });
}

/** A parser's trailing place in its message: Babel's ` (2:61)`. */
const PLACE_SUFFIX = / \(\d+:\d+\)$/u;

/**
 * A states file's read that threw (Babel's syntax error: its message and a
 * `loc`, 1-based line, 0-based column), placed in `file` (from the toolchain
 * root) as Vite places a plugin's error: its `loc.file`, from which Vite
 * draws the frame and names the module. Any other error as it was.
 */
function placedAt(error: unknown, file: string): unknown {
  if (!(error instanceof Error && "loc" in error)) {
    return error;
  }
  const { loc } = error;
  const line =
    typeof loc === "object" && loc !== null && "line" in loc
      ? loc.line
      : undefined;
  if (typeof line !== "number") {
    return error;
  }
  const abs = storyAt(file);
  const column =
    typeof loc === "object" && loc !== null && "column" in loc
      ? loc.column
      : undefined;
  const placed = typeof column === "number" ? column : 0;
  return Object.assign(new Error(error.message.replace(PLACE_SUFFIX, "")), {
    loc: { file: abs, line, column: placed },
    frame: codeFrame(abs, line, placed),
  });
}

/** Lines of a code frame either side of the line it points at. Ours: Vite's own frame shows two. */
const FRAME_AROUND = 2;

/**
 * A code frame as Vite draws one: the lines around 1-based `line`, each
 * numbered, and a caret under 0-based `column`; null when the file doesn't
 * read.
 */
function codeFrame(abs: string, line: number, column: number): string | null {
  let lines: string[];
  try {
    lines = readFileSync(abs, "utf8").split("\n");
  } catch {
    return null;
  }
  const from = Math.max(1, line - FRAME_AROUND);
  const to = Math.min(lines.length, line + FRAME_AROUND);
  const width = String(to).length;
  const rows: string[] = [];
  for (let at = from; at <= to; at += 1) {
    const number = String(at).padStart(width);
    rows.push(`${number} | ${lines[at - 1] ?? ""}`);
    if (at === line) {
      rows.push(`${" ".repeat(width)} | ${" ".repeat(column)}^`);
    }
  }
  return rows.join("\n");
}

/** Why `named` (from the toolchain root) can be no section at all, in the stage's words; null when it is a states file inside the root, written or not. */
function notStatesFile(named: string): string | null {
  const abs = resolve(root, named);
  return !STORY_FILE.test(named) || relative(root, abs).startsWith("..")
    ? `${named} is no states file in ${root}: a states file is a .stories.ts (or .js, .tsx, .jsx) file inside the toolchain root.`
    : null;
}

/** The stage's words for states file `named` (from the toolchain root) that isn't written: the page's section and the agent's read say them alike. */
const missingWords = (named: string): string =>
  `${named} does not exist in ${root}. The canvas draws it once its session writes it.`;

/** Why `named` (from the toolchain root) can't be a canvas's section, in the stage's words; null when it can. */
function sectionProblem(named: string): string | null {
  return (
    notStatesFile(named) ??
    (existsSync(storyAt(named)) ? null : missingWords(named))
  );
}

/** A module id without its query. */
const pathOfId = (id: string): string => id.split("?")[0] ?? id;

/** The id of states file `file`'s section module in Vite's graph (from the root): the stage's address of it, `/@id/__x00__cawco:sheet/<file>.js`, unwrapped. */
const sectionIdOf = (file: string): string =>
  `\0${VIRTUAL}${encodeURIComponent(file)}.js`;

/** The states file (from the toolchain root) a section module's id (`\0cawco:sheet/<file>.js`) stands for; null for any other module. */
function sectionOfId(id: string): string | null {
  const bare = pathOfId(id);
  return bare.startsWith(`\0${VIRTUAL}`)
    ? decodeURIComponent(bare.slice(VIRTUAL.length + 1, -".js".length))
    : null;
}

/** The key a module's problem is kept under: a section module's, its states file's where it stands (absolute); any other's, its own file. */
function errorKeyOf(id: string): string {
  const section = sectionOfId(id);
  return section === null ? pathOfId(id) : storyAt(section);
}

/** Every key a problem of file `file` (absolute) may be kept under: its own, and for a states file each of its two names', which its section's own problems (missing, a page's) are kept under. */
const problemKeysOf = (file: string): string[] =>
  STORY_FILE.test(file)
    ? [file, resolve(root, otherStatesName(relative(root, file)))]
    : [file];

/** The folders whose story files the stage watches itself, and each story file's pending change. */
const watchedDirs = new Set<string>();
const storyChanges = new Map<string, ReturnType<typeof setTimeout>>();
/** A write's events (truncate, then content) as one change. Ours. */
const STORY_SETTLE_MS = 30;

/**
 * Nuxt keeps story files out of its Vite's watcher (its default `ignore`
 * holds `**\/*.stories.{js,cts,mts,ts,jsx,tsx}`, so its component scan
 * passes them by too), and a story's edit or a Save would never redraw its
 * sheet. The stage watches each sheet's story folder itself and hands every
 * change of a story file in it to Vite's watcher as its own `change`, the
 * event Vite's HMR runs on. The folder, not the file: an editor's atomic
 * save replaces the file's inode.
 */
function watchStory(file: string): void {
  const dir = dirname(file);
  if (watchedDirs.has(dir)) {
    return;
  }
  watchedDirs.add(dir);
  watch(dir, (_event, name) => {
    if (!(name && STORY_FILE.test(name))) {
      return;
    }
    const changed = join(dir, name);
    clearTimeout(storyChanges.get(changed));
    storyChanges.set(
      changed,
      setTimeout(() => {
        storyChanges.delete(changed);
        if (existsSync(changed)) {
          server?.watcher.emit("change", changed);
        }
      }, STORY_SETTLE_MS)
    );
  }).unref();
}

/** The canvas's own module `name` (`cawco:stage/<name>`), compiled for development (the live stage's) or production (a build's); null for a name it has none of. */
function stageModule(
  name: string,
  modules: Modules,
  dev = true
): string | Promise<string | null> | null {
  switch (name) {
    case "entry.js":
      return entryModule("runtime.js");
    case "reader-entry.js":
      return entryModule("reader.js");
    case PAGE_EDITION:
      return pageEditionModule();
    case "runtime.js":
      return CANVAS_RUNTIME;
    case "reader.js":
      return CANVAS_READER;
    case "story.js":
      return CANVAS_STORY;
    case "play.js":
      return CANVAS_PLAY;
    case "preview.js":
      return previewModule(modules);
    case "adapter.js":
      return ADAPTER;
    case "solid.js":
      return solidParts();
    case "vue-app.js":
      return toolchain === "nuxt"
        ? nuxtApp(`${VIRTUAL_STAGE}nuxt-config.js`)
        : VUE_APP;
    case "nuxt-config.js":
      return nuxtOptions ? nuxtConfigModule(nuxtOptions) : null;
    case "svelte-props.js":
      return svelteProps(dev);
    case "svelte-boundary.js":
      return svelteBoundary(dev);
    case "module-runner.js":
      return server ? moduleRunnerModule(server) : null;
    default: {
      const framework = stageFrameworkOf(name.match(FRAMEWORK_ADAPTER)?.[1]);
      return framework ? ADAPTERS[framework] : null;
    }
  }
}
const FRAMEWORK_ADAPTER = /^adapter-(\w+)\.js$/u;

/** The story files (from the root) whose sheets import `file`, read up Vite's module graph. */
const sheetsOf = (file: string): string[] => {
  const graph = server?.environments.client.moduleGraph;
  const found = new Set<string>();
  const seen = new Set<ModuleNode>();
  const queue = [...(graph?.getModulesByFile(file) ?? [])];
  for (let mod = queue.shift(); mod; mod = queue.shift()) {
    if (seen.has(mod)) {
      continue;
    }
    seen.add(mod);
    if (mod.file && STORY_FILE.test(mod.file)) {
      for (const name of statesNamesOf(root, mod.file)) {
        found.add(name);
      }
    }
    if (mod.id?.startsWith(`\0${VIRTUAL}`)) {
      found.add(
        decodeURIComponent(mod.id.slice(VIRTUAL.length + 1, -".js".length))
      );
    }
    // The canvas's entry imports the app's global CSS: an error there is every canvas's.
    if (
      mod.id === `\0${VIRTUAL_STAGE}entry.js` ||
      mod.id === `\0${VIRTUAL_STAGE}reader-entry.js`
    ) {
      // Those drawn, and those a page holds and has not drawn yet.
      const all = [...reports.keys()].map(reportedFile);
      for (const one of [...all, ...heldSections.keys()]) {
        found.add(one);
      }
    }
    queue.push(...mod.importers);
  }
  return [...found];
};

/**
 * Whether module `id` (Vite's, its query kept) is one a canvas's page
 * loads: the stage's own (a section's module, the entry, the runtime), a
 * states file, or a module another module of the page's graph imports.
 * Vite answers every request it is sent, and sends each request's error
 * to every page (its `logError`), so a request no page made (an address
 * typed or mangled by hand, `climb.riv?import&amp;url` read straight out
 * of the page's HTML) makes a module no module imports: its error is the
 * request's answer alone, neither sent to the open pages nor kept against
 * a canvas whose own import of that file compiles. An error that names
 * no module is sent and kept.
 */
const pageAsks = (id: string | undefined): boolean => {
  // A design's page asks for its entry module by its own tag, which no module imports.
  if (
    design ||
    !id ||
    id.startsWith("\0") ||
    STORY_FILE.test(id.split("?")[0] ?? "")
  ) {
    return true;
  }
  const mod = server?.environments.client.moduleGraph.getModuleById(id);
  return !!mod && mod.importers.size > 0;
};

/**
 * A compile error Vite sends the pages, kept under its module with the
 * states files whose sections it breaks ({@link sheetsOf}). A section's
 * own load refusal comes with neither the section module's id nor a place
 * when its states file isn't written: that one its load keeps
 * (`sectionLoad`), and it is passed by here. A states file that doesn't
 * compile stops its own section, which no module graph links it to while
 * its load fails.
 */
const keepSent = (err: ErrorPayload["err"]): StageError | null => {
  if (err.pluginCode === SECTION_MISSING) {
    return null;
  }
  // A file taken away, asked for by a page still on its importer's code from before: no problem of the project as it stands, where an import of a file that isn't there is its importer's own.
  const asked = pathOfId(err.id ?? "");
  if (isAbsolute(asked) && !existsSync(asked)) {
    return null;
  }
  // A slow compile of code since saved, failing once the module's new code has compiled: Vite holds code for the module, which a save lets go of ({@link look}).
  const graph = server?.environments.client.moduleGraph;
  if (err.id && graph?.getModuleById(err.id)?.transformResult) {
    return null;
  }
  // The module's id is Vite's absolute path, or a section module's, filed
  // under its states file as a good compile clears it ({@link errorKeyOf});
  // a plugin's `loc.file` may be its own (vite-plugin-svelte's is the bare
  // file name).
  const at = err.id
    ? resolve(root, errorKeyOf(err.id))
    : resolve(root, pathOfId(err.loc?.file ?? ""));
  const file = relative(root, at);
  const sheets = notStatesFile(file)
    ? sheetsOf(at)
    : [...new Set([...statesNamesOf(root, at), ...sheetsOf(at)])];
  const kept: StageError = {
    kind: "compile",
    file,
    line: err.loc?.line ?? null,
    // Vite's (Rollup's) column is 0-based.
    column: typeof err.loc?.column === "number" ? err.loc.column + 1 : null,
    message: err.message,
    frame: err.frame ?? null,
    sheets,
  };
  metAt.set(kept, loadedAt.get(at) ?? editions);
  stageErrors.set(at, kept);
  tellErrors();
  return kept;
};

/**
 * The problems kept under `keys` let go: the daemon told, and every section
 * they broke that nothing else breaks now drawn again ({@link SECTION_MENDED}).
 * A page's own problem (a story that threw, a module the browser refused)
 * is cleared by the redraw itself, so it holds no section back.
 */
function letGo(keys: string[]): void {
  const gone = keys.flatMap((key) => {
    const was = stageErrors.get(key);
    return was && stageErrors.delete(key) ? [was] : [];
  });
  if (gone.length === 0) {
    return;
  }
  tellErrors();
  const still = new Set(
    [...stageErrors.values()].flatMap((error) =>
      error.kind === "page" ? [] : error.sheets
    )
  );
  const files = [...new Set(gone.flatMap((was) => was.sheets))].filter(
    (one) => !still.has(one)
  );
  if (files.length > 0) {
    server?.environments.client.hot.send(SECTION_MENDED, { files });
  }
}

/**
 * Each compile error kept under a module no page asks for any more let go
 * ({@link pageAsks}): an importer that compiled without its import, or a
 * deleted importer, leaves it with no importers, and a module no page
 * imports never compiles again to clear its own error. Run after every
 * module a page asks for compiles (Vite's import analysis has written its
 * imports into the graph by then) and after every hot update. A module the
 * graph doesn't know (an error kept under a plugin's own `loc.file`) stays.
 */
function letGoUnasked(): void {
  const graph = server?.environments.client.moduleGraph;
  if (!graph) {
    return;
  }
  letGo(
    [...stageErrors].flatMap(([key, error]) => {
      const mods = error.kind === "compile" && graph.getModulesByFile(key);
      return mods && ![...mods].some((mod) => pageAsks(mod.id ?? undefined))
        ? [key]
        : [];
    })
  );
}

/**
 * Every problem kept of `file` (absolute), deleted, let go but its
 * `missing` one ({@link keepMissing}): its compile error, its section's
 * page problem and its stories' throws ({@link threwKey}) are of code that
 * no longer exists. A page that still imports it asks for it again, and is
 * answered with what is true now.
 */
function letGoDeleted(file: string): void {
  const keys = problemKeysOf(file);
  letGo(
    [...stageErrors].flatMap(([key, error]) =>
      keys.some((one) => key === one || key.startsWith(threwKey(one, ""))) &&
      error.kind !== "missing"
        ? [key]
        : []
    )
  );
}

/**
 * The stylesheets made from what files such as `file` say (Tailwind's, of
 * the classes it finds in every source): each depends on one of `file`'s
 * kind, which a stylesheet never imports. A plugin names each
 * file it read (`addWatchFile`) and Vite makes its stylesheet again as one
 * of them changes, but one created since is none of them, nor is its next
 * save: a new component stood with no rule for a class the project first
 * uses in it. An app's own page changes to import a new file, which a states
 * file never does.
 */
const scansSuch = (
  graph: DevServer["environments"]["client"]["moduleGraph"],
  file: string
): ModuleNode[] =>
  [...graph.idToModuleMap].flatMap(([id, mod]) =>
    SHEET_MODULE.test(id) &&
    !SHEET_MODULE.test(file) &&
    [...mod.importedModules].some(
      (dep) => dep.file && extname(dep.file) === extname(file)
    )
      ? [mod]
      : []
  );

/** The stage's `hotUpdate` ({@link stageHot}): the sections a save reaches, loaded again or told they are swapped in place. */
async function stageHotUpdate(
  this: { environment: { name: string } },
  {
    type,
    file,
    modules,
    timestamp,
  }: {
    type: "create" | "update" | "delete";
    file: string;
    modules: ModuleNode[];
    timestamp: number;
  }
) {
  const graph = server?.environments.client.moduleGraph;
  if (!graph || this.environment.name !== "client") {
    return;
  }
  if (type === "delete") {
    letGoDeleted(file);
  }
  // A deleted importer's imports are let go of in the graph before this hook (Vite's `onFileDelete`).
  letGoUnasked();
  if (isManifest(file)) {
    runSync(Cache.invalidateAll(drawnKept));
  }
  // An edit may add or drop an import a story's private modules run through.
  runSync(Cache.invalidateAll(ownKept));
  if (isManifest(file)) {
    if (type !== "create") {
      return;
    }
    const importers = failedImporters(graph, timestamp);
    editions += 1;
    resolvedAt = editions;
    server?.environments.client.hot.send(SECTION_SAVED, {
      edition: resolvedAt,
      files: [...stageErrors.values()].flatMap((one) => one.sheets),
    });
    return importers.length > 0 ? [...modules, ...importers] : undefined;
  }
  // A file no module of the page's graph holds takes no framework's update:
  // only its section loading again brings it. Asked of the graph, not of the
  // update: a framework ahead of this hook drops a module whose compile
  // didn't change.
  const { reached, reloaded, swapped } = await heldReached(
    graph,
    file,
    graph.getModulesByFile(file) ?? new Set()
  );
  if (reached.length > 0) {
    // A file touched, or written as it was, keeps the edition of its last save, which every draw since has.
    server?.environments.client.hot.send(SECTION_SAVED, {
      edition: savedAt.get(file) ?? 0,
      files: reached,
    });
  }
  if (swapped.length > 0) {
    server?.environments.client.hot.send(SECTION_SWAPPED, {
      files: swapped,
    });
  }
  const named = ahead.get(file) ?? [];
  ahead.delete(file);
  const moved = [
    ...named.filter((mod) => !modules.includes(mod)),
    ...reloaded,
    ...(type === "create" ? scansSuch(graph, file) : []),
  ];
  return moved.length > 0 ? [...modules, ...moved] : undefined;
}

/**
 * Module `id` with a word to its page when an update to it fails: Vite
 * calls a module's accepts with `undefined` when its new code didn't run
 * (vite.dev/guide/api-hmr `hot.accept(cb)`), and a framework's own accept
 * says nothing of it. Vite counts a module as accepting itself by the text
 * `import.meta.hot.accept(` alone (the same page), so an accept called
 * through a name of its own hears each update the module takes, and never
 * makes a module that takes none take one. A module with no hot code of
 * its own takes none; a section's says it itself ({@link sectionModule}).
 * Written at its end, so its map stands.
 */
function hearsFailure(code: string, id: string) {
  return code.includes("import.meta.hot") && !id.startsWith("\0")
    ? {
        code: `${code}
if (import.meta.hot) {
  const hot = import.meta.hot;
  hot.accept((next) => {
    if (!next) globalThis.dispatchEvent(new CustomEvent("cawco:update-failed", { detail: import.meta.url }));
  });
}
`,
        map: null,
      }
    : null;
}

/** What the stage reads of the project's own `server` config. */
interface OwnServer {
  hotUpdateEnvironments?: SendsUpdate;
  watch?: object | null;
}

/**
 * The stage's own folder ({@link OWN_DIR}) left out of what Vite watches: no
 * write there is an edit of the project's. Each design built wrote a dozen
 * files a change of which Vite took for one: a file a scan of the root had
 * read (Tailwind 3's `content`) updates its sheet, or loads every open page
 * anew once the sheet no longer names it, and an `.html` no module holds
 * loads them anew in middleware mode, as Nuxt runs Vite (`handleHMRUpdate`).
 * A project that has Vite watch nothing (`server.watch: null`) keeps it so.
 */
const ownUnwatched = (own: OwnServer | undefined) =>
  own?.watch === null
    ? {}
    : {
        watch: {
          ignored: [
            (path: string) =>
              path === OWN_DIR || path.startsWith(`${OWN_DIR}${sep}`),
          ],
        },
      };

/**
 * The plugin: the sheet's page, its virtual module and its stories; every
 * compile error the client is sent, kept until its module compiles again
 * or no page asks for it, and told to the daemon; and Vite's launch-editor endpoint refused, which
 * opens any path on this machine (`/etc/hostname` among them) and reaches
 * anyone who can view the preview.
 */
function cawcoStage() {
  return {
    name: "cawco:stage",
    config: ({ server: own }: { server?: OwnServer }) => ({
      server: {
        ...ownUnwatched(own),
        hotUpdateEnvironments: sendsHeard(own?.hotUpdateEnvironments),
      },
    }),
    resolveId(
      this: {
        resolve: (
          source: string,
          importer: string,
          options: { skipSelf: boolean }
        ) => Promise<unknown>;
      },
      id: string,
      importer: string | undefined
    ) {
      if (importer === RUNNER_ID && runnerFile) {
        return this.resolve(id, runnerFile, { skipSelf: true });
      }
      return id.startsWith(VIRTUAL) || id.startsWith(VIRTUAL_STAGE)
        ? `\0${id}`
        : null;
    },
    load(id: string) {
      if (id.startsWith(`\0${VIRTUAL_STAGE}`)) {
        return stageModule(id.slice(VIRTUAL_STAGE.length + 1), LIVE_MODULES);
      }
      if (!id.startsWith(`\0${VIRTUAL}`)) {
        return null;
      }
      const file = sectionOfId(id);
      return file === null ? null : sectionLoad(file);
    },
    // A good compile of a module clears the error it had; the sections it broke, and nothing else breaks now, are drawn again ({@link SECTION_MENDED}).
    transform: {
      order: "post" as const,
      handler(code: string, id: string) {
        tuneWarmCss(root, id);
        letGo(problemKeysOf(errorKeyOf(id)));
        return hearsFailure(code, id);
      },
    },
    // Each live page of a design folder says which edition of its files it draws; a build's has no stage to fall behind.
    transformIndexHtml: (
      _html: string,
      { server: live }: { server?: object }
    ) =>
      design && live
        ? [
            {
              tag: "script",
              children: `window.${SERVED_AT}=${editions}`,
              injectTo: "head-prepend" as const,
            },
            {
              tag: "script",
              attrs: {
                type: "module",
                src: `/@id/__x00__${VIRTUAL_STAGE}${PAGE_EDITION}`,
              },
              injectTo: "head" as const,
            },
          ]
        : [],
    configureServer(dev: DevServer) {
      server = dev;
      // The pages of the server before this one went with it.
      unsent.clear();
      sending.length = 0;
      relinkOnManifestChange(dev);
      nameFailedModules(dev);
      // A stylesheet or the design manifest changed: Tune's design system is read again.
      for (const event of ["change", "add", "unlink"] as const) {
        dev.watcher.on(event, tuneMoved);
      }
      const { hot } = dev.environments.client;
      const send = hot.send.bind(hot);
      function sendKept(payload: HotPayload): void;
      function sendKept<Event extends string>(
        event: Event,
        data?: InferCustomEventPayload<Event>
      ): void;
      function sendKept(payload: HotPayload | string, data?: unknown): void {
        if (typeof payload === "string") {
          send(payload, data);
          return;
        }
        if (payload.type === "error") {
          // A request no page made is answered with its error alone: no page hears it.
          if (!pageAsks(payload.err.id)) {
            return;
          }
          const error = keepSent(payload.err);
          send(payload);
          if (error && error.sheets.length > 0) {
            send(SECTION_BROKEN, { error, files: error.sheets });
          }
          return;
        }
        send(payload);
      }
      hot.send = sendKept;
      // Each section a page loads is held while the page is open: an edit checks only those.
      hot.on(SECTION_HELD, (data, client) => {
        // A page runs the project's code: its word is checked, whatever the type says.
        const named: unknown = data?.file;
        const file = typeof named === "string" ? storyFile(named) : null;
        if (file) {
          const opened = !pageSections.has(client);
          holdSection(client, file);
          const edition: unknown = data?.edition;
          // Its first word, as its socket opens: every save after comes to it as an update. Nothing saved since its code was gathered, and no file is looked at for it.
          if (opened && typeof edition === "number" && editions > edition) {
            contentOf(dev, file).then(
              ({ files }) => {
                if (savedSince(files, edition)) {
                  client.send(SECTION_BEHIND, { edition: editions, file });
                }
              },
              // One that doesn't read says so as the page loads it.
              () => undefined
            );
          }
        }
        const key: unknown = data?.key;
        if (typeof key === "string") {
          holdLink(client, key);
        }
      });
      hot.on("vite:client:disconnect", (_data, client) => releasePage(client));
      // A states file written lets its missing problem go; one a loaded section draws from, taken away, is missing, or drawn from its other place.
      const nowWritten = (abs: string) => {
        for (const key of problemKeysOf(abs)) {
          if (stageErrors.get(key)?.kind === "missing") {
            keepMissing([relative(root, key)]);
          }
        }
      };
      /** The section of states file `file` loaded again by every page that holds it, off the place it stands at now; false where none is loaded. */
      const placedAnew = (file: string): boolean => {
        // Its section module's transform is kept: the next page's load must ask `sectionLoad` again, which refuses one that is gone.
        const graph = dev.environments.client.moduleGraph;
        const mod = graph.getModuleById(sectionIdOf(file));
        if (!mod) {
          return false;
        }
        graph.invalidateModule(mod);
        if (existsSync(storyAt(file))) {
          tellWritten(file);
        }
        return true;
      };
      // A server Vite (re)started (its config, a file the config imports or an env file changed: its own restart) serves at new addresses, and so does one that let go of a module.
      rekey();
      rekeyOnInvalidate(dev);
      sayRestarts(dev);
      hearSaves(dev);
      lookAtReads(dev);
      lookAtBundled(dev);
      dev.watcher.on("add", nowWritten);
      dev.watcher.on("change", nowWritten);
      dev.watcher.on("unlink", (abs: string) => {
        for (const key of problemKeysOf(abs)) {
          const file = relative(root, key);
          if (placedAnew(file)) {
            keepMissing([file]);
          }
        }
      });
      // One written at the name a section was asked by, drawn from its other place until now.
      dev.watcher.on("add", (abs: string) => {
        const [file, other] = problemKeysOf(abs);
        if (file && other && existsSync(other)) {
          placedAnew(relative(root, file));
        }
      });
      // Here, not in a returned post hook: before Vite's own middlewares and SvelteKit's handler.
      dev.middlewares.use((req, res, next) => {
        serveStage(dev, req, res, next).catch((error: unknown) => {
          // Asked as the server closed: cut, as every request it still holds is, so its asker asks the one that comes up. Answered, a page's load stood on Vite's error page, which nothing loads again.
          if (fieldOf(error, "code") === CLOSED_SERVER) {
            res.destroy();
            return;
          }
          next(error);
        });
      });
    },
  };
}

/** The stage's hot update, run after every framework's own: see its hook. */
function stageHot() {
  return {
    name: "cawco:stage-hot",
    enforce: "post" as const,
    /**
     * A save of a file a held section is drawn from ({@link drawnFrom}).
     *
     * Its states file, a private module of its stories, or a file whose
     * update reaches one of those ({@link updateReaches}): the section's
     * module is added to the update, so Vite invalidates it hard and sends
     * it once (`updateModules` skips a module its propagation already
     * reached), and it loads again with its sheet read anew. Vite's own
     * propagation from the states file reaches the section's module, but
     * invalidates an importer through a static import softly (its
     * `invalidateModule`): the old transform, and the old sheet in it, would
     * be served again. A private module runs in a runner that takes no hot
     * update (canvas own.ts): only the section loading again makes it anew.
     *
     * A component it mounts, or a file those import: Vite's own propagation
     * stands. A component that accepts itself (Svelte's, React's, Vue's) is
     * swapped in place by its framework, and the drawing stays mounted with
     * its state; a file nothing accepts propagates up to the section's
     * module, which loads again. Each page is told the sections such a save
     * reaches ({@link SECTION_SWAPPED}), sent ahead of Vite's update in the
     * one queue its client handles messages in, and reads them again off
     * screen once the update has applied.
     *
     * A manifest taken as created ({@link relinkOnManifestChange}) may make
     * an import resolve that failed. Vite's own HMR, on a file created,
     * updates each module an import of which failed to resolve
     * (`_hasResolveFailedErrorModules`), but only one whose resolve answered
     * nothing; the native resolver throws ("is not exported under the
     * conditions"), and the throw names no module. And Vite propagates no
     * update from a module whose transform threw ("stop propagation because
     * not analyzed": its `isSelfAccepting` unset). So each module a page was
     * handed an import of and that has no code served ({@link failedServe})
     * is invalidated as Vite's HMR invalidates a changed module (its
     * `lastHMRTimestamp`: its importers ask for it at `?t=`, past the
     * browser's record of the failed fetch), and its served importers are
     * the update: Vite's propagation reaches each failed section's module,
     * which the page loads again.
     *
     * A plugin of its own, enforced last and its hook ordered last, so it
     * runs after every plugin's own (vite-plugin-svelte's is a `post` hook
     * of a `post` plugin, which a hook of a normal plugin runs ahead of, its
     * order `post` or not). Finding the sections a save reaches walks a
     * section's files again where its set was let go ({@link drawnSet}),
     * and that walk transforms each file,
     * the saved one among them. A framework's own hook decides whether a
     * save changed its component by comparing the transform it kept before
     * the save with one it makes now (vite-plugin-svelte's `hotUpdate`,
     * "skipping hot update … because result is unchanged"): run first, the
     * walk's transform stood as the one kept before, the framework saw no
     * change and dropped the component from the update, and Vite sent the
     * page only the stylesheet's. Run last, the framework compares first.
     */
    hotUpdate: {
      order: "post" as const,
      // Called for each environment in turn, the last hook of each: after the last environment's, Vite sends the save.
      async handler(
        this: { environment: { name: string } },
        saved: Parameters<typeof stageHotUpdate>[0]
      ) {
        try {
          return await stageHotUpdate.call(this, saved);
        } finally {
          const last = Object.keys(server?.environments ?? {}).at(-1);
          if (this.environment.name === last) {
            const { file } = saved;
            sending.push({ edition: savedAt.get(file) ?? 0, file });
          }
        }
      },
    },
  };
}

/**
 * Stamps every element a React, Preact, Solid, Vue or Astro file writes
 * with its own place (./stamp.ts), with the map back to the file as
 * written. A Svelte element carries its place already (`__svelte_meta`, in
 * a dev compile). Before the framework's own plugin, which compiles the
 * markup away. A Vue file's components are told by the project's own SFC
 * compiler, with the custom elements its Vue plugin is told of
 * ({@link vueStampRead}).
 */
function stamp() {
  return {
    name: "cawco:stage-stamp",
    enforce: "pre" as const,
    configResolved(config: { plugins: readonly { name: string }[] }) {
      vueCustomElements = customElementsOf(config.plugins);
    },
    // Ahead of every plugin's transform, a framework's own `pre` one too:
    // vite-plugin-solid compiles JSX away in its, and a project's plugins
    // stand before the stage's in the merged config.
    transform: {
      order: "pre" as const,
      filter: { id: STAMPED },
      handler: stampTransform,
    },
  };
}

/** A file whose elements are stamped: a Vue component's, or JSX's, never a part of one by a query. */
const STAMPED = /\.(?:vue|[jt]sx)$/u;

/** The project's Vue plugin's `isCustomElement`, as its Vite config resolved it; undefined where it sets none. */
let vueCustomElements: ((tag: string) => boolean) | undefined;

/** plugin-vue's own options (its `api.options`): the `isCustomElement` its templates compile with. */
function customElementsOf(
  list: readonly { name: string }[]
): ((tag: string) => boolean) | undefined {
  const vue = list.find((one) => one.name === "vite:vue") as
    | {
        api?: {
          options?: {
            template?: {
              compilerOptions?: { isCustomElement?: unknown };
            };
          };
        };
      }
    | undefined;
  const given = vue?.api?.options?.template?.compilerOptions?.isCustomElement;
  return typeof given === "function"
    ? (given as (tag: string) => boolean)
    : undefined;
}

let vueParseKept: Promise<VueParse> | undefined;

/** The project's own `vue/compiler-sfc` `parse`, loaded once. */
const vueParse = (): Promise<VueParse> => {
  vueParseKept ??= import(projectPackage("vue", "./compiler-sfc").href).then(
    (module: { parse?: VueParse }) => {
      if (!module.parse) {
        throw new Error("the project's vue/compiler-sfc exports no parse.");
      }
      return module.parse;
    }
  );
  return vueParseKept;
};

/** How the stamp reads a Vue file: with the project's compiler and its custom elements. */
const vueStampRead = async (): Promise<StampKind> => ({
  fileType: "vue",
  read: vueRead(await vueParse(), vueCustomElements),
});

/**
 * One module stamped (./stamp.ts); null when it is none the stage stamps,
 * and when its stamp failed, which Vite's own warning says (the plugin's
 * `this.warn`, on the stage's log at "warn").
 */
async function stampTransform(
  this: { warn: (message: string) => void },
  code: string,
  id: string
) {
  if (id.includes("?") || id.includes(`${sep}node_modules${sep}`)) {
    return null;
  }
  if (!id.startsWith(`${root}${sep}`)) {
    return null;
  }
  const warn = this.warn.bind(this);
  if (id.endsWith(".vue")) {
    let kind: StampKind;
    try {
      kind = await vueStampRead();
    } catch (error) {
      warn(
        `CawCo serves ${id} unstamped, so Tune places its elements without a stamp: ${error instanceof Error ? error.message : String(error)}`
      );
      return null;
    }
    return stampedModule(code, id, root, kind, warn);
  }
  if (id.endsWith(".astro")) {
    return stampedModule(code, id, root, { fileType: "astro" }, warn);
  }
  return JSX_FILE.test(id)
    ? stampedModule(code, id, root, { fileType: "jsx" }, warn)
    : null;
}
/** A Kit stub's id: `cawco:kit/navigation`. */
const KIT_STUB = "cawco:kit/";
const KIT_STUB_ID = /^\0?cawco:kit\//u;
/** `goto` and its kind on a sheet: they say so, and do nothing. */
const SAYS = (name: string) =>
  `console.info("[cawco] ${name} on a sheet does nothing")`;
const NAVIGATION_ASYNC = [
  "goto",
  "invalidate",
  "invalidateAll",
  "refreshAll",
  "preloadData",
  "preloadCode",
];
const NAVIGATION_SYNC = ["pushState", "replaceState"];
const NAVIGATION_NOOP = [
  "afterNavigate",
  "beforeNavigate",
  "onNavigate",
  "disableScrollHandling",
  "snapshot",
];
/**
 * The stub's page. Its module is evaluated on the server too: the project's
 * server hooks import client modules that import `$app/state` (the
 * dashboard's tab icon), and the alias is the whole server's, so its own
 * routes (`/prefs`, written by a story's folder tabs) answered 500 with
 * "location is not defined". There the page has no address of its own.
 */
const PAGE =
  '{ url: new URL(globalThis.location?.href ?? "http://localhost/"), params: {}, route: { id: null }, status: 200, error: null, data: {}, form: null, state: {}, shallow: null }';
const NAVIGATING =
  "{ from: null, to: null, type: null, willUnload: null, delta: null, complete: null }";

/**
 * SvelteKit's client modules on a stage, as Storybook's SvelteKit framework
 * mocks them (storybook.js.org/docs/get-started/frameworks/sveltekit:
 * `$app/navigation`, `$app/stores`, `$app/state`, `$app/forms` mocked;
 * `$app/environment`, `$app/paths` real): the real ones are Kit's client
 * router, which a sheet never starts and whose 47 files a story that reached
 * it loaded. Each export the installed Kit (3.0) has, so an import of any
 * still links.
 */
const KIT_STUBS: Record<string, string> = {
  navigation: [
    ...NAVIGATION_ASYNC.map(
      (name) =>
        `export const ${name} = () => { ${SAYS(name)}; return Promise.resolve(); };`
    ),
    ...NAVIGATION_SYNC.map(
      (name) => `export const ${name} = () => { ${SAYS(name)}; };`
    ),
    ...NAVIGATION_NOOP.map((name) => `export const ${name} = () => {};`),
  ].join("\n"),
  state: `export const page = ${PAGE};
export const navigating = ${NAVIGATING};
export const updated = { current: false, check: async () => false };`,
  stores: `import { readable } from "svelte/store";
export const page = readable(${PAGE});
export const navigating = readable(null);
export const updated = { ...readable(false), check: async () => false };
export const getStores = () => ({ page, navigating, updated });`,
  forms: `export const enhance = () => ({ destroy() {} });
export const applyAction = () => Promise.resolve();
export const deserialize = (result) => JSON.parse(result);`,
};

/**
 * The modules a states file's stories hold of their own: each story that
 * has a `beforeEach` (or whose meta has one), as the page finds it on the
 * export whatever wrote it, is evaluated in its own `ModuleRunner` on the
 * canvas page (canvas own.ts), which evaluates the private modules itself
 * and takes every other module from the page, so what its `beforeEach`
 * writes into them is its frames' alone.
 */
interface OwnSet {
  /** The private modules' files (absolute): kept on the stage, an edit to one loads the section again ({@link drawnFrom}). */
  files: string[];
  /** The private modules, by the address the page's code imports each at (the dev server's base in it), the states file's, each runner's entry, first; none where the file brings no module in for its stories. */
  urls: string[];
}

/** How many stories of each states file (from the root) a page holds modules of their own for, as it last asked ({@link OWN_PATH}): the page alone can tell, from the stories as they run. */
const ownHolders = new Map<string, number>();

/** Each states file's own set, kept until a file is edited, created or deleted (the plugin's `hotUpdate`): an edit may add or drop an import. */
const ownKept = runSync(
  Cache.makeWith((file: string) => fromPromise(() => ownSet(file)), {
    capacity: Number.POSITIVE_INFINITY,
    timeToLive: keptOnceRead,
  })
);

/** The promise edge of {@link ownKept}: states file `file`'s (from the root) own set, kept. A walk that failed (a file gone mid-read) is walked again on the next ask. */
function ownSetOf(file: string): Promise<OwnSet> {
  return runPromise(Cache.get(ownKept, file));
}

/** A component's file, in any framework the stage draws. */
const COMPONENT_FILE = /\.(?:astro|jsx|svelte|tsx|vue)$/u;

/** The project's own modules walked so far for one states file: what each imports, and its file. */
interface OwnGraph {
  fileAt: Map<string, string>;
  imports: Map<string, Imported[]>;
}

/** Every module of the project's own reached from `from`, itself included, going on from each `through` lets by; kept in `graph` as it goes. */
async function reachedIn(
  graph: OwnGraph,
  from: string[],
  through: (url: string) => boolean = () => true
): Promise<Set<string>> {
  const found = new Set(from);
  const readAt = async (url: string) => {
    const own = (graph.imports.get(url) ?? (await importsOf(url))).filter(
      (one) => one.file && ownFile(one.file) && !one.url.includes("?")
    );
    graph.imports.set(url, own);
    return own;
  };
  let level = from;
  while (level.length > 0) {
    const read = await Promise.all(level.map(readAt));
    level = [];
    for (const one of read.flat()) {
      graph.fileAt.set(one.url, one.file ?? "");
      if (!found.has(one.url) && through(one.url)) {
        found.add(one.url);
        level.push(one.url);
      }
    }
  }
  return found;
}

/** What imports each module of `all`, by its address. */
function importersIn(
  graph: OwnGraph,
  all: Iterable<string>
): Map<string, string[]> {
  const importers = new Map<string, string[]>();
  for (const url of all) {
    for (const one of graph.imports.get(url) ?? []) {
      importers.set(one.url, [...(importers.get(one.url) ?? []), url]);
    }
  }
  return importers;
}

/**
 * States file `file`'s own set, walked now ({@link ownSetOf}), off the
 * graph Vite serves ({@link importsOf}) and never off how a `beforeEach`
 * is written.
 *
 * What sets a story up is the states file, the modules it reaches with no
 * component between (its helpers, its fixtures), and those its components
 * don't reach. Each module any of these brings in with `import()` is the
 * story's own, and where that is setup too (a fixture that writes stores),
 * so is what it imports. Every module an import chain from the states file
 * reaches one of those through is private as well, so the component reads
 * the copy the seed wrote.
 *
 * Everything else is the page's: a module setup imports statically, what a
 * store brought in imports in turn, and what the project's preview file
 * reaches ({@link previewFile}), which every story stands in. Wider cuts
 * were measured on the dashboard and left. Every module private: 1,395 a
 * mount for a story of its Shell, whose page stalled. A store's imports
 * private too: each mount of ShellParts had the hub's socket and its timers
 * of its own, which held its modules past its unmount, 775 of them to 295. A
 * module asked for with a query (a component's style block, `?raw`,
 * `?url`) is the page's too: Vite serves it apart from its file's code, and
 * CSS holds no module state.
 */
async function ownSet(file: string): Promise<OwnSet> {
  const abs = storyAt(file);
  const top = addressOf(abs);
  const dev = server;
  if (!dev) {
    return { files: [], urls: [] };
  }
  const graph: OwnGraph = { fileAt: new Map([[top, abs]]), imports: new Map() };
  const importsAt = (url: string) => graph.imports.get(url) ?? [];
  const mounted = new Set(
    [...(await sheetOf(file)).mounted.keys()].map((one) =>
      addressOf(resolve(root, one))
    )
  );
  const preview = previewFile();
  const shared = await reachedIn(graph, preview ? [addressOf(preview)] : []);
  /** Whether module `url` is no component, and none the preview file reaches. */
  const script = (url: string) =>
    !(COMPONENT_FILE.test(url) || shared.has(url));
  const scripts = await reachedIn(graph, [top], script);
  const drawn = await reachedIn(graph, [...mounted]);
  const all = await reachedIn(graph, [top]);
  const importers = importersIn(graph, all);
  /** Whether module `url` is the stories' setup, no part of the product: out of their components' reach, or imported by setup and the mounted components alone. */
  const isSetup = (url: string, asked = new Set<string>()): boolean => {
    if (!drawn.has(url) || asked.has(url)) {
      return true;
    }
    asked.add(url);
    return (
      !COMPONENT_FILE.test(url) &&
      (importers.get(url) ?? []).every(
        (up) => mounted.has(up) || isSetup(up, asked)
      )
    );
  };
  const own = new Set(
    [...all]
      .filter((url) => scripts.has(url) || !drawn.has(url))
      .flatMap(importsAt)
      .filter((one) => one.dynamic && !shared.has(one.url))
      .map((one) => one.url)
  );
  // A set's iterator reaches what is added while it runs: a fixture's own imports, the stores it writes among them.
  for (const url of own) {
    const writes = script(url) && isSetup(url) ? importsAt(url) : [];
    for (const one of writes.filter((each) => script(each.url))) {
      own.add(one.url);
    }
  }
  if (own.size === 0) {
    return { files: [], urls: [] };
  }
  // Up from each, every module a chain to it runs through: the set's iterator again.
  for (const url of own) {
    for (const up of importers.get(url) ?? []) {
      if (!shared.has(up)) {
        own.add(up);
      }
    }
  }
  own.delete(top);
  const { base } = dev.config;
  const urls = [top, ...own];
  return {
    files: urls.flatMap((url) => graph.fileAt.get(url) ?? []),
    urls: urls.map((url) => `${base}${url.slice(1)}`),
  };
}

/** Each module's code as a runner evaluates it, by the transform it was made from: converted once however many runners ask. */
const runnerKept = new WeakMap<object, Effect.Effect<OwnCode, Error>>();
/** Each runner code's map back to the client code it was made from, by that transform: read only for a place in it ({@link ownPlaceAsked}). */
const runnerMaps = new WeakMap<object, unknown>();

/** The line Vite's import analysis gives a module the page's hot context with: in a runner, the runner's own HMR client gives it one. */
const HOT_CONTEXT = /import\.meta\.hot = __vite__createHotContext\("[^"]*"\);/u;

/**
 * Module `url`'s (an address of Vite's graph, no base) code as a story's
 * runner evaluates it: the client environment's own transform of it, the
 * one the page imports (every address it imports is then the page's own),
 * its hot-context line blanked, put in the runner's shape by Vite's SSR
 * transform (`moduleRunnerTransform`). Its map goes from that code to the
 * client's, whose own map the stage reads an error's place with
 * ({@link sourced}): the page asks for a runner's frame's place there first
 * (canvas own.ts, {@link ownPlaceAsked}).
 */
async function runnerCode(dev: DevServer, url: string): Promise<OwnCode> {
  let result: Transformed | null;
  try {
    result = await dev.environments.client.transformRequest(url);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  if (!result) {
    return { error: `The stage served no module at ${url}.` };
  }
  const served = result;
  let kept = runnerKept.get(served);
  if (!kept) {
    const converted = async (): Promise<OwnCode> => {
      // Blanked, never cut: every other place in the code stays where the client's map has it.
      const code = served.code.replace(HOT_CONTEXT, (line) =>
        " ".repeat(line.length)
      );
      const shaped = await dev.ssrTransform(code, null, url, code);
      runnerMaps.set(served, shaped?.map);
      return shaped
        ? {
            code: shaped.code,
            deps: shaped.deps ?? [],
            etag:
              served.etag ?? createHash("sha256").update(code).digest("hex"),
          }
        : { error: `Vite gave no runner code for ${url}.` };
    };
    kept = runSync(Effect.cached(fromPromise(converted)));
    runnerKept.set(served, kept);
  }
  return runPromise(kept);
}

/** The page makes runners for `stories` stories of states file `file`: which of its files load the section again turns on whether it does. */
async function holdOwn(file: string, stories: number): Promise<void> {
  const { urls } = await ownSetOf(file);
  const held = urls.length > 0 ? stories : 0;
  if ((ownHolders.get(file) ?? 0) > 0 !== held > 0) {
    // Which of its files load the section again turns on it ({@link drawnFrom}).
    runSync(Cache.invalidateAll(drawnKept));
  }
  ownHolders.set(file, held);
}

/** Private modules' code as a page takes it: what it was made of, its text, and that text's name. */
interface OwnCodes {
  body: string;
  name: string;
  of: readonly OwnCode[];
}

/** Each states file's private modules' code as last answered, by the file, and as answered before: a page may still be asking for that. */
const ownCodes = new Map<string, OwnCodes[]>();

/** The private modules' code named `name` ({@link ownCodes}); undefined for one the stage answers no more. */
const ownCodeServed = (name: string): string | undefined =>
  [...ownCodes.values()].flat().find((one) => one.name === name)?.body;

/** The place in the client code of private module `address` that a place in its runner code at `etag` came from; null where the stage holds that code no more. */
async function ownPlaceAsked(
  dev: DevServer,
  address: string,
  etag: string | null,
  { column, line }: { column: number; line: number }
): Promise<CodePlace | null> {
  const url = graphAddress(address, dev.config.base);
  const code = await runnerCode(dev, url);
  const served = (await dev.environments.client.moduleGraph.getModuleByUrl(url))
    ?.transformResult;
  const map = served ? mapOf({ map: runnerMaps.get(served) }) : null;
  if ("error" in code || code.etag !== etag || !map) {
    return null;
  }
  const traced = originalPositionFor(new TraceMap(JSON.stringify(map)), {
    line,
    column: column - 1,
  });
  return traced.line === null || traced.column === null
    ? null
    : { path: address, line: traced.line, column: traced.column + 1 };
}

/** States file `file`'s own set, with where every private module's code ({@link runnerCode}) stands: one answer for every runner of its section. */
async function ownAnswer(dev: DevServer, file: string): Promise<OwnAnswer> {
  const { urls } = await ownSetOf(file);
  const of = await Promise.all(
    urls.map((url) => runnerCode(dev, graphAddress(url, dev.config.base)))
  );
  const kept = ownCodes.get(file) ?? [];
  let [last] = kept;
  // Each module's code is one object while its transform stands ({@link runnerKept}).
  if (
    last?.of.length !== of.length ||
    last.of.some((one, at) => one !== of[at])
  ) {
    const modules: OwnModuleCodes = Object.fromEntries(
      urls.flatMap((url, at) => (of[at] ? [[url, of[at]] as const] : []))
    );
    const body = JSON.stringify(modules);
    const before = last;
    last = {
      body,
      name: createHash("sha256").update(body).digest("base64url"),
      of,
    };
    ownCodes.set(file, [last, ...(before ? [before] : [])]);
  }
  return { code: `${OWN_CODE_PATH}${last.name}`, urls };
}

/** Where the Vite serving the page keeps its `vite/module-runner` ({@link moduleRunnerModule}), once read. */
let runnerFile: string | undefined;

/** The stage's own copy of Vite's module runner (`cawco:stage/module-runner.js`), as Vite's graph names it. */
const RUNNER_ID = `\0${VIRTUAL_STAGE}module-runner.js`;

/**
 * Vite's `ModuleRunner`, from the Vite serving the page: its
 * `vite/module-runner` export (its runner and evaluator, the runtime's
 * half of the code its `ssrTransform` writes), read from the package
 * its client (`/@vite/client`) is served from, whatever toolchain started
 * it. Served as the stage's `cawco:stage/module-runner.js`, its imports
 * resolved from where Vite keeps it (the plugin's `resolveId`: Vite 8.4's
 * imports `rolldown/experimental/runtime`, a dependency of Vite's that the
 * project's own root does not resolve), and its evaluator's `import()` of
 * each module a runner hands the page marked as one Vite leaves be.
 */
async function moduleRunnerModule(dev: DevServer): Promise<string> {
  const client =
    await dev.environments.client.pluginContainer.resolveId("/@vite/client");
  const at = client?.id.split("?")[0];
  for (let dir = at ? dirname(at) : root; ; dir = dirname(dir)) {
    const pkg = join(dir, "package.json");
    if (existsSync(pkg)) {
      const manifest = JSON.parse(readFileSync(pkg, "utf8"));
      const entry =
        manifest.name === "vite"
          ? entryOf(manifest, "./module-runner")
          : undefined;
      if (entry) {
        runnerFile = join(dir, entry);
        // Its evaluator's `import(filepath)` is the page's own import of a module the runner hands it: said so, Vite's analysis passes it by quietly.
        return unanalysed(readFileSync(runnerFile, "utf8"));
      }
    }
    if (dirname(dir) === dir) {
      throw new Error(
        `The Vite serving this stage (its client at ${at ?? "nowhere"}) exports no ./module-runner.`
      );
    }
  }
}

/**
 * SvelteKit's client modules on a stage, for every frame, as Storybook's
 * SvelteKit framework mocks them: `$app/<name>` aliased to
 * `cawco:kit/<name>`, loaded from {@link KIT_STUBS}. The alias goes in a
 * config hook ordered after Kit's own, whose `$app` alias would match
 * first otherwise (Vite merges a later hook's aliases ahead of the earlier
 * ones'). A story runner's modules import the page's own stand-ins.
 */
function cawcoStandIns() {
  return {
    name: "cawco:stage-stand-ins",
    enforce: "pre" as const,
    config: {
      order: "post" as const,
      handler: () =>
        kit
          ? {
              resolve: {
                alias: Object.keys(KIT_STUBS).map((name) => ({
                  find: new RegExp(`^\\$app/${name}$`, "u"),
                  replacement: `${KIT_STUB}${name}`,
                })),
              },
            }
          : {},
    },
    resolveId: {
      filter: { id: KIT_STUB_ID },
      handler: (id: string) => (id.startsWith(KIT_STUB) ? `\0${id}` : null),
    },
    load: {
      filter: { id: KIT_STUB_ID },
      handler: (id: string) =>
        id.startsWith(`\0${KIT_STUB}`)
          ? (KIT_STUBS[id.slice(KIT_STUB.length + 1)] ?? null)
          : null,
    },
  };
}

/** The Svelte compiles of a stage, and of its builds, kept on disk between them (compiled-once.ts); none where the project resolves no vite-plugin-svelte of its own, whose version a kept compile turns on. */
function svelteKept() {
  return {
    name: "cawco:stage-svelte-kept",
    configResolved(config: ResolvedConfig) {
      preprocessedWhereTaken(config);
      let tools: string;
      try {
        tools = ["svelte", "@sveltejs/vite-plugin-svelte", "vite"]
          .map((name) => `${name}@${projectPackage(name).version}`)
          .join(" ");
      } catch {
        return;
      }
      compiledOnce(config, root, tools);
    },
  };
}

/**
 * What a story asks of the project's own server, relayed to it in a process
 * of its own (app-server.ts): right after Vite's own middleware, ahead of
 * the project's (a hook ordered first; SvelteKit's handler comes after it),
 * for an app that serves its own routes (`appType: "custom"`). A single page
 * app's routes are Vite's own HTML fallback, which answers at once, and
 * Astro's and Nuxt's are their toolchain's own.
 */
function appRoutes() {
  return {
    name: "cawco:stage-app",
    configureServer: {
      order: "pre" as const,
      handler(dev: DevServer & { config: { appType?: string } }) {
        appEnded();
        if (toolchain !== "vite" || dev.config.appType !== "custom") {
          return;
        }
        return () => {
          dev.middlewares.use(relayToApp);
        };
      },
    },
  };
}

/** The project's own server, as the child runs it (app-server.ts): its config with the stage's stand-ins and kept compiles, no dependency optimized for a browser (its pages load their modules from the stage), no HMR socket, on a port of its own. */
async function appListening(): Promise<number> {
  const vite: Vite = await import(projectPackage("vite").href);
  const configFile = CONFIGS.map((name) => resolve(root, name)).find(
    existsSync
  );
  const started = await vite.createServer({
    root,
    configFile: configFile ?? false,
    cacheDir: join(CACHE_DIR, "app"),
    clearScreen: false,
    logLevel: "warn",
    plugins: [
      uiMocks(root),
      svelteKept(),
      cawcoStandIns(),
      {
        name: "cawco:stage-app-only",
        configResolved(config: {
          environments: {
            client: {
              optimizeDeps: { include?: string[]; noDiscovery?: boolean };
            };
          };
        }) {
          const { optimizeDeps } = config.environments.client;
          optimizeDeps.noDiscovery = true;
          optimizeDeps.include = [];
        },
      },
    ],
    server: { host: HOST, port: 0, strictPort: false, hmr: false, ws: false },
  });
  await started.listen();
  const address = started.httpServer?.address();
  if (!(typeof address === "object" && address)) {
    throw new Error("Vite listened on no port.");
  }
  return address.port;
}

const CONFIGS = ["ts", "mts", "js", "mjs", "cts", "cjs"].map(
  (ext) => `vite.config.${ext}`
);

/** The stage's plugins for the Vite inside any toolchain; the stand-ins serve SvelteKit's client modules and each story's own. */
const plugins = () => [
  uiMocks(root),
  cawcoStage(),
  stageFound(),
  stageHot(),
  linkedRebundle(),
  tailwindRenewed(projectPackage),
  svelteKept(),
  stamp(),
  compiledRead(toolchainVite().href, frameworks.length > 1),
  cawcoStandIns(),
  appRoutes(),
];

/**
 * The boundary's loopback alone: the daemon's bridge reaches it there, and
 * on a machine whose boundaries share the host's network (macOS) it is open
 * to nobody else.
 */
const HOST = "127.0.0.1";

/** A toolchain that took another port than the stage's: the daemon would never reach it. */
const onPort = (got: number | undefined, name: string): number => {
  if (got !== port) {
    throw new Error(
      `${name} listened on port ${got} instead of ${port}, which something else holds.`
    );
  }
  return got;
};

/**
 * The project's Vite, from its own config file (vite.dev/guide/api-javascript
 * `createServer`), loaded the way the project's own `vite` command loads it:
 * by Vite's default loader, whatever that is in the Vite installed. On Vite
 * 8 it is `bundle`: "By default, Vite uses Rolldown to bundle the config
 * into a temporary file and load it" (vite.dev/config), "the current
 * default, though `native` is planned to become the default in a future
 * major version", which "writes the bundled config to
 * `node_modules/.vite-temp` before loading it" (Vite 8.3.4
 * `loadConfigFromBundledFile`: the `node_modules` nearest the config, the
 * file unlinked once imported). That folder is the stage's to write: a stage
 * runs in its workspace's clone or its place's stage clone, never in a
 * place, whose boundary holds `node_modules` read-only (stage-clone.ts).
 * Vite's own caches stay in {@link CACHE_DIR}.
 */
async function viteServer(): Promise<DevServer> {
  // The project's own Vite (as Svelte's, {@link svelteProps}).
  const vite: Vite = await import(projectPackage("vite").href);
  const configFile = CONFIGS.map((name) => resolve(root, name)).find(
    existsSync
  );
  // A config that does not load fails the stage with the load's own error,
  // named as the config's: no other loader is tried (no fallback), and the
  // stage is not started again until someone asks for it.
  const logger = vite.createLogger("warn");
  const said = logger.error;
  let unread = false;
  logger.error = (message, options) => {
    unread ||= message.includes(CONFIG_UNREAD);
    said(message, options);
  };
  return await vite
    .createServer({
      root,
      configFile: configFile ?? false,
      cacheDir: CACHE_DIR,
      clearScreen: false,
      customLogger: logger,
      plugins: plugins(),
      // A design's page shows a compile error as Vite's own overlay; a story's section draws its own card.
      server: { host: HOST, port, strictPort: true, hmr: { overlay: design } },
    })
    .catch((error: unknown) => {
      throw unread && configFile
        ? new Error(
            // Rolldown colours its parse errors for a terminal; the sheet shows plain text.
            `Vite couldn't load ${relative(root, configFile)}: ${stripVTControlCharacters(error instanceof Error ? error.message : String(error))}`,
            { cause: error }
          )
        : error;
    });
}

/** The project's Vite ({@link viteServer}), listening on the stage's port. */
async function startVite(): Promise<Started> {
  const started = await viteServer();
  await started.listen();
  const address = started.httpServer?.address();
  return {
    port: onPort(
      typeof address === "object" && address ? address.port : undefined,
      "Vite"
    ),
    restartsOn: restartsOn(started.config),
    version: `vite ${projectPackage("vite").version}`,
    close: () => started.close(),
  };
}

/**
 * The files, from the root, whose move Vite answers by starting its whole
 * server again (Vite 8.3 server/hmr.ts `handleHMRUpdate`: its config file,
 * each file the config loads, and the env files of its mode,
 * `getEnvFilesForMode`), which closes every connection it holds
 * (`createServerCloseFn` destroys each open socket). The daemon starts the
 * stage again itself for a write that moves one (agent stage.ts
 * `ensureDesign`), so no look waits on a server that is closing under it.
 */
const restartsOn = (config: DevServer["config"]): string[] => {
  const env =
    config.envDir === false
      ? []
      : [
          ".env",
          ".env.local",
          `.env.${config.mode}`,
          `.env.${config.mode}.local`,
        ].map((name) => resolve(config.envDir || root, name));
  return [
    ...(config.configFile ? [config.configFile] : []),
    ...config.configFileDependencies,
    ...env,
  ].map((file) => relative(root, file).split(sep).join("/"));
};

/**
 * The project's Astro, from its own config, by Astro's `dev()`: "Programmatic
 * Astro API (experimental) … their API signature may change"
 * (docs.astro.build/en/reference/programmatic-reference/). Read for Astro 7
 * (agent stage.ts `ASTRO_MAJOR` refuses any other major); read again with
 * each Astro major. Its inline config is merged over the project's, its
 * `vite` by Vite's own `mergeConfig`.
 */
async function startAstro(): Promise<Started> {
  // A stage reports nothing anywhere: no telemetry from a boundary.
  process.env.ASTRO_TELEMETRY_DISABLED = "1";
  const { href, version } = projectPackage("astro");
  // The project's own Astro (as Svelte's, {@link svelteProps}).
  const astro: Astro = await import(href);
  const started = await astro.dev({
    root,
    cacheDir: CACHE_DIR,
    logLevel: "warn",
    server: { host: HOST, port },
    vite: {
      cacheDir: join(CACHE_DIR, "vite"),
      clearScreen: false,
      plugins: plugins(),
      server: { strictPort: true, hmr: { overlay: false } },
    },
  });
  return {
    port: onPort(started.address.port, "Astro"),
    restartsOn: [],
    version: `astro ${version}`,
    close: () => started.stop(),
  };
}

/**
 * The project's Nuxt (nuxt-app.ts `loadedNuxt`), then `buildNuxt`. Nitro's
 * dev server listens on the stage's port, as `nuxi dev`'s does; Vite's HMR
 * socket rides the same server (`server.hmr.server`, as `nuxi dev` sets it),
 * so a preview of the port carries it.
 */
async function startNuxt(): Promise<Started> {
  const { href, version } = projectPackage("nuxt", "./kit");
  // The project's own Nuxt Kit (as Svelte's, {@link svelteProps}).
  const nuxtKit: NuxtKit = await import(href);
  let http: Server | undefined;
  const nuxt = await loadedNuxt(nuxtKit, root, {
    cacheDir: CACHE_DIR,
    vitePlugins: () => [
      ...plugins(),
      {
        name: "cawco:stage-hmr",
        // Before Nuxt's own config hook, which picks a port of its own
        // (24678 on) for the socket unless it finds a server set.
        enforce: "pre",
        config: () => ({
          server: { hmr: { server: http, overlay: false } },
        }),
      },
    ],
  });
  nuxtOptions = nuxt.options;
  if (!nuxt.server) {
    throw new Error(
      "Nuxt loaded with no dev server (nuxt.server), so it has nothing to serve a sheet with."
    );
  }
  const listener = await nuxt.server.listen(port, {
    hostname: HOST,
    showURL: false,
  });
  http = listener.server;
  // Nitro's own: it hands every socket to its server's worker, Vite's HMR
  // socket too. A sheet uses no server socket; Vite's own listener is the one.
  http.removeAllListeners("upgrade");
  onPort(listener.address?.port, "Nuxt");
  await nuxtKit.buildNuxt(nuxt);
  return {
    port,
    restartsOn: [],
    version: `nuxt ${version}`,
    close: () => nuxt.close(),
  };
}

/**
 * A project with no Vite toolchain (Next, Rsbuild, a page with no build):
 * a server of the stage's paths Tune uses alone ({@link serveTune}), its
 * imports resolved as the project's bundler resolves them.
 */
async function startTune(): Promise<Started> {
  const listener = createHttpServer((req, res) => {
    serveTune(req, res).catch((error: unknown) => refusedWith(res, error));
  });
  await new Promise<void>((listening, failed) => {
    listener.once("error", failed);
    listener.listen(port, HOST, () => listening());
  });
  return {
    port,
    restartsOn: [],
    version: "tune",
    close: () =>
      new Promise<void>((closed) => {
        listener.close(() => closed());
      }),
  };
}

const STARTS: Record<StageToolchain, () => Promise<Started>> = {
  vite: startVite,
  astro: startAstro,
  nuxt: startNuxt,
  tune: startTune,
};

// Before any of the project's own code runs, in the stage and each child of it.
syncPipes();
// A process a build, a compile run or a stage starts has its environment too: what it was started for is asked first, or a build's props' reader took itself for another build, and every design opened from its build had no props to turn.
if (process.env[DOCGEN_CHILD] === "1") {
  answerDocgen();
} else if (process.env[APP_CHILD] === "1") {
  answerApp(appListening);
} else if (process.env[COMPILES_ONLY] === "1") {
  await lexerReady();
  await makeCompiles(process.argv.slice(2));
  process.exit(0);
} else if (process.env[BUILD_CHILD] === "1") {
  answerBuild();
} else {
  try {
    await lexerReady();
    const started = await STARTS[toolchain]();
    say("ready", {
      port: started.port,
      restartsOn: started.restartsOn,
      toolchain: started.version,
      runtime:
        typeof Bun === "undefined"
          ? `node ${process.version}`
          : `bun ${Bun.version}`,
    });
    preloadTune(root, {
      resolve: resolved,
      package: projectPackage,
      customElement: () => vueCustomElements,
    });
    setInterval(() => say("beat"), BEAT_MS);
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.on(signal, () => {
        appEnded();
        started.close().finally(() => process.exit(0));
      });
    }
  } catch (error) {
    say("fatal", {
      message: error instanceof Error ? error.message : String(error),
    });
    process.exit(1);
  }
}
