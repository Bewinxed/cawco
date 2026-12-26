/**
 * The reader: what the daemon's own page of a canvas (`by=stage`, agent
 * stage-render.ts) reads of each states file for the render report, and
 * posts to the stage, the one source every tool answers from.
 *
 * Each section is read in the rig, a world off screen no one sees: each
 * story mounted as the drawing would be, read at rest, probed in each
 * interaction its CSS reaches, then taken down; then each move played from
 * its `from`. The page posts as each section is read, and reads a section
 * again as a save reaches it, in a document of its own ({@link readerOf}),
 * so the daemon's kept page answers a read after a save with the frames of
 * the files as they stand.
 *
 * Only the stage's own page runs it: reader.ts, the `by=stage` entry, is
 * the one module that imports this one (biome.jsonc bans its import
 * anywhere else). A page a person uses (the panel, a Preview)
 * draws and never reads, so no read takes their focus, hears their keys,
 * scrolls their page or holds their main thread.
 */

import { readWithin } from "@cawco/core/bounded";
import {
  type AnimationRead,
  argDirectionsOf,
  directionKey,
  directionsDrawnKey,
  FORMS,
  type FrameRender,
  type Interaction,
  type MoveRender,
  type PageError,
  type PageSection,
  type PostedAnswer,
  type PostedReport,
  type Story,
  type SweepStep,
  screenHeight,
  storyWindow,
  viewDrawnKey,
} from "@cawco/core/stage";
import { MOTION_MS, PLAY_MS } from "@cawco/core/stage-measure";
import { queriesIn, userEventIn } from "@cawco/core/stage-play";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import { firstNames } from "@cawco/providers/names";
import { type StoryBody, storyBody } from "./body";
import { stillPage } from "./held-scroll";
import { drawnBox } from "./ink";
import { layersOf, layersOnPage } from "./layers";
import {
  deltaOf,
  drew,
  elementsUnread,
  firedBetween,
  firstWords,
  lookOf,
  type Motion,
  motionOf,
  namedOf,
  pageError,
  partsOf,
  readAnimation,
  snapshot,
  valuesOf,
} from "./measure";
import {
  ARRIVE_MOST_MS,
  type CanvasState,
  type Column,
  type Csf,
  FORCED,
  frameTick,
  HELD,
  type Mounted,
  moduleOf,
  nextTask,
  type Page,
  type Probe,
  type Reader,
  type ReaderHost,
  type Section,
  statesOwn,
  untilArrived,
  untilSettled,
} from "./page";
import { allClass, type PseudoState } from "./pseudo";

/** Where the rig reads a story: at a width in px, always. */
type RigColumn = Column & { width: number };

/** The pseudo-class whose rules decide whether an interaction is reached. */
const DECIDES: Record<Exclude<Interaction, "rest">, PseudoState[]> = {
  hover: ["hover"],
  focus: ["focus", "focus-visible", "focus-within"],
  pressed: ["active"],
};
const FOCUSABLE =
  'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable="true"]';
/** The quiet after the last change before a report is posted. Ours. */
const REPORT_QUIET_MS = 200;
/** A story's probe's key among its section's: the story, in the direction it was drawn in where it was. */
const probeKey = (story: string, direction: string | undefined): string =>
  direction === undefined ? story : `${direction}|${story}`;

/** The gap between two stories' boxes in a section's read, px: their places in the report, one under another. */
const ROW_GAP = 24;

/** What the canvas could not force, the first few and a notice of how many more there were. */
const notForcedSaid = (refused: ReadonlySet<string>): string[] => {
  const { more, shown } = firstNames([...refused]);
  return more > 0
    ? [...shown, stageRenderWords.andMore(more, "not forced")]
    : shown;
};

/** A probe step run as one task, named for the page's timeline (`cawco probe`, its interaction and phase in its detail). */
function probePhase<T>(
  interaction: Interaction,
  phase: string,
  run: () => T
): T {
  const start = performance.now();
  try {
    return run();
  } finally {
    performance.measure("cawco probe", {
      start,
      end: performance.now(),
      detail: { interaction, phase },
    });
    // The trace holds it; the page's timeline lets it go.
    performance.clearMeasures("cawco probe");
  }
}

