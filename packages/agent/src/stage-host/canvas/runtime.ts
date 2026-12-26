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
 * panel keeps, the design graph's stage. A Preview draws from a build with
 * none of this (mount.ts).
 *
 * Every drawing is live DOM that the browser itself draws, in a width's
 * document (frame-doc.ts): an iframe of the page's own origin as wide as
 * the width it is drawn at and as tall as that width's screen, so a story
 * lays itself out against a real viewport, as it does in the app's
 * window. The page's code runs in the page and reaches into each width's
 * document; the app's styles and the story's modules load in that
 * document alone. Each {@link Page} is one width's document's: its
 * sections, their modules, its rewritten CSS and its HMR. The page holds
 * one per drawing it stands at its own width (the stage's, the rig's). At the tens of drawings a states file holds, drawing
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
import { newId } from "@cawco/core/comments/model";
import { MutationWatch } from "@cawco/core/realm";
import type { SectionPlan } from "@cawco/core/section-plan";
import {
  answersOf,
  CANVAS_PLAN_ID,
  type CanvasSpec,
  canvasSpecOf,
  fileStoryRef,
  MEASURE_PARAM,
  MET_PATH,
  namedKept,
  type PageBy,
  type PageError,
  pageByOf,
  RENDER_STATE_PARAM,
  SAID_PATH,
  type Scheme,
  SECTION_BEHIND,
  SECTION_BROKEN,
  SECTION_MENDED,
  SECTION_SWAPPED,
  SECTION_WRITTEN,
  type SheetOnPage,
  type SheetRead,
  type StageError,
  type StageMet,
  type StageSaid,
  type Story,
  type StoryThrew,
  sectionName,
  sectionPlansOf,
  storyWindow,
  sweptFiles,
} from "@cawco/core/stage";
import {
  dialSetOf,
  FOLLOWS,
  listDialOf,
  listsCut,
  type StageDials,
  type StoryDials,
  storyKey,
} from "@cawco/core/stage-graph";
import { graphWords } from "@cawco/core/words/graph";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import { PAGE_FAILED, PAGE_MISSING } from "@cawco/preview/figures";
import { invalidateCascade } from "@cawco/preview/overlay/tune-cascade";
import { answerArg } from "./answer";
import { holdAway } from "./away";
import {
  type BodyGround,
  bodyGroundIn,
  FRAME_CSS,
  heightless,
  type StoryBody,
  wearScheme,
} from "./body";
import { leveler, stageAnswers } from "./edition";
import { type CardFault, faultCard } from "./fault";
import { DocumentWent, openFrame, takePlace } from "./frame-doc";
import { holdFocus } from "./held-focus";
import { holdPageScroll } from "./held-scroll";
import { pageError } from "./measure";
import { type OwnAsked, ownAnswerOf, ownModulesOf } from "./own";
import {
  type BodyWidth,
  type BootOptions,
  type Bridge,
  type CanvasState,
  type Column,
  FORCED,
  type FrameEntry,
  type Mode,
  type Mounted,
  type MountSpec,
  moduleOf,
  nextTask,
  type Page,
  type Reader,
  type ReaderHost,
  type Ready,
  readCsf,
  type Section,
  type SectionFailure,
  type SectionModule,
  type StoryStands,
  type View,
  type WidthFrame,
  type WidthSlot,
} from "./page";
import { PageStyle, WINDOW_INSET } from "./page-style";
import { emptyReach, forceMotion, type Rewrite, rewriteSheet } from "./pseudo";
import { onPageScheme, pageScheme } from "./scheme";
import { holdScreen } from "./screen";
import { bootStage } from "./stage";
import { allClass, forceable, forceableBy } from "./state-class";
import { csfOf, StoryPreparer, storySpec, writtenArgs } from "./story-ready";
import "./window-events";

/**
 * How many times in a row a story may load its own document anew before it
 * is drawn no more, as a preview's down page loads itself (preview
 * down-page.ts `LOADS_IN_A_ROW`): each load draws it again, and one that
 * asks for the next as it is drawn would go round without end.
 */
const LOADS_IN_A_ROW = 3;
/** How soon after a story ran its document's load anew is taken for its doing. Ours: past a slow story's first fetch, which may answer by loading the page. */
const OWN_LOAD_MS = 10_000;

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

/** The build document `doc` is of (core graph-canvas.ts `canvasPage`); undefined for a stage's. */
export const builtIn = (doc: Document): BootOptions["built"] =>
  JSON.parse(doc.getElementById("cawco-built")?.textContent ?? "{}").built;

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

/** Where a tab keeps this page's own id ({@link pageId}), through its reloads. */
const PAGE_ID_KEY = "cawco-canvas-page";
let ownId: string | undefined;
/** This page's own id, which its live stage knows what it met by (core `StageMet`): the tab's, or this load's where the browser keeps no storage for it. */
const pageId = (): string => {
  if (ownId === undefined) {
    ownId = newId();
    try {
      ownId = sessionStorage.getItem(PAGE_ID_KEY) ?? ownId;
      sessionStorage.setItem(PAGE_ID_KEY, ownId);
    } catch {
      // No storage here: the id is this load's alone.
    }
  }
  return ownId;
};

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
  return window.top === window ? files : [];
};

/** Lets go of the modules a story holds of its own, where it holds none: outside the page's closures, so a story that stands keeps nothing of the ask that mounted it. */
const heldNothing = (): Promise<void> => Promise.resolve();

/** A page a person uses (the panel): it draws, and reads nothing for the report. */
export function boot(options: BootOptions): void {
  bootPage(options, null);
}

/** What the canvas page's pages share: its address, view and state, the dials and the pane's words, its errors and its own style. */
interface Shared {
  readonly base: string;
  readonly by: PageBy;
  dials: readonly CanvasDial[];
  /** The agent's dials as the panel turned them, each story's its own. */
  dialsSet: StoryDials;
  readonly files: string[];
  readonly heard: (error: unknown) => void;
  readonly later: () => void;
  readonly options: BootOptions;
  /** The pane's live args, by `file|story`. */
  readonly overrides: Map<string, Record<string, unknown>>;
  readonly ownLoads: ReturnType<typeof ownLoads>;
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
  /** Its mode once served; none before, and none on a page the reader reads. */
  mode: Mode | null;
  readonly page: Page;
  /** Its document's sheets rewritten again for the motion the view now asks. */
  readonly remotion: () => void;
}

/**
 * How many documents in a row went as a story of each states file ran in
 * them, with nothing else asking for the load ({@link LOADS_IN_A_ROW}): kept
 * by the canvas page, past any one document, since the reader draws each
 * read in one of its own.
 */
function ownLoads() {
  const times = new Map<string, number>();
  return {
    /** The page draws other code from here on. */
    clear: (): void => times.clear(),
    /** `file`'s stories drawn once more, whatever they did: a save reached them, or the person asked. */
    onceMore: (file: string): void => {
      times.set(file, Math.min(times.get(file) ?? 0, LOADS_IN_A_ROW - 1));
    },
    refused: (file: string): boolean =>
      (times.get(file) ?? 0) >= LOADS_IN_A_ROW,
    /** A document went that a story of `file` ran in last, by its `own` doing or not. */
    went: (file: string, own: boolean): void => {
      times.set(file, own ? (times.get(file) ?? 0) + 1 : 0);
    },
  };
}

