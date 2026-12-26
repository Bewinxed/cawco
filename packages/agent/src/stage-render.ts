/**
 * A design graph read by the daemon (design graph §2, C2): the machine's
 * own Chromium (capabilities.ts `browserExecutable`, the browser the person
 * installed; never an install of ours) opens the canvas page on the
 * workspace's stage as the stage's own page (`by=stage`, the canvas's
 * reader entry), which reads each section in turn and posts its render
 * report to the stage. It is the one page that reads: no page a person
 * uses reads or posts, so no read ever runs where a person types or
 * scrolls. The agent never needs a browser of its own, and a verifier
 * reads the same report.
 *
 * The page is kept: one per canvas in use ({@link KeptReader}), opened by
 * the first read of it and left open, so the stage tells it of each save and
 * it reads that as it lands. A read asks it for the stage's report once that
 * holds a draw of the files as they stand (core `readerOwed`), asking it to
 * draw at once a file the report owes and it is not drawing. "In use" is the stage's own word: a kept page closes when its
 * stage sleeps, stops or starts again ({@link closeReaders}, from the
 * stage's `kill`), and when no read has asked for it for the stage's idle
 * time ({@link idleReaders}, from the stage's watch). A page closed under a
 * read (its stage killed, its browser gone) fails that read, and the next
 * read opens another. The readers share one Chromium, launched as the first
 * opens and closed once none is open.
 *
 * A picture of a state, a picture of the stage in view or a measured move
 * is drawn on a page of its own in that browser, closed once it answers:
 * it stands the drawing at the state, grows the window, holds the page's
 * animations, which a kept reader's page must not.
 *
 * A read waits on its page while the page shows life ({@link pageLive}:
 * each request it finishes or fails, each load, each move of its sweep or
 * the stage's report), however large the canvas, and its page closing ends
 * it: a read of one state draws that state's section alone (core
 * `sweptFiles`). A read its asker lets go (the hub's abandon) or whose page
 * went quiet answers the stage's report with the sections it did not draw,
 * where it stood in each and the state read that draws each alone (core
 * `StageRendered`).
 *
 * A stage listens inside its boundary; the daemon reaches it through the
 * preview bridge's unix socket on Linux (`reachWorkspace`), which no browser
 * dials. So a loopback TCP listener pipes every connection to that socket,
 * Vite's HMR socket included, one per stage while a page of it is open
 * (probe run 3 measured this path). On macOS the stage's own loopback port
 * is the host's, and the browser dials it directly.
 */

import {
  BEAT_MS,
  type Bounded,
  Gone,
  QUIET_MS,
  readWhileLive,
} from "@cawco/core/bounded";
import { lookUntil } from "@cawco/core/effect/poll";
import type { LayoutBox } from "@cawco/core/layout-guides";
import type { SectionPlan } from "@cawco/core/section-plan";
import {
  CANVAS_EMBED_FAILED,
  CANVAS_EMBED_SIZE,
  CANVAS_PATH,
  CANVAS_PLAN_ID,
  directionsDrawnKey,
  FORMS,
  fileStoryRef,
  MEASURE_PARAM,
  type PartAsk,
  type PartStood,
  RENDER_STATE_PARAM,
  REPORT_DIRECTIONS_PARAM,
  REPORT_PATH,
  REPORT_VIEW_PARAM,
  type RenderAsk,
  type RenderReport,
  readerOwed,
  type SectionUndrawn,
  type StageError,
  type StageRendered,
  type StripRead,
  type StripStand,
  screenHeight,
  sectionPlansOf,
  viewAskedKey,
} from "@cawco/core/stage";
import { BUILT_PATH, type BuiltSize, builtUrl } from "@cawco/core/stage-build";
import { LISTENING } from "@cawco/core/stage-graph";
import type { MeasureRead } from "@cawco/core/stage-measure";
import { ReportAnswerSchema } from "@cawco/core/stored-shapes";
import { measureWords } from "@cawco/core/words/stage-measure";
import { stageRenderWords as words } from "@cawco/core/words/stage-render";
import type { Socket, TCPSocketListener } from "bun";
import { Duration, Effect, Latch, Schedule } from "effect";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { hearPage } from "./artifact-picture";
import { chromiumSandboxed } from "./capabilities";
import { launchChromium } from "./chromium";
import { runPromise } from "./daemon-runtime";
import {
  findState,
  poseState,
  roomMade,
  statePicture,
  untilLetGo,
} from "./frame-picture";
import {
  answersNow,
  drawNow,
  fieldBeside,
  fieldHolds,
  hearShapes,
  layoutNow,
  partNow,
  partsNow,
  rulesMade,
  setNow,
  shapeStill,
  standNow,
  stripNow,
  sweepNow,
  textNow,
} from "./in-page/page";
import { fromPromise } from "./rejected";
import { measureMove } from "./stage-measure";

/** How often the page's sweep is read while it draws. Ours. */
const POLL_MS = 250;
/** The quiet a page keeps after its last report before it is read. Ours: the canvas posts 200 ms after its last change. */
const SETTLE_MS = 600;
/** Device px to a CSS px in a picture with its alignment guides: their 1px lines and their labels' small mono face read sharp. The owner's ask: "render in a high resolution". */
const LAYOUT_SCALE = 2;

/** Device px to a CSS px a render draws at: a picture with its guides at {@link LAYOUT_SCALE}, so their hairlines and labels read sharp; any other at 1. */
const scaleFor = (ask: RenderAsk): number => (ask.layout ? LAYOUT_SCALE : 1);

/** The window a render opens in: the desk's. A state the stage can't hold whole at its own size grows it (frame-picture.ts `poseState`). */
const VIEWPORT = { width: 1440, height: 900 };

/**
 * The browser a render of `width` opens as: a read of a phone's width
 * (under core {@link FORMS}' tablet, as the canvas's frames answer a
 * phone, canvas/frame-doc.ts) opens as that phone, its screen upright
 * (`screenHeight`, 390×844) and its touch emulated, so the window answers
 * the device features a page reads off it as the frame does; any other,
 * the desk's {@link VIEWPORT} with a mouse.
 */
const browserFor = (width: number | undefined) =>
  width !== undefined && width < FORMS.tablet
    ? { viewport: { width, height: screenHeight(width) }, touch: true }
    : { viewport: VIEWPORT, touch: false };

/** A render's answer (core `StageRendered`): `png` a PNG, base64, when asked. */
export type Rendered = StageRendered;

/** Bytes waiting for a socket to drain, per direction; and what came before its peer was connected. */
interface Pipe {
  early: Uint8Array[];
  peer: Socket<Pipe> | null;
  pending: Uint8Array[];
}