/** `interaction` forced on `body`, or let go. */
const forced = (
  body: HTMLElement,
  interaction: Exclude<Interaction, "rest">,
  on: boolean
) => {
  for (const state of FORCED[interaction]) {
    body.classList.toggle(allClass(state), on);
  }
};

/** Stories of a section that declare a flow move: `from` and a `play`. */
const movesOf = (section: Section): { from: string; to: string }[] =>
  (section.mod?.SHEET.stories ?? []).flatMap((one) =>
    one.play && one.from ? [{ from: one.from, to: one.name }] : []
  );

/** A way a section's stories are drawn: in a direction the design sets by args (its key and args), or as written. */
interface Way {
  args?: Record<string, unknown>;
  key?: string;
}

/** One document's rig: `page`'s sections read in it, and what they came to, for the report. Its place in the sweep is said on `state`. */
function rigOf(page: Page, state: CanvasState) {
  const { root, base, view } = page;
  /** The floating layers in the rig's width's document (layers.ts): what a play's `canvas` searches beside its body, as a play on the drawing searches the drawing's (stage.ts `layersOut`). */
  const rigLayers = () =>
    page.frame ? layersOnPage(page.frame.doc) : ([] as HTMLElement[]);

  /**
   * A body stood in the rig's width's document (runtime.ts: a viewport the
   * page holds where nobody sees it), at the width `width` it is read at:
   * the document's viewport sized to that width and its screen first, so
   * the story lays out against it as against the app's window.
   */
  function stand(body: HTMLElement, width: number): void {
    page.sizeFrame(width, screenHeight(width));
    page.frame?.holder.append(body);
  }

  /* --- What a frame reads ------------------------------------------------ */

  /** The interactions a story drawn in `body` reaches: each whose CSS rules match an element in it. */
  function reachedIn(body: HTMLElement): Interaction[] {
    const found: Interaction[] = ["rest"];
    for (const interaction of ["hover", "focus", "pressed"] as const) {
      const hit = DECIDES[interaction].some((pseudo) =>
        [...page.rewrite.reach[pseudo]].some((selector) => {
          let els: Element[];
          try {
            els = [...body.querySelectorAll(selector)];
          } catch {
            return false;
          }
          if (interaction !== "focus") {
            return els.length > 0;
          }
          return els.some(
            (el) =>
              el.matches(FOCUSABLE) ||
              (pseudo === "focus-within" && el.querySelector(FOCUSABLE))
          );
        })
      );
      if (hit) {
        found.push(interaction);
      }
    }
    return found;
  }

  /** The form a story is read in: the width the read names, else its own; `fit` for neither. */
  const formWords = (story: Story): string => {
    const width = view.widths?.[0] ?? story.form?.width;
    if (width === undefined) {
      return "fit";
    }
    const preset = Object.entries(FORMS).find(([, one]) => one === width)?.[0];
    return `${preset ?? "width"} ${width}`;
  };

  /**
   * A story drawn in `body`, in `column`, read for the render report at
   * `box`: drawn, empty, or failed with why (its mount threw, its own width
   * is one the stage can't read, it drew at its body's floor); its first
   * words, the parts it is made of and, at rest, its look (`lookOf`).
   */
  function frameOf(
    story: Story,
    body: HTMLElement,
    column: RigColumn,
    error: PageError | undefined,
    box: FrameRender["box"]
  ): FrameRender {
    let drawnAs: FrameRender["state"] = "empty";
    let said = error;
    if (said) {
      drawnAs = "failed";
    } else if (story.formUnread && view.widths === null) {
      // Its own width is one the stage can't read: drawn at none, it would pass for drawn at a width it never asked for.
      said = {
        message: story.formUnread,
        file: null,
        line: null,
        column: null,
      };
      drawnAs = "failed";
    } else if (drew(body)) {
      drawnAs = "drawn";
    }
    // Read at rest only: a forced state's frame is its rest's, the state put on.
    const look =
      drawnAs === "drawn" && column.interaction === "rest"
        ? lookOf(body)
        : null;
    const unread = elementsUnread(body);
    return {
      story: story.name,
      label: story.label,
      form: formWords(story),
      interaction: column.interaction,
      scheme: page.schemeOf(column),
      width: column.width,
      state: drawnAs,
      box,
      text: firstWords(body),
      parts: partsOf(body, root),
      ...(unread ? { elements: unread } : {}),
      ...(look ? { look } : {}),
      ...(said ? { error: said } : {}),
    };
  }

  /* --- Probes: each story's states read off screen ----------------------- */

  /**
   * A story mounted in `body`, standing at rest, probed in each interaction
   * it reaches, read from computed style alone (measure.ts `motionOf`,
   * `firedBetween`): the delta each state makes, and the transitions and
   * keyframes it fires. `atState` reads the body in each state as the
   * state's values are read, its frame for the report. The engine's
   * animation list is never asked: Chromium's `getAnimations` costs as
   * many animations as the page holds, whatever it is asked on (a body,
   * one element or the document took 1,038 ms each with 10,000 looping
   * elsewhere on the page, 9 ms with 1,000). So a probe costs its own
   * story's elements, whatever the page around it holds.
   *
   * Each style the body takes costs a restyle of every element in it,
   * through the project's whole sheet (the dashboard's 5,455 rules: 6 ms
   * for a 151-element body), so each is taken once and read whole, a task
   * of its own: at rest, the keyframes it names; each state forced, the
   * motion it declares (the hold let go only within the task, so what it
   * would run never starts); then held still (`cawco-held`, PAGE_CSS: no
   * keyframes, no transitions, so each read is the base style, never a
   * frame of a loop or a transition on its way), its values at rest, then
   * each state's values and frame. Of the values, a transition's
   * properties are read only where it runs (a duration past 0): every
   * element declares `all 0s`, and reading all it names read every
   * watched property twice more on every element.
   */
  async function probe(
    body: HTMLElement,
    reached: Exclude<Interaction, "rest">[],
    atState: (interaction: Exclude<Interaction, "rest">) => void
  ): Promise<Probe> {
    const read: Probe = { delta: new Map() };
    if (reached.length === 0) {
      return read;
    }
    const named = probePhase("rest", "motion at rest", () => namedOf(body));
    body.classList.add(HELD);
    try {
      const motions = new Map<Exclude<Interaction, "rest">, Motion>();
      for (const interaction of reached) {
        await nextTask();
        motions.set(
          interaction,
          probePhase(interaction, "motion forced", () => {
            body.classList.remove(HELD);
            forced(body, interaction, true);
            const motion = motionOf(body);
            forced(body, interaction, false);
            body.classList.add(HELD);
            return motion;
          })
        );
      }
      await nextTask();
      const before = probePhase("rest", "values at rest", () => ({
        watched: snapshot(body),
        moved: valuesOf(...motions.values()),
      }));
      for (const [interaction, motion] of motions) {
        await nextTask();
        probePhase(interaction, "values forced", () => {
          forced(body, interaction, true);
          try {
            read.delta.set(interaction, {
              animations: firedBetween(
                named,
                motion,
                before.moved,
                valuesOf(motion)
              ),
              ...deltaOf(before.watched, snapshot(body), root),
            });
            atState(interaction);
          } finally {
            forced(body, interaction, false);
          }
        });
      }
    } finally {
      body.classList.remove(HELD);
    }
    return read;
  }

  /* --- Moves: `from` + `play` ------------------------------------------ */

  /**
   * Plays move `to` on its `from`, mounted as any story is read ({@link
   * mountInRig}): in the direction asked, at its own width and in the
   * scheme the frames are read in; every animation it fired, read as it
   * started. The `play` is the one the start story's own copy of the states
   * file holds, so what it closes over and brings in with `import()` is
   * what that story's setup wrote. The story it leads to is not mounted: its
   * `beforeEach`, loaders and decorators have no part in a move into it.
   */
  async function playMove(
    section: Section,
    { from, to }: { from: Story; to: string },
    way: Way
  ): Promise<MoveRender> {
    const move: MoveRender = {
      from: from.name,
      to,
      animations: [],
      ...(way.key === undefined ? {} : { direction: way.key }),
    };
    const { body, into, mounted, ready } = await mountInRig(
      section,
      from,
      way.args
    );
    try {
      await untilArrived(mounted);
      await playOn(body, move, {
        args: ready.spec.args,
        mounted,
        play: page.csfOf(moduleOf(section, from.name), to)?.play,
      });
      if (into.error && !move.error) {
        move.error = into.error;
      }
      return move;
    } finally {
      mounted?.unmount();
      body.remove();
    }
  }

  /** `play` run on the story mounted in `body`, what it fired and what stopped it put on `move`. */
  async function playOn(
    body: StoryBody,
    move: MoveRender,
    {
      args,
      mounted,
      play,
    }: {
      args: Record<string, unknown>;
      mounted: Mounted | undefined;
      play: Csf["play"];
    }
  ): Promise<void> {
    if (!play) {
      move.error = {
        message: `${move.to} has no play to move by.`,
        file: null,
        line: null,
        column: null,
      };
      return;
    }
    const seen = new Set<Animation>();
    const reads: AnimationRead[] = [];
    const t0 = Number(body.ownerDocument.timeline.currentTime);
    let watching = true;
    /** Every animation running in the body that was not seen yet, read as it started. */
    const look = () => {
      for (const one of body.getAnimations({ subtree: true })) {
        if (!seen.has(one)) {
          seen.add(one);
          reads.push(readAnimation(one, t0));
        }
      }
    };
    const watch = () => {
      look();
      if (watching) {
        requestAnimationFrame(watch);
      }
    };
    requestAnimationFrame(watch);
    let current = { ...args };
    try {
      const played = await readWithin(PLAY_MS, async () =>
        play({
          args: current,
          canvasElement: body,
          canvas: queriesIn(body, rigLayers),
          loaded: mounted?.loaded ?? {},
          userEvent: userEventIn(body),
          step: async (_name: string, run: () => Promise<void>) => await run(),
          update: async (next: Record<string, unknown>) => {
            current = { ...current, ...next };
            mounted?.update(next);
            await frameTick();
          },
        })
      );
      if (played.kind === "unanswered") {
        throw new Error(`${move.to}'s play ran past ${PLAY_MS / 1000} s.`);
      }
      // The motion it started, played out (or the wait's end): each run's
      // end awaited, never a frame polled, so a page no frame comes to
      // waits once to the end and does not spin; a run one of them starts
      // as it ends is seen on the frame after.
      look();
      const end = performance.now() + MOTION_MS;
      // A loop is the state's own (page.ts `statesOwn`): it never ends, and nothing waits on it.
      const stillRuns = () =>
        [...seen].filter(
          (one) => one.playState === "running" && !statesOwn(one)
        );
      let running = stillRuns();
      while (running.length > 0 && performance.now() < end) {
        await readWithin(Math.max(0, end - performance.now()), () =>
          Promise.all(running.map((one) => one.finished.catch(() => null)))
        );
        await frameTick();
        look();
        running = stillRuns();
      }
      if (running.length > 0) {
        move.stillRunning = running.length;
      }
    } catch (error) {
      move.error = pageError(error, root, base);
    } finally {
      watching = false;
    }
    move.animations = reads;
  }

  /** The width's document the rig draws in, once it is open. */
  async function docReady(): Promise<Document> {
    await page.ready;
    if (!page.frame) {
      throw new Error("[cawco] the reader's document isn't open");
    }
    return page.frame.doc;
  }

  /** Every move of a section played off screen, in each of its directions: what each fires, for the report. */
  async function playAll(
    section: Section,
    stop: () => boolean
  ): Promise<MoveRender[]> {
    const moves: MoveRender[] = [];
    for (const way of waysOf(section)) {
      for (const { from, to } of movesOf(section)) {
        await nextTask();
        if (stop()) {
          return moves;
        }
        const start = section.mod?.SHEET.stories.find(
          (one) => one.name === from
        );
        if (!start) {
          moves.push({
            from,
            to,
            animations: [],
            error: {
              message: `${to} starts from ${from}, which ${section.file} has no story of.`,
              file: null,
              line: null,
              column: null,
            },
          });
          continue;
        }
        sweepOn(section, "move", to);
        // Its mount and play are the component's: its own scrolls of the page are stopped (held-scroll.ts), so a picture's posed drawing stays where it stands.
        moves.push(
          await stillPage(() => playMove(section, { from: start, to }, way))
        );
      }
    }
    return moves;
  }

  /* --- The report: each section read in the rig --------------------------- */

  /** Where the sweep stands, for the stage's render to name when it runs out of time (stage-render.ts). */
  const sweepOn = (section: Section, step: SweepStep, story?: string) => {
    state.sweepAt = { file: section.file, step, ...(story ? { story } : {}) };
  };

  /**
   * The width `story` is read at, by the rule its picture is drawn by
   * (stage.ts `slotOf`), so the two agree: the width the read names, over
   * the story's own (`parameters.viewport`) as the drawing takes it; else
   * its own, else the desk's. Only a read names a width here: the width a
   * person picks is their own page's, which reads nothing.
   */
  const widthRead = (story: Story | undefined): number =>
    view.widths?.[0] ?? storyWindow(story?.form?.width);

  /** The column `story` is read in: the view's scheme, at {@link widthRead}. */
  const rigColumn = (story: Story): RigColumn => ({
    interaction: "rest",
    scheme: view.scheme === "both" ? "light" : view.scheme,
    width: widthRead(story),
  });

  /** A story mounted in the rig, in a body of its own dressed as the drawing would be: in a direction, with its args over the story's. */
  async function mountInRig(
    section: Section,
    story: Story,
    direction: Record<string, unknown> | undefined
  ) {
    const body = storyBody(await docReady());
    page.dressBody(
      body,
      rigColumn(story),
      story,
      page.fills(section, story.name)
    );
    stand(body, rigColumn(story).width);
    const into: { error?: PageError } = {};
    const ready = await page.readyStory(section, story.name, () => ({
      ...page.argsOf(section, story.name),
      ...direction,
    }));
    const mounted = page.mountInto(body, ready, into);
    return { body, mounted, into, ready };
  }

  /**
   * The ways a section's stories are drawn: in each direction of the
   * design set by its args over this states file (each its key and args),
   * else once, as written.
   */
  const waysOf = (section: Section): Way[] => {
    const directions = argDirectionsOf(page.spec, section.file);
    return directions.length > 0
      ? directions.map((one) => ({ key: directionKey(one), args: one.args }))
      : [{}];
  };

  /**
   * A section's stories read in the rig, one at a time, each its own
   * tasks: mounted as the drawing would be (the view's scheme, its own
   * width or the one picked), read at rest once it has settled, then probed in each interaction its CSS reaches ({@link probe}),
   * each state's frame read as its values are; then taken down, its box
   * under the one before, as a column. One mount serves its frames and its
   * probe. Where the design's directions are arg values over this states
   * file, every story is read in each direction, each frame naming it.
   * Ended between two stories once `stop` says so: its file was saved again,
   * and nothing keeps what is read of the code before.
   */
  async function readInRig(
    section: Section,
    stop: () => boolean
  ): Promise<{ frames: FrameRender[]; reached: Map<string, Interaction[]> }> {
    const stories = section.mod?.SHEET.stories ?? [];
    const read: FrameRender[] = [];
    const probes = new Map<string, Probe>();
    const reachedOf = new Map<string, Set<Interaction>>();
    let y = 0;
    for (const way of waysOf(section)) {
      for (const story of stories) {
        if (stop()) {
          break;
        }
        y = await readStory(section, story, way, {
          read,
          probes,
          reachedOf,
          y,
        });
      }
    }
    return {
      // Each frame with its probe's delta, read once all of them are.
      frames: read.map((one) => {
        const delta = probes
          .get(probeKey(one.story, one.direction))
          ?.delta.get(one.interaction);
        return one.interaction === "rest" || !delta ? one : { ...one, delta };
      }),
      reached: new Map(
        [...reachedOf].map(([name, reached]) => [name, [...reached]])
      ),
    };
  }

  /** One story of a section read in the rig in one way ({@link waysOf}), its frames and probe kept in `into`: the next story's place under it. */
  async function readStory(
    section: Section,
    story: Story,
    way: Way,
    into: {
      probes: Map<string, Probe>;
      read: FrameRender[];
      reachedOf: Map<string, Set<Interaction>>;
      y: number;
    }
  ): Promise<number> {
    const { read, probes } = into;
    let { y } = into;
    await nextTask();
    sweepOn(section, "draw");
    // As it mounts and comes to rest, the component's own scrolls of the page are stopped (held-scroll.ts).
    const one = await stillPage(async () => {
      const mounted = await mountInRig(section, story, way.args);
      // One that never came into the page says so: read as it stands, it would pass for a story that draws nothing.
      if (!(await untilArrived(mounted.mounted))) {
        mounted.into.error ??= {
          message: stageRenderWords.stillAwaits(ARRIVE_MOST_MS / 1000),
          file: null,
          line: null,
          column: null,
        };
      }
      // Read once it has settled (page.ts `untilSettled`), as the stage's drawing is: a story that grows or animates in after it mounts is read where its motion ends, never half drawn. Its forced states are read off this one mount, after it.
      await untilSettled(mounted.body, 0);
      // And each layer it opened outside its body, which its frame holds (layers.ts).
      for (const layer of layersOf(mounted.body)) {
        await untilSettled(layer, 0);
      }
      return mounted;
    });
    try {
      // Read in a task of its own, never inside the frame it waited for.
      await nextTask();
      page.rewriteAll();
      if (page.fillsScreen(section, story, one.body)) {
        page.dressBody(one.body, rigColumn(story), story, true);
      }
      const reached = reachedIn(one.body);
      const all = into.reachedOf.get(story.name) ?? new Set<Interaction>();
      for (const interaction of reached) {
        all.add(interaction);
      }
      into.reachedOf.set(story.name, all);
      const at = y;
      // Its box holds every layer its story opened outside it, whole (ink.ts `drawnBox`), read as each frame is.
      const boxNow = () => drawnBox(one.body, story.crop, layersOf(one.body));
      const frameIn = (interaction: Interaction): FrameRender => {
        const { w, h } = boxNow();
        return {
          ...frameOf(
            story,
            one.body,
            { ...rigColumn(story), interaction },
            one.into.error,
            { x: 0, y: at, w, h }
          ),
          ...(way.key === undefined ? {} : { direction: way.key }),
        };
      };
      read.push(frameIn("rest"));
      sweepOn(section, "probe");
      const probed = await probe(
        one.body,
        reached.filter(
          (interaction): interaction is Exclude<Interaction, "rest"> =>
            interaction !== "rest"
        ),
        (interaction) => read.push(frameIn(interaction))
      );
      if (probed.delta.size > 0) {
        probes.set(probeKey(story.name, way.key), probed);
      }
      y += boxNow().h + ROW_GAP;
    } finally {
      one.mounted?.unmount();
      one.body.remove();
    }
    return y;
  }

  /** The sections read so far, as the report says them, by file. */
  const drawnHere = new Map<string, PageSection>();
  /** When the last of them was. */
  let at = new Date().toISOString();

  /**
   * States file `file` loaded into the document and read: its stories, each
   * with its probe, then its moves. Kept for the report once whole; answers
   * the interactions each story reaches, null for one that did not load or
   * was stopped.
   */
  async function readFile(
    file: string,
    stop: () => boolean
  ): Promise<Map<string, Interaction[]> | null> {
    const section = page.sectionOf(file);
    if (!section) {
      return null;
    }
    sweepOn(section, "load");
    await page.loadSection(section);
    if (!(section.loaded && section.mod) || stop()) {
      return null;
    }
    sweepOn(section, "draw");
    const { frames, reached } = await readInRig(section, stop);
    const moves = await playAll(section, stop);
    if (stop()) {
      return null;
    }
    drawnHere.set(file, {
      file,
      title: section.mod.SHEET.meta.title ?? file,
      frames,
      moves,
      notForced: notForcedSaid(page.rewrite.refused),
    });
    at = new Date().toISOString();
    return reached;
  }

  /** What the document read, for the stage: each section whole, the problems its code met, all of the one edition. */
  const report = (): Omit<PostedReport, "drawing" | "edition"> => ({
    by: "stage",
    at,
    page: { errors: page.errorsNow() },
    sections: [...drawnHere.values()],
    unnamed: page.sections.flatMap((section) =>
      (section.mod?.SHEET.stories ?? [])
        .filter((story) => !story.label)
        .map((story) => `${section.file}:${story.name}`)
    ),
    directions: directionsDrawnKey(page.spec.directions),
    view: viewDrawnKey({
      reducedMotion: view.motion === "reduce",
      width: view.widths?.[0],
      scheme: page.schemeOf({
        interaction: "rest",
        scheme: view.scheme === "both" ? "light" : view.scheme,
        width: "own",
      }),
    }),
    // A section whose module the page couldn't load posts no section: its error goes as the stage's, which knows only what it served.
    unloaded: page.sections.flatMap((section) =>
      section.failure?.kind === "page"
        ? [{ file: section.file, error: section.failure.error }]
        : []
    ),
    threw: page.threwNow(),
  });

  return { page, readFile, report };
}

