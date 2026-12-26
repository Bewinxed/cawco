/**
 * A move measured on the stage's own drawing (design perf-read §2), on the
 * page a render opened to measure (stage-render.ts, core `MEASURE_PARAM`):
 * the DevTools Protocol slows the main thread as the agent asked, a scan
 * reads the move's length and warms the engine, three traced repeats are
 * recorded and read with DevTools' own trace engine
 * (`@paulirish/trace_engine`, stage-trace.ts), two untimed plays say who
 * ran the costly frames and what caused each forced layout
 * (stage-attribution.ts), then the move repeats at ten times the
 * animations' speed while the memory counters are read after garbage
 * collection, fuite's 7 times unless the agent asks more. A count is a
 * forced collection and DOM counters after every repeat (the steady line
 * a leak needs is read through them all) and the page's objects counted at
 * three points only, the heap walk being the costly read.
 * Every repeat mounts its start afresh (canvas stage.ts `measure`): a
 * play has no inverse to undo it with, so each starts alike and what one
 * leaves behind shows. A fresh mount loads the story's modules again, and
 * what they set up for the page's life (a store's listeners on the window)
 * stays: a few repeats that mount and move nothing say how much, and it is
 * taken off every repeat's count, so what is left is the move's. Every press, key and word of a move reaches the page
 * as real input (`deliver`, canvas real-input.ts), so the read charges the
 * component and its libraries alone.
 *
 * The read runs until its render's asker lets it go (stage-render.ts, the
 * hub's abandon): the traced plays must end before that, the attribution
 * plays run unless it came, and the memory pass runs the repeats asked
 * until it comes, and says `cut` when that is fewer than asked.
 *
 * What the numbers say becomes faults by core stage-measure.ts's rules; a
 * move that can't be measured is refused in the page's or this file's
 * words (core words/stage-measure.ts).
 */

import type { Scheme } from "@cawco/core/stage";
import {
  COMPOSITING_OFF,
  EVERY_FRAME_SHARE,
  type ForcedLayout,
  MEASURE_CPU_RATE,
  MEASURE_INPUT,
  MEASURE_REPEATS,
  type MeasureAsk,
  type MeasureInput,
  type MeasureMove,
  type MeasurePass,
  type MeasureRead,
  type MeasureRun,
  MOTION_MS,
  MOVE_QUIET_MS,
  median,
  moveOf,
  NO_VISIBLE_CHANGE,
  type NonComposited,
  type TraceFrame,
  tenths,
  trendAt,
  trendOf,
} from "@cawco/core/stage-measure";
import { faultsOf } from "@cawco/core/stage-measure-faults";
import { measureWords as words } from "@cawco/core/words/stage-measure";
import { Schema } from "effect";
import type { Browser, CDPSession, Page } from "playwright-core";
import { forcedAllNow, measureNow, namedNow } from "./in-page/page";
import {
  inputTasks,
  recorded,
  sampledWork,
  writesBehind,
} from "./stage-attribution";
import {
  droppedByHarness,
  forcedIn,
  harnessOf,
  longestGap,
  parsedTrace,
  type TraceContext,
  type TraceEvent,
  US,
  workIn,
} from "./stage-trace";

/** The trace categories read (design perf-read §2): the subset of DevTools' own recording list that answers frames, style, layout, compositing and the play windows, its profiler and source rundowns left out. */
const TRACE_CATEGORIES = [
  "devtools.timeline",
  "disabled-by-default-devtools.timeline",
  "disabled-by-default-devtools.timeline.frame",
  "disabled-by-default-devtools.timeline.stack",
  "blink.user_timing",
];
/** Repeats the memory pass makes before its baseline, uncounted: what its first repeat makes once. */
const MEMORY_WARM = 1;
/** Repeats that mount the start and make no move, counted from the first: enough that one odd count is not the middle one. */
const MOUNTS = 4;
/** Traced repeats: their figures are medians, a drop counts once it repeats in two, so one play the scan left cold moves neither. */
const TRACED = 3;
/** Untimed plays after the traced ones (stage-attribution.ts): one the CPU sampler watches, one with Chrome's invalidation tracking on. */
const ATTRIBUTED = 2;
/** How much faster the animations run in the memory repeats (CDP `Animation.setPlaybackRate`). */
const MEMORY_RATE = 10;
/** The inspector's group the object count's handles stand in, let go after each count. */
const OBJECTS_GROUP = "cawco-measure-objects";
/** The fewest memory repeats a trend is read from. */
const TREND_LEAST = 3;
/** The fewest motion frames whose layouts say whether layout ran every frame: the press's own frame lays out once. */
const EVERY_FRAME_LEAST = 3;
/** What Chrome answers `DOM.resolveNode` for a node no longer in its document's tree. */
const NODE_GONE = "No node with given id found";