/** Writes what it can now and keeps the rest for the socket's drain. */
const send = (socket: Socket<Pipe>, bytes: Uint8Array): void => {
  if (socket.data.pending.length > 0) {
    socket.data.pending.push(bytes);
    return;
  }
  const wrote = socket.write(bytes);
  if (wrote < bytes.length) {
    socket.data.pending.push(bytes.subarray(Math.max(0, wrote)));
  }
};

const drain = (socket: Socket<Pipe>): void => {
  let [next] = socket.data.pending;
  while (next) {
    const wrote = socket.write(next);
    if (wrote < next.length) {
      socket.data.pending[0] = next.subarray(Math.max(0, wrote));
      return;
    }
    socket.data.pending.shift();
    [next] = socket.data.pending;
  }
};

/**
 * A loopback listener that pipes each connection to the bridge's unix
 * socket: a stage's while a page of it is open, or one picture's (stage.ts
 * `drawServed`). Made at once (`Bun.listen` binds as it returns), so a
 * stage's pages are made and kept with nothing between ({@link pagesOf}).
 */
export function listenerFor(unix: string): TCPSocketListener<Pipe> {
  return Bun.listen<Pipe>({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      async open(client) {
        client.data = { early: [], pending: [], peer: null };
        try {
          const upstream = await Bun.connect<Pipe>({
            unix,
            data: { early: [], pending: [], peer: client },
            socket: {
              data: (_socket, bytes) => send(client, bytes),
              drain,
              close: () => {
                client.end();
              },
              error: () => {
                client.end();
              },
            },
          });
          client.data.peer = upstream;
          // The browser may speak before the bridge answers: nothing it said is lost.
          for (const bytes of client.data.early.splice(0)) {
            send(upstream, bytes);
          }
        } catch {
          client.end();
        }
      },
      data: (client, bytes) => {
        if (client.data.peer) {
          send(client.data.peer, bytes);
        } else {
          client.data.early.push(new Uint8Array(bytes));
        }
      },
      drain,
      close: (client) => {
        client.data.peer?.end();
      },
      error: (client) => {
        client.data.peer?.end();
      },
    },
  });
}

/**
 * `work` for as long as `page` shows life (core bounded.ts
 * `readWhileLive`): each of its events artifact-picture.ts `hearPage`
 * hears (a request finished or failed, an answer, a navigation, a load),
 * and each `alive()` the work says of its own (its sweep or the stage's
 * report moving). Its page's close answers `unanswered` "dead"; `asker`
 * aborting (the hub let the read go) rejects with its reason, which the
 * read's caller answers as far as it got. `work` is handed the wait's own
 * signal, which aborts as the wait is let go.
 */
const pageLive = <T>(
  page: Page,
  asker: AbortSignal,
  work: (signal: AbortSignal, alive: () => void) => Promise<T>
): Promise<Bounded<T>> =>
  readWhileLive(
    (signal, alive) => {
      const unhear = hearPage(page, alive);
      const done = new AbortController();
      // The page's close, heard as the work waits: the work is Gone.
      const gone = runPromise(
        Effect.callback<never, Gone>((resume) => {
          const closed = (): void =>
            resume(Effect.fail(new Gone("the render's page closed")));
          page.once("close", closed);
          return Effect.sync(() => page.off("close", closed));
        }),
        { signal: done.signal }
      );
      gone.catch(() => undefined);
      return Promise.race([work(signal, alive), gone]).finally(() => {
        done.abort();
        unhear();
      });
    },
    { signal: asker }
  );

/** `work`'s outcome, or `null` once `asker` let it go: what was drawn by then is the read's answer. */
const unlessLetGo = <T>(asker: AbortSignal, work: Promise<T>) =>
  work.catch((error: unknown) => {
    if (asker.aborted) {
      return null;
    }
    throw error;
  });

/** The refusal a machine with no Chromium answers a read with. */
export const NO_CHROMIUM =
  "This machine has no Chromium browser for the stage to draw with: install Google Chrome or Chromium (the machine's capability report names the command), then call again.";

/** The canvas's address for a read: its files, the design's arg directions, the state's scheme and width, drawn as the stage's own page. Each file is read whole: what a person's graph names is the hub's to keep (core `namedKept`). */
const pageUrl = (origin: string, ask: RenderAsk): string => {
  const query = new URLSearchParams();
  for (const file of ask.files) {
    query.append("file", file);
  }
  query.set("by", "stage");
  if (ask.directions?.length) {
    query.set("spec", JSON.stringify({ directions: ask.directions }));
  }
  if (ask.state) {
    query.set(RENDER_STATE_PARAM, ask.state.story);
  }
  if (ask.state?.scheme) {
    query.set("scheme", ask.state.scheme);
  }
  if (ask.state?.width) {
    query.set("width", String(ask.state.width));
  }
  if (ask.state?.reducedMotion) {
    query.set("motion", "reduce");
  }
  if (ask.measure) {
    query.set(MEASURE_PARAM, "1");
  }
  return `${origin}${CANVAS_PATH}?${query}`;
};

/** The page's sweep as last read: none before its runtime has booted (runtime.ts `CanvasState`). */
type SweepRead = NonNullable<ReturnType<typeof sweepNow>>;

/**
 * The page's sweep now: null when the page has no canvas yet; `stopped`
 * when its read failed. Read inside a wait on the page's own reports
 * ({@link sweepUntil}, {@link readKept}), which lets a page that stopped
 * answering go.
 */
const sweepOf = (page: Page): Effect.Effect<SweepRead | null | "stopped"> =>
  fromPromise(() => page.evaluate(sweepNow)).pipe(
    Effect.orElseSucceed(() => "stopped" as const)
  );

/**
 * Each states file's first story, by the plans the stage wrote into the
 * page (core `CANVAS_PLAN_ID`); null when the plans could not be read. Read
 * inside a wait on the page's own reports, as {@link sweepOf} is.
 */
const firstStories = (
  page: Page
): Effect.Effect<Record<string, string | null> | null> =>
  fromPromise(() => page.evaluate(textNow, CANVAS_PLAN_ID)).pipe(
    Effect.map(storiesOf),
    Effect.orElseSucceed(() => null)
  );

/** {@link firstStories} from the plans' text. */
function storiesOf(said: string | null): Record<string, string | null> | null {
  if (said === null) {
    return null;
  }
  let plans: Record<string, SectionPlan>;
  try {
    plans = sectionPlansOf(JSON.parse(said || "{}"));
  } catch {
    return null;
  }
  return Object.fromEntries(
    Object.entries(plans).map(([file, plan]) => [
      file,
      plan.stories[0]?.name ?? null,
    ])
  );
}