/** A document open and being read ({@link rigOf}), with the edition the stage served it at. */
interface Standing extends ReturnType<typeof rigOf> {
  edition: number;
}

/**
 * The stage's own page's reader.
 *
 * A section is read whole in one document, opened for the read, whose code
 * is all of one edition or later (core `EDITION_META`): the stage writes the
 * edition as it serves the document, the post carries it, and nothing here
 * ever says a document is newer. A save is never taken into a document that
 * stands: the sections it reaches are read in a new one, with none of the
 * last one's modules, mocks or runners in it. The stage keeps no draw whose
 * files were saved after its document's edition, and names it in its answer
 * to the post, to be read again.
 */
export function readerOf({ heard, open, saves, state }: ReaderHost): Reader {
  /** The states files to read in the next document, each with the edition of the save that asks it: 0 for none. */
  const owed = new Map<string, number>(state.sweeps.map((file) => [file, 0]));
  /** The states files the document that stands is still to read, or to hear the stage's answer of. */
  const under = new Set<string>();
  /** The edition each states file was last read at. */
  const readAt = new Map<string, number>();
  /** The interactions each story reaches, by its states file, as last read. */
  const reached = new Map<string, Map<string, Interaction[]>>();
  let standing: Standing | null = null;
  /** The reading under way; done once nothing is owed. */
  let turn: Promise<void> | null = null;

  /** The states files the page is drawing: owed, being read, or posted and not answered yet. */
  const drawing = (): string[] => [...new Set([...owed.keys(), ...under])];

  /** `file` to be read at `edition` or later. */
  function owe(file: string, edition: number): void {
    owed.set(file, Math.max(edition, owed.get(file) ?? 0));
    turn ??= readOwed().finally(() => {
      turn = null;
      // One owed since the last look, before this ran.
      for (const [left, at] of owed) {
        owe(left, at);
      }
    });
    turn.catch(heard);
  }

  /** A new document for `files`, in place of the one that stood; null where it never opened, which the page's errors say. */
  async function opened(files: string[]): Promise<Standing | null> {
    const page = open(files);
    page.open();
    const edition = await page.ready.then(
      () => page.frame?.edition ?? null,
      (error: unknown) => {
        heard(error);
        return null;
      }
    );
    standing?.page.close();
    standing = edition === null ? null : { ...rigOf(page, state), edition };
    if (!standing) {
      page.close();
    }
    return standing;
  }

  /** Everything owed read, a document for each round of it. */
  async function readOwed(): Promise<void> {
    while (owed.size > 0) {
      const files = [...owed.keys()];
      const now = await opened(files);
      for (const file of files) {
        // One saved since the document was served waits for the next. With no document nothing is read, and the daemon's read answers so.
        if (!now || (owed.get(file) ?? 0) <= now.edition) {
          owed.delete(file);
          if (now) {
            under.add(file);
            readAt.set(file, now.edition);
          }
        }
      }
      if (now) {
        await readUnder(now);
      } else {
        state.reports += 1;
      }
    }
    state.sweepAt = null;
    state.swept = true;
  }

  /** Each file the document `now` is to read, read in turn; what a document that went away left is owed to the next. */
  async function readUnder(now: Standing): Promise<void> {
    for (const file of [...under]) {
      // One that couldn't be read says why among the page's errors, and is posted as no draw.
      await readOne(now, file).catch(now.page.heard);
      under.delete(file);
      if (!stands(now)) {
        owe(file, 0);
      }
    }
  }

  /** Whether document `now` is still the one in its frame: Vite's client loads a page again where an update has no module to take it (its dependencies bundled anew, a tsconfig changed), and what is left of the one that stood reads as a page with no styles and no size. */
  const stands = ({ page: { frame } }: Standing): boolean =>
    !!frame && frame.el.contentDocument === frame.doc;

  /** `file` read in the document `now` and posted, unless a save asks for it again or the document goes away meanwhile. */
  async function readOne(now: Standing, file: string): Promise<void> {
    const again = () => owed.has(file) || !stands(now);
    if (again()) {
      return;
    }
    const found = await now.readFile(file, again);
    if (again()) {
      return;
    }
    if (found) {
      reached.set(file, found);
    }
    state.sweepAt = { file, step: "post" };
    await post(now, file);
    if (!(again() || state.drawn.includes(file))) {
      state.drawn.push(file);
    }
  }

  /** What document `now` read, posted, `file` just now; each section the stage kept nothing of owed again. */
  async function post(now: Standing, file?: string): Promise<void> {
    const report = now.report();
    // One saved again since it was read is read again: its last draw is nobody's.
    const sections = report.sections.filter((one) => !owed.has(one.file));
    const said = new Set([file, ...sections.map((one) => one.file)]);
    const posted: PostedReport = {
      ...report,
      sections,
      drawing: drawing().filter((one) => !said.has(one)),
      edition: now.edition,
    };
    let answer: PostedAnswer = { again: [] };
    try {
      const answered = await fetch(new URL("rendered", location.href), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(posted),
      });
      if (answered.ok) {
        answer = await answered.json();
      }
    } catch {
      // The stage is away: its pages are let go with it.
    }
    state.reports += 1;
    for (const refused of answer.again) {
      owe(refused, 0);
    }
  }

  let reportTimer: ReturnType<typeof setTimeout> | undefined;
  /** An error the document met after its sections were read: posted with them once the page has been quiet a moment. */
  function later(): void {
    clearTimeout(reportTimer);
    reportTimer = setTimeout(() => {
      if (standing && !turn) {
        post(standing).catch(heard);
      }
    }, REPORT_QUIET_MS);
  }

  saves(state.files, ({ edition, files }) => {
    for (const file of files) {
      const last = readAt.get(file);
      if (last === undefined ? owed.has(file) : last < edition) {
        owe(file, edition);
      }
    }
  });

  Object.assign(state, {
    draw: (files: readonly string[]) => {
      const now = new Set(drawing());
      for (const file of files) {
        if (state.files.includes(file) && !now.has(file)) {
          owe(file, 0);
        }
      }
    },
    drawing,
  });

  return {
    interactions: async (file, story) => {
      if (!(reached.has(file) || drawing().includes(file))) {
        owe(file, 0);
      }
      while (turn && drawing().includes(file)) {
        await turn;
      }
      return reached.get(file)?.get(story) ?? ["rest"];
    },
    later,
    sweep: () => {
      for (const [file, edition] of owed) {
        owe(file, edition);
      }
      if (owed.size === 0) {
        // A state no states file holds: the render reads the page's refusal.
        state.swept = true;
        state.reports += 1;
      }
    },
  };
}
