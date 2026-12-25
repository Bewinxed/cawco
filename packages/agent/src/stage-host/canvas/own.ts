/**
 * What a section's stories hold of their own: each story with a
 * `beforeEach`, its own or its meta's, is evaluated in its own Vite
 * `ModuleRunner` (the Vite serving the page's, `vite/module-runner`), wired
 * as Vite's runner in a server is, with its transport here:
 *
 * - a private module (the states file, what its stories' setup brings in
 *   with `import()`, and every module of the project's own a chain from the
 *   states file reaches them through: host.ts `ownSet`) is code the stage
 *   made for runners
 *   (host.ts `runnerCode`): the client environment's transform, in Vite's
 *   runner shape. Every runner of the page shares one copy of each
 *   module's code, fetched once for a section (`OWN_PATH`), and evaluates
 *   it itself ({@link evaluatorOf}).
 * - every other module is `{ externalize }` at its address (its HMR stamp
 *   with it): the page's one instance, the framework's runtime and the
 *   `$app` stand-ins among them.
 *
 * The runner's code comes from the same transform the page imports, so
 * every address it names is one the page's graph has, and a runner's
 * `import()` at run time is answered by the same rule. A runner never takes
 * a hot update: an edit whose update reaches one of its modules (host.ts
 * `updateReaches`) loads the section again, which makes every story's
 * runner anew and closes the old ones (runtime.ts `ownMade`). Its modules get a hot context from the
 * runner's own HMR client, which hears nothing: code a framework compiles
 * for the client (plugin-vue's `import.meta.hot.on`) runs, and nothing it
 * registers is ever called.
 *
 * Vite's stack interceptor stays off: it swaps `Error.prepareStackTrace`
 * for the whole page, in Chromium alone. A runner's code names itself at
 * an address of its own (`//# sourceURL=…/@cawco/runner/<n><address>`),
 * which {@link ownPlace} reads back to the client code's place, where the
 * stage's map of that module takes it to the source (host.ts `sourced`).
 */

import type { CodePlace } from "@cawco/core/code-place";
import { isRecord } from "@cawco/core/is-record";
import { MODULES_PATH, OWN_PATH } from "@cawco/core/stage";
import {
  type OwnModuleCodes,
  ownAnswer,
  ownModuleCodes,
} from "@cawco/core/stage-own";
import type {
  ModuleEvaluator,
  ModuleRunner,
  ModuleRunnerTransport,
  ModuleRunnerTransportHandlers,
} from "vite/module-runner";
import { askedPlace } from "./asked-place";
import { copyStands, RUNNER_CODE } from "./left-behind";

/** The Vite module the stage serves as `cawco:stage/module-runner.js`. */
export type RunnerModule = typeof import("vite/module-runner");

/** What a states file's stories hold of their own: the private modules, the states file's first, and their code. */
export interface OwnAsked {
  modules: OwnModuleCodes;
  urls: string[];
}

/** What a section's runners load by. */
interface OwnLoads {
  /** What the stage holds of its own stories ({@link ownAnswerOf}). */
  answer: Promise<OwnAsked>;
  pageModule: PageModule;
  /** Vite's runner, loaded the first time a section needs one. */
  runnerModule: () => Promise<RunnerModule>;
  /** The width's window its stories draw in. */
  win: Window & typeof globalThis;
}

/** The page's one instance of a module, by its address on the stage (page.ts `FrameEntry`). */
type PageModule = (address: string) => Promise<unknown>;

/** A section's own stories once their runners stand. */
export interface OwnModules {
  /** Every runner of the section closed: its cache and hot listeners let go. */
  close: () => Promise<void>;
  /**
   * Story `story`'s modules evaluated for a mount of it, in `modules` until
   * the release this answers, called once that mount is down: each module's
   * `import.meta.hot.dispose` is run, as Vite runs it for a module it
   * replaces, so what a module started (the hub's socket, its timers) ends
   * with the story, and the runner is closed; what they left on the window
   * goes too (left-behind.ts). Evaluated for each mount
   * alone: a press may have written any of them, and a `beforeEach` writes
   * only some.
   */
  fresh: (story: string) => Promise<() => Promise<void>>;
  /** The states file of each own story that is mounted, as its runner evaluated it, by the story's export name. */
  modules: Map<string, Record<string, unknown>>;
}

