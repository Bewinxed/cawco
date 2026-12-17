/**
 * The design graph page (design graph §2–3): the page a stage serves
 * at `CANVAS_PATH`. What every page of it shares lives here: each states
 * file's section and its module (loaded, failed, loaded again as it is
 * edited), the CSS rewritten so a forced interaction reaches the project's
 * rules, and the sheet told to the pane's inspector. The render report is
 * read and posted by the stage's own page alone (`by=stage`, its entry
 * reader.ts with rig.ts): {@link boot} is every other page's, which draws
 * and reads nothing for the report, so no read runs in a page a person
 * uses.
 *
 * What a page draws, the stage draws (stage.ts), every story as a
 * drawing: for a person's panel and the stage's own render (`by=panel`,
 * the default, and `by=stage`) the one live instance of the state the
 * panel keeps, the design graph's stage; for a decision page's Preview and
 * the panel map's live card (`by=embed`, `by=map`) each story it names, a
 * drawing in a column.
 *
 * Every drawing is live DOM that the browser itself draws, in a width's
 * document (frame-doc.ts): an iframe of the page's own origin as wide as
 * the width it is drawn at and as tall as that width's screen, so a story
 * lays itself out against a real viewport, as it does in the app's
 * window. The page's code runs in the page and reaches into each width's
 * document; the app's styles and the story's modules load in that
 * document alone. Each {@link Page} is one width's document's: its
 * sections, their modules, its rewritten CSS and its HMR. The page holds
 * one per drawing it stands at its own width (the stage's, the rig's, each
 * width of a column). At the tens of drawings a states file holds, drawing
 * them costs nothing; measured on 2026-11-14, a page's cost is loading and
 * compiling its modules, and each width's document loads its own (measured
 * on 2026-12-13: 25 MB of heap and 0.55 s warm for a sheet of 658 modules,
 * 37 MB and 1.0 s for one of 1,403). If a page ever holds hundreds of live
 * drawings and scrolling or zooming it drops frames, look first at the
 * browser's HTML-in-Canvas (`chrome://flags/#canvas-draw-element`, on by
 * default from Chrome 157; Firefox, Safari and every iOS browser had none
 * then): the GPU draws the same live elements as textures while clicks and
 * typing still reach them, as github.com/berkantay/gpucanvas does for
 * 5,000 React screens. A renderer of our own (Dessn's WebGPU canvas,
 * x.com/eminimnim/status/2121249063576228036) is no answer here: its
 * drawing would no longer be the browser's.
 *
 * The stage's entry module hands {@link boot} (or reader.ts's) its root,
 * tokens and faces; everything else is read from the page's URL: `file`
 * per section, `spec` (core `CanvasSpec`), and `scheme`, `width`,
 * `motion`, `fit` and `by`; and from the plan the stage writes into the
 * page (core `SectionPlan`): each section's name and its stories, so a
 * section names itself before its module loads. Each width's document
 * hands its own loads (frame-doc.ts `FrameEntry`).
 */

import type { CanvasDial } from "@cawco/core/canvas-dial";
import { awaySaid } from "@cawco/core/page-wire";
import {
  CANVAS_PLAN_ID,
  type CanvasSpec,
  canvasSpecOf,
  MEASURE_PARAM,
  namedKept,
  type PageBy,
  type PageError,
  pageByOf,
  RENDER_STATE_PARAM,
  type Scheme,
  SECTION_BROKEN,
  SECTION_MENDED,
  SECTION_MISSING,
  SECTION_SWAPPED,
  SECTION_WRITTEN,
  type SectionPlan,
  type SheetOnPage,
  type SheetRead,
  type Story,
  type StoryThrew,
  sectionName,
  sectionPlansOf,
  storyRefOf,
  sweptFiles,
} from "@cawco/core/stage";
import { dialSetOf, type StageDials } from "@cawco/core/stage-graph";
import { graphWords } from "@cawco/core/words/graph";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import { openFrame } from "./frame-doc";
import { holdFocus } from "./held-focus";
import { holdPageScroll } from "./held-scroll";
import { fromRoot, pageError } from "./measure";
import { type OwnModules, ownModulesOf } from "./own";
import {
  type BodyWidth,
  type BootOptions,
  type Bridge,
  type CanvasState,
  type Column,
  type Csf,
  detailsOf,
  FORCED,
  fixingLine,
  type Mode,
  type Mounted,
  type MountSpec,
  moduleOf,
  nextTask,
  objectOf,
  type Page,
  paneAway,
  type Reader,
  type Ready,
  readCsf,
  type Section,
  type SectionFailure,
  type SectionModule,
  setPaneAway,
  type View,
  type WidthFrame,
  type WidthSlot,
} from "./page";
import { FRAME_CSS, PageStyle, WINDOW_INSET } from "./page-style";
import {
  allClass,
  emptyReach,
  forceMotion,
  type Rewrite,
  rewriteSheet,
} from "./pseudo";
import { onPageScheme, pageScheme } from "./scheme";
import { bootColumn, bootStage } from "./stage";
import "./window-events";

/** How long a section's failed import waits for the stage's words. Our call: Vite sends them before it answers the request. */
const STAGE_SAYS_MS = 1000;
/** How often a page whose import the stage never answered asks whether it answers again: Vite's client pings a restarted server each second (its `waitForSuccessfulPing`). */
const STAGE_PING_MS = 1000;

/**
 * Settles once the stage serving the page at `base` answers: Vite's own
 * ping, an HTTP ask with `Accept: text/x-vite-ping` that its server
 * answers 204 (`viteHMRPingMiddleware`) in front of every other route.
 */
async function stageAnswers(base: string): Promise<void> {
  for (;;) {
    const answered = await fetch(`${base}/`, {
      headers: { accept: "text/x-vite-ping" },
      cache: "no-store",
    }).then(
      (answer) => answer.ok,
      () => false
    );
    if (answered) {
      return;
    }
    await new Promise((done) => setTimeout(done, STAGE_PING_MS));
  }
}

/** A section module's address as an HMR update names it: `/@id/__x00__cawco:sheet/<the states file, encoded>.js`. */
const SECTION_PATH = /cawco:sheet\/([^?]+)\.js(?:\?|$)/u;

/** The states file (from the toolchain root) an update's module path is the section of; null for any other module. */
const sectionOfPath = (path: string): string | null => {
  const encoded = path.match(SECTION_PATH)?.[1];
  return encoded ? decodeURIComponent(encoded) : null;
};

/** The view the page's URL asks for: a render's (stage-render.ts), each width a device's screen. */
function viewAsked(params: URLSearchParams): View {
  const scheme = params.get("scheme");
  const width = params.get("width");
  const widths = width
    ? width
        .split(",")
        .map(Number)
        .filter((one) => one > 0)
    : [];
  return {
    scheme:
      scheme === "light" || scheme === "dark" || scheme === "both"
        ? scheme
        : "page",
    screen: "device",
    widths: widths.length > 0 ? widths : null,
    motion: params.get("motion") === "reduce" ? "reduce" : "on",
    fit: params.get("fit") === "1",
  };
}

/** Each states file's plan as the stage wrote it into the page; none when the page has no plan. */
const planOfPage = (): Record<string, SectionPlan> => {
  try {
    return sectionPlansOf(
      JSON.parse(document.getElementById(CANVAS_PLAN_ID)?.textContent ?? "{}")
    );
  } catch {
    return {};
  }
};

