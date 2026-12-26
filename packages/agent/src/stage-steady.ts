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
import {
  buildGraphCanvas,
  canvasPage,
  GRAPH_ASSETS,
  GRAPH_SCRIPT,
} from "@cawco/core/graph-canvas";
import { embeddedFile, standalone } from "@cawco/core/runtime";
import { shortId } from "@cawco/core/short-id";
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
import { runPromise } from "./daemon-runtime";
import {
  listensNow,
  reachedNow,
  reachNow,
  seenNow,
  walkClock,
} from "./in-page/steady";
import { fromPromise } from "./rejected";
import { inSpareTurns, type SpareTurn } from "./spare-turns";
import { NO_CHROMIUM } from "./stage-render";

/** How many steps are taken into each story where a build has too many to take every one. Our call. */
const STEPS_EACH = 6;
/** How far apart a page's readings are as a story is waited for. Every wait for one is so many readings, never so long by the clock: its page answers one only as it gets the processor, so a story whose page waits for that isn't taken to have failed. Our call. */
const LOOK_MS = 125;
/** A reading that took its page this long says the page waits for the processor: 27 ms was the longest of a page that had it, and one of two or three seconds came with every one that shared a core (2026-12-26). Our call. */
const STARVED_MS = 1000;
/** How many readings that long end a turn. Our call: one is a hiccup. */
const STARVED_LOOKS = 2;
/** How many readings a story has to come to rest in once it is asked for: 30 s of them, a whole shell's first draw. Our call. */
const REACH_LOOKS = 240;
/** How many readings a story has to come to what it draws in a document of its own: 6 s of them, past a fixture that answers late. Our call. */
const COME_LOOKS = 48;
/** How many readings on it stays as it came: what another story left running reaches it within them. Our call. */
const STAY_LOOKS = 2;
/** How many ticks a story read alone has to come to rest in. Our call: as long as {@link COME_LOOKS}. */
const COME_TICKS = 6;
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

/** A walk's turn ends in the middle of a story: it gives way, or the machine leaves its page too little to tell anything by. What it was at is still owed. */
class TurnOver extends Error {}

/** A design graph's page as its panel opens it, asked to stand at one story after another (core stage-graph.ts `STAGE_REACH`). */
class GraphPage {
  #asks = 0;
  readonly #page: Page;
  /** How many of its readings took {@link STARVED_MS} or longer. */
  #slow = 0;
  #stands: string | null = null;

  readonly #turn: SpareTurn;

  constructor(page: Page, turn: SpareTurn) {
    this.#page = page;
    this.#turn = turn;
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
    await this.#page.evaluate(reachNow, {
      answered: STAGE_REACHED,
      asked: STAGE_REACH,
      reach,
    });
    for (let looks = 1; looks <= REACH_LOOKS; looks += 1) {
      const failed = await this.#page.evaluate(reachedNow);
      if (failed !== undefined) {
        return failed;
      }
      await this.wait(LOOK_MS);
    }
    return "It never came to rest.";
  }

  /** What its document draws now, as a person sees it. */
  async seen(): Promise<Seen> {
    const [drawn] = this.#page.mainFrame().childFrames();
    const began = performance.now();
    const seen = (await drawn?.evaluate(seenNow)) ?? {};
    if (performance.now() - began >= STARVED_MS) {
      this.#slow += 1;
      if (this.#slow >= STARVED_LOOKS) {
        throw new TurnOver("A walk's page waits for the processor.");
      }
    }
    return seen;
  }

  /** `ms` gone by, unless its turn is to give way. */
  async wait(ms: number): Promise<void> {
    if (this.#turn.givesWay()) {
      throw new TurnOver("A walk gives way.");
    }
    await this.#page.waitForTimeout(ms);
  }
}

/** Story `ref` (`file:Story`) as a reach names it. */
const stateOf = (ref: string): StateRef => {
  const { file = "", story } = storyRefOf(ref);
  return { file, story };
};