/** What the read is asked: the state's picture key and how it stands, the move. */
export interface MeasureTask {
  /** Told at each answer of the page's: a repeat done (stage-render.ts `movedLive`). */
  alive: () => void;
  ask: MeasureAsk;
  key: string;
  scheme: Scheme;
  /** Its render's asker's: aborts once the hub lets the read go, and the measurement answers the repeats it ran by then. */
  signal: AbortSignal;
  window: [number, number];
}

/** One counter reading after garbage collection. */
interface Counters {
  documents: number;
  heap: number;
  listeners: number;
  nodes: number;
}

/** A refusal in words: the read answers it as its error. */
class Refused extends Schema.TaggedError<Refused>()("Refused", {
  message: Schema.String,
}) {}

/**
 * One step of the page's real input (core `MEASURE_INPUT`), delivered by
 * Playwright's own mouse, keyboard and touchscreen: CDP
 * `Input.dispatchMouseEvent`, `dispatchKeyEvent` and `dispatchTouchEvent`,
 * each answered once the page has handled it.
 */
async function deliver(page: Page, step: MeasureInput): Promise<void> {
  switch (step.by) {
    case "move":
      return await page.mouse.move(step.x, step.y);
    case "press":
      await page.mouse.down();
      return await page.mouse.up();
    case "tap":
      return await page.touchscreen.tap(step.x, step.y);
    case "key":
      return await page.keyboard.press(step.key);
    case "text":
      return await page.keyboard.type(step.text);
    default:
      throw new Error(`No input step ${JSON.stringify(step)}.`);
  }
}

/** One repeat on the page: its answer, or the page's refusal thrown. */
async function repeat(
  page: Page,
  key: string,
  move: MeasureMove,
  pass: MeasurePass,
  wait: number,
  /** The main thread's slowdown as it runs (core `MeasureRepeatAsk.rate`). */
  rate: number
): Promise<Exclude<MeasureRun, { refused: string }>> {
  const run = await page.evaluate(measureNow, { key, move, pass, rate, wait });
  if (!run) {
    throw new Refused({
      message:
        "The stage's page has no measuring: it predates it. Update the daemon on the workspace's machine, then read again.",
    });
  }
  if ("refused" in run) {
    throw new Refused({ message: run.refused });
  }
  return run;
}

/** The page's counters after two forced collections (Chrome's unified heap collects the DOM in the same pass): the one collection a counted point makes, which {@link objectsOf} reads after too. */
async function countersOf(cdp: CDPSession): Promise<Counters> {
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("HeapProfiler.collectGarbage");
  const dom = await cdp.send("Memory.getDOMCounters");
  const heap = await cdp.send("Runtime.getHeapUsage");
  return {
    heap: heap.usedSize + (heap.embedderHeapUsedSize ?? 0),
    nodes: dom.nodes,
    listeners: dom.jsEventListeners,
    documents: dom.documents,
  };
}

/**
 * How many JavaScript objects the page holds, read straight after
 * {@link countersOf}'s collection: every object whose prototype chain
 * holds `Object.prototype`, as V8's inspector counts them (CDP
 * `Runtime.queryObjects`, DevTools' own `queryObjects`). Machine code V8
 * compiles as a move turns hot is no object, so a count that grows by one
 * or more a repeat is the move's.
 */