const specOf = (params: URLSearchParams): CanvasSpec => {
  try {
    return canvasSpecOf(JSON.parse(params.get("spec") ?? "{}"));
  } catch {
    return {};
  }
};

export const bridge = (): Bridge | undefined => window.cawco;

/**
 * Every animation-frame callback a window of the page asks for (the
 * canvas's own and each story's, in each width's document) held while the
 * page holding it says its pane is away (core `CANVAS_AWAY`), and asked
 * for once it is back: WebKit runs a frame's rAF at full rate under a pane
 * `content-visibility: hidden` puts away, and nothing in the frame can
 * tell it is skipped. A held callback is the one the page asked for, run
 * on the next frame it is seen: what a person sees is the same.
 *
 * And each window's document at rest while nobody can see it: its root
 * marked `data-offscreen` while its pane is away or none of it stands in
 * the top page's view (the implicit root of an observer in a frame), which
 * stops a dashboard canvas's loops as the dashboard stops its own
 * scrolled out of view (its design.css: `:where([data-offscreen]) .loops`
 * carries no animation; motion/rest.ts). WebKit renders every frame of the
 * page it shares a process with, whatever stands in view: a decision page
 * of 33 Previews, untouched, held its web process at 23% of a core, its
 * frames' loops (9 spinners and skeleton pulses, all in frames scrolled
 * away) the only thing running (canvas-cost `page`, its census), and at
 * 2% held here (56,310 ms of CPU over 240 s, then 5,130); Chromium draws
 * no cross-origin frame out of view.
 */
class AwayHolds {
  /** Each window's held callbacks again, as its pane comes back. */
  readonly #backs = new Set<() => void>();
  /** Each window's root marked again, as its pane goes or comes. */
  readonly #rests = new Set<() => void>();

  constructor() {
    addEventListener("message", (event) => {
      const said =
        event.source === window.parent ? awaySaid(event.data) : undefined;
      if (said === undefined) {
        return;
      }
      setPaneAway(said);
      for (const rest of this.#rests) {
        rest();
      }
      if (!said) {
        for (const back of this.#backs) {
          back();
        }
      }
    });
  }

  /** Window `win`'s frames held while the pane is away, and its root marked at rest. Once per window. */
  hold(win: Window & typeof globalThis): void {
    const ask = win.requestAnimationFrame.bind(win);
    const cancel = win.cancelAnimationFrame.bind(win);
    let unseen = false;
    const root = win.document.documentElement;
    const rest = () =>
      root.toggleAttribute("data-offscreen", paneAway() || unseen);
    this.#rests.add(rest);
    new win.IntersectionObserver(([entry]) => {
      unseen = !entry?.isIntersecting;
      rest();
    }).observe(root);
    /** Callbacks asked for while away, by the id the page was given (negative: none the browser gives). */
    const held = new Map<number, FrameRequestCallback>();
    /** A held callback asked for once back: the browser's id for it, by the page's. */
    const asked = new Map<number, number>();
    let last = 0;
    win.requestAnimationFrame = (callback) => {
      if (!paneAway()) {
        return ask(callback);
      }
      last -= 1;
      held.set(last, callback);
      return last;
    };
    win.cancelAnimationFrame = (id) => {
      if (held.delete(id)) {
        return;
      }
      const real = asked.get(id);
      asked.delete(id);
      cancel(real ?? id);
    };
    this.#backs.add(() => {
      for (const [id, callback] of held) {
        asked.set(
          id,
          ask((time) => {
            asked.delete(id);
            callback(time);
          })
        );
      }
      held.clear();
    });
  }
}

/** The states files a page sweeps as it opens, in order (page.ts `sweeps`): none on the panel's page in its frame. */
const sweepsOf = (
  by: PageBy,
  files: string[],
  plans: Parameters<typeof sweptFiles>[1],
  state: string | null
): string[] => {
  if (by === "stage") {
    return sweptFiles(files, plans, state);
  }
  // The panel's page, framed by its design graph, which asks for each file it needs; a page on its own sweeps them all.
  return by === "panel" && window.top !== window ? [] : files;
};

/** A page a person uses (the panel, a Preview, a map's card): it draws, and reads nothing for the report. */
export function boot(options: BootOptions): void {
  bootPage(options, null);
}

/** What the canvas page's pages share: its address, view and state, the dials and the pane's words, its errors and its own style. */
interface Shared {
  readonly base: string;
  readonly by: PageBy;
  /** The agent's dials as the panel turned them, set on every body. */
  dialArgs: Record<string, unknown>;
  dials: readonly CanvasDial[];
  readonly files: string[];
  readonly heard: (error: unknown) => void;
  readonly later: () => void;
  readonly options: BootOptions;
  /** The pane's live args, by `file|story`. */
  readonly overrides: Map<string, Record<string, unknown>>;
  readonly pageErrors: () => PageError[];
  readonly params: URLSearchParams;
  readonly plans: Record<string, SectionPlan>;
  readonly quietly: (promise: Promise<unknown>) => void;
  reader: Reader | null;
  readonly spec: CanvasSpec;
  readonly state: CanvasState;
  readonly style: PageStyle;
  readonly view: View;
}

/** A page of the canvas page and the mode it serves, as the page's own words reach every one. */
interface Served {
  /** Its mode once served; none before, and none on the rig's page, which its reader reads. */
  mode: Mode | null;
  readonly page: Page;
  /** Its document's sheets rewritten again for the motion the view now asks. */
  readonly remotion: () => void;
}

/**
 * The page: its pages, each a width's document's, the modes that draw in
 * them; `readerOf` the stage's own page's reader (reader.ts hands
 * rig.ts's), none on any other page.
 */