/**
 * Vite's HMR stamp on an address, and its `?import` (what its import
 * analysis adds to an `import()` of an expression, `__vite__injectQuery`):
 * the runner's module is the address's without them, as Vite's own
 * middleware reads it.
 */
const TIME_QUERY = /([?&])t=\d+&?/u;
const IMPORT_QUERY = /([?&])import=?(?:&|$)/u;
const TRAILING_SEPARATOR = /[?&]$/u;
/** The module address `asked` names, those off it. */
const moduleAddress = (asked: string): string =>
  asked
    .replace(TIME_QUERY, "$1")
    .replace(IMPORT_QUERY, "$1")
    .replace(TRAILING_SEPARATOR, "");
const KEYED_AT = new RegExp(`^${MODULES_PATH}[^/]+`, "u");

/** The page's key on its module addresses (`/@cawco/m/<key>`), read off this module's own: what a private module's `import.meta.url` stands at. */
const keyPrefix = (): string =>
  new URL(import.meta.url).pathname.match(KEYED_AT)?.[0] ?? "";

/** A private module's code on this page: its ETag, and its code with its own address. */
interface Shared {
  code: string;
  /** What it imports statically, as its code names each. */
  deps: string[];
  etag: string;
  place: string;
}

/** Each private module's code, one copy for every runner on the page, by address; replaced when the stage answers another ETag. */
const sharedCode = new Map<string, Shared>();
/** Each runner code's own address, by the place it names: the module's address, its ETag and states file, and the lines the evaluator wraps it in. */
const places = new Map<
  string,
  { etag: string; file: string; offset: number; url: string }
>();
let placesMade = 0;

/** The page's one copy of module `url`'s code at `code.etag`, named by an address of its own. */
function sharedOf(
  file: string,
  url: string,
  code: { code: string; deps: string[]; etag: string }
): Shared {
  const kept = sharedCode.get(url);
  if (kept?.etag === code.etag) {
    return kept;
  }
  if (kept) {
    places.delete(kept.place);
  }
  placesMade += 1;
  const place = `${RUNNER_CODE}${placesMade}${url}`;
  places.set(place, { etag: code.etag, file, offset: 0, url });
  const shared = {
    code: `${code.code.trimEnd()}\n//# sourceURL=${location.origin}${place}\n`,
    deps: code.deps,
    etag: code.etag,
    place,
  };
  sharedCode.set(url, shared);
  return shared;
}

/**
 * A stack frame's place in a runner's code (its `path`, line and 1-based
 * column) at its place in the client code the stage serves the page for
 * that module: its address, and the line and column there. Null for a
 * frame of any other code.
 */
export function ownPlace(
  path: string,
  line: number,
  column: number
): CodePlace | null {
  const place = places.get(path);
  if (!place) {
    return null;
  }
  const { etag, file, offset, url } = place;
  return askedPlace(ownAt({ etag, file, module: url }), line - offset, column);
}

/** Where the stage answers for states file `file`'s own stories (`OWN_PATH`), `asked` with it: beside the page, as its sheet is read. */
const ownAt = (asked: Record<string, string>): URL => {
  const at = new URL(
    OWN_PATH.slice(OWN_PATH.lastIndexOf("/") + 1),
    location.href
  );
  at.search = new URLSearchParams(asked).toString();
  return at;
};

/** What the stage holds of states file `file`'s own stories: asked as its section loads, so its runners wait on none of it. */
export async function ownAnswerOf(file: string): Promise<OwnAsked> {
  const answer = await fetch(ownAt({ file }));
  const body: unknown = await answer.json();
  if (!answer.ok) {
    const said =
      body && typeof body === "object" && "error" in body
        ? String(body.error)
        : `The stage answered ${answer.status} for ${file}'s own modules.`;
    throw new Error(said);
  }
  const { code, urls } = ownAnswer(file, body);
  const modules = await fetch(code);
  if (!modules.ok) {
    throw new Error(
      `The stage answered ${modules.status} for the code of ${file}'s own modules.`
    );
  }
  return { modules: ownModuleCodes(file, await modules.json()), urls };
}

/**
 * A runner's `fetchModule(url, importer, options)` call, read off its
 * payload's `data`, which Vite types any (vite types/hmrPayload.d.ts
 * `CustomPayload`): the address asked, whether the runner holds it cached,
 * and where its code starts. None when it names no address.
 */