async function objectsOf(cdp: CDPSession): Promise<number> {
  try {
    const { result: prototype } = await cdp.send("Runtime.evaluate", {
      expression: "Object.prototype",
      objectGroup: OBJECTS_GROUP,
    });
    if (!prototype.objectId) {
      return 0;
    }
    const { objects } = await cdp.send("Runtime.queryObjects", {
      prototypeObjectId: prototype.objectId,
      objectGroup: OBJECTS_GROUP,
    });
    if (!objects.objectId) {
      return 0;
    }
    const { result } = await cdp.send("Runtime.callFunctionOn", {
      objectId: objects.objectId,
      functionDeclaration: "function () { return this.length; }",
      returnByValue: true,
    });
    return typeof result.value === "number" ? result.value : 0;
  } finally {
    // The array it answered holds every object: let go, or it keeps them all.
    await cdp.send("Runtime.releaseObjectGroup", {
      objectGroup: OBJECTS_GROUP,
    });
  }
}

/** What a fresh mount leaves by itself, a repeat: the median growth of each counter over {@link MOUNTS} of them, and of the page's objects, counted before and after. The first makes what it makes once, so the growth is read from it. */
async function mountsLeave(
  cdp: CDPSession,
  mounted: () => Promise<Counters>,
  signal: AbortSignal
): Promise<{
  each: (count: (one: Counters) => number) => number;
  objects: number;
}> {
  const mounts = [await mounted()];
  const objects = await objectsOf(cdp);
  while (mounts.length < MOUNTS && !signal.aborted) {
    mounts.push(await mounted());
  }
  return {
    each: (count) =>
      median(
        mounts.slice(1).map((one, at) => count(one) - count(mounts[at] ?? one))
      ),
    // Whole objects a mount: what is over is what the first of them made once.
    objects: Math.floor(
      ((await objectsOf(cdp)) - objects) / Math.max(1, mounts.length - 1)
    ),
  };
}

/**
 * Measures `task`'s move on `page` (opened by the render to measure), in
 * `browser`: its read, or a {@link Refused} thrown with why it can't be.
 */