/** A build's graph pages in the browser of the turn under way ({@link BuildPages.on}), each in a browser context of its own: what a story keeps in the browser goes with it. */
class BuildPages {
  readonly #at = Date.now();
  readonly #build: BuildToWalk;
  readonly #files: readonly string[];
  readonly #server: Bun.Server<undefined>;
  readonly #stories: readonly string[];
  #turn: SpareTurn | null = null;

  constructor(build: BuildToWalk, stories: readonly string[]) {
    this.#build = build;
    this.#stories = stories;
    this.#files = [...new Set(stories.map((ref) => stateOf(ref).file))];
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

  /** Its pages open in the browser of `turn` from now on. */
  on(turn: SpareTurn): void {
    this.#turn = turn;
  }

  /** `run` given a page that stands at nothing yet. */
  async open<T>(run: (page: GraphPage) => Promise<T>): Promise<T> {
    const turn = this.#turn;
    if (!turn) {
      throw new Error("A walk's page was asked for outside its turns.");
    }
    const context = await turn.browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    try {
      const page = await context.newPage();
      await page.addInitScript(walkClock, this.#at);
      const at = new URL(CANVAS_PATH, `http://127.0.0.1:${this.#server.port}`);
      for (const file of this.#files) {
        at.searchParams.append("file", file);
      }
      await page.goto(at.href);
      await page.evaluate(listensNow, LISTENING);
      return await run(new GraphPage(page, turn));
    } finally {
      await context.close().catch(() => undefined);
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
      let last = await page.seen();
      let moving = new Set<string>();
      for (let ticks = 1; ; ticks += 1) {
        await page.wait(TICK_MS);
        const now = await page.seen();
        const moved = placesApart(last, now);
        if (moved.every((one) => moving.has(one)) || ticks >= COME_TICKS) {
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
    let stood = 0;
    for (let looks = 1; ; looks += 1) {
      const now = await page.seen();
      const [place] = placesApart(seen, now, restless);
      stood = place === undefined ? stood + 1 : 0;
      if (stood > STAY_LOOKS) {
        return null;
      }
      if (place !== undefined && looks >= COME_LOOKS) {
        return apartSaid(place, seen, now);
      }
      await page.wait(LOOK_MS);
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

/** What a walk goes by, kept from one of its turns to the next (spare-turns.ts). */
class Walk {
  readonly #found: Record<string, StorySteady> = {};
  /** How often each story met what one well before it left. */
  readonly #met = new Map<string, number>();
  /** How each story draws alone. */
  readonly #own = new Map<string, Alone>();
  readonly #pages: BuildPages;
  #steps: Steps | null = null;
  readonly #stories: readonly string[];
  readonly #wanted: () => Promise<boolean>;

  constructor(
    pages: BuildPages,
    stories: readonly string[],
    wanted: () => Promise<boolean>
  ) {
    this.#pages = pages;
    this.#stories = stories;
    this.#wanted = wanted;
  }

  /** Whether each of its stories stands steady, once every turn is done. */
  found(): Record<string, StorySteady> {
    for (const [ref, { after, why }] of this.#steps?.apart() ?? []) {
      this.#found[ref] = { after, apart: why };
    }
    for (const ref of this.#own.keys()) {
      this.#found[ref] ??= true;
    }
    return this.#found;
  }

  /** One turn of it on `turn`'s browser, between the stories but those `known` to follow one another; whether nothing is left to do. */
  async go(turn: SpareTurn, known: readonly string[]): Promise<boolean> {
    this.#pages.on(turn);
    const goesOn = async () => !turn.givesWay() && (await this.#wanted());
    await this.#readEach(goesOn);
    if (this.#unread().length > 0) {
      return false;
    }
    this.#steps ??= new Steps([...this.#own.keys()], known);
    while (await goesOn()) {
      const ended = await this.#walkOne(this.#steps, goesOn);
      if (!ended) {
        return true;
      }
      if (ended !== "on") {
        await this.#tell(this.#steps, ended);
      }
    }
    return false;
  }

  #unread(): string[] {
    return this.#stories.filter(
      (ref) => !(this.#own.has(ref) || this.#found[ref])
    );
  }

  /** Every story not yet read alone read so; one nothing can be told by is found apart. */
  async #readEach(goesOn: () => Promise<boolean>): Promise<void> {
    const read = async (ref: string) => {
      const alone = (await goesOn()) && (await this.#pages.alone(ref));
      if (typeof alone === "string") {
        this.#found[ref] = { apart: alone };
      } else if (alone) {
        this.#own.set(ref, alone);
      }
    };
    await runPromise(
      Effect.forEach(this.#unread(), (ref) => fromPromise(() => read(ref)), {
        concurrency: OPEN_AT_ONCE,
        discard: true,
      })
    );
  }

  /** One document walked for {@link WALK_MS} at most (`on`: more steps may be owed), until none is owed (null), or until a story doesn't come to what it draws alone: how, and how many stood before it there. */
  #walkOne(
    steps: Steps,
    goesOn: () => Promise<boolean>
  ): Promise<Failed | "on" | null> {
    return this.#pages.open(async (page) => {
      const end = Date.now() + WALK_MS;
      let from: string | null = null;
      for (let stood = 0; ; stood += 1) {
        const to = steps.next(from);
        const alone = to && this.#own.get(to);
        if (!(to && alone)) {
          return null;
        }
        if (Date.now() >= end || !(await goesOn())) {
          return "on";
        }
        const why = await this.#pages.comes(page, to, alone);
        if (why !== null) {
          // Owed until it is told whose the fault is: this turn may end before.
          return { from, stood, to, why };
        }
        if (from) {
          steps.take(from, to);
        }
        from = to;
      }
    });
  }

  /** What step `ended`, which failed, says of its stories: taken once more by itself in a new document, whose the fault is. */
  async #tell(steps: Steps, ended: Failed): Promise<void> {
    const { from, to, why } = ended;
    const again = await this.#failsAgain(ended);
    if (from) {
      steps.take(from, to);
    }
    if (from && again !== null) {
      steps.fail(from, to, again);
      return;
    }
    const met = (this.#met.get(to) ?? 0) + 1;
    this.#met.set(to, met);
    if (!from || met === MET_MOST) {
      this.#found[to] = { ...(from ? { after: from } : {}), apart: why };
      steps.drop(to);
    }
  }

  /** How a step that failed fails taken by itself in a new document: null where it goes well there, or its story stood first. */
  async #failsAgain({ from, stood, to, why }: Failed): Promise<string | null> {
    const first = from && this.#own.get(from);
    const then = this.#own.get(to);
    if (!(first && then)) {
      return null;
    }
    return stood > 1
      ? await this.#pages.open(
          async (page) =>
            (await this.#pages.comes(page, from, first)) ??
            (await this.#pages.comes(page, to, then))
        )
      : why;
  }
}

/**
 * Whether each of `stories` (`file:Story`) of build `build` stands steady
 * ({@link StorySteady}), found in the turns the machine has to spare
 * (spare-turns.ts); null where it wasn't: nobody `wanted` to know any more,
 * or no turn came. `asked`: somebody has the design open. `known`: stories
 * found so already in a build that drew them from the same code, between
 * which no step is taken.
 */
export async function steadyOf(
  build: BuildToWalk,
  stories: readonly string[],
  {
    asked,
    known,
    sandbox,
    wanted,
  }: {
    asked: boolean;
    known: readonly string[];
    sandbox?: boolean;
    wanted: () => Promise<boolean>;
  }
): Promise<Record<string, StorySteady> | null> {
  const pages = new BuildPages(build, stories);
  try {
    const walk = new Walk(pages, stories, wanted);
    const done = await inSpareTurns(
      `a design's stories walked (${shortId(build.artifact)})`,
      { asked, missing: NO_CHROMIUM, sandbox, wanted },
      (turn) =>
        walk.go(turn, known).catch((error: unknown) => {
          if (error instanceof TurnOver) {
            return false;
          }
          throw error;
        })
    );
    return done ? walk.found() : null;
  } finally {
    pages.stop();
  }
}