/**
 * The page's sweep, read every {@link POLL_MS} until it has drawn every
 * section it takes, waited on while the page shows life ({@link pageLive};
 * each read that differs from the one before is a sign of life too): its
 * last answer however it ends, so a page that went quiet or a read its
 * asker let go still says how far it got; null when it never said (its
 * runtime never ran). Its plans' first stories are read after.
 */
async function sweepUntil(page: Page, asker: AbortSignal) {
  let last: SweepRead | null = null;
  let said = "";
  const look = (alive: () => void) =>
    Effect.suspend(() => sweepOf(page)).pipe(
      Effect.map((now) => {
        if (now !== "stopped") {
          const text = JSON.stringify(now);
          if (text !== said) {
            said = text;
            alive();
          }
          last = now;
        }
        return last?.swept && last.reports > 0 ? last : undefined;
      })
    );
  const looked = await unlessLetGo(
    asker,
    pageLive(page, asker, (signal, alive) =>
      runPromise(lookUntil({ every: Duration.millis(POLL_MS) }, look(alive)), {
        signal,
      })
    )
  );
  const swept: SweepRead | null =
    looked?.kind === "answered" && looked.value.kind === "found"
      ? looked.value.value
      : last;
  return { swept, firsts: await runPromise(firstStories(page)) };
}

/** How often a page being measured is looked at for how long it has said nothing. Ours: a third of a beat, so one asked is given time to answer before its quiet is up. */
const LOOKED_MS = BEAT_MS / 3;

/**
 * A move measured (`run`) for as long as its page shows life
 * ({@link pageLive}): each answer `run` says of (`alive`), and, a beat past
 * the last of them, the page's own word that its main thread turns
 * (in-page/page.ts `answersNow`). A repeat answers within that beat, so its
 * trace holds none of the asking. A component that never gives the thread
 * back answers nothing, and the measurement fails in words where it waited
 * for good. An asker that lets go is `run`'s to hear: it answers the
 * repeats it ran by then.
 */
async function movedLive(
  page: Page,
  run: (alive: () => void) => Promise<MeasureRead>
): Promise<MeasureRead> {
  const read = await pageLive(
    page,
    new AbortController().signal,
    (signal, alive) => {
      let heardAt = performance.now();
      const heard = () => {
        heardAt = performance.now();
        alive();
      };
      const asked = Effect.suspend(() =>
        performance.now() - heardAt < BEAT_MS
          ? Effect.void
          : fromPromise(() => page.evaluate(answersNow)).pipe(
              Effect.tap(() => Effect.sync(heard))
            )
      ).pipe(
        Effect.repeat(Schedule.spaced(Duration.millis(LOOKED_MS))),
        // Its page closed: the measurement's own end says it.
        Effect.ignore,
        Effect.andThen(Effect.never)
      );
      return runPromise(
        Effect.raceFirst(
          fromPromise(() => run(heard)),
          asked
        ),
        { signal }
      );
    }
  );
  if (read.kind === "unanswered") {
    throw new Error(
      read.reason === "dead"
        ? words.readerGone
        : measureWords.stopped(QUIET_MS / 1000)
    );
  }
  return read.value;
}

/** `ask.measure`'s move measured on the page a read opened to measure it (stage-measure.ts), from `ask.state`'s story: refused without one, naming `first`, the first story of the canvas's first states file. */
async function measured(
  browser: Browser,
  page: Page,
  ask: RenderAsk,
  at: {
    firsts: Record<string, string | null> | null;
    signal: AbortSignal;
    window: [number, number];
  }
): Promise<MeasureRead> {
  if (!(ask.state && ask.measure)) {
    throw new Error(
      measureWords.noStory(at.firsts?.[ask.files[0] ?? ""] ?? null)
    );
  }
  const task = {
    ask: ask.measure,
    key: await findState(
      page,
      ask.state.story,
      "rest",
      ask.state.direction ?? null
    ),
    scheme: ask.state.scheme ?? "light",
    window: at.window,
    signal: at.signal,
  };
  return await movedLive(page, (alive) =>
    measureMove(browser, page, { ...task, alive })
  );
}

/* --- The browser the readers share ------------------------------------- */

/** The daemon's one Chromium for reads, while a page of one is open; null before the first and once the last closed. */
let shared: Promise<Browser> | null = null;
/** The pages open in {@link shared}: kept readers and pictures under way. */
let pagesOpen = 0;

/** A context of its own in the shared browser (launched first when none runs), counted open until {@link closeContext}. */
async function openContext(
  options: Parameters<Browser["newContext"]>[0],
  sandbox: boolean
): Promise<BrowserContext> {
  pagesOpen += 1;
  const launched =
    shared ??
    launchChromium(NO_CHROMIUM, sandbox).then((browser) => {
      // Chromium ended on its own: the next read launches another, and each page it held is found closed.
      browser.on("disconnected", () => {
        if (shared === launched) {
          shared = null;
        }
      });
      return browser;
    });
  shared = launched;
  try {
    return await (await launched).newContext(options);
  } catch (error) {
    pagesOpen -= 1;
    // A launch that failed is not kept: the next read launches again.
    if (shared === launched && pagesOpen === 0) {
      shared = null;
    }
    throw error;
  }
}

/** A context closed; the shared browser closed with the last. */
async function closeContext(context: BrowserContext): Promise<void> {
  pagesOpen -= 1;
  await context.close().catch(() => undefined);
  if (pagesOpen === 0 && shared) {
    const browser = shared;
    shared = null;
    await (await browser.catch(() => null))?.close().catch(() => undefined);
  }
}

/* --- Each stage's pages: its listener and its kept readers ---------------- */

/** One canvas's kept page: the stage's own page of `files`, open while the canvas is in use. */
interface KeptReader {
  /** It was closed: nothing of it is closed again. */
  closed: boolean;
  context: BrowserContext;
  readonly files: string[];
  /** Settles once its page has closed ({@link closeReader}); settled while it is open. */
  gone: Promise<void>;
  /** Its place among the stage's kept readers: its files and the directions it draws them in. */
  readonly key: string;
  /** Settles once its page has loaded; rejects with why it did not. */
  loaded: Promise<void>;
  page: Page;
  /** The last read that asked it (`Date.now()`). */
  readAt: number;
}

/** A stage's pages: the address they reach it at, and its kept readers by their files. */
interface StagePages {
  /**
   * Let go of ({@link closeReaders}, {@link letGoIfIdle}): its listener
   * stops once its pages have closed, and no page is opened on it again; a
   * read still holding it fails as its reader gone.
   */
  closed: boolean;
  listener: TCPSocketListener<Pipe> | null;
  readonly origin: string;
  /** The stage's own port: on the host it is the origin's, and a stage on another is another stage's pages. */
  readonly port: number;
  readonly reached: string;
  readonly readers: Map<string, KeptReader>;
  /** Reads and pictures under way on it. */
  using: number;
}