export async function measureMove(
  browser: Browser,
  page: Page,
  task: MeasureTask
): Promise<MeasureRead> {
  const started = Date.now();
  const { ask, key } = task;
  const speed = ask.speed ?? "slowed";
  const asked = ask.repeats ?? MEASURE_REPEATS;
  const move = moveOf(ask);
  const tooLong = () => new Refused({ message: words.tooLong });
  const cdp = await page.context().newCDPSession(page);
  // The page's plays and presses arrive as real input, so the trace holds none of a script's stand-in for them (canvas real-input.ts).
  await page.exposeBinding(MEASURE_INPUT, (_source, step: MeasureInput) =>
    deliver(page, step)
  );
  try {
    const slowed = MEASURE_CPU_RATE[speed];
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: slowed });
    let rate = slowed;
    /** One repeat at the main thread's speed now, its answer a sign of the page's life. */
    const made = async (pass: MeasurePass, wait: number) => {
      const run = await repeat(page, key, move, pass, wait, rate);
      task.alive();
      return run;
    };
    const scan = await made("scan", 0);
    const { length } = scan;
    const settledWait = length + MOVE_QUIET_MS;
    const tracedPlay = () => made("traced", settledWait);
    // Chrome writes a compositor verdict only for an animation that begins inside the recording.
    const trace = await recorded(browser, page, TRACE_CATEGORIES, async () => {
      for (let at = 0; at < TRACED; at += 1) {
        await tracedPlay();
      }
    });
    if (task.signal.aborted) {
      throw tooLong();
    }
    const read = await traceRead(trace, length);
    if (!read) {
      throw tooLong();
    }
    const nonComposited = await namesOf(cdp, read.refused);
    // The attribution plays run unless the read was let go, which answers without them: the sampled one at the traced plays' speed, the tracked one at the machine's own, as the memory pass after it.
    const attributing = !task.signal.aborted;
    const work = attributing
      ? await sampledWork(
          browser,
          page,
          TRACE_CATEGORIES,
          tracedPlay,
          length + MOVE_QUIET_MS
        )
      : null;
    // What a repeat leaves behind does not hang on the main thread's speed: the memory pass runs at the machine's own.
    rate = 1;
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    const causes = attributing
      ? await writesBehind(browser, page, TRACE_CATEGORIES, tracedPlay)
      : new Map<string, { at: string; what: string }>();
    const forced = (await forcedOf(page, read.forced)).map((one) => {
      const cause = causes.get(one.at);
      return cause ? { ...one, cause } : one;
    });
    // The rate is set with the Animation domain left off: enabled, it keeps a snapshot of every animation it sees, and its CSS agent every style sheet of every document the repeats made (a nested page's frame torn down mid-load), one document a repeat the read charged to the component.
    await cdp.send("Animation.setPlaybackRate", { playbackRate: MEMORY_RATE });
    const memoryWait = Math.round(length / MEMORY_RATE);
    /** One repeat and its counted point: a collection, then the counters. */
    const counted = async (pass: "mount" | "repeat"): Promise<Counters> => {
      const run = await made(pass, memoryWait);
      if (run.edits !== scan.edits) {
        throw new Refused({ message: words.changed });
      }
      return await countersOf(cdp);
    };
    const mounts = await mountsLeave(cdp, () => counted("mount"), task.signal);
    // The memory pass's own first repeat makes what it makes once (its code paths at ten times the animations' speed): its count is the baseline.
    const readings = [await counted("repeat")];
    const objects: [number, number][] = [[0, await objectsOf(cdp)]];
    // The repeats asked, until the read is let go, with the objects counted halfway and after the last.
    const halfway = Math.floor(asked / 2);
    for (let at = 0; at < asked; at += 1) {
      if (task.signal.aborted) {
        break;
      }
      readings.push(await counted("repeat"));
      if (at + 1 === halfway) {
        objects.push([halfway, await objectsOf(cdp)]);
      }
    }
    const ran = readings.length - 1;
    /** A counter's course over the repeats, what each one's mount leaves taken off. */
    const course = (count: (one: Counters) => number) => {
      const mounted = mounts.each(count);
      return trendOf(readings.map((one, at) => count(one) - at * mounted));
    };
    const memory =
      ran >= TREND_LEAST
        ? {
            memory: {
              objects: trendAt(
                [
                  ...objects.filter(([at]) => at < ran),
                  [ran, await objectsOf(cdp)] as const,
                ].map(([at, held]) => [
                  at,
                  Math.round(held - at * mounts.objects),
                ])
              ),
              heap: course((one) => one.heap),
              nodes: course((one) => one.nodes),
              listeners: course((one) => one.listeners),
              documents: course((one) => one.documents),
            },
          }
        : {};
    const measured: Omit<MeasureRead, "faults"> = {
      move: {
        from: scan.from,
        ...(scan.to ? { to: scan.to } : {}),
        by: move.by,
        ...(scan.on ? { on: scan.on } : {}),
      },
      changed: scan.changed,
      at: {
        width: scan.width,
        scheme: task.scheme,
        window: task.window,
        speed,
        ...(read.hz ? { hz: read.hz } : {}),
      },
      // The scan warms the engine for the traced plays, as the memory pass's first repeat does for its own.
      runs: {
        warm: 1 + MEMORY_WARM,
        traced: TRACED,
        attributed: attributing ? ATTRIBUTED : 0,
        repeats: ran,
      },
      took: Date.now() - started,
      length,
      frames: {
        ...read.frames,
        ...(work ? { work } : {}),
      },
      style: read.style,
      layout: { ...read.layout, forced },
      nonComposited,
      ...memory,
      ...(ran < asked ? { cut: true as const } : {}),
    };
    return {
      ...measured,
      faults: faultsOf(measured, {
        droppedPlays: read.droppedPlays,
        everyShare: read.everyShare,
        traced: TRACED,
        unsettledAfter: scan.unsettled ? MOTION_MS / 1000 : null,
      }),
    };
  } finally {
    await cdp
      .send("Animation.setPlaybackRate", { playbackRate: 1 })
      .catch(() => undefined);
    await cdp
      .send("Emulation.setCPUThrottlingRate", { rate: 1 })
      .catch(() => undefined);
    await cdp.detach().catch(() => undefined);
  }
}

/** A refused animation as the trace has it: what it animates, its node, Chrome's reasons and properties. */
interface Refusal {
  animation: string;
  node: number | undefined;
  nodeName: string;
  properties: string[];
  reasons: string[];
}

/** One traced play's figures. */
interface PlayRead {
  drawn: number;
  dropped: number;
  elements: number;
  every: number;
  /** The tasks its input arrived as. */
  input: MeasureRead["frames"]["input"];
  layoutCount: number;
  layoutMs: number;
  longest: number;
  longestWork: MeasureRead["frames"]["longestWork"];
  motionFrames: number;
  styleCount: number;
  styleMs: number;
}