const fetchArgs = (
  data: unknown
): { asked: string; cached: boolean; offset: number } | undefined => {
  const [asked, , options]: unknown[] = Array.isArray(data) ? data : [];
  if (typeof asked !== "string") {
    return;
  }
  return {
    asked,
    cached: isRecord(options) && options.cached === true,
    offset:
      isRecord(options) && typeof options.startOffset === "number"
        ? options.startOffset
        : 0,
  };
};

/**
 * Story runners' transport: a private module's code from the page's copy,
 * `{ cache: true }` for one this runner holds at the ETag the page has
 * (per runner: Vite's own answer assumes one runner an environment), and
 * every other address the page's own module (`{ externalize }`). As it hands
 * out a private module's code it loads every page module that code's static
 * graph reaches (`load`), together, as a browser loads a module's: the
 * runner's own `import()` of each, one after the other, waits a task of the
 * browser's for each of hundreds.
 */
function transportOf(
  codes: Map<string, Shared | { error: string }>,
  load: (address: string) => void
): ModuleRunnerTransport {
  const known = new Map<string, string>();
  const walked = new Set<string>();
  /** The page's modules that private module `url`'s static graph reaches, loaded. */
  const ahead = (url: string): void => {
    const code = codes.get(url);
    if (walked.has(url) || !code || "error" in code) {
      return;
    }
    walked.add(url);
    for (const dep of code.deps) {
      const own = moduleAddress(dep);
      if (codes.has(own)) {
        ahead(own);
      } else {
        load(dep);
      }
    }
  };
  return {
    connect(_handlers: ModuleRunnerTransportHandlers) {
      // The runner's HMR client hears nothing: its section makes it anew on an edit.
    },
    disconnect() {
      known.clear();
    },
    send: () => Promise.resolve(),
    invoke(payload) {
      const call = payload.type === "custom" ? payload.data : null;
      if (call?.name === "getBuiltins") {
        return Promise.resolve({ result: [] });
      }
      if (call?.name !== "fetchModule") {
        return Promise.resolve({
          error: {
            message: `A story's runner asks nothing of ${String(call?.name)}.`,
          },
        });
      }
      const fetched = fetchArgs(call.data);
      if (!fetched) {
        return Promise.resolve({
          error: { message: "A story's runner asked for no module." },
        });
      }
      const { asked, cached, offset } = fetched;
      const url = moduleAddress(asked);
      const shared = codes.get(url);
      if (!shared) {
        return Promise.resolve({
          result: { externalize: asked, type: "module" },
        });
      }
      if ("error" in shared) {
        return Promise.resolve({ error: { message: shared.error } });
      }
      const place = places.get(shared.place);
      if (place) {
        place.offset = offset;
      }
      if (cached && known.get(url) === shared.etag) {
        return Promise.resolve({ result: { cache: true } });
      }
      // Asked by another address of it (an `import()` of an expression, with Vite's `?import`): the runner finds the module it holds by its id, and keeps it.
      known.set(url, shared.etag);
      ahead(url);
      return Promise.resolve({
        result: { code: shared.code, file: url, id: url, url },
      });
    },
  };
}

/** A private module's code as a function of the context a runner evaluates it in. */
interface Compiled {
  code: string;
  run: (...context: unknown[]) => Promise<void>;
}
/** Each module's code compiled once, by its address, for each document's copy of Vite's runner. */
const compiledBy = new WeakMap<RunnerModule, Map<string, Compiled>>();
/** Each page module a runner took, by its address, for each document's copy of Vite's runner: the page's one instance of it. */
const pageModulesBy = new WeakMap<
  RunnerModule,
  Map<string, Promise<unknown>>
>();

/**
 * Vite's `ESModulesEvaluator`, its code compiled once a document in place
 * of once a runner: a story is evaluated anew before every mount, and a
 * component's leftovers held its modules past its unmount, each with a
 * copy of its source and its compiled code (about 11 MB a mount of
 * ShellParts, 5 compiled once). The
 * code's names are the context's own keys, whatever this Vite passes. It is
 * compiled by the evaluator's own realm, the width's document's, so its
 * globals are that window's.
 */