/** Each stage's pages, by the stage's key (agent stage.ts `Stage.key`). */
const stagePages = new Map<string, StagePages>();

/**
 * Stage `key`'s pages, reached at `reached` (a unix socket, or `"host"` with
 * the stage's own `port`): its listener made as the first opens. Found and
 * kept with nothing between, so two reads at once share one: a second made
 * beside it would be kept by nobody, its listener and pages outliving every
 * restart and sleep of the stage ({@link closeReaders} finds only the one
 * kept), their origin's server gone once the stage's bridge is.
 */
function pagesOf(key: string, reached: string, port: number): StagePages {
  const had = stagePages.get(key);
  if (had?.reached === reached && had.port === port) {
    return had;
  }
  if (had) {
    closeReaders(key);
  }
  const listener = reached === "host" ? null : listenerFor(reached);
  const made: StagePages = {
    closed: false,
    listener,
    port,
    origin: `http://127.0.0.1:${listener ? listener.port : port}`,
    reached,
    readers: new Map(),
    using: 0,
  };
  stagePages.set(key, made);
  return made;
}

/** Stage `key`'s pages let go of once none is open and no read is under way: its listener stopped. */
function letGoIfIdle(key: string, pages: StagePages): void {
  if (
    pages.using === 0 &&
    pages.readers.size === 0 &&
    stagePages.get(key) === pages
  ) {
    stagePages.delete(key);
    pages.closed = true;
    pages.listener?.stop(true);
  }
}

/** One kept reader closed and forgotten, once: {@link KeptReader.gone} settles once its page has. */
function closeReader(pages: StagePages, files: string, kept: KeptReader): void {
  if (pages.readers.get(files) === kept) {
    pages.readers.delete(files);
  }
  if (kept.closed) {
    return;
  }
  kept.closed = true;
  kept.gone = closeContext(kept.context).catch(() => undefined);
}

/**
 * Every kept reader of stage `key` closed, then its listener stopped: the
 * stage sleeps, stops or starts again (stage.ts `kill`). The listener
 * outlives its pages, so no open page ever asks a stopped one for a module.
 * A read under way on one fails ({@link words.readerGone}); the next opens
 * another, on the stage as it is then.
 */
export function closeReaders(key: string): void {
  const pages = stagePages.get(key);
  if (!pages) {
    return;
  }
  stagePages.delete(key);
  pages.closed = true;
  const readers = [...pages.readers];
  for (const [files, kept] of readers) {
    closeReader(pages, files, kept);
  }
  Promise.all(readers.map(([, kept]) => kept.gone)).finally(() =>
    pages.listener?.stop(true)
  );
}

/**
 * Each kept reader of stage `key` closed as its Vite server starts again
 * (stage.ts `heard`): the page is reloaded by Vite's client once the server
 * answers, and a second restart right behind the first cuts that load,
 * which leaves the browser's own error page, with nothing on it to load
 * again, read for good as a stage that draws no state. Its listener stays:
 * a read the restart cut is made again ({@link acrossRestarts}) on a page
 * it opens then.
 */
export function dropReaders(key: string): void {
  const pages = stagePages.get(key);
  for (const [files, kept] of [...(pages?.readers ?? [])]) {
    if (pages) {
      closeReader(pages, files, kept);
    }
  }
}

/** A context just opened on `pages`, closed again when they were let go of while it opened: no page is left on a listener that has stopped. */
async function stillOpen(
  pages: StagePages,
  context: BrowserContext
): Promise<BrowserContext> {
  if (pages.closed) {
    await closeContext(context);
    throw new Error(words.readerGone);
  }
  return context;
}

/** Each kept reader of stage `key` no read has asked for in `idleMs` closed: the stage's own idle time (stage.ts `watch`). */
export function idleReaders(key: string, idleMs: number): void {
  const pages = stagePages.get(key);
  if (!pages) {
    return;
  }
  for (const [files, kept] of pages.readers) {
    if (Date.now() - kept.readAt > idleMs) {
      closeReader(pages, files, kept);
    }
  }
  letGoIfIdle(key, pages);
}

/** The kept reader of `files`, drawn in `directions`, on `pages`: the one open, or a new one when none is or the one there closed. */
async function keptReader(
  pages: StagePages,
  files: string[],
  directions: RenderAsk["directions"],
  sandbox: boolean
): Promise<KeptReader> {
  if (pages.closed) {
    throw new Error(words.readerGone);
  }
  const key = [...files, JSON.stringify(directions ?? [])].join("\n");
  const had = pages.readers.get(key);
  if (had && !had.closed && !had.page.isClosed()) {
    return had;
  }
  if (had) {
    closeReader(pages, key, had);
  }
  const context = await stillOpen(
    pages,
    await openContext(
      { viewport: VIEWPORT, colorScheme: "light", hasTouch: false },
      sandbox
    )
  );
  const page = await context.newPage().catch(async (error: unknown) => {
    await closeContext(context);
    throw error;
  });
  const kept: KeptReader = {
    closed: false,
    context,
    files,
    key,
    page,
    readAt: Date.now(),
    gone: Promise.resolve(),
    loaded: Promise.resolve(),
  };
  // A page that did not load is closed and forgotten: the next read opens
  // another. Its load has no time of its own: the read waiting on it lets
  // it go once the page goes quiet ({@link loadedLive}).
  kept.loaded = gotoCanvas(
    page,
    pageUrl(pages.origin, { files, directions })
  ).catch((error: unknown) => {
    closeReader(pages, key, kept);
    throw error;
  });
  pages.readers.set(key, kept);
  // A page that ends on its own (Chromium's crash, its browser gone) is forgotten: the next read opens another.
  page.on("close", () => closeReader(pages, key, kept));
  return kept;
}

/**
 * The Vite server of a stage's toolchain, as its host says it (host.ts
 * `sayRestarts`): it starts itself again on a config or env file's change,
 * and refuses every connection from the old server's close until the new one
 * listens, its process and its stage well throughout.
 */
export interface ViteServer {
  /** How many times it has begun to start again. */
  begun: number;
  /** Closed while it starts again. */
  readonly serving: Latch.Latch;
}

/** A stage's Vite server that has not started again yet. */
export const newViteServer = (): ViteServer => ({
  begun: 0,
  serving: Latch.makeUnsafe(true),
});