/** One traced play's figures, from `from` to the move's `length` and its quiet past it. */
function playRead(
  context: TraceContext,
  from: number,
  length: number
): PlayRead & { layouts: TraceEvent[]; styles: TraceEvent[] } {
  const { data, harness, thread } = context;
  const to = from + (length + MOVE_QUIET_MS) * US;
  const inWindow = data.Frames.frames.filter(
    (one) => one.startTime >= from && one.startTime < to
  );
  const drawn = inWindow.filter((one) => !(one.dropped || one.idle));
  const gap = longestGap(context, inWindow, from);
  // A recalc or a layout the stage's own work forced (a query reading words) is not the component's.
  const ownOf = <Event extends TraceEvent>(events: readonly Event[]) =>
    events.filter(
      (one) => one.ts >= from && one.ts < to && !harnessOf(harness, one)
    );
  const styles = ownOf(thread.recalcStyleEvents);
  const layouts = ownOf(thread.layoutEvents);
  const motion = drawn.filter((one) => one.startTime < from + length * US);
  const laidOut = motion.filter((one) =>
    layouts.some(
      (layout) => layout.ts >= one.startTime && layout.ts < one.endTime
    )
  );
  return {
    drawn: drawn.length,
    dropped: inWindow.filter(
      (one) => one.dropped && !droppedByHarness(context, one)
    ).length,
    longest: gap.ms,
    longestWork: workIn(context, gap.from, gap.to),
    input: inputTasks(context, from, to),
    styleCount: styles.length,
    styleMs: styles.reduce((sum, one) => sum + (one.dur ?? 0), 0) / US,
    elements: styles.reduce(
      (sum, one) => sum + (one.args.elementCount ?? 0),
      0
    ),
    layoutCount: layouts.length,
    layoutMs: layouts.reduce((sum, one) => sum + (one.dur ?? 0), 0) / US,
    motionFrames: motion.length,
    every: motion.length > 0 ? laidOut.length / motion.length : 0,
    styles,
    layouts,
  };
}

/** Each animation begun between `from` and `end` (µs) that Chrome kept off the compositor, into `refused` by what it animates, its node and its reasons: the last play's node, still mounted, is the one named. */
function refusedIn(
  { data, engine }: TraceContext,
  from: number,
  end: number,
  refused: Map<string, Refusal>
): void {
  for (const animation of data.Animations.animations) {
    if (animation.ts < from || animation.ts >= end) {
      continue;
    }
    const failures =
      engine.Insights.Models.CLSCulprits.getNonCompositedFailure(animation);
    for (const failure of failures) {
      const reasons = failure.failureReasons.map(String);
      if (reasons.includes(COMPOSITING_OFF)) {
        throw new Refused({ message: words.compositingOff });
      }
      const kept = reasons.filter((one) => one !== NO_VISIBLE_CHANGE);
      const begin = animation.args.data.beginEvent.args.data;
      const name = failure.name || begin.displayName || "animation";
      const nodeName = begin.nodeName ?? "an element";
      if (kept.length > 0) {
        refused.set(`${name}|${nodeName}|${kept.join(",")}`, {
          animation: name,
          node: begin.nodeId,
          nodeName,
          properties: failure.unsupportedProperties ?? [],
          reasons: kept,
        });
      }
    }
  }
}

