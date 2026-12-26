/**
 * Which stories of a design's build draw the same whichever of them stood
 * before (core stage-build.ts `StageBuilt.steady`). A design's graph draws
 * such stories one after another in one document, the app they stand in
 * loaded once (stage-host canvas/runtime.ts `renewed`); any other is given a
 * document of its own, as each was.
 *
 * It is shown by drawing them. Each story is opened in two documents of its
 * own first and read as a person sees it (in-page/steady.ts `seenNow`): what
 * those two don't agree on, or what moves by itself between two readings,
 * says nothing of what came before and is left out. Then one document walks
 * from story to story, each drawn by the canvas's own page as a
 * panel asks it, and each has to come to what it was in its own. The walk
 * takes every step from one story to another once, or
 * {@link STEPS_EACH} into each story where they are more: what a story
 * leaves stands until another writes over it, so each step is taken in all
 * that those before it left.
 *
 * A story that doesn't come to it is drawn again after the one before it
 * alone, in a new document. Where it fails there too, those two don't go
 * together, and the one of them found in most such pairs is set apart.
 * Where it doesn't, something earlier left what it met: the walk goes on to
 * find that one, and the story is set apart itself only once it has met it
 * {@link MET_MOST} times.
 */

import { relative, resolve } from "node:path";
import { readWithin } from "@cawco/core/bounded";
import {
  buildGraphCanvas,
  canvasPage,
  GRAPH_ASSETS,
  GRAPH_SCRIPT,
} from "@cawco/core/graph-canvas";
import { embeddedFile, standalone } from "@cawco/core/runtime";
import { CANVAS_PATH, storyRefOf } from "@cawco/core/stage";
import {
  type BuiltCanvas,
  builtFilesBase,
  type StorySteady,
} from "@cawco/core/stage-build";
import {
  LISTENING,
  STAGE_REACH,
  STAGE_REACHED,
  type StageReach,
  type StateRef,
} from "@cawco/core/stage-graph";
import { Effect } from "effect";
import type { Page } from "playwright-core";
import { chromiumSandboxed } from "./capabilities";
import { runPromise } from "./daemon-runtime";
import { listensNow, reachNow, seenNow, walkClock } from "./in-page/steady";
import { fromPromise } from "./rejected";
import { closeContext, openContext } from "./stage-render";

/** How long a story has to come to rest once it is asked for. Our call: a whole shell's first draw on a busy machine. */
const REACH_MS = 30_000;
/** How many steps are taken into each story where a build has too many to take every one. Our call. */
const STEPS_EACH = 6;
/** How long a story has to come to what it draws in a document of its own. Our call: past a fixture that answers late. */
const COME_MS = 6000;
/** How long it stays as it came: what another story left running reaches it within this. Our call. */
const STAY_MS = 250;
/** How far apart a story's own readings are: a clock on it has ticked. */
const TICK_MS = 1100;
/** In how many failed steps a story is found before it is the one that is walked no more. Our call. */
const PAIRS_TOLD = 2;
/** How often a story may meet what some story well before it left before it is set apart itself. Our call: the walk finds the one that left it meanwhile. */
const MET_MOST = 3;
/** How long one document is walked in before the next goes on from it. Our call: well under a minute, so no time a story says ("4 min ago") has aged past what it says alone. */
const WALK_MS = 20_000;
/** How many stories are opened alone at once. Our call: the machine's other work goes on beside it. */
const OPEN_AT_ONCE = 3;
/** The share of what a story draws that may differ between two documents of its own before nothing can be told by the rest. Our call. */
const RESTLESS = 0.2;

type Seen = Record<string, string>;

/** A story as it draws in a document of its own: what it shows, and the places in it that say nothing of what came before. */
interface Alone {
  restless: Set<string>;
  seen: Seen;
}