/** `ask`, a read of the stage served by `vite`, made once it serves; one that failed while it started again is made again, on the server as it is then. */
export const acrossRestarts = <A, E>(
  vite: ViteServer,
  ask: Effect.Effect<A, E>
): Effect.Effect<A, E> =>
  Effect.gen(function* () {
    yield* vite.serving.await;
    const { begun } = vite;
    return yield* ask.pipe(
      Effect.catch((error) =>
        vite.begun === begun ? Effect.fail(error) : acrossRestarts(vite, ask)
      )
    );
  });

/**
 * `page` loaded at `url`, its entry run: a document whose entry never came
 * (the stage went away between the two) draws nothing and says nothing, so
 * it fails here in words, never as a page gone quiet.
 */
async function gotoCanvas(page: Page, url: string): Promise<void> {
  await page.goto(url, { timeout: 0 });
  if (!(await page.evaluate(setNow, LISTENING))) {
    throw new Error(words.notLoaded);
  }
}

/** The stage's report of `files`, as it keeps it now, and the problems it keeps with it. */
async function stageReport(
  origin: string,
  files: readonly string[],
  directions: RenderAsk["directions"],
  /** The width and scheme its frames are drawn at (core `viewDrawnKey`); "" for a read that names neither. */
  view = ""
): Promise<{ errors: StageError[]; report: RenderReport }> {
  const query = new URLSearchParams(
    files.map((file): [string, string] => ["file", file])
  );
  const drawnIn = directionsDrawnKey(directions);
  if (drawnIn) {
    query.set(REPORT_DIRECTIONS_PARAM, drawnIn);
  }
  if (view) {
    query.set(REPORT_VIEW_PARAM, view);
  }
  const answer = await fetch(`${origin}${REPORT_PATH}?${query}`);
  if (!answer.ok) {
    throw new Error(`The stage did not answer its report (${answer.status}).`);
  }
  const { errors, ...report } = ReportAnswerSchema.parse(await answer.json());
  return { errors, report };
}

/**
 * The kept reader's page loaded, waited on while it shows life
 * ({@link pageLive}): one that went quiet first is closed, the next read
 * opening another; one closed under it fails as gone.
 */
async function loadedLive(
  pages: StagePages,
  kept: KeptReader,
  asker: AbortSignal
): Promise<void> {
  const loaded = await pageLive(kept.page, asker, () => kept.loaded).catch(
    (error: unknown) => {
      throw kept.closed ? new Error(words.readerGone) : error;
    }
  );
  if (loaded.kind === "unanswered") {
    closeReader(pages, kept.key, kept);
    throw new Error(
      loaded.reason === "dead" ? words.readerGone : words.notLoaded
    );
  }
}

/**
 * The report of `files` once their kept reader has read them as they
 * stand: the stage's report, read every {@link POLL_MS}, until it owes no
 * read of them (core `readerOwed`), waited on while the page shows life
 * ({@link pageLive}); a page gone quiet, or a read its asker let go,
 * answers as far as it got. A file it owes that the page is not drawing (a
 * save the page is yet to hear of, or a load that failed) is asked of the
 * page at once, once for each content of it. Fails when the page closes
 * under it.
 */
async function readKept(
  pages: StagePages,
  { files, directions }: Pick<RenderAsk, "directions" | "files">,
  sandbox: boolean,
  asker: AbortSignal
): Promise<Rendered> {
  const kept = await keptReader(pages, files, directions, sandbox);
  kept.readAt = Date.now();
  await loadedLive(pages, kept, asker);
  const { page } = kept;
  /** The content of each file last asked of the page, by its hash. */
  const asked = new Map<string, string>();
  let { errors, report } = await stageReport(pages.origin, files, directions);
  let said: SweepRead | null = null;
  let looks = 0;
  /** The report and the sweep as the last look read them: a look that reads them otherwise is the page's sign of life. */
  let lastRead = "";
  /** The wait's sign of life, once the wait below has begun. */
  let alive: () => void = () => undefined;
  const heardMove = (): void => {
    const read = JSON.stringify([report, said]);
    if (read !== lastRead) {
      lastRead = read;
      alive();
    }
  };
  // One look: what the page is drawing, then the report (the first look has it); done once that owes nothing, else each file it owes asked of the page. In that order: a file the page had done with and the report owes after was saved since, never one whose draw came between the two.
  const look = fromPromise(async (): Promise<boolean> => {
    if (looks === 0 && readerOwed(report, directions).length === 0) {
      return true;
    }
    looks += 1;
    if (kept.closed) {
      throw new Error(words.readerGone);
    }
    const now = await runPromise(sweepOf(page));
    if (now !== "stopped") {
      said = now;
    }
    ({ errors, report } = await stageReport(pages.origin, files, directions));
    const owed = readerOwed(report, directions);
    if (owed.length === 0) {
      return true;
    }
    heardMove();
    // A page that has yet to boot sweeps them all.
    const drawing = new Set(
      now === null || now === "stopped" ? files : now.drawing
    );
    const hashOf = (file: string): string =>
      report.sections.find((one) => one.file === file)?.hash ?? "";
    const idle = owed.filter(
      (file) => !drawing.has(file) && asked.get(file) !== hashOf(file)
    );
    if (idle.length > 0) {
      for (const file of idle) {
        asked.set(file, hashOf(file));
      }
      await page.evaluate(drawNow, idle).catch((error: unknown) => {
        throw kept.closed ? new Error(words.readerGone) : error;
      });
    }
    return false;
  });
  // Waited on while the page shows life or the stage's report moves: one
  // that went quiet, or a read its asker let go, says how far it got.
  const waited = await unlessLetGo(
    asker,
    pageLive(page, asker, (signal, heard) => {
      alive = heard;
      return runPromise(
        lookUntil(
          { every: Duration.millis(POLL_MS), until: (done: boolean) => done },
          look
        ).pipe(
          Effect.andThen(() =>
            readerOwed(report, directions).length === 0
              ? Effect.succeed(null)
              : firstStories(page)
          )
        ),
        { signal }
      );
    })
  );
  const firsts = waited?.kind === "answered" ? waited.value : null;
  if (kept.closed) {
    throw new Error(words.readerGone);
  }
  const owed = new Set(readerOwed(report, directions));
  if (owed.size === 0) {
    return { errors, report, undrawn: [] };
  }
  return {
    errors,
    report,
    undrawn: files
      .filter((file) => owed.has(file))
      .map((file) => ({
        file,
        at: said?.sweepAt?.file === file ? said.sweepAt : null,
        asked: true,
        first: firsts?.[file] ?? null,
      })),
    ...(firsts ? {} : ({ plansUnread: true } as const)),
  };
}