export function bootPage(
  options: BootOptions,
  readerOf: ((page: Page) => Reader) | null
): void {
  const away = new AwayHolds();
  away.hold(window);
  holdFocus(window);
  holdPageScroll(window);
  const params = new URLSearchParams(location.search);
  const files = params.getAll("file");
  const spec = specOf(params);
  const by = pageByOf(params);
  const view = viewAsked(params);
  const base = location.pathname.slice(
    0,
    Math.max(0, location.pathname.lastIndexOf("/@cawco/"))
  );
  const plans = planOfPage();
  const errors: PageError[] = [];
  /** How many of the page's errors were dropped, oldest first, past the 20 kept. */
  let errorsDropped = 0;
  const served: Served[] = [];

  /** A report soon: the stage's own page's reader posts one; no other page posts. */
  const later = () => shared.reader?.later();
  const heard = (error: unknown) => {
    errors.push(pageError(error, options.root, base));
    if (errors.length > 20) {
      errors.shift();
      errorsDropped += 1;
    }
    later();
  };
  /** A promise the page does not wait on: what it throws is a page error, never lost. */
  const quietly = (promise: Promise<unknown>) => {
    promise.catch(heard);
  };
  for (const one of window.__cawcoErrors ?? []) {
    heard(one.error);
  }
  window.__cawcoErrors = undefined;
  window.addEventListener("error", (event) =>
    heard(event.error ?? event.message)
  );
  window.addEventListener("unhandledrejection", (event) => heard(event.reason));

  const state: CanvasState = {
    files,
    view,
    report: null,
    reports: 0,
    swept: false,
    // The panel's page loads no states file up front: only the one its
    // design graph has in front, or reaches or compares into (stage.ts
    // `loadOne`). A whole screen is some 1,264 modules, so three directions
    // loaded as it opens tripled the first wait. The stage's own page
    // sweeps the files it is asked for; an embed and a map card load every one.
    sweeps: sweepsOf(by, files, plans, params.get(RENDER_STATE_PARAM)),
    sweepAt: null,
    drawn: [],
    setView: (next) => setView(next),
    loaded: () => [
      ...new Set(
        served.flatMap(({ page }) =>
          page.sections.filter((one) => one.loaded).map((one) => one.file)
        )
      ),
    ],
  };

  const shared: Shared = {
    base,
    by,
    dialArgs: {},
    dials: spec.dials ?? [],
    files,
    heard,
    later,
    options,
    overrides: new Map(),
    pageErrors: () =>
      errorsDropped > 0
        ? [
            ...errors,
            {
              message: stageRenderWords.andMore(errorsDropped, "errors"),
              file: null,
              line: null,
              column: null,
            },
          ]
        : [...errors],
    params,
    plans,
    quietly,
    reader: null,
    spec,
    state,
    style: new PageStyle({ tokens: options.tokens, faces: options.faces }),
    view,
  };

  /* --- The pane's words, through the overlay ----------------------------- */

  /**
   * The agent's dials as the panel turned them (core `StageDials`), the
   * whole set each time, each through every body's `update` of its arg; a
   * dial the set no longer holds goes back to as written (the story's own
   * arg). The page's dials are its address's spec's until the panel says
   * its own with their values, then the panel's: a new revision of the
   * artifact gives the panel a new spec but leaves this page loaded, so the
   * set travels with its values and the address's spec draws only the
   * first paint.
   */
  const applyDials = (turned: StageDials) => {
    shared.dials = turned.dials ?? shared.dials;
    const args = dialSetOf(shared.dials, turned.values);
    const back = Object.keys(shared.dialArgs).filter((name) => !(name in args));
    // The set the page draws already: nothing to set.
    if (JSON.stringify(args) === JSON.stringify(shared.dialArgs)) {
      return;
    }
    shared.dialArgs = args;
    for (const { mode } of served) {
      for (const { mounted, written } of mode?.bodies() ?? []) {
        mounted?.update({
          ...Object.fromEntries(back.map((name) => [name, written?.[name]])),
          ...args,
        });
      }
    }
    later();
  };

  window.addEventListener("cawco:story-args", (event) => {
    const { story, args } = event.detail ?? {};
    for (const { page, mode } of served) {
      for (const section of page.sections) {
        if (!(
          story && section.mod?.SHEET.stories.some((one) => one.name === story)
        )) {
          continue;
        }
        const key = `${section.file}|${story}`;
        if (args && typeof args === "object") {
          shared.overrides.set(key, args);
        } else {
          shared.overrides.delete(key);
        }
        mode?.overridden(section, story);
      }
    }
    dispatchEvent(new CustomEvent("cawco:hmr"));
    later();
  });
  // The pane's mode, as the overlay hears it (preview overlay/page.ts
  // `mode`): in Comment mode what the page marks of its own stays quiet,
  // since the comment target's tint is the one mark.
  window.addEventListener("cawco:mode", (event) => {
    const commenting = event.detail?.mode === "comment";
    for (const doc of [
      document,
      ...served.flatMap(({ page }) => (page.frame ? [page.frame.doc] : [])),
    ]) {
      doc.documentElement.toggleAttribute("data-cawco-commenting", commenting);
    }
  });
  window.addEventListener("cawco:story-select", (event) => {
    const story = event.detail?.story;
    const chosen = typeof story === "string" ? story : null;
    window.__cawcoSheetChosen = chosen;
    for (const { mode } of served) {
      mode?.selected(chosen);
    }
  });
  /** The view as it draws: the page's scheme as the scheme it stands in now. */
  const drawnView = () =>
    JSON.stringify({
      ...view,
      scheme: view.scheme === "page" ? pageScheme() : view.scheme,
    });
  /**
   * The pane's view: scheme, widths, motion. A view that draws as the page
   * already does redresses nothing and reads nothing again: the design
   * graph says its view to every page it loads (DesignGraph's view effect,
   * on `link.loads`), its scheme the dashboard's, which the page drew in
   * already as its own (`page`), so every load read every section twice,
   * the second read straight after the first.
   */
  const setView = (next: Partial<View>) => {
    const was = drawnView();
    const motionWas = view.motion;
    Object.assign(view, {
      ...(next.scheme ? { scheme: next.scheme } : {}),
      ...(next.screen ? { screen: next.screen } : {}),
      ...("widths" in next ? { widths: next.widths ?? null } : {}),
      ...(next.motion ? { motion: next.motion } : {}),
      ...(typeof next.fit === "boolean" ? { fit: next.fit } : {}),
    });
    if (drawnView() === was) {
      return;
    }
    for (const one of served) {
      if (view.motion !== motionWas) {
        one.remotion();
      }
      one.mode?.redressed();
    }
    later();
  };
  window.addEventListener("cawco:canvas-view", (event) => {
    setView(event.detail ?? {});
  });
  // The page's scheme turned (the host's theme, or the system's): every body drawn in it follows.
  onPageScheme(() => {
    for (const { mode } of served) {
      mode?.redressed();
    }
    later();
  });
  // A page let go of (not kept in the back-forward cache) closes its sections' runners.
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) {
      for (const { page } of served) {
        for (const section of page.sections) {
          quietly(section.own?.close() ?? Promise.resolve());
        }
      }
    }
  });

  /**
   * A page whose stories draw in a width's document opened in `holder`
   * (frame-doc.ts), as its last child: its sections, loaded into that
   * document as each is asked for, and its mode once one serves it.
   */
  const open = (holder: Element, title: string): Page => {
    const one = framePage(shared, holder, title, {
      applyDials,
      away: (win) => away.hold(win),
      mode: () => entry.mode,
    });
    const entry: Served = { ...one, mode: null };
    served.push(entry);
    entry.page.serve = (mode) => {
      entry.mode = mode;
    };
    return entry.page;
  };

  window.__cawcoCanvas = state;
  if (by === "embed" || by === "map") {
    bootColumn(open, { by, files, name: spec.name ?? null, plans, view });
    return;
  }
  if (by === "stage" && readerOf && params.get(MEASURE_PARAM) === "1") {
    // A page opened to measure a move sweeps its sections into the drawing's own width's document, where the move plays, and posts what it reads nothing for (stage.ts `shown`): the stage's render waits on that sweep (stage-render.ts `sweepUntil`).
    bootStage(open, null, (page) => {
      const reader = readerOf(page);
      shared.reader = reader;
      return reader;
    });
    return;
  }
  if (by === "stage" && readerOf) {
    // The stage's own page reads each states file for the report in a width's document of its own, held in the page but never seen (rig.ts), apart from the drawing a picture stands at.
    const rig = document.createElement("div");
    rig.className = "cawco-rig";
    rig.setAttribute("aria-hidden", "true");
    document.body.append(rig);
    const reads = open(rig, graphWords.drawingFrame);
    const reader = readerOf(reads);
    shared.reader = reader;
    reads.serve(readerMode(reader));
    bootStage(open, reads, null);
    quietly(reader.sweep());
    return;
  }
  bootStage(open, null, null);
}

/** What the rig's page answers its sections with: each shown or swapped in place, read for the report (rig.ts). */
const readerMode = (reader: Reader): Mode => ({
  bodies: () => [],
  failed: () => undefined,
  overridden: () => undefined,
  redressed: () => undefined,
  restyled: () => undefined,
  selected: () => undefined,
  shown: (section) => reader.read(section),
  swapped: (section) => reader.read(section),
  threw: () => undefined,
  updated: () => undefined,
});