/** The places `one` and `other` don't agree on, but for `restless`. */
const placesApart = (
  one: Seen,
  other: Seen,
  restless?: ReadonlySet<string>
): string[] =>
  [...new Set([...Object.keys(one), ...Object.keys(other)])].filter(
    (place) => one[place] !== other[place] && !restless?.has(place)
  );

/** What a story draws at `place` in place of what it should, in a line. */
const apartSaid = (place: string, own: Seen, now: Seen): string => {
  const said = (seen: Seen) => seen[place]?.slice(0, 160) ?? "nothing";
  return `${said(now)}, where it draws ${said(own)} alone`;
};

/** A build whose stories are walked between: whose it is, what its graph is drawn from, and the folder its files were written to. */
export interface BuildToWalk {
  artifact: string;
  canvas: BuiltCanvas;
  key: string;
  out: string;
}

let canvasBuilt: Promise<Map<string, Blob>> | undefined;
/** File `name` of the canvas's own (core graph-canvas.ts): off the binary, else bundled once from this checkout; undefined for none. */
const canvasFile = async (name: string): Promise<Blob | undefined> => {
  if (standalone) {
    return Bun.file(embeddedFile(`graph/${name}`));
  }
  canvasBuilt ??= buildGraphCanvas().catch((error: unknown) => {
    canvasBuilt = undefined;
    throw error;
  });
  return (await canvasBuilt).get(name);
};

/** A design graph's page as its panel opens it, asked to stand at one story after another (core stage-graph.ts `STAGE_REACH`). */
class GraphPage {
  #asks = 0;
  readonly #page: Page;
  #stands: string | null = null;

  constructor(page: Page) {
    this.#page = page;
  }

  /** It stands at story `ref` from now on; what kept it from it, null where it does. */
  async reach(ref: string): Promise<string | null> {
    this.#asks += 1;
    const from = this.#stands;
    this.#stands = ref;
    const reach: StageReach = {
      alone: true,
      ask: this.#asks,
      from: from === null ? null : stateOf(from),
      play: false,
      still: true,
      to: stateOf(ref),
    };
    const stood = await readWithin(REACH_MS, () =>
      this.#page.evaluate(reachNow, {
        answered: STAGE_REACHED,
        asked: STAGE_REACH,
        reach,
      })
    );
    return stood.kind === "answered" ? stood.value : "It never came to rest.";
  }

  /** What its document draws now, as a person sees it. */
  async seen(): Promise<Seen> {
    const [drawn] = this.#page.mainFrame().childFrames();
    return (await drawn?.evaluate(seenNow)) ?? {};
  }

  async wait(ms: number): Promise<void> {
    await this.#page.waitForTimeout(ms);
  }
}

/** Story `ref` (`file:Story`) as a reach names it. */
const stateOf = (ref: string): StateRef => {
  const { file = "", story } = storyRefOf(ref);
  return { file, story };
};

/** A build's graph pages in the shared Chromium, each in a browser context of its own: what a story keeps in the browser goes with it. */
class BuildPages {
  readonly #at = Date.now();
  readonly #build: BuildToWalk;
  readonly #files: readonly string[];
  readonly #sandbox: boolean;
  readonly #server: Bun.Server<undefined>;
  readonly #stories: readonly string[];