function evaluatorOf(
  vite: RunnerModule,
  pageModule: PageModule
): ModuleEvaluator {
  const stock = new vite.ESModulesEvaluator();
  const AsyncFunction = stock.runInlinedModule.constructor as new (
    ...said: string[]
  ) => Compiled["run"];
  const compiled = compiledBy.get(vite) ?? new Map<string, Compiled>();
  compiledBy.set(vite, compiled);
  const pageModules =
    pageModulesBy.get(vite) ?? new Map<string, Promise<unknown>>();
  pageModulesBy.set(vite, pageModules);
  return {
    startOffset: stock.startOffset,
    // Each the page's one instance: taken again from here, never through another `import()`, which waits a task of its own, and Shell's private modules ask for hundreds one by one (a second story of SessionPane drawn beside the first took 25 s).
    runExternalModule: (file) => {
      let held = pageModules.get(file);
      if (!held) {
        held = file.startsWith("/")
          ? pageModule(file)
          : stock.runExternalModule(file);
        pageModules.set(file, held);
        held.catch(() => pageModules.delete(file));
      }
      return held;
    },
    async runInlinedModule(context, code, module) {
      const names = Object.keys(context).sort();
      let kept = compiled.get(module.id);
      if (kept?.code !== code) {
        kept = {
          code,
          run: new AsyncFunction(...names, `"use strict";\n${code}`),
        };
        compiled.set(module.id, kept);
      }
      const given = new Map<string, unknown>(Object.entries(context));
      await kept.run(...names.map((name) => given.get(name)));
      Object.seal(context.__vite_ssr_exports__);
    },
  };
}

/** A runner for one own story: the stage's code for its private modules, the page's own for every other. */
function runnerOf(
  vite: RunnerModule,
  codes: Map<string, Shared | { error: string }>,
  prefix: string,
  pageModule: PageModule
): ModuleRunner {
  const evaluator = evaluatorOf(vite, pageModule);
  return new vite.ModuleRunner(
    {
      transport: transportOf(codes, (address) => {
        // One that doesn't load fails the runner's own import of it, which says so.
        evaluator.runExternalModule(address).catch(() => undefined);
      }),
      hmr: { logger: false },
      sourcemapInterceptor: false,
      // As the page's own module has it: its address on the page.
      createImportMeta: (path) => ({
        ...vite.createDefaultImportMeta(path),
        url: new URL(`${prefix}${path}`, location.href).href,
      }),
    },
    evaluator
  );
}

/**
 * Stories `stories` of states file `file`, each evaluated in a runner of
 * its own as it mounts; null when their setup brings in no module for them.
 */
export async function ownModulesOf(
  file: string,
  stories: readonly string[],
  { answer: asked, pageModule, runnerModule, win }: OwnLoads
): Promise<OwnModules | null> {
  const [answer] = await Promise.all([
    asked,
    // An edit to one of its modules loads the section again from here on (host.ts `holdOwn`).
    fetch(ownAt({ file, stories: String(stories.length) })),
  ]);
  // The states file, every runner's entry (host.ts `ownSet`).
  const [entry] = answer.urls;
  if (entry === undefined) {
    return null;
  }
  const vite = await runnerModule();
  const prefix = keyPrefix();
  // The page's one copy of each private module's code, every runner's.
  const codes = new Map(
    answer.urls.flatMap((url) => {
      const code = answer.modules[url];
      if (!code) {
        return [];
      }
      return [
        [url, "error" in code ? code : sharedOf(file, url, code)] as const,
      ];
    })
  );
  /** Every runner that stands, each a mount's, and what says it no longer does. */
  const runners = new Map<ModuleRunner, () => void>();
  const modules = new Map<string, Record<string, unknown>>();
  const end = async (runner: ModuleRunner) => {
    const gone = runners.get(runner);
    if (!gone) {
      return;
    }
    runners.delete(runner);
    const { hmrClient } = runner;
    try {
      for (const [path, dispose] of hmrClient?.disposeMap ?? []) {
        await dispose(hmrClient?.dataMap.get(path) ?? {});
      }
      await runner.close();
    } finally {
      gone();
    }
  };
  const close = async () => {
    await Promise.all([...runners.keys()].map(end));
  };
  const fresh = async (story: string) => {
    const runner = runnerOf(vite, codes, prefix, pageModule);
    runners.set(runner, copyStands(win));
    try {
      const module = await runner.import(entry);
      modules.set(story, module);
      return async () => {
        // A mount of it since has its own.
        if (modules.get(story) === module) {
          modules.delete(story);
        }
        await end(runner);
      };
    } catch (error) {
      await end(runner);
      throw error;
    }
  };
  return { close, fresh, modules };
}