/** `page` loaded at `url`, waited on while it shows life ({@link pageLive}); one gone quiet first, or closed, fails in words. */
async function gotoLive(
  page: Page,
  url: string,
  asker: AbortSignal
): Promise<void> {
  const loaded = await pageLive(page, asker, (signal) =>
    untilLetGo(signal, gotoCanvas(page, url))
  );
  if (loaded.kind === "unanswered") {
    throw new Error(
      loaded.reason === "dead" ? words.readerGone : words.notLoaded
    );
  }
}

/** State `key` posed for its picture (frame-picture.ts `poseState`), waited on while its page shows life; one gone quiet first, or closed, fails in words. */
async function posedLive(
  page: Page,
  key: string,
  asker: AbortSignal
): Promise<void> {
  const posed = await pageLive(page, asker, (signal) =>
    poseState(page, key, signal)
  );
  if (posed.kind === "unanswered") {
    throw new Error(
      posed.reason === "dead" ? words.readerGone : words.unsettled(key)
    );
  }
}

/** The parts of state `story` posed at `key` as Compare matches them, read off it as it stands: what a panel's Compare reads against its live drawing. */
async function partsOf(page: Page, key: string, story: string) {
  const parts = await page.evaluate(partsNow, key);
  if (!parts) {
    throw new Error(words.partsUnread(story));
  }
  return parts;
}

/** The piece of state `story`, posed at `key`, that `ask` names; refused in words where it names none, or several. */
async function partOf(page: Page, key: string, story: string, ask: PartAsk) {
  const part = await page.evaluate(partNow, [key, ask] as const);
  if (!part) {
    throw new Error(words.pageOlder(story, "part"));
  }
  if ("refused" in part) {
    throw new Error(part.refused);
  }
  return part;
}

/** A picture on a sheet, at its own size, as an `img`. */
const pictureHtml = ({
  clip,
  png,
}: {
  clip: { h: number; w: number };
  png: Buffer;
}): string =>
  `<img width="${clip.w}" height="${clip.h}" src="data:image/png;base64,${png.toString("base64")}">`;

/** `figures`, each a `<figure>`, laid out on a page of their own beside `page` and pictured whole: across `window` and on, or in one row whatever its width. */
async function sheetOf(
  page: Page,
  figures: readonly string[],
  window: { height: number; width: number },
  row: boolean
): Promise<Buffer> {
  const sheet = await page.context().newPage();
  await sheet.setViewportSize(window);
  await sheet.setContent(
    `<!doctype html><style>body { margin: 0; padding: ${SHEET_GAP}px; box-sizing: border-box; ${row ? "inline-size: max-content" : "inline-size: 100vw; min-inline-size: min-content; flex-wrap: wrap"}; display: flex; align-items: start; gap: ${SHEET_GAP}px; font: 13px/18px system-ui, sans-serif; background: #fff; color: #000 } figure { margin: 0; display: grid; gap: 8px } img { outline: 1px solid #0002 } p { margin: 0; max-inline-size: 60ch }</style>${figures.join("")}`
  );
  return await sheet.locator("body").screenshot();
}

/** The box round `boxes`; null where none stands. */
const boxOver = (boxes: readonly (LayoutBox | null)[]): LayoutBox | null => {
  const stand = boxes.filter((one) => one !== null);
  if (stand.length === 0) {
    return null;
  }
  const x = Math.min(...stand.map((one) => one.x));
  const y = Math.min(...stand.map((one) => one.y));
  return {
    x,
    y,
    w: Math.max(...stand.map((one) => one.x + one.w)) - x,
    h: Math.max(...stand.map((one) => one.y + one.h)) - y,
  };
};

/**
 * The motion of `state`, posed at `key`, as a strip (core `StripRead`): run
 * again and read by the page, then held at each point asked and pictured,
 * its part's box over the whole run the cut where it names one, laid in one
 * row with each point's time under it. The state's own picture where nothing
 * moves.
 */
async function stripOf(
  page: Page,
  key: string,
  state: NonNullable<RenderAsk["state"]>,
  asker: AbortSignal
): Promise<{ part?: PartStood; png: Buffer; strip: StripRead }> {
  const ran = await pageLive(page, asker, () => page.evaluate(stripNow, key));
  const run = ran.kind === "answered" ? ran.value : null;
  if (!run) {
    throw new Error(words.pageOlder(state.story, "strip"));
  }
  if ("refused" in run) {
    throw new Error(run.refused);
  }
  const part =
    state.part === undefined
      ? undefined
      : await partOf(page, key, state.story, state.part);
  const points = (state.strip ?? []).map((one) =>
    Math.round((run.length * one) / 100)
  );
  const standAt = async (t: number): Promise<StripStand> => {
    const stood = await page.evaluate(standNow, [key, t] as const);
    if (!stood) {
      throw new Error(words.unsettled(key));
    }
    return stood;
  };
  if (run.clips.length === 0) {
    const { png } = await statePicture(page, key, part?.box);
    return { ...(part ? { part } : {}), png, strip: { ...run, points: [] } };
  }
  // Each point read once for the room the widest of them needs and its part's box over the run, then pictured in it.
  const stood: StripStand[] = [];
  for (const t of points) {
    stood.push(await standAt(t));
  }
  await roomMade(
    page,
    key,
    {
      w: Math.max(...stood.map((one) => one.lacks.w)),
      h: Math.max(...stood.map((one) => one.lacks.h)),
    },
    asker
  );
  const cut = part
    ? boxOver([...stood.map((one) => one.part), part.box])
    : null;
  const figures: string[] = [];
  for (const t of points) {
    await standAt(t);
    figures.push(
      `<figure>${pictureHtml(await statePicture(page, key, cut))}<figcaption>${t} ms</figcaption></figure>`
    );
  }
  return {
    ...(part ? { part } : {}),
    png: await sheetOf(page, figures, VIEWPORT, true),
    strip: {
      ...run,
      clips: run.clips.map((clip, at) => ({
        ...clip,
        values: clip.values.map(({ property }, which) => ({
          property,
          at: stood.map((one) => one.values[at]?.[which] ?? ""),
        })),
      })),
      points,
    },
  };
}

/** The space round each picture on a sheet, px, and between two. */
const SHEET_GAP = 24;

/**
 * Every story of `report` at rest on one sheet: each posed and pictured as
 * a state is (frame-picture.ts), cut to what it draws, and laid by its name
 * after the one before it, as many across as `window` holds. One that can't
 * be pictured says why in its place. As far as it got once `asker` lets the
 * read go; the page as it stands where no story is drawn (its states files'
 * faults, on their cards).
 */