  constructor(
    build: BuildToWalk,
    stories: readonly string[],
    sandbox: boolean
  ) {
    this.#build = build;
    this.#stories = stories;
    this.#files = [...new Set(stories.map((ref) => stateOf(ref).file))];
    this.#sandbox = sandbox;
    this.#server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) => this.#answer(new URL(request.url)),
    });
  }

  /** The page a panel frames, its canvas's own files and its build's: as the hub serves them, but for every story said to be steady, so that each stands where the last did. */
  async #answer({ pathname, searchParams }: URL): Promise<Response> {
    const none = () => new Response("Not found", { status: 404 });
    if (pathname.startsWith(GRAPH_ASSETS)) {
      const file = await canvasFile(pathname.slice(GRAPH_ASSETS.length));
      return file ? new Response(file) : none();
    }
    const { artifact, canvas, key, out } = this.#build;
    const base = builtFilesBase(artifact);
    if (pathname.startsWith(base)) {
      const file = resolve(
        out,
        decodeURIComponent(pathname.slice(base.length))
      );
      const read = Bun.file(file);
      return relative(out, file).startsWith("..") || !(await read.exists())
        ? none()
        : new Response(read);
    }
    if (pathname !== CANVAS_PATH) {
      return none();
    }
    const page = canvasPage(artifact, canvas, {
      files: this.#files,
      key,
      query: searchParams,
      script: `${GRAPH_ASSETS}${GRAPH_SCRIPT}`,
      steady: this.#stories,
    });
    return new Response(page, {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  /** `run` given a page that stands at nothing yet. */
  async open<T>(run: (page: GraphPage) => Promise<T>): Promise<T> {
    const context = await openContext(
      { viewport: { width: 1440, height: 900 } },
      this.#sandbox
    );
    try {
      const page = await context.newPage();
      await page.addInitScript(walkClock, this.#at);
      const at = new URL(CANVAS_PATH, `http://127.0.0.1:${this.#server.port}`);
      for (const file of this.#files) {
        at.searchParams.append("file", file);
      }
      await page.goto(at.href);
      await page.evaluate(listensNow, LISTENING);
      return await run(new GraphPage(page));
    } finally {
      await closeContext(context);
    }
  }

  stop(): void {
    this.#server.stop(true);
  }

  /** Story `story` read twice in a document of its own, a tick apart, once nothing moves in it but what moved in the tick before too (a clock, a counter); what it threw, where it did. */
  readAlone(story: string): Promise<Seen[] | string> {
    return this.open(async (page) => {
      const threw = await page.reach(story);
      if (threw !== null) {
        return threw;
      }
      const end = Date.now() + COME_MS;
      let last = await page.seen();
      let moving = new Set<string>();
      for (;;) {
        await page.wait(TICK_MS);
        const now = await page.seen();
        const moved = placesApart(last, now);
        if (moved.every((one) => moving.has(one)) || Date.now() >= end) {
          return [last, now];
        }
        last = now;
        moving = new Set(moved);
      }
    });
  }

  /** What story `story` draws alone; why nothing can be told by it, where nothing can. */
  async alone(story: string): Promise<Alone | string> {
    const one = await this.readAlone(story);
    const other = typeof one === "string" ? one : await this.readAlone(story);
    if (typeof one === "string" || typeof other === "string") {
      return `It throws in a document of its own: ${other}`;
    }
    const [seen = {}] = one;
    if (Object.keys(seen).length === 0) {
      return "It draws nothing that can be read.";
    }
    const restless = new Set(
      [...one, ...other].flatMap((each) => placesApart(seen, each))
    );
    return restless.size > RESTLESS * Object.keys(seen).length
      ? "It never draws the same twice in documents of its own."
      : { restless, seen };
  }

  /** Story `story` drawn on `page` in place of the one that stands: null once it stands as it does alone, else how it doesn't. */
  async comes(
    page: GraphPage,
    story: string,
    { restless, seen }: Alone
  ): Promise<string | null> {
    const threw = await page.reach(story);
    if (threw !== null) {
      return `It throws: ${threw}`;
    }
    const end = Date.now() + COME_MS;
    let stood = 0;
    for (;;) {
      const now = await page.seen();
      const [place] = placesApart(seen, now, restless);
      if (place !== undefined && Date.now() >= end) {
        return apartSaid(place, seen, now);
      }
      if (place === undefined && stood > 0 && Date.now() - stood >= STAY_MS) {
        return null;
      }
      stood = place === undefined ? stood || Date.now() : 0;
      await page.wait(STAY_MS / 2);
    }
  }
}

/** A step of a walk that failed: the story left (none: it stood first in its document), the one reached, how it stood, and how many had stood before it. */
interface Failed {
  from: string | null;
  stood: number;
  to: string;
  why: string;
}

/** The steps a walk has yet to take from one story to another, and those that failed. */
class Steps {
  /** How each step that failed did, by the story it left and the one it reached. */
  readonly #failed = new Map<
    string,
    { from: string; to: string; why: string }
  >();
  readonly #into = new Map<string, number>();
  readonly #taken = new Set<string>();
  /** The stories still walked between. */
  #stories: string[];

  constructor(stories: readonly string[], known: readonly string[]) {
    this.#stories = [...stories];
    for (const from of known) {
      for (const to of known) {
        this.#taken.add(Steps.#key(from, to));
      }
    }
  }

  static #key(from: string, to: string): string {
    return `${from}\n${to}`;
  }

  #owed(from: string, to: string): boolean {
    return (
      from !== to &&
      !this.#taken.has(Steps.#key(from, to)) &&
      (this.#into.get(to) ?? 0) < STEPS_EACH
    );
  }

  /** The story reached the fewest times of `stories`. */
  #least(stories: readonly string[]): string | null {
    return (
      stories.toSorted(
        (a, b) => (this.#into.get(a) ?? 0) - (this.#into.get(b) ?? 0)
      )[0] ?? null
    );
  }

  /** Story `story` is walked to no more. */
  drop(story: string): void {
    this.#stories = this.#stories.filter((one) => one !== story);
  }

  /** The step from `from` to `to` failed, `why`: whichever of them has failed with another too is walked no more. */
  fail(from: string, to: string, why: string): void {
    this.#failed.set(Steps.#key(from, to), { from, to, why });
    for (const one of [from, to]) {
      const pairs = [...this.#failed.values()].filter(
        (each) => each.from === one || each.to === one
      );
      if (pairs.length >= PAIRS_TOLD) {
        this.drop(one);
      }
    }
  }

  /** The story to stand after `from` (none: first in its document): one a step is still owed to, or from where none is owed from here; null once none is. */
  next(from: string | null): string | null {
    const stories = this.#stories;
    const owedTo = from && stories.filter((to) => this.#owed(from, to));
    if (owedTo && owedTo.length > 0) {
      return this.#least(owedTo);
    }
    return this.#least(
      stories.filter(
        (one) =>
          one !== from &&
          !(from && this.#failed.has(Steps.#key(from, one))) &&
          stories.some((to) => this.#owed(one, to))
      )
    );
  }

  /** The step from `from` to `to` was taken. */
  take(from: string, to: string): void {
    this.#taken.add(Steps.#key(from, to));
    this.#into.set(to, (this.#into.get(to) ?? 0) + 1);
  }

  /** The stories to set apart so that no step that failed is left between the others, each with one that did: the one in most of them first, and of two in as many the one reached, which didn't set what it needs. */
  apart(): Map<string, { after: string; why: string }> {
    const apart = new Map<string, { after: string; why: string }>();
    let left = [...this.#failed.values()];
    while (left.length > 0) {
      const held = new Map<string, number>();
      for (const { from, to } of left) {
        held.set(from, (held.get(from) ?? 0) + 1);
        held.set(to, (held.get(to) ?? 0) + 1.5);
      }
      const [most] = [...held].toSorted(([, a], [, b]) => b - a)[0] ?? [];
      const one = left.find(({ from, to }) => from === most || to === most);
      if (!(most && one)) {
        break;
      }
      apart.set(most, { after: one.from, why: one.why });
      left = left.filter(({ from, to }) => from !== most && to !== most);
    }
    return apart;
  }
}

/** Every story of `stories` read alone in build `pages`; one nothing can be told by is `found` apart. */
async function readEach(
  pages: BuildPages,
  stories: readonly string[],
  found: Record<string, StorySteady>,
  wanted: () => Promise<boolean>
): Promise<Map<string, Alone>> {
  const own = new Map<string, Alone>();
  const read = async (ref: string) => {
    const alone = (await wanted()) && (await pages.alone(ref));
    if (typeof alone === "string") {
      found[ref] = { apart: alone };
    } else if (alone) {
      own.set(ref, alone);
    }
  };
  await runPromise(
    Effect.forEach(stories, (ref) => fromPromise(() => read(ref)), {
      concurrency: OPEN_AT_ONCE,
      discard: true,
    })
  );
  return own;
}

/** What a walk goes by: the build's pages, its steps, how each story draws alone, and whether anyone still wants to know. */
interface Walk {
  own: ReadonlyMap<string, Alone>;
  pages: BuildPages;
  steps: Steps;
  wanted: () => Promise<boolean>;
}

/** One document, `page`, walked for {@link WALK_MS} (`on`: more steps are owed), until none is owed or `wanted`, or until a story doesn't come to what it draws alone: how, and how many stood before it there. */
async function walkOne(
  { own, pages, steps, wanted }: Walk,
  page: GraphPage
): Promise<Failed | "on" | null> {
  const end = Date.now() + WALK_MS;
  let from: string | null = null;
  for (let stood = 0; await wanted(); stood += 1) {
    const to = steps.next(from);
    const alone = to && own.get(to);
    if (!(to && alone)) {
      break;
    }
    const why = await pages.comes(page, to, alone);
    if (from) {
      steps.take(from, to);
    }
    if (why !== null) {
      return { from, stood, to, why };
    }
    from = to;
    if (Date.now() >= end) {
      return "on";
    }
  }
  return null;
}

/** How step `failed` fails taken by itself in a new document: null where it goes well there, or its story stood first. */
async function failsAgain(
  { own, pages }: Walk,
  { from, stood, to, why }: Failed
): Promise<string | null> {
  const first = from && own.get(from);
  const then = own.get(to);
  if (!(first && then)) {
    return null;
  }
  return stood > 1
    ? await pages.open(
        async (page) =>
          (await pages.comes(page, from, first)) ??
          (await pages.comes(page, to, then))
      )
    : why;
}

/**
 * Whether each of `stories` (`file:Story`) of build `build` stands steady
 * ({@link StorySteady}); null where nobody `wanted` to know any more before
 * it was found. `known`: stories found so already in a build that drew them
 * from the same code, between which no step is taken.
 */
export async function steadyOf(
  build: BuildToWalk,
  stories: readonly string[],
  {
    known,
    sandbox = chromiumSandboxed(),
    wanted,
  }: {
    known: readonly string[];
    /** Chromium's own sandbox: the daemon's rule unless the caller knows its own. */
    sandbox?: boolean;
    wanted: () => Promise<boolean>;
  }
): Promise<Record<string, StorySteady> | null> {
  const pages = new BuildPages(build, stories, sandbox);
  const found: Record<string, StorySteady> = {};
  try {
    const own = await readEach(pages, stories, found, wanted);
    const steps = new Steps([...own.keys()], known);
    const walk: Walk = { own, pages, steps, wanted };
    /** How often each story met what one well before it left. */
    const met = new Map<string, number>();
    const next = () => pages.open((page) => walkOne(walk, page));
    for (let ended = await next(); ended; ended = await next()) {
      if (ended === "on") {
        continue;
      }
      const { from, to, why } = ended;
      const again = await failsAgain(walk, ended);
      if (from && again !== null) {
        steps.fail(from, to, again);
        continue;
      }
      met.set(to, (met.get(to) ?? 0) + 1);
      if (!from || met.get(to) === MET_MOST) {
        found[to] = { ...(from ? { after: from } : {}), apart: why };
        steps.drop(to);
      }
    }
    if (!(await wanted())) {
      return null;
    }
    for (const [ref, { after, why }] of steps.apart()) {
      found[ref] = { after, apart: why };
    }
    for (const ref of own.keys()) {
      found[ref] ??= true;
    }
    return found;
  } finally {
    pages.stop();
  }
}