/** The trace of the traced plays, read: medians of their figures, the animations kept off the compositor, the stacks of forced layouts; null when it lacks their marks (the recording ended before they did). */
async function traceRead(trace: Buffer, length: number) {
  const parsed = await parsedTrace(trace);
  if (!parsed) {
    return null;
  }
  const { context, starts, ends } = parsed;
  const { data } = context;
  const plays: PlayRead[] = [];
  const refused = new Map<string, Refusal>();
  const forced: { ms: number; stack: TraceFrame[] }[] = [];
  for (const [at, start] of starts.entries()) {
    const { layouts, styles, ...play } = playRead(context, start.ts, length);
    plays.push(play);
    // The play's own window, its marks: what script forced and what Chrome kept off the compositor in it.
    const end = ends[at]?.ts ?? start.ts + (length + MOVE_QUIET_MS) * US;
    forced.push(...forcedIn(context, [...styles, ...layouts], end));
    refusedIn(context, start.ts, end, refused);
  }
  const { frames } = data.Frames;
  const played = plays.length;
  const middle = (pick: (one: PlayRead) => number) => median(plays.map(pick));
  const longestPlay = plays.reduce(
    (most, one) => (one.longest > most.longest ? one : most),
    plays[0] ?? null
  );
  const share = middle((one) => one.every);
  // The display's own rate: every frame's interval, its idle and dropped ones too.
  const frameMs = median(frames.map((one) => one.duration / US));
  return {
    hz: frameMs > 0 ? Math.round(1000 / frameMs) : null,
    frames: {
      count: middle((one) => one.drawn),
      dropped: middle((one) => one.dropped),
      longest: tenths(longestPlay?.longest ?? 0),
      input: longestPlay?.input ?? [],
      longestWork: longestPlay?.longestWork ?? {
        script: 0,
        style: 0,
        layout: 0,
        paint: 0,
      },
    },
    style: {
      count: middle((one) => one.styleCount),
      ms: tenths(middle((one) => one.styleMs)),
      elements: middle((one) => one.elements),
    },
    layout: {
      count: middle((one) => one.layoutCount),
      ms: tenths(middle((one) => one.layoutMs)),
      everyFrame:
        middle((one) => one.motionFrames) >= EVERY_FRAME_LEAST &&
        share >= EVERY_FRAME_SHARE,
    },
    everyShare: share,
    droppedPlays: plays.filter((one) => one.dropped > 0).length,
    refused: [...refused.values()],
    forced: forced.map((one) => ({ ...one, plays: played })),
  };
}

/** Each refused animation named as the stage names its element, where it still stands; the trace's node name where it is gone. */
async function namesOf(
  cdp: CDPSession,
  refused: readonly Refusal[]
): Promise<NonComposited[]> {
  const named: NonComposited[] = [];
  for (const one of refused) {
    let said: { element: string; source: string | null } | null = null;
    if (one.node !== undefined) {
      // A node gone with its play's drawing resolves to nothing: the trace's own name stands in.
      const node = await cdp
        .send("DOM.resolveNode", { backendNodeId: one.node })
        .catch((error: unknown) => {
          if (String(error).includes(NODE_GONE)) {
            return null;
          }
          throw error;
        });
      if (node?.object.objectId) {
        const { result } = await cdp.send("Runtime.callFunctionOn", {
          objectId: node.object.objectId,
          functionDeclaration: namedNow.toString(),
          returnByValue: true,
        });
        said = result.value ?? null;
      }
    }
    named.push({
      animation: one.animation,
      element: said?.element ?? one.nodeName,
      ...(said?.source ? { source: said.source } : {}),
      reasons: one.reasons,
      properties: one.properties,
    });
  }
  return named;
}

/** Each forced layout placed in the project's code (canvas forced.ts), by its place: how often and how long a traced play, the stage's own left out. Each distinct stack is placed once, in one call to the page. */
async function forcedOf(
  page: Page,
  forced: readonly { ms: number; plays: number; stack: TraceFrame[] }[]
): Promise<ForcedLayout[]> {
  const stacks = new Map<string, TraceFrame[]>();
  for (const one of forced) {
    stacks.set(JSON.stringify(one.stack), one.stack);
  }
  const placedAll = await page.evaluate(forcedAllNow, [...stacks.values()]);
  const placedBy = new Map(
    [...stacks.keys()].map((stack, at) => [stack, placedAll[at] ?? null])
  );
  const byPlace = new Map<
    string,
    { count: number; library: boolean; ms: number }
  >();
  let plays = 1;
  for (const one of forced) {
    ({ plays } = one);
    const placed = placedBy.get(JSON.stringify(one.stack));
    if (placed) {
      const had = byPlace.get(placed.at) ?? {
        count: 0,
        library: placed.library,
        ms: 0,
      };
      byPlace.set(placed.at, {
        ...had,
        count: had.count + 1,
        ms: had.ms + one.ms,
      });
    }
  }
  return [...byPlace].map(([at, one]) => ({
    at,
    count: Math.max(1, Math.round(one.count / plays)),
    ms: tenths(one.ms / plays),
    ...(one.library ? { library: true as const } : {}),
  }));
}