async function sheetPicture(
  page: Page,
  report: RenderReport,
  window: { height: number; width: number },
  asker: AbortSignal
): Promise<Buffer> {
  const figures: string[] = [];
  for (const { file, frames } of report.sections) {
    for (const { direction, interaction, label, state, story } of frames) {
      if (interaction !== "rest" || state === "unseen" || asker.aborted) {
        continue;
      }
      // The window one before it grew for its picture, put back.
      await page.setViewportSize(window);
      const shown = await (async () => {
        const key = await findState(
          page,
          fileStoryRef(file, story),
          "rest",
          direction ?? null
        );
        await posedLive(page, key, asker);
        return pictureHtml(await statePicture(page, key));
      })().catch(
        (error: unknown) =>
          `<p>${Bun.escapeHTML(error instanceof Error ? error.message : String(error))}</p>`
      );
      const name = [label ?? story, direction].filter(Boolean).join(", ");
      figures.push(
        `<figure><figcaption>${Bun.escapeHTML(name)}</figcaption>${shown}</figure>`
      );
    }
  }
  if (figures.length === 0) {
    return await page.screenshot();
  }
  return await sheetOf(page, figures, window, false);
}

/**
 * What `ask` reads of `state` on `page`, its section drawn: its motion as a
 * strip, the part it names, its alignment guides, its parts, and its
 * picture where any of them or `png` takes one. Nothing where the state is
 * drawn for its report alone.
 */
async function stateAsked(
  page: Page,
  ask: RenderAsk,
  state: NonNullable<RenderAsk["state"]>,
  asker: AbortSignal
): Promise<Omit<Rendered, "report" | "undrawn">> {
  const pictured = !!(ask.png || ask.layout || ask.parts);
  if (!(pictured || state.strip) && state.part === undefined) {
    return {};
  }
  const key = await findState(
    page,
    state.story,
    state.interaction,
    state.direction ?? null
  );
  await posedLive(page, key, asker);
  if (state.strip) {
    const { png, ...strip } = await stripOf(page, key, state, asker);
    return { ...strip, png: png.toString("base64") };
  }
  const part =
    state.part === undefined
      ? undefined
      : await partOf(page, key, state.story, state.part);
  const named = part ? { part } : {};
  if (!pictured) {
    return named;
  }
  // The guides laid over the state as it stands posed, so the picture shows what the read says.
  const layout = ask.layout ? await page.evaluate(layoutNow, key) : null;
  if (ask.layout && !layout) {
    throw new Error(words.layoutUnread(state.story));
  }
  const parts = ask.parts ? await partsOf(page, key, state.story) : null;
  const { clip, png, read } = await statePicture(page, key, part?.box);
  return {
    ...named,
    ...(layout ? { layout } : {}),
    ...(parts
      ? { parts, pictured: { w: clip.w, h: clip.h, start: read.start } }
      : {}),
    png: png.toString("base64"),
  };
}

/**
 * A state's picture, the stage's in view, or a measured move: drawn on a
 * page of its own in the shared browser at the state's scheme and width,
 * its section read as a kept reader reads it, then posed; closed once it
 * answers.
 */
async function drawAsked(
  pages: StagePages,
  ask: RenderAsk,
  sandbox: boolean,
  asker: AbortSignal
): Promise<Rendered> {
  const opened = browserFor(ask.state?.width);
  const context = await stillOpen(
    pages,
    await openContext(
      {
        viewport: opened.viewport,
        deviceScaleFactor: scaleFor(ask),
        colorScheme: ask.state?.scheme ?? "light",
        // Chromium's touch emulation (CDP `Emulation.setTouchEmulationEnabled`): `(pointer: coarse)` and `(hover: none)` hold, measured.
        hasTouch: opened.touch,
      },
      sandbox
    )
  );
  try {
    const page = await context.newPage();
    await gotoLive(page, pageUrl(pages.origin, ask), asker);
    const { swept, firsts } = await sweepUntil(page, asker);
    const { state } = ask;
    const done = !!swept?.swept && swept.reports > 0;
    // A state's picture needs its section drawn: with none, the read says where it stood and what to do instead.
    if (state && !done) {
      throw new Error(words.stateUndrawn(state.story, swept?.sweepAt ?? null));
    }
    if (done) {
      await page.waitForTimeout(SETTLE_MS);
    }
    const drawn = new Set(swept?.drawn ?? []);
    const unread = firsts ? {} : ({ plansUnread: true } as const);
    const undrawn: SectionUndrawn[] = ask.files
      .filter((file) => !drawn.has(file))
      .map((file) => ({
        file,
        at: swept?.sweepAt?.file === file ? swept.sweepAt : null,
        asked: swept?.sweeps.includes(file) ?? true,
        first: firsts?.[file] ?? null,
      }));
    // The stage's report: every section as its last draw left it, the ones this read drew and the ones it did not.
    const { errors, report } = await stageReport(
      pages.origin,
      ask.files,
      ask.directions,
      viewAskedKey(ask)
    );
    if (ask.measure) {
      const browser = context.browser();
      if (!browser) {
        throw new Error(words.readerGone);
      }
      return {
        errors,
        report,
        undrawn,
        ...unread,
        measured: await measured(browser, page, ask, {
          firsts,
          // Its asker's: a measurement let go answers the repeats it ran, its report already read.
          signal: asker,
          window: [opened.viewport.width, opened.viewport.height],
        }),
      };
    }
    if (!state) {
      const png = await sheetPicture(page, report, opened.viewport, asker);
      return {
        errors,
        report,
        undrawn,
        ...unread,
        png: png.toString("base64"),
      };
    }
    return {
      errors,
      report,
      undrawn,
      ...unread,
      ...(await stateAsked(page, ask, state, asker)),
    };
  } finally {
    await closeContext(context);
  }
}

/**
 * The canvas of `ask.files` read on the stage keyed `key` (stage.ts
 * `Stage.key`), reached at `reached` (a unix socket, or `"host"` with the
 * stage's own `port`), in the machine's Chromium: a plain read answers the
 * stage's report once the canvas's kept reader has read the files as they
 * stand; a picture, a state's or the stage's in view, or a measured move
 * is drawn on a page of its own (with `layout`, the state's alignment
 * guides laid over its picture and their read beside it). A read Vite's own
 * restart cut is made again ({@link acrossRestarts}).
 */
export async function renderCanvas(
  key: string,
  reached: string,
  port: number,
  ask: RenderAsk,
  /** Its asker's: aborts once the hub lets the read go, which answers what it drew by then. */
  signal: AbortSignal,
  vite: ViteServer,
  /** Chromium's own sandbox: the daemon's rule ({@link chromiumSandboxed}) unless the caller knows its own. */
  sandbox = chromiumSandboxed()
): Promise<Rendered> {
  const pages = pagesOf(key, reached, port);
  pages.using += 1;
  try {
    return await runPromise(
      acrossRestarts(
        vite,
        fromPromise(() =>
          ask.state || ask.png || ask.measure
            ? drawAsked(pages, ask, sandbox, signal)
            : readKept(pages, ask, sandbox, signal)
        )
      )
    );
  } finally {
    pages.using -= 1;
    letGoIfIdle(key, pages);
  }
}