/** A document's errors, each as `said` reads it: the newest 20 kept, and a line saying how many more there were. */
function errorLog(said: (error: unknown) => PageError) {
  const kept: PageError[] = [];
  let dropped = 0;
  return {
    add: (error: unknown): void => {
      kept.push(said(error));
      if (kept.length > 20) {
        kept.shift();
        dropped += 1;
      }
    },
    all: (): PageError[] =>
      dropped > 0
        ? [
            ...kept,
            {
              message: stageRenderWords.andMore(dropped, "errors"),
              file: null,
              line: null,
              column: null,
            },
          ]
        : [...kept],
  };
}

/**
 * The page: its pages, each a width's document's, the modes that draw in
 * them; `readerOf` the stage's own page's reader (reader.ts hands
 * rig.ts's), none on any other page.
 */
export function bootPage(
  options: BootOptions,
  readerOf: ((host: ReaderHost) => Reader) | null
): void {
  holdAway(window);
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
  const errors = errorLog((error) => pageError(error, options.root, base));
  const served: Served[] = [];

  /** A report soon: the stage's own page's reader posts one; no other page posts. */
  const later = () => shared.reader?.later();
  const heard = (error: unknown) => {
    errors.add(error);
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
    reports: 0,
    swept: false,
    // The panel's page loads no states file up front: only the one its
    // design graph has in front, or reaches or compares into (stage.ts
    // `loadOne`). A whole screen is some 1,264 modules, so three directions
    // loaded as it opens tripled the first wait. The stage's own page
    // sweeps the files it is asked for.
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
    dials: spec.dials ?? [],
    dialsSet: {},
    files,
    heard,
    later,
    options,
    overrides: new Map(),
    ownLoads: ownLoads(),
    pageErrors: errors.all,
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
   * whole set each time, each body's story by its own values, through its
   * `update` of each arg; a dial its story no longer holds goes back to as
   * written (the story's own arg), and an arg its direction sets stays the
   * direction's. The page's dials are its address's spec's until the panel says
   * its own with their values, then the panel's: a new revision of the
   * artifact gives the panel a new spec but leaves this page loaded, so the
   * set travels with its values and the address's spec draws only the
   * first paint.
   */
  const applyDials = (turned: StageDials) => {
    const bodies = served.flatMap(({ mode }) => [...(mode?.bodies() ?? [])]);
    const was = bodies.map(({ file, story, written }) => ({
      args: dialArgsOf(shared, file, story, written),
      set: dialsSaid(shared, file, story),
    }));
    shared.dials = turned.dials ?? shared.dials;
    shared.dialsSet = turned.stories;
    let turnedAny = false;
    for (const [at, { directed, file, mounted, story, written }] of [
      ...bodies.entries(),
    ]) {
      // The set this body draws already: nothing to set.
      if (dialsSaid(shared, file, story) === was[at]?.set) {
        continue;
      }
      const args = dialArgsOf(shared, file, story, written);
      turnedAny = true;
      const back = Object.keys(was[at]?.args ?? {}).filter(
        (name) => !(name in args)
      );
      mounted?.update({
        ...Object.fromEntries(back.map((name) => [name, written[name]])),
        ...args,
        ...directed,
      });
    }
    if (turnedAny) {
      later();
    }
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
   * `reads`: opened to read these states files for the report (rig.ts).
   */
  const open = (holder: Element, title: string, reads?: string[]): Page => {
    const one = framePage(shared, holder, title, {
      applyDials,
      closed: () => {
        served.splice(served.indexOf(entry), 1);
      },
      mode: () => entry.mode,
      reads,
    });
    const entry: Served = { ...one, mode: null };
    served.push(entry);
    entry.page.serve = (mode) => {
      entry.mode = mode;
    };
    return entry.page;
  };

  window.__cawcoCanvas = state;
  Reflect.set(window, FOLLOWS, true);
  // A page opened to measure a move reads nothing for the report: it loads its sections into the drawing's own width's document, where the move plays (stage.ts).
  const { saves } = options;
  if (readerOf && saves && params.get(MEASURE_PARAM) !== "1") {
    // The stage's own page reads the states files for the report in width's documents of their own, held in the page but never seen (rig.ts), apart from the drawing a picture stands at.
    const rig = document.createElement("div");
    rig.className = "cawco-rig";
    rig.setAttribute("aria-hidden", "true");
    document.body.append(rig);
    const reader = readerOf({
      heard,
      open: (reads) => open(rig, graphWords.drawingFrame, reads),
      saves: (held, told) =>
        saves(held, (saved) => {
          for (const file of saved.files) {
            shared.ownLoads.onceMore(file);
          }
          told(saved);
        }),
      state,
    });
    shared.reader = reader;
    bootStage(open, reader);
    reader.sweep();
    return;
  }
  bootStage(open, null);
}

/** The args the person's dials set on story `story` of states file `file`, over `own`, its own: its lists cut, then each agent's dial. */
const dialArgsOf = (
  { dials, dialsSet }: Pick<Shared, "dials" | "dialsSet">,
  file: string,
  story: string,
  own: Record<string, unknown>
): Record<string, unknown> => {
  const values = dialsSet[storyKey(file, story)] ?? {};
  return { ...listsCut(own, values), ...dialSetOf(dials, values) };
};

/** What the person's dials set on that story, as one word: the args may hold what no JSON writes, their values never do. */
const dialsSaid = (
  { dials, dialsSet }: Pick<Shared, "dials" | "dialsSet">,
  file: string,
  story: string
): string => {
  const values = dialsSet[storyKey(file, story)] ?? {};
  return JSON.stringify([
    dialSetOf(dials, values),
    Object.entries(values).filter(([name]) => listDialOf(name) !== null),
  ]);
};

/** What {@link bootPage} hands each page it opens. */
interface Opening {
  applyDials: (said: StageDials) => void;
  /** Hears the page closed. */
  closed: () => void;
  /** The page's mode, once one serves it. */
  mode: () => Mode | null;
  /** The states files the page is opened to read for the report: its document is of their code as it stands as it opens, and takes no save after (rig.ts). None for a page that draws. */
  reads: string[] | undefined;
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
  const { base, by, later, options, spec, view } = shared;
  const { root } = options;
  const { reads } = opening;
  const files = reads ?? shared.files;
  /** What went wrong in this page's own document: gone with it. */
  const errors = errorLog((error) => pageError(error, root, base));
  const heard = (error: unknown) => {
    errors.add(error);
    later();
  };
  const quietly = (promise: Promise<unknown>) => {
    promise.catch(heard);
  };
  /** The build the page draws from; none on a stage's own page, nor once it draws from its design's stage. */
  let { built } = options;
  const { mode } = opening;
  const rewrite: Rewrite = { reach: emptyReach(), refused: new Set() };
  const sections: Section[] = files.map((file) => ({
    file,
    name: shared.plans[file]?.name ?? sectionName(null, null, file),
    failure: null,
    loaded: false,
  }));
  const sectionOf = (file: string) => sections.find((one) => one.file === file);
  /** Each section's newest ask of its whole sheet, by its file (`said`). */
  const sheetAsks = new Map<string, number>();
  let frame: WidthFrame | null = null;
  const frameHeard: ((opened: WidthFrame) => void)[] = [];
  /** The document on its way while none stands: its first, or the one after one that went ({@link documentWent}). */
  let arriving = Promise.withResolvers<void>();
  /** `opened` is the document its stories mount in from here on. */
  const stands = (opened: WidthFrame) => {
    frame = opened;
    pageGround = null;
    settle(opened);
    for (const heardIt of frameHeard) {
      heardIt(opened);
    }
    arriving.resolve();
  };
  /**
   * The width's document, opened as its page starts where a person waits on
   * it (stage.ts), else the first time a section is loaded into it: a
   * document loads its whole graph as it opens, so the stage's own page
   * opens its drawing's only once a picture asks for it, after the rig's
   * has read its states files.
   */
  let openAsked = false;
  const open = () => {
    if (openAsked) {
      return;
    }
    openAsked = true;
    // Opened again where the stage was away as it loaded, as any load of it is ({@link fromStage}).
    fromStage(null, () =>
      openFrame(holder, title, {
        ...(reads ? { files: reads } : {}),
        went: documentWent,
      })
    ).then(stands, arriving.reject);
  };
  // A width's document that never opened is every section's failure, said in each section's place.
  arriving.promise.catch(heard);

  /** The story of the project's that ran last, whose section it is of, in which document and when. */
  let ran: { at: number; on: WidthFrame; section: Section } | null = null;
  const runs = (section: Section, on: WidthFrame) => {
    ran = { at: performance.now(), on, section };
  };
  /** Refuses section `section` in words once its story has loaded that many documents anew: drawn again, it would go round without end. Held on the stage all the same by the document `entry` is of, so the save that mends it draws it. */
  const refuseLoading = (section: Section, entry: FrameEntry) => {
    if (shared.ownLoads.refused(section.file)) {
      entry.live?.hold(section.file);
      throw new Error(graphWords.keepsLoading(LOADS_IN_A_ROW));
    }
  };

  /**
   * A width's document went, and its iframe loads another in its place,
   * whatever made it: Vite's reload for an edit no module takes, its server
   * back after a restart, a story's own script. All that ran in it is gone:
   * its modules, its runners, what stood mounted. The page that drew it
   * stands, with its state, its args, its view and its dials, so each
   * section that was loaded is loaded into the document that comes, and the
   * mode draws its state again from there (`shown`), the one it draws
   * first. One the reader reads in is let be: what it left is read in a
   * document opened for it, of one edition whole (rig.ts).
   */
  function documentWent(was: WidthFrame): void {
    if (ran?.on === was) {
      shared.ownLoads.went(
        ran.section.file,
        !was.asked && performance.now() - ran.at < OWN_LOAD_MS
      );
      ran = null;
    }
    // One opened behind it is followed by whoever opened it ({@link renewed}).
    if (was !== frame || reads) {
      return;
    }
    const again = unloaded();
    // One that ran no entry is asked for again, once the stage answers.
    comes(
      was,
      was.next.catch(() => fromStage(null, was.again))
    );
    quietly(loadedAgain(again));
  }

  /** The page with nothing of the document it drew in: each section to be loaded into another. Answers those that were, the one drawn first. */
  function unloaded(): Section[] {
    preparer = new StoryPreparer(heard);
    stoodHere = { plain: true, steady: true };
    const drawn = new Set([...(mode()?.bodies() ?? [])].map((one) => one.file));
    const again = sections
      .filter((one) => one.loaded || one.failure)
      .sort((a, b) => Number(drawn.has(b.file)) - Number(drawn.has(a.file)));
    for (const section of sections) {
      // One still loading goes on in the document that comes ({@link loadedInto}).
      if (section.loaded) {
        section.loading = undefined;
      }
      section.loaded = false;
      section.mod = undefined;
      section.own = undefined;
    }
    return again;
  }

  /** `again` loaded into the document that stands, each once the one before it has: the mode draws it as it is shown. */
  async function loadedAgain(again: Section[]): Promise<void> {
    for (const section of again) {
      await loadSection(section, false);
    }
  }

  /** `next`, the document that is to stand after `was`, on its way: none stands until it has come. */
  function comes(was: WidthFrame, next: Promise<WidthFrame>): void {
    const here = Promise.withResolvers<void>();
    arriving = here;
    here.promise.catch(heard);
    sharedLoaded = sharedInto(here.promise);
    next.then((one) => {
      // Else another took its place meanwhile ({@link renewed}).
      if (frame !== was) {
        return;
      }
      stands(one);
      if (one.el !== was.el) {
        takePlace(one, was);
        was.el.remove();
      }
    }, here.reject);
  }

  /** The page's document loaded anew, for what a document runs once, whatever came of it: what every story stands on, and a build's states file, which has one address. */
  function loadAnew(): void {
    if (!frame) {
      // Its first never opened: the page has nothing yet to keep.
      location.reload();
      return;
    }
    // Asked for here, and none of a story's doing.
    ran = null;
    if (!frame.gone) {
      frame.again().catch(() => undefined);
      return;
    }
    // The one after it ran no entry.
    comes(frame, fromStage(null, frame.again));
    for (const section of sections) {
      if (section.failure) {
        quietly(loadSection(section, false));
      }
    }
  }

  /**
   * What the stage says of a load that failed (core `SAID_PATH`), beside the
   * page. The browser's own error for a module the stage couldn't serve
   * names only its URL ("Failed to fetch dynamically imported module"), so
   * a section that didn't load says the stage's words where it has some. A
   * stage that is away is waited for, and says nothing of what it said
   * before. A build has none to ask: its load says what the page heard.
   */
  async function stageSaid(
    asked: Record<string, string>
  ): Promise<StageSaid[]> {
    if (built) {
      return [];
    }
    const at = new URL(
      SAID_PATH.slice(SAID_PATH.lastIndexOf("/") + 1),
      location.href
    );
    at.search = new URLSearchParams(asked).toString();
    try {
      const answer = await fetch(at, { cache: "no-store" });
      if (answer.ok) {
        return await answer.json();
      }
    } catch {
      // Away: starting again, or the page's way to it was let go.
    }
    await stageAnswers(base);
    return [];
  }
  /** The stage's problem as a section's failure; its place where its file is in the project. */
  const failureOf = ({
    column,
    file,
    frame: code,
    kind = "compile",
    line,
    message,
  }: StageError): SectionFailure => {
    const inRoot = !file.startsWith("..");
    return {
      kind,
      frame: code?.trim() || null,
      error: {
        message: message.trim(),
        file: inRoot ? file : null,
        line: inRoot ? line : null,
        column: inRoot ? column : null,
      },
    };
  };
  /** The stage's words for why states file `file` didn't load, or what every story stands on (null); null when it served every module. */
  async function stageWords(
    file: string | null
  ): Promise<SectionFailure | null> {
    const [word] = await stageSaid(file === null ? {} : { file });
    return word?.error ? failureOf(word.error) : null;
  }
  /** What a section's own code threw, in the page's words. */
  const thrownFailure = (error: unknown): SectionFailure => ({
    kind: "page",
    frame: null,
    error: pageError(error, root, base),
  });
  /** Why the load of `file` ({@link stageWords}) failed: the stage's words for it; else the page's own error. */
  async function loadFailure(
    error: unknown,
    file: string | null
  ): Promise<SectionFailure> {
    return (await stageWords(file)) ?? thrownFailure(error);
  }
  /**
   * `load`'s modules, `file`'s, loaded again once the stage answers when the stage
   * said nothing of their failure: a request it never answered (it was
   * starting again, or the page's way to it was let go) is no failure of
   * the section's, and the browser fetches a module that failed so again
   * (Chromium 159, measured: a second `import()` of a URL that answered 500
   * fetched it anew and loaded). A load the stage worded, or that fails again with
   * the stage answering, fails as it did. Vite's client reloads the page
   * once its server is back, which a load waiting here lets happen.
   */
  async function fromStage<T>(
    file: string | null,
    load: () => Promise<T>
  ): Promise<T> {
    try {
      return await load();
    } catch (error) {
      if (error instanceof DocumentWent || (await stageWords(file))) {
        throw error;
      }
      return await load();
    }
  }

  /*
   * What every story stands on (the app's global styles, the preview
   * file's decorators and parameters), loaded once into the width's
   * document as it opens: a save
   * that broke one of them is every section's failure, said in each
   * section's place with the stage's words for it, and the page stays up.
   * Vite reloads the document on the next save that compiles where no module
   * of its graph accepts an edit to them; a sheet accepts its own and never
   * ran here, so the next update loads it anew (`cawco:updates`).
   */
  let preview: StoryStands = {};
  let sharedFailed = false;
  const sharedInto = async (
    stood: Promise<void>
  ): Promise<{ failure: SectionFailure } | null> => {
    try {
      await stood;
    } catch (error) {
      return { failure: await loadFailure(error, null) };
    }
    const opened = frame;
    if (!opened) {
      // Said as it is loaded into ({@link loadedInto}).
      return null;
    }
    try {
      preview = await fromStage(null, () =>
        opened.during(opened.entry.shared())
      );
      sharedFailed = false;
      return null;
    } catch (error) {
      if (error instanceof DocumentWent) {
        // The next one's, which whoever waits goes on in; none comes where the reader reads.
        return reads ? null : await sharedLoaded;
      }
      heard(error);
      sharedFailed = true;
      return { failure: await loadFailure(error, null) };
    }
  };
  let sharedLoaded = sharedInto(arriving.promise);

  /* --- The CSS: interaction states and motion, rewritten as sheets come -- */

  const sheetsNow = (): CSSStyleSheet[] =>
    frame ? [...frame.doc.styleSheets, ...frame.doc.adoptedStyleSheets] : [];
  /** Whether `node` is a style the canvas writes for itself in the width's document, or its text: nothing of the project's. */
  const canvasOwned = (node: Node | null): boolean => {
    const el = node?.nodeType === Node.TEXT_NODE ? node.parentNode : node;
    return (
      !!el && "dataset" in el && "cawcoCanvas" in (el as HTMLElement).dataset
    );
  };
  /** The document's rules answer the state classes (pseudo.ts): from the first use of one, on the stage's own page from its first sheet, whose read asks which states each story reaches. */
  let forces = by === "stage";
  const rewriteAll = () => {
    for (const sheet of sheetsNow()) {
      if (canvasOwned(sheet.ownerNode)) {
        continue;
      }
      if (forces) {
        rewriteSheet(sheet, rewrite);
      }
      // A sheet comes as the browser answers motion: only with motion reduced has it a condition to rewrite (setView rewrites and puts back every sheet's as the motion turns).
      if (view.motion === "reduce") {
        forceMotion(sheet, view.motion);
      }
    }
    // The guides' index of these rules (paints.ts) is of the ones that stood before.
    invalidateCascade();
  };
  /** The project's page background and ink, as its body's rules write them: each body draws on them under its own scheme. */
  let pageGround: BodyGround | null = null;
  const groundOf = (): BodyGround => {
    pageGround ??= bodyGroundIn(sheetsNow());
    return pageGround;
  };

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
    holdScreen(win);
    holdAway(win);
    for (const one of win.__cawcoErrors ?? []) {
      heard(one.error);
    }
    win.__cawcoErrors = undefined;
    win.addEventListener("error", (event) =>
      heard(event.error ?? event.message)
    );
    win.addEventListener("unhandledrejection", (event) => heard(event.reason));

    let rewriting = false;
    // Rewritten in the next task, never in the microtask behind the
    // change: a sheet a component adds as it mounts (morph-text's) can come
    // in the flush behind a ResizeObserver delivery of the width's
    // document, and the canvas's answer there (its sheets rewritten, the
    // drawing laid out again on the page, `restyled`) resized boxes after
    // their depth was delivered: "ResizeObserver loop completed with
    // undelivered notifications" on the page at LimitPickerChecks'
    // ModelsOpen. A task runs once the frame's rendering is done.
    new MutationWatch((records) => {
      // The canvas's own rules, written as it reads a drawing (screen.ts), change nothing it hasn't read: laid out again for them, a drawing was read twice over.
      const projects = records.some(({ addedNodes, removedNodes, target }) =>
        target === doc.head
          ? [...addedNodes, ...removedNodes].some((one) => !canvasOwned(one))
          : !canvasOwned(target)
      );
      if (rewriting || !projects) {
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
    // A stylesheet's link loaded: its rules are rewritten.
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
    forceableBy(doc, () => {
      if (!forces) {
        forces = true;
        rewriteAll();
      }
    });

    answerMotion(win, view);
    if (!reads) {
      hearUpdates(win);
    }
  }

  /* --- Sections ----------------------------------------------------------- */

  /** The word on its way to the stage: each waits for the one before it, so a throw never lands after the word that its story draws again. */
  let telling: Promise<unknown> = Promise.resolve();
  /** Its live stage told how `story` of `section` (none: the states file itself) came out here, at each load and each draw (core `MET_PATH`): what of it is news to the design's agent is the stage's to say, which holds what every page met and knows whether the files moved. */
  const tellStage = (
    { file }: Section,
    story: string | null,
    error: PageError | null
  ) => {
    if (by !== "panel" || built) {
      return;
    }
    const word: StageMet = { error, file, page: pageId(), story };
    const at = new URL(
      MET_PATH.slice(MET_PATH.lastIndexOf("/") + 1),
      location.href
    );
    telling = telling
      .then(() =>
        fetch(at, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(word),
        })
      )
      .catch(() => {
        // The stage is away: the page loads again as it comes back, and says it then.
      });
  };

  /** Who the design's agent hears of a failure of `stories` from (fault.ts `CardFault.told`). */
  const toldFrom = (stories: string[]): CardFault["told"] => {
    if (by === "stage") {
      return null;
    }
    return built ? { build: built.key, stories } : "live";
  };

  /** What stands where a section that didn't load would, or its story that threw (page.ts `Page.failedCard`). */
  function failedCard(
    section: Section,
    { error, frame: code, kind }: SectionFailure,
    over?: { again: () => void; story: string }
  ): HTMLElement {
    const again = () => {
      if (sharedFailed || built || !frame || frame.gone) {
        loadAnew();
      } else {
        quietly(loadSection(section));
      }
    };
    const card = faultCard({
      again: () => {
        shared.ownLoads.onceMore(section.file);
        (over?.again ?? again)();
      },
      code,
      error,
      file: section.file,
      figure: kind === "missing" ? PAGE_MISSING : PAGE_FAILED,
      title: over
        ? graphWords.mountFailed(section.name)
        : graphWords.sectionFailed[kind](section.name),
      told: toldFrom(over ? [fileStoryRef(section.file, over.story)] : []),
    });
    card.dataset.cawcoFile = section.file;
    // A problem the stage worded is its own already.
    if (kind === "page") {
      tellStage(section, over?.story ?? null, error);
    }
    return card;
  }

  const widthOf = (story: Story, slot: WidthSlot): BodyWidth =>
    slot === "own" ? storyWindow(story.form?.width) : slot;

  /** A column's scheme: its own, or the page's (scheme.ts: the host's theme, else the system's). */
  const schemeOf = (column: Column): Scheme =>
    column.scheme === "page" ? pageScheme() : column.scheme;

  /** The states file whose story answers the design's pick, where it is picked by using it, and what it answers with: one function for the page's life. */
  const answering = shared.spec.directions?.find(
    (one) => one.answer !== undefined
  );
  const answerGiven = answerArg(answersOf(shared.spec.directions));

  /** The args a story mounts with: the meta's, its own, the pane's live ones, what it answers with, then the dials'. */
  const ownArgsOf = (
    section: Section,
    name: string
  ): Record<string, unknown> => ({
    ...writtenArgs(moduleOf(section, name), name),
    ...(shared.overrides.get(`${section.file}|${name}`) ?? {}),
    ...(answering?.file === section.file ? answerGiven : {}),
  });
  const argsOf = (section: Section, name: string): Record<string, unknown> => {
    const own = ownArgsOf(section, name);
    return { ...own, ...dialArgsOf(shared, section.file, name, own) };
  };

  /** What the adapter mounts for story `name` of `section`, with `args`. */
  const specFor = (
    section: Section,
    name: string,
    args: Record<string, unknown>
  ): MountSpec =>
    storySpec(section.file, moduleOf(section, name), name, args, preview);

  /**
   * Each story whose drawing threw, by `file|story`, until it mounts again:
   * posted with the report (`threw`), so the stage tells its agent.
   */
  const thrown = new Map<string, StoryThrew>();
  /** The sections a story of which threw since the section last loaded. */
  const threwSinceLoad = new Set<Section>();

  /** What runs before each story's mount and after it; what a clean-up throws is a page error. Its document's: one that went took its clean-ups with it. */
  let preparer = new StoryPreparer(heard);

  /** A story's failure as its frame and the report say it. */
  const threwIn = (section: Section, name: string, error: unknown) => {
    const failure = pageError(error, root, base);
    threwSinceLoad.add(section);
    // It may have stopped half way through what it sets.
    touched();
    thrown.set(`${section.file}|${name}`, {
      file: section.file,
      story: name,
      error: failure,
    });
    return failure;
  };

  /** What the stories mounted in the width's document that stands so far were: whether every one is steady (page.ts `BootOptions`), and whether none is seeded, which leaves its modules as its files write them. */
  let stoodHere = { plain: true, steady: true };
  /** More than its stories has acted on what the app in that document holds (page.ts `Page.touched`). */
  const touched = () => {
    stoodHere = { ...stoodHere, steady: false };
  };
  /** The document the next mount stands in, and the build it is of (none: the live stage's), where what the page draws from has moved ({@link sourced}). */
  let coming: (Pick<BootOptions, "built"> & { opened: WidthFrame }) | undefined;

  /** The way to the live stage under way, which another ask for it joins: a panel asks again each time the page says it is ready. */
  let goingLive: Promise<void> | undefined;

  /** What the page draws from moved to its live stage or its newest build (page.ts `Page.sourced`): one its stage draws already, brought {@link level} with it. */
  function sourced(from: "build" | "live", behind: () => void): Promise<void> {
    if (from === "build") {
      return newestBuild();
    }
    if (!(built || goingLive)) {
      return level(behind);
    }
    goingLive ??= drawnFrom(from).finally(() => {
      goingLive = undefined;
    });
    return goingLive;
  }

  /** The page drawn from its newest build, where the live stage it was on its way to didn't come: once that draws the page, no build takes its place. */
  async function newestBuild(): Promise<void> {
    await goingLive?.catch(() => undefined);
    await drawnFrom("build");
  }

  async function drawnFrom(from: "build" | "live"): Promise<void> {
    await arriving.promise;
    const was = frame;
    if (!was || (from === "build" && !built)) {
      return;
    }
    const opened = await openFrame(holder, title, {
      behind: was.el,
      live: from === "live",
      went: documentWent,
    });
    if (from === "live" && !opened.entry.live) {
      opened.el.remove();
      throw new Error("[cawco] the design's stage served no live document");
    }
    if (from === "build" && (goingLive || !built)) {
      // Asked for the live stage meanwhile: this build waits on what comes of that.
      opened.el.remove();
      await newestBuild();
      return;
    }
    // One asked before and not shown yet gives way to this.
    coming?.opened.el.remove();
    coming = {
      opened,
      built: from === "live" ? undefined : builtIn(opened.doc),
    };
    // Other code than what kept loading its page, where any did.
    shared.ownLoads.clear();
    await mode()?.sourced();
    if (coming?.opened === opened) {
      // Nothing stood drawn to be mounted in it, its states file not loaded or none reached yet.
      const next = coming;
      coming = undefined;
      standsUndrawn(next);
    }
  }

  /** `next`, the document the page draws from here on, stands with no story mounted in it first: its sections load there, and the mode draws or says what comes of them. */
  function standsUndrawn(next: NonNullable<typeof coming>): void {
    if (!frame) {
      return;
    }
    const { opened } = next;
    ({ built } = next);
    const again = unloaded();
    comes(frame, opened.gone ? opened.next : Promise.resolve(opened));
    quietly(loadedAgain(again));
  }

  /** The live document brought level with its files (edition.ts), by one opened behind it where it isn't: asked as the panel hears of an edit from the hub, as an update passes the document by, and as the page is seen again. None on the stage's own page, which reads each edition in a document of its own. */
  const level =
    by === "panel"
      ? leveler(
          base,
          async () => {
            await arriving.promise;
            const on = frame;
            const edition = on?.entry.live?.edition;
            return on && edition
              ? {
                  edition,
                  files: sections
                    .filter((one) => one.loaded || one.failure)
                    .map((one) => one.file),
                  gone: () => on.gone || on !== frame,
                }
              : null;
          },
          () => drawnFrom("live")
        )
      : () => Promise.resolve();

  /** What every story stands on and `section` loaded into `opened`, a document behind the one that stands, and what its stories hold of their own on a live stage; answers it, or the one after it where it went meanwhile. */
  async function loadedBehind(
    section: Section,
    opened: WidthFrame
  ): Promise<WidthFrame> {
    const { during, entry } = opened;
    refuseLoading(section, entry);
    try {
      preview = await during(entry.shared());
      runs(section, opened);
      section.mod = namedOnly(await during(entry.load(section.file)));
      await during(ownMade(section, undefined, opened));
      return opened;
    } catch (error) {
      if (error instanceof DocumentWent) {
        return await loadedBehind(section, await opened.next);
      }
      throw error;
    }
  }

  /**
   * A build's story made ready in a document of its own: a seeded story
   * writes into the modules it imports, which one document holds once, so
   * each mount of one, and the first after one, opens another behind the
   * one that stands, but for stories known to draw the same whichever came
   * before (`steady`): those follow one another in the document that stands,
   * the app in it loaded once, until the person or a play acts in it. The live stage evaluates those modules anew in place
   * instead (own.ts), which takes its Vite. Its files are in the browser's
   * cache from the first. Undefined where the document that stands does.
   */
  async function renewed(
    section: Section,
    name: string
  ): Promise<(Ready["frame"] & { opened: WidthFrame }) | undefined> {
    /** The document that stands until this one is shown; none after, as what is mounted here keeps this call's words for as long as it stands. */
    let was = frame;
    const plain = !seededIn(section).includes(name);
    const isSteady = () =>
      !!built?.steady.includes(fileStoryRef(section.file, name));
    const shares =
      (stoodHere.plain && plain) || (stoodHere.steady && isSteady());
    stoodHere = {
      plain: stoodHere.plain && plain,
      steady: stoodHere.steady && isSteady(),
    };
    const next = coming;
    if (!(was && (next || (built && !shares)))) {
      return;
    }
    coming = undefined;
    const opened = await loadedBehind(
      section,
      next?.opened ??
        (await openFrame(holder, title, {
          behind: was.el,
          went: documentWent,
        }))
    ).catch((error: unknown) => {
      if (next && !(error instanceof DocumentWent)) {
        // The code it is of is what the page draws from all the same: what fails in it is said there, and hears the save that mends it.
        standsUndrawn(next);
        throw new DocumentWent();
      }
      throw error;
    });
    // Found since the page opened, as its document says it now.
    const now = next ? undefined : builtIn(opened.doc);
    if (built && now?.key === built.key) {
      built = { ...built, steady: now.steady };
    }
    const { mod, own } = section;
    if (next) {
      ({ built } = next);
      quietly(said(section));
    }
    stoodHere = { plain, steady: isSteady() };
    return {
      opened,
      take: () => {
        // Any other states file is loaded into this one as it is next reached.
        for (const other of sections) {
          if (other !== section) {
            other.loaded = false;
            other.loading = undefined;
          }
        }
        // Its own is loaded, whatever became of the one before it meanwhile.
        Object.assign(section, { loaded: true, mod, own });
        sharedFailed = false;
        sharedLoaded = Promise.resolve(null);
        stands(opened);
      },
      shown: () => {
        if (!was) {
          return;
        }
        const { el } = was;
        takePlace(opened, was);
        was = null;
        // What the last story cleans up runs in its own document, which goes after it.
        quietly(preparer.tidied().then(() => el.remove()));
      },
    };
  }

  /** The document that stands, once one does. */
  async function standingNow(): Promise<WidthFrame> {
    await arriving.promise;
    if (!frame) {
      throw new Error("[cawco] no width's document stands");
    }
    return frame;
  }

  /**
   * Story `name` of `section` made ready to mount (page.ts
   * `Page.readyStory`), in the document that stands once it is: one that
   * goes meanwhile takes what was made with it, so it is made again in the
   * one that comes, once its section is loaded there.
   */
  async function readyStory(
    section: Section,
    name: string,
    args: () => Record<string, unknown>,
    was?: Mounted
  ): Promise<Ready> {
    let stood = was;
    for (;;) {
      const on = await standingNow();
      try {
        const made = await madeReady(on, section, name, args, stood);
        if (made.frame || on === frame) {
          return made;
        }
        // Another took its place meanwhile ({@link drawnFrom}).
      } catch (error) {
        if (reads || !(error instanceof DocumentWent)) {
          throw error;
        }
      }
      stood = undefined;
      await loadSection(section);
      if (section.failure && !section.mod) {
        return {
          cleanup: heldNothing,
          error: section.failure.error,
          loaded: {},
          name,
          release: heldNothing,
          section,
          spec: specFor(section, name, args()),
        };
      }
    }
  }

  /** {@link readyStory} in the document `on`, or in one opened to take its place ({@link renewed}). */
  async function madeReady(
    on: WidthFrame,
    section: Section,
    name: string,
    args: () => Record<string, unknown>,
    was?: Mounted
  ): Promise<Ready> {
    await on.during(Promise.resolve(was?.cleanup()));
    await on.during(preparer.tidied());
    thrown.delete(`${section.file}|${name}`);
    const given: (() => unknown)[] = [];
    const cleanup = preparer.cleanupOf(given);
    let release = heldNothing;
    let renewal: Awaited<ReturnType<typeof renewed>>;
    const loaded: Record<string, unknown> = {};
    const readied = (error?: PageError): Ready => ({
      cleanup,
      error,
      loaded,
      name,
      frame: renewal,
      release,
      section,
      spec: specFor(section, name, args()),
    });
    try {
      renewal = await renewed(section, name);
      const { during } = renewal?.opened ?? on;
      release =
        (await during(Promise.resolve(section.own?.fresh(name)))) ?? release;
      const made = readied();
      await during(
        preparer.prepare(
          moduleOf(section, name),
          name,
          made.spec,
          loaded,
          given
        )
      );
      return made;
    } catch (error) {
      if (error instanceof DocumentWent) {
        if (renewal?.opened.gone) {
          // The one that was to take the place: the next its iframe loads does.
          coming = { built, opened: await renewal.opened.next };
        }
        throw error;
      }
      console.error(`[cawco] story ${name} was not made ready:`, error);
      await cleanup();
      return readied(threwIn(section, name, error));
    }
  }

  /** Mounts a story made ready into `body`, a body of the width's document, its failure kept on `into`. */
  function mountInto(
    body: StoryBody,
    made: Ready,
    into: { error?: PageError }
  ): Mounted | undefined {
    const { loaded, name, section } = made;
    const down = async () => {
      await made.cleanup();
      await made.release();
    };
    into.error = made.error;
    if (into.error) {
      quietly(down());
      return;
    }
    const on = frame;
    if (!on || body.ownerDocument !== on.doc) {
      into.error = {
        message: `${section.file}: its width's document is not open`,
        file: section.file,
        line: null,
        column: null,
      };
      quietly(down());
      return;
    }
    // A throw its framework catches after the mount (an edit applied in place, an effect) is said in the story's place by the mode; one during the mount, by whoever mounted it.
    let returned = false;
    const threw = (error: unknown) => {
      into.error = threwIn(section, name, error);
    };
    // Whose framework draws it goes by its states file (host.ts `ADAPTER`).
    body.dataset.cawcoFile = section.file;
    runs(section, on);
    try {
      const mounted = on.entry.adapter.mountStory(body, made.spec, (error) => {
        threw(error);
        later();
        if (returned) {
          mode()?.threw(body);
        }
      });
      returned = true;
      return {
        arrived: mounted.arrived,
        cleanup: made.cleanup,
        loaded,
        unmount: () => {
          // A document that went took it down.
          if (!on.gone) {
            mounted.unmount();
            quietly(down());
          }
        },
        update: mounted.update,
      };
    } catch (error) {
      threw(error);
      quietly(down());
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
   * the mode sizes to the same width (`sizeFrame`). `fills`: as tall as
   * that viewport, for a story with no height of its own
   * ({@link fillsScreen}).
   */
  function sizeBody(body: HTMLElement, width: BodyWidth, fills = false): void {
    body.style.inlineSize = width === "window" ? "100%" : `${width}px`;
    body.style.blockSize = fills ? "100dvh" : "";
  }

  /**
   * The stories, by `file|story`, drawn as tall as their screen: each has
   * no height of its own. An app laid out to fill its window
   * (`height: 100%` down from its root, its parts placed absolutely or
   * fixed) stands 0 tall in a body whose height is its content's, so it
   * drew at the body's floor, and no picture of it could be taken. It
   * fills the screen its width names instead, as it fills a window.
   */
  const screenFilled = new Set<string>();
  const fillKey = (file: string, story: string) => `${file}|${story}`;
  /** Story `story` drawn as tall as its screen from now on when, drawn in `body`, it has no height of its own; whether it now is. */
  const fillsScreen = (
    section: Section,
    story: Story,
    body: HTMLElement
  ): boolean => {
    const key = fillKey(section.file, story.name);
    if (screenFilled.has(key) || !heightless(body)) {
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
    wearScheme(body, schemeOf(column), groundOf());
    sizeBody(body, widthOf(story, column.width), fills);
    for (const states of Object.values(FORCED)) {
      for (const one of states) {
        body.classList.remove(allClass(one));
      }
    }
    if (column.interaction !== "rest") {
      forceable(body.ownerDocument);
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

  /** What the stage holds of a section's own stories, asked as it first loads. */
  const ownAsked = new Map<Section, Promise<OwnAsked>>();
  /** Loads a section's states file into the width's document, at an address of its own (`fresh`) where it was loaded before; the mode draws its stories. */
  function loadSection(
    section: Section,
    fresh = !!section.failure
  ): Promise<void> {
    open();
    if (
      !(built || section.loading || section.loaded) &&
      shared.plans[section.file]?.seeds
    ) {
      // Once its document is open: the stage serves that first.
      const own = arriving.promise.then(() => ownAnswerOf(section.file));
      // Said by whoever takes it, if any story of it needs one.
      own.catch(() => undefined);
      ownAsked.set(section, own);
    }
    section.loading ??= loadedInto(section, fresh);
    return section.loading;
  }

  /** {@link loadSection}'s load, in the document that stands: one that goes meanwhile is followed to the one that comes. */
  async function loadedInto(section: Section, fresh: boolean): Promise<void> {
    const standing = await sharedLoaded;
    const on = frame;
    if (standing || !on) {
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
      failSection(section, failure);
      later();
      section.loading = undefined;
      return;
    }
    const { during, entry } = on;
    threwSinceLoad.delete(section);
    let loaded: SectionModule;
    try {
      refuseLoading(section, entry);
      runs(section, on);
      loaded = await fromStage(section.file, async () => {
        // One load's alone: a load tried again asks anew, since a save between them moved what the first was answered.
        const own = ownAsked.get(section);
        ownAsked.delete(section);
        const mod = namedOnly(await during(entry.load(section.file, fresh)));
        section.mod = mod;
        await during(ownMade(section, own));
        return mod;
      });
    } catch (error) {
      if (on.gone) {
        if (reads) {
          section.loading = undefined;
        } else {
          await loadedInto(section, false);
        }
        return;
      }
      // Said on the section until it loads, never among the page's errors, which stand for good.
      failSection(section, await loadFailure(error, section.file));
      later();
      section.loading = undefined;
      return;
    }
    if (on !== frame) {
      // Another document took its place, its section loaded there or on its way.
      section.loading = undefined;
      await loadSection(section, false);
      return;
    }
    show(section, loaded);
  }

  /** The stories of a section a `beforeEach` sets up, their own or the meta's, read off the exports as they run: only these may hold modules of their own. */
  const seededIn = (section: Section): string[] => {
    const mod = section.mod?.module ?? {};
    const meta = !!readCsf(mod.default)?.beforeEach?.length;
    return (section.mod?.SHEET.stories ?? [])
      .map((story) => story.name)
      .filter((name) => meta || !!csfOf(mod, name)?.beforeEach?.length);
  };
  /**
   * The modules a section's stories hold of their own, made as it loads: a
   * story that imports a module in its `beforeEach` (or its meta's) is
   * evaluated in a runner of its own (own.ts), and the last load's are
   * closed. What it writes there is its own, run before each of its mounts
   * ({@link readyStory}).
   */
  async function ownMade(
    section: Section,
    asked?: Promise<OwnAsked>,
    on: WidthFrame | null = frame
  ): Promise<void> {
    const live = on?.entry.live;
    if (!(on && live)) {
      return;
    }
    const was = section.own;
    const stories = seededIn(section);
    const made =
      stories.length > 0
        ? await ownModulesOf(section.file, stories, {
            answer: asked ?? ownAnswerOf(section.file),
            pageModule: live.pageModule,
            runnerModule: live.moduleRunner,
            win: on.win,
          })
        : null;
    if (on.gone) {
      return;
    }
    section.own = made ?? undefined;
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
    tellStage(section, null, null);
    mode()?.shown(section);
    quietly(said(section));
    later();
  }

  /* --- What the page says: the sheet for the inspector ------------------- */

  /**
   * The section can't be drawn: the mode draws the card that says so, and
   * the pane hears it on the section's sheet, whose stories stay those last
   * read, so a design graph names it as the card does. Its sheet read again
   * ({@link said}) is whole once it draws; one still being read is let go.
   */
  function failSection(section: Section, failure: SectionFailure): void {
    section.failure = failure;
    mode()?.failed(section, failure);
    if (by !== "panel") {
      return;
    }
    sheetAsks.set(section.file, (sheetAsks.get(section.file) ?? 0) + 1);
    tellSheet({
      ...(window.__cawcoSheetsOnPage?.[section.file] ?? {
        components: [],
        meta: { args: {}, code: {}, component: null, title: section.name },
        stories: [],
      }),
      failed: failure.kind,
      file: section.file,
    });
  }

  /** `sheet` told the pane, and kept for one that has yet to say hello. */
  const tellSheet = (sheet: SheetOnPage) => {
    window.__cawcoSheetsOnPage = {
      ...window.__cawcoSheetsOnPage,
      [sheet.file]: sheet,
    };
    dispatchEvent(new CustomEvent("cawco:sheet", { detail: sheet }));
  };

  /**
   * The section's sheet told the pane (the inspector, the design graph's
   * model) as its module carries it, its props those last read: the pane
   * reaches its first state from the stories it names, so no draw waits on
   * docgen. Then whole, its components' props too, read from the stage
   * (core `SHEET_PATH`). The stage's own page, which no pane reads, asks
   * for none. An answer older than the section's newest ask is let go.
   */
  async function said(section: Section): Promise<void> {
    // No pane reads a stage's render: it asks for no sheet's docgen.
    if (!section.mod || by !== "panel") {
      return;
    }
    const asked = (sheetAsks.get(section.file) ?? 0) + 1;
    sheetAsks.set(section.file, asked);
    tellSheet({
      ...section.mod.SHEET,
      components: window.__cawcoSheetsOnPage?.[section.file]?.components ?? [],
    });
    // Beside the page, as its report is posted (core `SHEET_PATH`).
    const at = new URL(built?.sheets[section.file] ?? "sheet", location.href);
    if (!built) {
      at.search = new URLSearchParams({ file: section.file }).toString();
    }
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
    tellSheet({
      ...read,
      stories: namedKept(read.stories, spec.named?.[section.file]),
      file: section.file,
    });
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
     * state. Its sheet, whose props the save may have changed, is read again
     * once the update has applied. A section the same update loads
     * again (`cawco:section`: a file nothing accepts) is read as it is shown;
     * one the save broke waits for the save that mends it.
     */
    const swapPending = new Set<Section>();
    /**
     * The sections the coming update's save reaches that failed, or a story
     * of which threw: loaded again as it applies. A framework swaps only
     * what it drew, and a module a story imports as it renders that threw
     * once throws the same at its address for good.
     */
    const failedReached = new Set<Section>();
    win.addEventListener(SECTION_SWAPPED, (event) => {
      for (const file of event.detail ?? []) {
        const section = sectionOf(file);
        if (section?.loaded && !threwSinceLoad.has(section)) {
          swapPending.add(section);
        } else if (section) {
          failedReached.add(section);
        }
      }
    });
    /** A section that failed, or threw, loaded again as a save reaches it. */
    const loadAgain = (section: Section) => {
      shared.ownLoads.onceMore(section.file);
      section.loaded = false;
      section.loading = undefined;
      quietly(
        loadSection(section, true).then(() => {
          dispatchEvent(new CustomEvent("cawco:hmr"));
        })
      );
    };
    /** The sections a save reached while they loaded. */
    const reachedLoading = new Set<Section>();
    /**
     * A save reached a section that failed, threw or is still loading: it is
     * loaded again, one still loading once that settles, however it does.
     * What it loads may be from before the save, and Vite's client passes an
     * update by for a module that has yet to run.
     */
    const saveReached = (section: Section) => {
      if (section.loaded || (section.failure && !section.loading)) {
        loadAgain(section);
      } else if (section.loading && !reachedLoading.has(section)) {
        reachedLoading.add(section);
        quietly(
          section.loading.then(() => {
            reachedLoading.delete(section);
            loadAgain(section);
          })
        );
      }
    };
    /** How many updates Vite has sent the document. */
    let updatesSeen = 0;
    /**
     * A module compiled and didn't run as an update applied: it threw, or
     * imports a name that isn't there. Each drawn section drawn from it says
     * so in its own place, as a load that threw does; one the same save
     * reaches that isn't stays as it stands, with what was pressed in it.
     * Its framework can't swap that module from here on, the module's run
     * having let go of what it accepted, so the section stands as never
     * loaded and the next save that reaches it loads it again; at once,
     * where one has come already. A module that doesn't compile is the
     * stage's to say (SECTION_BROKEN).
     */
    const updateFailed = async (url: string) => {
      const live = frame?.entry.live;
      if (!live) {
        return;
      }
      const seen = updatesSeen;
      const failed = live.failed(url);
      const words = await stageSaid({ module: failed.module });
      const drawn = words.flatMap(({ error, file }) => {
        const section = error ? null : sectionOf(file ?? "");
        return section ? [section] : [];
      });
      if (drawn.length === 0) {
        return;
      }
      const threw = await failed.thrown();
      for (const section of drawn.filter((one) => one.loaded && !one.failure)) {
        if (threw) {
          brokenAt.set(section.file, performance.now());
          const failure = thrownFailure(threw.error);
          section.loaded = false;
          section.loading = undefined;
          failSection(section, failure);
        }
        if (!threw || seen !== updatesSeen) {
          loadAgain(section);
        }
      }
      later();
    };
    win.addEventListener("cawco:update-failed", (event) =>
      quietly(updateFailed(event.detail))
    );
    /** The sections a save swapped in place told the mode, their sheets read again; a task after the update, when the words of a save that broke one, queued behind it in Vite's client, are heard. */
    const readSwapped = async (swapped: Section[]) => {
      await nextTask();
      for (const section of swapped) {
        if (!section.failure) {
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
      threwSinceLoad.delete(section);
      // Loaded again: it is read as it is shown, never as swapped too.
      swapPending.delete(section);
      section.mod = mod;
      const since = performance.now();
      quietly(
        fromStage(section.file, () => ownMade(section)).then(
          () => {
            // Loaded again since, or a save that broke it was said after this update began: it stays said until the next.
            if (
              section.mod !== mod ||
              (brokenAt.get(section.file) ?? Number.NEGATIVE_INFINITY) >= since
            ) {
              return;
            }
            show(section, mod);
            dispatchEvent(new CustomEvent("cawco:hmr"));
          },
          async (error: unknown) => {
            failSection(section, await loadFailure(error, section.file));
            later();
          }
        )
      );
    });
    /*
     * A save broke a module a drawn section is drawn from (the stage's
     * SECTION_BROKEN, Vite's error with it): the section says so in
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
      const { error, files: broken } = event.detail;
      const failure = failureOf(error);
      for (const file of broken) {
        const section = sectionOf(file);
        if (!section?.loaded) {
          continue;
        }
        brokenAt.set(section.file, now);
        failSection(section, failure);
      }
      later();
    });
    // An update passed the document by: its page asks what of its files that was.
    win.addEventListener("cawco:behind", () => quietly(level()));
    if (by === "panel" && frame?.entry.live?.edition?.heard()) {
      // Saved while it loaded behind the one that stood, with nobody here to hear it.
      quietly(
        nextTask().then(() => {
          for (const section of sections) {
            saveReached(section);
          }
        })
      );
    }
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
    // Saved between this document's code being gathered and its socket opening: no update came of it.
    win.addEventListener(SECTION_BEHIND, (event) => {
      const section = sectionOf(event.detail ?? "");
      if (section) {
        saveReached(section);
      }
    });
    // A states file it found missing is written: its section loads again, with no reload of the canvas.
    win.addEventListener(SECTION_WRITTEN, (event) => {
      const section = sectionOf(event.detail ?? "");
      if (!section || section.loaded || section.loading) {
        return;
      }
      loadAgain(section);
    });
    /*
     * A section that failed, named in an update Vite sends (a file
     * its graph imports changed: Vite's propagation reaches its section's
     * module, which accepts itself) or drawn from the component it swaps
     * (SECTION_SWAPPED, ahead of it), loads again. Its module never ran, so it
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
      updatesSeen += 1;
      if (sharedFailed) {
        loadAnew();
        return;
      }
      const updated = new Set((event.detail ?? []).map(sectionOfPath));
      const reached = new Set(failedReached);
      failedReached.clear();
      for (const section of sections) {
        const named = updated.has(section.file);
        // One drawn and named, Vite loads again itself (`cawco:section`).
        if (
          section.loaded
            ? reached.has(section) && !named
            : named || reached.has(section)
        ) {
          saveReached(section);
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
    close: () => {
      // Taken out here, and none of a story's doing.
      ran = null;
      for (const section of sections) {
        quietly(section.own?.close() ?? Promise.resolve());
      }
      frame?.el.remove();
      opening.closed();
    },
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
    get ready() {
      return arriving.promise;
    },
    onFrame: (heardIt) => {
      frameHeard.push(heardIt);
    },
    argsOf,
    csfOf,
    dressBody,
    drew: (section, story) => tellStage(section, story, null),
    errorsNow: () => [...shared.pageErrors(), ...errors.all()],
    failedCard,
    fills: (section, story) => screenFilled.has(fillKey(section.file, story)),
    fillsScreen,
    heard,
    later,
    loadSection,
    measuring: by === "stage" && shared.params.get(MEASURE_PARAM) === "1",
    mountInto,
    readyStory,
    open,
    ownArgsOf,
    quietly,
    rewriteAll,
    said,
    schemeOf,
    sectionOf,
    serve: () => undefined,
    sizeBody,
    sizeFrame,
    sourced,
    threwNow: () => [...thrown.values()],
    touched,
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
    // "(prefers-reduced-motion: no-preference)" holds "reduce" too, in
    // "reduced": only the value after the colon says which is asked.
    const reduce = REDUCE_ASKED.test(query);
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

const REDUCED_QUERY = /prefers-reduced-motion/u;
/** A reduced-motion query that asks for reduce. */
const REDUCE_ASKED = /prefers-reduced-motion\s*:\s*reduce/u;