/** What {@link bootPage} hands each page it opens. */
interface Opening {
  applyDials: (said: StageDials) => void;
  /** Window `win`'s frames held while the pane is away. */
  away: (win: Window & typeof globalThis) => void;
  /** The page's mode, once one serves it. */
  mode: () => Mode | null;
}

/**
 * One width's document's page: its sections loaded into that document, its
 * sheets rewritten as they come, its HMR heard, each story mounted there.
 */
function framePage(
  shared: Shared,
  holder: Element,
  title: string,
  opening: Opening
): Pick<Served, "page" | "remotion"> {
  const { base, by, files, heard, later, options, quietly, spec, view } =
    shared;
  const { root } = options;
  const { mode } = opening;
  const rewrite: Rewrite = { reach: emptyReach(), refused: new Set() };
  const sections: Section[] = files.map((file) => ({
    file,
    name: shared.plans[file]?.name ?? sectionName(null, null, file),
    failure: null,
    interactions: new Map(),
    loaded: false,
    moves: [],
    probes: new Map(),
  }));
  const sectionOf = (file: string) => sections.find((one) => one.file === file);
  /** Each section's newest ask of its whole sheet, by its file (`said`). */
  const sheetAsks = new Map<string, number>();
  let frame: WidthFrame | null = null;
  /**
   * The width's document, opened the first time a section is loaded into
   * it: a document loads its whole graph as it opens, so the stage's own
   * page opens its drawing's only once a picture asks for it, after the
   * rig's has read its states files, and a column's runs open one after
   * another; opened together, their thousand modules' preloads ran the
   * browser out of requests (`ERR_INSUFFICIENT_RESOURCES`).
   */
  const frameOpened = Promise.withResolvers<WidthFrame>();
  const ready = frameOpened.promise;
  let openAsked = false;
  const open = () => {
    if (openAsked) {
      return;
    }
    openAsked = true;
    openFrame(holder, title).then((one) => {
      frame = one;
      settle(one);
      frameOpened.resolve(one);
    }, frameOpened.reject);
  };
  // A width's document that never opened is every section's failure, said in each section's place.
  ready.catch(heard);

  /*
   * What the stage said of a module it couldn't serve: Vite's error, which
   * its server sends every page as it answers that request 500 (its
   * `logError`), here as the entry's `cawco:stage-error`. The browser's own
   * error for the failed import names only the URL ("Failed to fetch
   * dynamically imported module"), so a section that didn't load says the
   * stage's words.
   */
  let stageSaid: { at: number; failure: SectionFailure } | null = null;
  const stageHeard = new Set<() => void>();
  const saidSince = (since: number): SectionFailure | null =>
    stageSaid && stageSaid.at >= since ? stageSaid.failure : null;
  /** The stage's words for an import that began at `since` and failed: heard since, or within {@link STAGE_SAYS_MS}; null when it said none. */
  async function stageWords(since: number): Promise<SectionFailure | null> {
    if (!saidSince(since)) {
      await new Promise<void>((done) => {
        const finish = () => {
          clearTimeout(timer);
          stageHeard.delete(finish);
          done();
        };
        const timer = setTimeout(finish, STAGE_SAYS_MS);
        stageHeard.add(finish);
      });
    }
    return saidSince(since);
  }
  /** Why a section's import that began at `since` failed: the stage's words for it; else the page's own error. */
  async function loadFailure(
    error: unknown,
    since: number
  ): Promise<SectionFailure> {
    return (
      (await stageWords(since)) ?? {
        kind: "page",
        frame: null,
        error: pageError(error, root, base),
      }
    );
  }
  /**
   * `load`'s modules, loaded again once the stage answers when the stage
   * said nothing of their failure: a request it never answered (it was
   * starting again, or the page's way to it was let go) is no failure of
   * the section's, and the browser fetches a module that failed so again
   * (Chromium 159, measured: a second `import()` of a URL that answered 500
   * fetched it anew and loaded). A load the stage worded, or that fails again with
   * the stage answering, fails as it did. Vite's client reloads the page
   * once its server is back, which a load waiting here lets happen.
   */
  async function fromStage<T>(load: () => Promise<T>): Promise<T> {
    const since = performance.now();
    try {
      return await load();
    } catch (error) {
      if (await stageWords(since)) {
        throw error;
      }
      await stageAnswers(base);
      return await load();
    }
  }

  /*
   * What every story stands on (the app's global styles, the preview
   * file's decorators and parameters), loaded once into the width's
   * document as it opens, after the stage's words are heard there: a save
   * that broke one of them is every section's failure, said in each
   * section's place with the stage's words for it, and the page stays up.
   * Vite reloads the document on the next save that compiles (no module of
   * its graph accepts an edit to them), which draws it again.
   */
  let preview: { decorators?: unknown; parameters?: unknown } = {};
  const sharedLoaded: Promise<{ failure: SectionFailure } | null> = ready.then(
    async (opened) => {
      const since = performance.now();
      try {
        preview = await fromStage(() => opened.entry.shared());
        return null;
      } catch (error) {
        heard(error);
        return { failure: await loadFailure(error, since) };
      }
    },
    (error: unknown) => ({
      failure: {
        kind: "page" as const,
        frame: null,
        error: pageError(error, root, base),
      },
    })
  );

  /* --- The CSS: interaction states and motion, rewritten as sheets come -- */

  const sheetsNow = (): CSSStyleSheet[] =>
    frame ? [...frame.doc.styleSheets, ...frame.doc.adoptedStyleSheets] : [];
  /** A sheet the canvas writes for itself in the width's document: nothing of the project's. */
  const canvasOwned = (sheet: CSSStyleSheet) => {
    const node = sheet.ownerNode;
    return (
      !!node &&
      "dataset" in node &&
      "cawcoCanvas" in (node as HTMLElement).dataset
    );
  };
  const rewriteAll = () => {
    for (const sheet of sheetsNow()) {
      if (canvasOwned(sheet)) {
        continue;
      }
      // An embed draws each story at rest only: no state is forced in it,
      // so its sheets' state rules stay as written.
      if (by !== "embed") {
        rewriteSheet(sheet, rewrite);
      }
      // A sheet comes as the browser answers motion: only with motion reduced has it a condition to rewrite (setView rewrites and puts back every sheet's as the motion turns).
      if (view.motion === "reduce") {
        forceMotion(sheet, view.motion);
      }
    }
  };
  /** The project's page background and ink, as its body's rules write them: each body draws on them under its own scheme. */
  let pageGround: { background: string; color: string } | null = null;
  const groundOf = () => {
    if (pageGround) {
      return pageGround;
    }
    let background = "";
    let color = "";
    const visit = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (
          "selectorText" in rule &&
          "style" in rule &&
          BODY_RULE.test(String(rule.selectorText))
        ) {
          const { style } = rule as CSSStyleRule;
          background =
            style.getPropertyValue("background-color") ||
            style.getPropertyValue("background") ||
            background;
          color = style.getPropertyValue("color") || color;
        } else if ("cssRules" in rule && !("selectorText" in rule)) {
          visit((rule as CSSGroupingRule).cssRules);
        }
      }
    };
    for (const sheet of sheetsNow()) {
      try {
        visit(sheet.cssRules);
      } catch {
        // cross-origin: not read
      }
    }
    pageGround = {
      background: background || "Canvas",
      color: color || "CanvasText",
    };
    return pageGround;
  };

  /** Vite's words for a module it couldn't serve, heard in the width's document (host.ts `entryModule`), kept for the section whose import they answer. */
  function stageSays(err: WindowEventMap["cawco:stage-error"]["detail"]): void {
    if (!err?.message) {
      return;
    }
    const at = (err.loc?.file ?? err.id ?? "").split("?")[0] ?? "";
    const inRoot = at.startsWith(`${root}/`);
    stageSaid = {
      at: performance.now(),
      failure: {
        kind: err.pluginCode === SECTION_MISSING ? "missing" : "compile",
        frame: err.frame?.trim() || null,
        error: {
          message: err.message.trim(),
          file: inRoot ? fromRoot(at, root) : null,
          line: inRoot ? (err.loc?.line ?? null) : null,
          // Vite's (Rollup's) column is 0-based.
          column:
            inRoot && typeof err.loc?.column === "number"
              ? err.loc.column + 1
              : null,
        },
      },
    };
    for (const done of stageHeard) {
      done();
    }
  }

  /**
   * The width's document made the canvas's as it opens: the page's own
   * rules for what draws in it at its head, its focus, scroll and frames
   * held as the page's are, its own errors heard, its sheets rewritten as
   * they come, its script's ask of reduced motion answered as the view
   * says, and its HMR heard.
   */
  function settle(opened: WidthFrame): void {
    const { doc, win } = opened;
    const own = doc.createElement("style");
    own.dataset.cawcoCanvas = "";
    own.textContent = FRAME_CSS;
    doc.head.prepend(own);
    doc.documentElement.classList.add("cawco-frame-page");
    holdFocus(win);
    holdPageScroll(win);
    opening.away(win);
    for (const one of win.__cawcoErrors ?? []) {
      heard(one.error);
    }
    win.__cawcoErrors = undefined;
    win.addEventListener("error", (event) =>
      heard(event.error ?? event.message)
    );
    win.addEventListener("unhandledrejection", (event) => heard(event.reason));
    win.addEventListener("cawco:stage-error", (event) => {
      stageSays(event.detail);
    });

    let rewriting = false;
    /** A change that only adds a module preload on its turn (host.ts `graphPreloads`): it brings no sheet, so nothing is rewritten. */
    const preloadsOnly = (changes: MutationRecord[]) =>
      changes.every(
        (change) =>
          change.type === "childList" &&
          change.removedNodes.length === 0 &&
          [...change.addedNodes].every(
            (node) =>
              node.nodeName === "LINK" &&
              (node as HTMLLinkElement).rel === "modulepreload"
          )
      );
    // Rewritten in the next task, never in the microtask behind the
    // change: a sheet a component adds as it mounts (morph-text's) can come
    // in the flush behind a ResizeObserver delivery of the width's
    // document, and the canvas's answer there (its sheets rewritten, the
    // drawing laid out again on the page, `restyled`) resized boxes after
    // their depth was delivered: "ResizeObserver loop completed with
    // undelivered notifications" on the page at LimitPickerChecks'
    // ModelsOpen. A task runs once the frame's rendering is done.
    new win.MutationObserver((changes) => {
      if (rewriting || preloadsOnly(changes)) {
        return;
      }
      rewriting = true;
      nextTask().then(() => {
        rewriting = false;
        rewriteAll();
        pageGround = null;
        mode()?.restyled();
      });
    }).observe(doc.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    // A stylesheet's link loaded: its rules are rewritten. A module's
    // preload (host.ts `graphPreloads`) loads no sheet, and each of a
    // 665-module graph's would walk every rule of every sheet again.
    doc.addEventListener(
      "load",
      (event) => {
        const link = event.target as HTMLLinkElement | null;
        if (link?.nodeName === "LINK" && link.sheet) {
          rewriteAll();
        }
      },
      true
    );
    rewriteAll();

    answerMotion(win, view);
    hearUpdates(win);
  }

  /* --- Sections ----------------------------------------------------------- */

  /** The card a section whose module didn't load says so in: the error formula's line, then its error and where it threw under Show details. */
  function failedCard(section: Section, failure: SectionFailure): HTMLElement {
    const { error, frame: code, kind } = failure;
    const failed = document.createElement("div");
    failed.className = "cawco-section-failed cawco-ui";
    failed.dataset.cawcoFile = section.file;
    failed.setAttribute("role", "alert");
    const line = document.createElement("p");
    line.className = "cawco-section-failed-line";
    line.textContent = graphWords.sectionFailed[kind](section.name);
    const details = detailsOf(error.message);
    if (error.file) {
      // Its place on one line: the path gives way inside, its line and column never.
      const at = `:${error.line ?? 1}:${error.column ?? 1}`;
      const place = document.createElement("p");
      place.className = "cawco-section-failed-place";
      place.title = `${error.file}${at}`;
      const path = document.createElement("span");
      path.textContent = error.file;
      const lineColumn = document.createElement("span");
      lineColumn.textContent = at;
      place.append(path, lineColumn);
      details.append(place);
    }
    if (code) {
      const pre = document.createElement("pre");
      pre.className = "cawco-section-failed-frame";
      pre.textContent = code;
      details.append(pre);
    }
    failed.append(line, ...fixingLine(by, graphWords.agentTold), details);
    return failed;
  }

  const widthOf = (story: Story, slot: WidthSlot): BodyWidth =>
    slot === "own" ? (story.form?.width ?? null) : slot;

  /** A column's scheme: its own, or the page's (scheme.ts: the host's theme, else the system's). */
  const schemeOf = (column: Column): Scheme =>
    column.scheme === "page" ? pageScheme() : column.scheme;

  /** A story's CSF object (a function story is its `render`). */
  const csfOf = (mod: Record<string, unknown>, name: string): Csf | null =>
    readCsf(mod[name]);

  /** The args a story mounts with: the meta's, its own, the pane's live ones, then the dials'. */
  const ownArgsOf = (
    section: Section,
    name: string
  ): Record<string, unknown> => {
    const mod = moduleOf(section, name);
    return {
      ...readCsf(mod.default)?.args,
      ...csfOf(mod, name)?.args,
      ...(shared.overrides.get(`${section.file}|${name}`) ?? {}),
    };
  };
  const argsOf = (section: Section, name: string): Record<string, unknown> => ({
    ...ownArgsOf(section, name),
    ...shared.dialArgs,
  });

  /** What the adapter mounts for story `name` of `section`, with `args`. */
  function specFor(
    section: Section,
    name: string,
    args: Record<string, unknown>
  ): MountSpec {
    const mod = moduleOf(section, name);
    const meta = readCsf(mod.default) ?? {};
    const csf = csfOf(mod, name) ?? {};
    return {
      args,
      context: {
        args,
        id: name,
        name: csf.name ?? name,
        title: meta.title ?? section.file,
        parameters: {
          ...objectOf(preview.parameters),
          ...meta.parameters,
          ...csf.parameters,
        },
        argTypes: {},
        globals: {},
        viewMode: "story",
      },
      component: csf.component ?? meta.component,
      render: csf.render ?? meta.render,
      // The story's innermost, then the meta's, then the preview file's, as Storybook nests them.
      decorators: [
        ...(csf.decorators ?? []),
        ...(meta.decorators ?? []),
        ...(Array.isArray(preview.decorators) ? preview.decorators : []),
      ],
    };
  }

  /**
   * Each story whose drawing threw, by `file|story`, until it mounts again:
   * posted with the report (`threw`), so the stage tells its agent.
   */
  const thrown = new Map<string, StoryThrew>();

  /** Every clean-up asked for so far, done: one at a time, and before any story is made ready. */
  let tidying: Promise<void> = Promise.resolve();
  /** What a story's `beforeEach` gave to clean up (`given`), run once, the last first; one that throws is a page error, and the rest still run. */
  const cleanupOf = (given: (() => unknown)[]): (() => Promise<void>) => {
    let done: Promise<void> | undefined;
    return () => {
      if (done) {
        return done;
      }
      done = tidying.then(async () => {
        for (const one of given.toReversed()) {
          try {
            await one();
          } catch (error) {
            heard(error);
          }
        }
      });
      tidying = done;
      return done;
    };
  };

  /** Why story `name` of `section` is never drawn: its seed can't reach its component, or a built page can't keep it apart; null where it is. */
  const barred = (section: Section, name: string): string | null => {
    const unreached = section.own?.unreached.get(name);
    return (
      section.own?.refused?.get(name) ??
      (unreached ? stageRenderWords.seedUnreached(unreached) : null)
    );
  };

  /** A story's failure as its frame and the report say it. */
  const threwIn = (section: Section, name: string, error: unknown) => {
    const failure = pageError(error, root, base);
    thrown.set(`${section.file}|${name}`, {
      file: section.file,
      story: name,
      error: failure,
    });
    return failure;
  };

  /** Story `name` of `section` made ready to mount (page.ts `Page.readyStory`). */
  async function readyStory(
    section: Section,
    name: string,
    args: () => Record<string, unknown>,
    was?: Mounted
  ): Promise<Ready> {
    await was?.cleanup();
    await tidying;
    thrown.delete(`${section.file}|${name}`);
    const given: (() => unknown)[] = [];
    const cleanup = cleanupOf(given);
    let retire = () => Promise.resolve();
    const loaded: Record<string, unknown> = {};
    const readied = (error?: PageError): Ready => ({
      cleanup,
      error,
      loaded,
      name,
      retire,
      section,
      spec: specFor(section, name, args()),
    });
    const why = barred(section, name);
    if (why !== null) {
      return readied({
        message: why,
        file: section.file,
        line: null,
        column: null,
      });
    }
    try {
      retire = (await section.own?.fresh(name)) ?? retire;
      const made = readied();
      const { context } = made.spec;
      const mod = moduleOf(section, name);
      const told = [readCsf(mod.default), csfOf(mod, name)];
      for (const csf of told) {
        Object.assign(
          loaded,
          ...(await Promise.all(
            (csf?.loaders ?? []).map((load) => load(context))
          ))
        );
      }
      context.loaded = loaded;
      for (const hook of told.flatMap((csf) => csf?.beforeEach ?? [])) {
        const after = await hook(context);
        if (typeof after === "function") {
          given.push(() => Reflect.apply(after, undefined, []));
        }
      }
      return made;
    } catch (error) {
      console.error(`[cawco] story ${name} was not made ready:`, error);
      await cleanup();
      return readied(threwIn(section, name, error));
    }
  }

  /** Mounts a story made ready into `body`, a body of the width's document, its failure kept on `into`. */
  function mountInto(
    body: HTMLElement,
    made: Ready,
    into: { error?: PageError }
  ): Mounted | undefined {
    const { cleanup, loaded, name, section } = made;
    // Whatever stood on its last modules is down.
    quietly(made.retire());
    into.error = made.error;
    if (into.error) {
      return;
    }
    if (!frame) {
      into.error = {
        message: `${section.file}: its width's document is not open`,
        file: section.file,
        line: null,
        column: null,
      };
      quietly(cleanup());
      return;
    }
    // A throw its framework catches after the mount (an edit applied in place, an effect) is said in the story's place by the mode; one during the mount, by whoever mounted it.
    let returned = false;
    const threw = (error: unknown) => {
      into.error = threwIn(section, name, error);
    };
    try {
      const mounted = frame.entry.adapter.mountStory(
        body,
        made.spec,
        (error) => {
          threw(error);
          later();
          if (returned) {
            mode()?.threw(body);
          }
        }
      );
      returned = true;
      return {
        cleanup,
        loaded,
        unmount: () => {
          mounted.unmount();
          quietly(cleanup());
        },
        update: mounted.update,
      };
    } catch (error) {
      threw(error);
      quietly(cleanup());
      console.error(`[cawco] story ${name} did not mount:`, error);
    }
  }

  /**
   * The width's document's viewport: `width` px, or the canvas page's own
   * window across (Adapt, its body's `100cqi`); `height` px, or the room
   * the page's window gives a drawing down (page-style.ts WINDOW_INSET).
   * Set on the frame by CSS, so a resize of the page's window lays the
   * document out in the layout that resizes it.
   */
  function sizeFrame(
    width: number | "window",
    height: number | "window"
  ): void {
    const el = frame?.el;
    if (!el) {
      return;
    }
    el.style.setProperty(
      "--view-w",
      width === "window" ? "100cqi" : `${width}px`
    );
    el.style.setProperty(
      "--view-h",
      height === "window"
        ? `calc(100dvh - var(${WINDOW_INSET}, 0px))`
        : `${height}px`
    );
  }

  /**
   * A body at `width`: that width in its width's document, whose viewport
   * the mode sizes to the same width (`sizeFrame`), or as wide as its
   * content with none. `fills`: as tall as that viewport, for a story with
   * no height of its own ({@link fillsScreen}).
   */
  function sizeBody(body: HTMLElement, width: BodyWidth, fills = false): void {
    let across = "max-content";
    if (width === "window") {
      across = "100%";
    } else if (width !== null) {
      across = `${width}px`;
    }
    body.style.inlineSize = across;
    body.style.blockSize = width !== null && fills ? "100dvh" : "";
  }

  /**
   * The stories, by `file|story`, drawn as tall as their screen: each has a
   * width and no height of its own. An app laid out to fill its window
   * (`height: 100%` down from its root, its parts placed absolutely or
   * fixed) stands 0 tall in a body whose height is its content's, so it
   * drew at the body's floor, and no picture of it could be taken. It
   * fills the screen its width names instead, as it fills a window.
   */
  const screenFilled = new Set<string>();
  const fillKey = (file: string, story: string) => `${file}|${story}`;
  /** Whether a body holds nothing with a height: its content measured with the body's floor let go. */
  const heightless = (body: HTMLElement): boolean => {
    const { blockSize, minBlockSize } = body.style;
    body.style.blockSize = "";
    body.style.minBlockSize = "0px";
    const height = body.offsetHeight;
    body.style.blockSize = blockSize;
    body.style.minBlockSize = minBlockSize;
    return height === 0;
  };
  /** Story `story` drawn as tall as its screen from now on when, drawn in `body`, it has a width and no height of its own; whether it now is. */
  const fillsScreen = (
    section: Section,
    story: Story,
    body: HTMLElement
  ): boolean => {
    const key = fillKey(section.file, story.name);
    if (
      screenFilled.has(key) ||
      body.style.inlineSize === "max-content" ||
      !heightless(body)
    ) {
      return false;
    }
    screenFilled.add(key);
    return true;
  };

  /** A body dressed as a story drawn in `column` is: its scheme, width and forced state. */
  function dressBody(
    body: HTMLElement,
    column: Column,
    story: Story,
    fills: boolean
  ): void {
    const scheme = schemeOf(column);
    const ground = groundOf();
    body.style.colorScheme = scheme;
    body.dataset.theme = scheme;
    body.classList.toggle("dark", scheme === "dark");
    body.style.backgroundColor = ground.background;
    body.style.color = ground.color;
    sizeBody(body, widthOf(story, column.width), fills);
    for (const states of Object.values(FORCED)) {
      for (const one of states) {
        body.classList.remove(allClass(one));
      }
    }
    if (column.interaction !== "rest") {
      for (const one of FORCED[column.interaction]) {
        body.classList.add(allClass(one));
      }
    }
  }

  /**
   * A section's module as this canvas loads it: on a person's graph (the
   * spec's `named`), the stories its agent named and their moves alone, so
   * no other story of the file is drawn, listed or reported here.
   */
  function namedOnly(mod: SectionModule): SectionModule {
    const named = spec.named?.[mod.SHEET.file];
    return named === undefined
      ? mod
      : {
          ...mod,
          SHEET: { ...mod.SHEET, stories: namedKept(mod.SHEET.stories, named) },
        };
  }

  /** Loads a section's states file into the width's document; the mode draws its stories. */
  function loadSection(section: Section): Promise<void> {
    open();
    section.loading ??= (async () => {
      const standing = await sharedLoaded;
      if (standing || !frame) {
        const failure = standing?.failure ?? {
          kind: "page" as const,
          frame: null,
          error: {
            message: `${section.file}: its width's document never opened`,
            file: null,
            line: null,
            column: null,
          },
        };
        section.failure = failure;
        mode()?.failed(section, failure);
        later();
        section.loading = undefined;
        return;
      }
      const { entry } = frame;
      const since = performance.now();
      section.loadedFrom = Date.now();
      let loaded: SectionModule;
      try {
        loaded = await fromStage(async () => {
          const mod = namedOnly(
            await entry.load(section.file, !!section.failure)
          );
          section.mod = mod;
          await ownMade(section);
          return mod;
        });
      } catch (error) {
        heard(error);
        section.failure = await loadFailure(error, since);
        mode()?.failed(section, section.failure);
        later();
        section.loading = undefined;
        return;
      }
      show(section, loaded);
    })();
    return section.loading;
  }

  /** Whether a section's module has a `beforeEach`, the meta's or a story's: only then may a story hold modules of its own. */
  const seeds = (section: Section): boolean => {
    const mod = section.mod?.module ?? {};
    return (
      !!readCsf(mod.default)?.beforeEach?.length ||
      (section.mod?.SHEET.stories ?? []).some(
        (story) => !!csfOf(mod, story.name)?.beforeEach?.length
      )
    );
  };
  /**
   * A built page's own stories (core stage-build.ts): it has no module
   * runner, so a story that seeds its own module state seeds the page's
   * modules. Of the stories the page draws (a Preview's `story`s, else
   * every one) one may: a second, drawn beside it, would share one state
   * with it, so it is refused in its frame. None where no two do.
   */
  function sharedSeeds(section: Section): OwnModules | undefined {
    const stories = section.mod?.SHEET.stories ?? [];
    const asked = new URLSearchParams(location.search)
      .getAll("story")
      .map(storyRefOf)
      .filter((one) => one.file === undefined || one.file === section.file)
      .map((one) => one.story);
    const drawn = new Set(
      asked.length === 0 ? stories.map((one) => one.name) : asked
    );
    const mod = section.mod?.module ?? {};
    const seeding = stories.filter(
      (one) => drawn.has(one.name) && !!csfOf(mod, one.name)?.beforeEach?.length
    );
    if (seeding.length < 2) {
      return;
    }
    return {
      close: () => Promise.resolve(),
      fresh: () => Promise.resolve(() => Promise.resolve()),
      modules: new Map(),
      unreached: new Map(),
      refused: new Map(
        seeding
          .slice(1)
          .map((one) => [one.name, stageRenderWords.seedShared] as const)
      ),
    };
  }

  /**
   * The modules a section's stories hold of their own, made as it loads: a
   * story that imports a module in its `beforeEach` (or its meta's) is
   * evaluated in a runner of its own (own.ts), and the last load's are
   * closed. What it writes there is its own, run before each of its mounts
   * ({@link readyStory}).
   */
  async function ownMade(section: Section): Promise<void> {
    const was = section.own;
    const runner = frame?.entry.moduleRunner;
    if (runner) {
      section.own =
        (seeds(section) ? await ownModulesOf(section.file, runner) : null) ??
        undefined;
    } else {
      section.own = sharedSeeds(section);
    }
    await was?.close();
  }

  /** A section's module, loaded: what every mode reads of it, then the mode's drawing. */
  function show(section: Section, mod: SectionModule): void {
    // Its stories measured afresh as they mount (`fillsScreen`): an edit may have given one a height of its own.
    for (const story of mod.SHEET.stories) {
      screenFilled.delete(fillKey(section.file, story.name));
    }
    section.loaded = true;
    section.failure = null;
    section.name = sectionName(
      mod.SHEET.meta.title,
      section.name,
      section.file
    );
    for (const story of mod.SHEET.stories) {
      if (!section.interactions.has(story.name)) {
        section.interactions.set(story.name, ["rest"]);
      }
    }
    mode()?.shown(section);
    quietly(said(section));
    later();
  }

  /* --- What the page says: the sheet for the inspector ------------------- */

  /**
   * The section's whole sheet, its components' props too, read from the
   * stage (core `SHEET_PATH`) once it has drawn, and told the pane (the
   * inspector, the design graph's model): its module carries none, so no
   * draw waits on docgen. A page no pane reads (a map's card, a Preview's
   * embed) asks for none. An answer older than the section's newest ask is
   * let go.
   */
  async function said(section: Section): Promise<void> {
    // No pane reads a stage's render, a map's card or a Preview's embed: none asks for the sheet's docgen.
    if (!section.mod || by !== "panel") {
      return;
    }
    const asked = (sheetAsks.get(section.file) ?? 0) + 1;
    sheetAsks.set(section.file, asked);
    // Beside the page, as its report is posted (core `SHEET_PATH`).
    const at = new URL("sheet", location.href);
    at.search = new URLSearchParams({ file: section.file }).toString();
    let read: SheetRead;
    try {
      const answer = await fetch(at);
      if (!answer.ok) {
        return;
      }
      read = await answer.json();
    } catch {
      // The stage is away: the next load of the section asks again.
      return;
    }
    if (sheetAsks.get(section.file) !== asked) {
      return;
    }
    const sheet: SheetOnPage = {
      ...read,
      stories: namedKept(read.stories, spec.named?.[section.file]),
      file: section.file,
    };
    window.__cawcoSheetsOnPage = {
      ...window.__cawcoSheetsOnPage,
      [section.file]: sheet,
    };
    dispatchEvent(new CustomEvent("cawco:sheet", { detail: sheet }));
  }

  /**
   * The width's document's HMR, as its entry dispatches Vite's words on its
   * window (host.ts `entryModule`).
   */
  function hearUpdates(win: Window): void {
    /*
     * A component a drawn section mounts, or a file it imports, was saved
     * (the stage's SECTION_SWAPPED, sent just ahead of Vite's update): its
     * framework swaps it in place, and the drawing stays mounted with its
     * state. What the page reads of the section off screen is read again
     * once the update has applied: its states for the report, and its sheet,
     * whose props the save may have changed. A section the same update loads
     * again (`cawco:section`: a file nothing accepts) is read as it is shown;
     * one the save broke waits for the save that mends it.
     */
    const swapPending = new Set<Section>();
    win.addEventListener(SECTION_SWAPPED, (event) => {
      for (const file of event.detail ?? []) {
        const section = sectionOf(file);
        if (section?.loaded) {
          swapPending.add(section);
        }
      }
    });
    /** The sections a save swapped in place, read again off screen; a task after the update, when the words of a save that broke one, queued behind it in Vite's client, are heard. */
    const readSwapped = async (swapped: Section[]) => {
      await nextTask();
      for (const section of swapped) {
        if (!section.failure) {
          // Its framework's update has applied: what it draws now is the save's.
          section.loadedFrom = Date.now();
          mode()?.swapped(section);
          quietly(said(section));
        }
      }
    };

    win.addEventListener("cawco:section", (event) => {
      const mod = event.detail && namedOnly(event.detail);
      const section = sectionOf(mod?.SHEET.file ?? "");
      if (!section) {
        return;
      }
      // Loaded again: it is read as it is shown, never as swapped too.
      swapPending.delete(section);
      section.mod = mod;
      section.loadedFrom = Date.now();
      section.interactions.clear();
      section.probes.clear();
      const since = performance.now();
      quietly(
        fromStage(() => ownMade(section)).then(
          () => {
            // A save that broke it was said after this update began: it stays said until the next.
            if (
              (brokenAt.get(section.file) ?? Number.NEGATIVE_INFINITY) >= since
            ) {
              return;
            }
            show(section, mod);
            dispatchEvent(new CustomEvent("cawco:hmr"));
          },
          async (error: unknown) => {
            heard(error);
            section.failure = await loadFailure(error, since);
            mode()?.failed(section, section.failure);
            later();
          }
        )
      );
    });
    /*
     * A save broke a module a drawn section is drawn from (the stage's
     * SECTION_BROKEN, just after Vite's error for it): the section says so in
     * its own place, with the stage's words, its drawings taken down, rather
     * than standing at what it drew before the save, or at half of it. Vite
     * applies none of an update a module of which failed (its client calls
     * each accept with nothing), so what stood is no longer what the files
     * say. Its next save that compiles draws it again: the stage says so
     * ({@link SECTION_MENDED}), and a save of its states file also loads
     * its own module again (host.ts `hotUpdate`, `cawco:section`). A
     * section not yet drawn says its own load's failure.
     */
    const brokenAt = new Map<string, number>();
    win.addEventListener(SECTION_BROKEN, (event) => {
      const now = performance.now();
      const failure: SectionFailure = saidSince(now - STAGE_SAYS_MS) ?? {
        kind: "compile",
        frame: null,
        error: { message: "", file: null, line: null, column: null },
      };
      for (const file of event.detail ?? []) {
        const section = sectionOf(file);
        if (!section?.loaded) {
          continue;
        }
        brokenAt.set(section.file, now);
        section.failure = failure;
        mode()?.failed(section, failure);
      }
      later();
    });
    // The save that broke it compiles now: drawn again from its module as it stands, its framework's update applied.
    win.addEventListener(SECTION_MENDED, (event) => {
      for (const file of event.detail ?? []) {
        const section = sectionOf(file);
        if (section?.loaded && section.failure && section.mod) {
          brokenAt.delete(section.file);
          show(section, section.mod);
        }
      }
    });
    // A states file it found missing is written: its section loads again, with no reload of the canvas.
    win.addEventListener(SECTION_WRITTEN, (event) => {
      const section = sectionOf(event.detail ?? "");
      if (!section || section.loaded || section.loading) {
        return;
      }
      quietly(
        loadSection(section).then(() => {
          dispatchEvent(new CustomEvent("cawco:hmr"));
        })
      );
    });
    /*
     * A section that failed to load, named in an update Vite sends (a file
     * its graph imports changed: Vite's propagation reaches its section's
     * module, which accepts itself), loads again. Its module never ran, so it
     * accepted nothing in this page, and Vite's client passes the update by
     * (`fetchUpdate`: no module of that path in `hotModulesMap`). The browser
     * keeps every module it fetched by its address, the failed one too ("If
     * moduleMap[(url, moduleType)] is a module script, run onComplete given
     * moduleMap[(url, moduleType)]", html.spec.whatwg.org fetch a single
     * module script), so the section is asked for at a fresh `?t=`, and Vite
     * writes each import of a module the change reached with that module's
     * HMR stamp (`depModule.lastHMRTimestamp > 0`: `?t=`; an HMR invalidation
     * stamps the changed module and every importer up to the one accepting
     * it): only that section's graph is fetched again, at new addresses, never
     * the page.
     */
    win.addEventListener("cawco:updates", (event) => {
      const updated = new Set((event.detail ?? []).map(sectionOfPath));
      for (const section of sections) {
        if (
          section.failure &&
          !section.loaded &&
          !section.loading &&
          updated.has(section.file)
        ) {
          quietly(
            loadSection(section).then(() => {
              dispatchEvent(new CustomEvent("cawco:hmr"));
            })
          );
        }
      }
    });
    win.addEventListener("cawco:after-update", () => {
      mode()?.updated();
      if (swapPending.size > 0) {
        const swapped = [...swapPending];
        swapPending.clear();
        quietly(readSwapped(swapped));
      }
      dispatchEvent(new CustomEvent("cawco:hmr"));
      later();
    });
  }

  const page: Page = {
    applyDials: opening.applyDials,
    dials: () => shared.dials,
    base,
    by,
    files,
    plans: shared.plans,
    rewrite,
    root,
    sections,
    spec,
    state: shared.state,
    style: shared.style,
    view,
    get frame() {
      return frame;
    },
    ready,
    argsOf,
    csfOf,
    dressBody,
    errorsNow: shared.pageErrors,
    failedCard,
    fills: (section, story) => screenFilled.has(fillKey(section.file, story)),
    fillsScreen,
    heard,
    later,
    loadSection,
    measuring: by === "stage" && shared.params.get(MEASURE_PARAM) === "1",
    mountInto,
    readyStory,
    ownArgsOf,
    quietly,
    get reader() {
      return shared.reader;
    },
    rewriteAll,
    said,
    schemeOf,
    sectionOf,
    serve: () => undefined,
    sizeBody,
    sizeFrame,
    threwNow: () => [...thrown.values()],
    widthOf,
  };
  return {
    page,
    remotion: () => {
      for (const sheet of sheetsNow()) {
        forceMotion(sheet, view.motion);
      }
    },
  };
}

/** Script that asks window `win` whether motion is reduced answered as the view says; every other condition, by its own viewport. */
function answerMotion(win: Window & typeof globalThis, view: View): void {
  const media = win.matchMedia.bind(win);
  win.matchMedia = (query: string) => {
    if (!(view.motion === "reduce" && REDUCED_QUERY.test(query))) {
      return media(query);
    }
    const listened = media(query);
    const reduce = query.includes("reduce");
    return {
      get matches() {
        return reduce;
      },
      media: query,
      onchange: null,
      addEventListener: listened.addEventListener.bind(listened),
      removeEventListener: listened.removeEventListener.bind(listened),
      addListener: listened.addListener.bind(listened),
      removeListener: listened.removeListener.bind(listened),
      dispatchEvent: listened.dispatchEvent.bind(listened),
    };
  };
}

const BODY_RULE = /(^|,)\s*(body|html|:root)\s*(,|$)/u;
const REDUCED_QUERY = /prefers-reduced-motion/u;