/* --- A build's stories measured ------------------------------------------ */

/** How many of a build's stories are drawn at once to be measured. Our call: the machine's other work goes on beside it. */
const MEASURED_AT_ONCE = 4;
/** How long one story has to say its size. Our call: past a whole-shell story's draw on a slow machine. */
const MEASURE_MS = 20_000;
/** How long a story's size must stand unchanged before it is taken. Our call: past a crop that follows an element arriving a frame later. */
const STILL_MS = 400;

/** Where a build is measured from: its page, its files by name (stage-build.ts `builtServer`), and the address they are named under (core `builtFilesBase`). */
export interface BuildToMeasure {
  base: string;
  document: string;
  serves: (name: string) => Promise<Response | undefined>;
}

/** What a story came to as it was read: its size, or what it threw. */
export type StoryRead = BuiltSize | { threw: string };

/** A story to measure: named by its states file, laid out `width` px wide. */
export interface StoryToMeasure {
  file: string;
  story: string;
  width: number;
}

/**
 * The size each of `stories` draws at in build `build`, in its own window,
 * cropped (core stage-build.ts `BuiltSizes`): its page served on the
 * daemon's loopback for the time it takes, each story opened alone at the
 * address its Preview frames (core `builtUrl`), in a window as wide as it and
 * as tall as that width's screen, in the shared Chromium, and its shape at
 * rest read as a Preview hears it (core `CANVAS_EMBED_SIZE`). One that
 * threw is answered with what it threw; one that says no shape within
 * {@link MEASURE_MS}, or whose crop names nothing it draws, is left out. Fails, with why, where no Chromium
 * on the machine starts.
 */
export async function measureBuilt(
  build: BuildToMeasure,
  stories: StoryToMeasure[],
  sandbox = chromiumSandboxed()
): Promise<Map<string, StoryRead>> {
  const sizes = new Map<string, StoryRead>();
  if (stories.length === 0) {
    return sizes;
  }
  // Before the server: with no Chromium to start this throws, and a server
  // already up would listen on with nothing to stop it.
  const context = await openContext(
    { viewport: { width: 1600, height: 1000 } },
    sandbox
  );
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      const { pathname } = new URL(request.url);
      if (pathname.startsWith(BUILT_PATH) && !pathname.startsWith(build.base)) {
        return new Response(build.document, {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      const file = pathname.startsWith(build.base)
        ? await build.serves(
            decodeURIComponent(pathname.slice(build.base.length))
          )
        : undefined;
      return file ?? new Response("Not found", { status: 404 });
    },
  });
  try {
    await runPromise(
      Effect.forEach(
        stories,
        (one) =>
          Effect.promise(() =>
            measureOne(context, server.port ?? 0, build.document, one).then(
              (size) => {
                if (size) {
                  sizes.set(`${one.file}\n${one.story}`, size);
                }
              }
            )
          ),
        { concurrency: MEASURED_AT_ONCE, discard: true }
      )
    );
  } finally {
    server.stop(true);
    await closeContext(context);
  }
  return sizes;
}

/** What the scripts of the story `page` draws put in its document, served as `served`, that hits any element there is (core `BuiltSize.restyles`), read by the reader its build's own stylesheets are (stage-host css-reach.ts). */
async function restylesOf(page: Page, served: string): Promise<string> {
  const rules = await page.evaluate(rulesMade, served);
  if (rules.length === 0) {
    return "";
  }
  const { hashOfReaching } = await import("./stage-host/css-reach");
  return hashOfReaching(rules, (text) =>
    new Bun.CryptoHasher("sha256").update(text).digest("hex").slice(0, 16)
  );
}

/** Typed beside a story: every letter and digit, a space and the marks a note is written with, each a key some shortcut takes. */
const TYPED = "the quick brown fox jumps over a lazy dog 1234567890 /?.,-";

/**
 * Whether what the person types in a field beside the story `page` draws
 * arrives whole (core `BuiltSize.typable`): the field pressed, typed in,
 * Return and one key more, by the browser's own input; the focus still on it.
 * Read once the story's size is, on a page that is closed after.
 */
async function typedBeside(page: Page): Promise<boolean> {
  try {
    const at = await page.evaluate(fieldBeside);
    if (!at) {
      return false;
    }
    await page.mouse.click(at.x, at.y);
    await page.keyboard.type(TYPED);
    await page.keyboard.press("Enter");
    await page.keyboard.type("1");
    const { clips, text } = await page.evaluate(fieldHolds);
    return clips && text === `${TYPED}\n1`;
  } catch {
    // A key took the page elsewhere.
    return false;
  }
}

/** One story's size at rest, as its own Preview page says it, whether its window places something of it, and whether the person can type beside it; what it threw, where it did; null where it says none in time. */
async function measureOne(
  context: BrowserContext,
  port: number,
  /** The build's page as it is served. */
  served: string,
  { file, story, width }: StoryToMeasure
): Promise<StoryRead | null> {
  const page = await context.newPage();
  try {
    let tall = screenHeight(width);
    await page.setViewportSize({ width, height: tall });
    // A Preview's page tells the page holding it its shape; opened on its own, that is itself.
    await page.addInitScript(hearShapes, {
      failed: CANVAS_EMBED_FAILED,
      size: CANVAS_EMBED_SIZE,
    });
    await page.goto(
      builtUrl(`http://127.0.0.1:${port}`, "measured", [story], {
        stories: [fileStoryRef(file, story)],
        width,
      })
    );
    const end = performance.now() + MEASURE_MS;
    for (;;) {
      const said = await page.waitForFunction(
        shapeStill,
        { stillMs: STILL_MS, tall },
        { timeout: Math.max(1, end - performance.now()), polling: 100 }
      );
      const shape = await said.jsonValue();
      if (!shape || "threw" in shape) {
        return shape?.threw ? shape : null;
      }
      // Taller than its screen, its Preview's window is as tall as it: read again as it stands in that.
      if (shape.height <= tall) {
        return {
          floats: shape.floats,
          h: shape.height,
          // Ahead of the typing, whose keys a story may answer.
          restyles: await restylesOf(page, served),
          typable: await typedBeside(page),
          w: shape.width,
        };
      }
      tall = shape.height;
      await page.setViewportSize({ width, height: tall });
    }
  } catch {
    return null;
  } finally {
    await page.close().catch(() => undefined);
  }
}
