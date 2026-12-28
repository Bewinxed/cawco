/**
 * A process's own loop, watched: a stall names itself. The agent's and the
 * hub's, each under its own name (`who`).
 *
 * Every timer, socket read and answer of this process runs on one loop, so
 * synchronous work that holds it holds them all: on 2026-10-23 19:33,
 * build-box's agent was held ~75 s (its 10 s bounds said "within 84 s") as it
 * came up with 369 OpenCode reattaches and a wave of transcript reads, and
 * nothing it wrote said what held it.
 *
 * A tick every {@link TICK_MS} measures how late it ran. One {@link LATE_MS}
 * or more late is one line, once per stall: how long the loop was held, the
 * agent's phase ({@link phase}), the work in flight by kind
 * ({@link inFlight}), the longest named work ({@link doing}) and the
 * longest marked synchronous section ({@link syncSection}) that ran since
 * the last tick, the section entered last, and the heap. A stall whose
 * names cover little of it was held by something no name covers (a
 * collection, an unmarked parse, a chain of awaits): that is said too. Both
 * kinds of name are tallied for a process that asks
 * ({@link tallyNamedWork}): the hub's minute line says its top five.
 *
 * Markers cost a clock read and a map write: cheap enough to wrap every
 * known heavy synchronous spot (SQLite reads, transcript parses, child
 * processes run to the end).
 */

import { heapSize } from "bun:jsc";
import {
  BEAT,
  DOING_BYTES,
  LEFT,
  type LoopEnd,
  SECTION,
  type WatchdogMessage,
} from "./loop-watch-shared";
import { standalone } from "./runtime";
import { type LoopOwner, loopWords } from "./words/loop";

/** How often the loop is looked at. */
const TICK_MS = 250;
/** A tick this late found the loop held. Ours: four ticks, past any GC pause or burst of frames the agent should have. */
const LATE_MS = 1000;

/** Whose loop this is, as its lines say it. */
let who: LoopOwner = "agent";
/** What the process is doing, as its startup and connection say. */
let currentPhase = "starting";
/** Work in flight, by kind. */
const flying = new Map<string, number>();

interface Section {
  ms: number;
  name: string;
}
/** The longest marked section since the last tick. */
let longest: Section | undefined;
/** The last marked section entered, and whether it has been left. */
let last: { at: number; left: boolean; name: string } | undefined;

/** The agent's phase from now: "registering", "taking custody back", "running". */
export const phase = (name: string): void => {
  currentPhase = name;
};

/** `work`, counted in flight under `kind` until it settles. */
export const inFlight = <T>(kind: string, work: Promise<T>): Promise<T> => {
  flying.set(kind, (flying.get(kind) ?? 0) + 1);
  return work.finally(() => {
    const left = (flying.get(kind) ?? 1) - 1;
    if (left > 0) {
      flying.set(kind, left);
    } else {
      flying.delete(kind);
    }
  });
};

/**
 * The watch from its own thread (loop-watch-worker.ts): the memory it reads
 * the loop's beat and last section from, and the ids it knows sections by.
 */
let watchdog:
  { doing: Uint8Array; shared: Float64Array; worker: Worker } | undefined;
const sectionIds = new Map<string, number>();

/** Section `name` entered, or left, as the watch from its own thread reads it. */
const markSection = (name: string, left: boolean): void => {
  if (!watchdog) {
    return;
  }
  let id = sectionIds.get(name);
  if (id === undefined) {
    id = sectionIds.size;
    sectionIds.set(name, id);
    watchdog.worker.postMessage({
      kind: "section",
      id,
      name,
    } satisfies WatchdogMessage);
  }
  watchdog.shared[SECTION] = id;
  watchdog.shared[LEFT] = left ? 1 : 0;
};

/** How long one name held the loop over a stretch, and how many times it ran. */
export interface NamedTime {
  count: number;
  ms: number;
  name: string;
}

/**
 * The time each name held the loop since it was last taken
 * ({@link tallyNamedWork}), of two kinds. Named work ({@link doing}) splits
 * the loop's time: each moment is one name's. A marked section
 * ({@link syncSection}) is a look inside it, whole: one run inside a request
 * counts beside the request, and one inside another counts in both. None
 * until a process asks for it.
 */
let tally: Map<string, NamedTime> | undefined;

const counted = (name: string, ms: number, count: number): void => {
  if (!tally) {
    return;
  }
  const entry = tally.get(name);
  if (entry) {
    entry.ms += ms;
    entry.count += count;
  } else {
    tally.set(name, { count, ms, name });
  }
};

/**
 * Starts the tally of named time, and answers its taker: the `top` names
 * that held the loop longest since it was last taken, longest first, the
 * tally then started again.
 */
export const tallyNamedWork = (): ((top: number) => NamedTime[]) => {
  tally ??= new Map();
  return (top) => {
    const taken = [...(tally?.values() ?? [])]
      .sort((a, b) => b.ms - a.ms)
      .slice(0, top);
    tally = new Map();
    return taken;
  };
};

/** Runs `run`, a synchronous section, marked as `name`: a stall it causes names it. */
export const syncSection = <T>(name: string, run: () => T): T => {
  const at = performance.now();
  last = { at, left: false, name };
  markSection(name, false);
  try {
    return run();
  } finally {
    const ms = performance.now() - at;
    if (last?.at === at) {
      last.left = true;
      markSection(name, true);
    }
    if (!longest || ms > longest.ms) {
      longest = { ms, name };
    }
    counted(name, ms, 1);
  }
};

const encoder = new TextEncoder();

/** Whether the loop's own tick runs ({@link watchLoop}): named work is timed only then. */
let watching = false;
/** The named work ({@link doing}) since the last tick: each name, with the time that was its own. */
const named = new Map<string, NamedTime>();
/** Whose time runs now, and since when; none between synchronous runs, and in one past its only {@link doingWithin}. */
let running: NamedTime | undefined;
let runningSince = 0;
/** Whether the microtask that ends this run is queued: one a run. */
let runEnds = false;

/** The time from now is `next`'s, and `running`'s ends: no moment is counted under two names. */
const turnTo = (next: NamedTime | undefined): void => {
  const now = performance.now();
  if (running) {
    running.ms += now - runningSince;
  }
  running = next;
  runningSince = now;
};

/** The synchronous run ended: what runs next is no name's until it writes one. */
const runEnded = (): void => {
  runEnds = false;
  turnTo(undefined);
};

/** `name` as the watch from its own thread reads the work the loop started last. */
const writeDoing = (name: string): void => {
  if (!watchdog) {
    return;
  }
  const { written } = encoder.encodeInto(name, watchdog.doing.subarray(4));
  new Int32Array(watchdog.doing.buffer, 0, 1)[0] = written;
};

/**
 * Names the work the loop starts now (a continuation's step, a request, a
 * frame, a timer's run), for the watch from its own thread to say if the
 * loop never comes back from it: the last name written stands until the
 * next. While the loop's own tick runs, it is timed too, until the next
 * name is written or the call stack that named it empties: a microtask
 * queued at a run's first name runs once that synchronous run returns (and
 * after the microtasks queued before it). So the names of a run add up to
 * its length and no more. The tick reads them ({@link named}): a hold it
 * finds names the work that held it longest, and the tally takes them. Work
 * that ends before the run it is called in does is named with
 * {@link doingWithin}, which gives the time after it back. A hold made of a chain of awaits is not timed here: each
 * step after an await is a microtask of its own; the watch from its own
 * thread still says the name. Cheap enough for every request: a clock read,
 * one microtask a run and one encode into memory both threads share.
 */
export const doing = (name: string): void => {
  if (watching) {
    let entry = named.get(name);
    if (!entry) {
      entry = { count: 0, ms: 0, name };
      named.set(name, entry);
    }
    entry.count += 1;
    turnTo(entry);
    if (!runEnds) {
      runEnds = true;
      queueMicrotask(runEnded);
    }
  }
  writeDoing(name);
};

/**
 * Runs `work`, a synchronous step inside other named work, as `name`
 * ({@link doing}): once it returns, the loop is back in the work around it,
 * and the time from there is that work's again. A machine's register that
 * forks eight fibers is so named for itself, each fiber for its own first
 * step alone.
 */
export const doingWithin = <T>(name: string, work: () => T): T => {
  const around = running;
  doing(name);
  try {
    return work();
  } finally {
    turnTo(around);
    if (around) {
      writeDoing(around.name);
    }
  }
};

/** The work in flight, in words. */
const flyingWords = (): string =>
  [...flying].map(([kind, count]) => `${kind} ${count}`).join(", ");

/** What the loop's last stall is said with. */
const stallLine = (heldMs: number): string => {
  const work = flyingWords();
  let namedMs = 0;
  let longestWork: NamedTime | undefined;
  for (const one of named.values()) {
    namedMs += one.ms;
    if (!longestWork || one.ms > longestWork.ms) {
      longestWork = one;
    }
  }
  const longestWords = longestWork
    ? `${loopWords.longestWork(longestWork.name, longestWork.ms)}; `
    : "";
  const section = longest
    ? `the longest marked section since the tick before: ${longest.name}, ${Math.round(longest.ms)} ms`
    : "no marked section ran since the tick before";
  const unnamed =
    Math.max(longest?.ms ?? 0, namedMs) < heldMs / 2
      ? "; most of the stall is in no marked section or named work"
      : "";
  const lastWords = last
    ? `; the last entered: ${last.name}${last.left ? "" : " (not left)"}`
    : "";
  return `${loopWords.heldEnded(who, heldMs)}; ${longestWords}${section}${lastWords}${unnamed}; phase: ${currentPhase}; in flight: ${work || "nothing counted"}; heap ${Math.round(heapSize() / 1024 / 1024)} MB`;
};

/** Where the watch from its own thread is: the binary's own entry when compiled, the source beside this file otherwise. */
const WATCHDOG_URL = new URL(
  standalone
    ? "./scripts/binary/loop-watch-worker.js"
    : "./loop-watch-worker.ts",
  import.meta.url
);

/**
 * Starts the watch from its own thread (loop-watch-worker.ts): it reads the
 * beat each tick writes, and a byte it sends the echo opened here comes
 * back only while this loop takes in sockets. Unreferenced, as the echo
 * is: neither keeps the process from exiting. `who` names the loop in its
 * lines; `end`, when given, ends the process once its loop
 * has been held that long ({@link LoopEnd}): its supervisor starts it again.
 *
 * The daemon starts it once its MCP gateway listens, never before: the echo
 * listens on a port the kernel picks from its ephemeral range, Linux's
 * 32768–60999, and a `CAWCO_MCP_PORT` may name one in it (core
 * `mcpGatewayPort`). On 2026-10-26, while the default lay in that range, an
 * agent's echo took the gateway's port first, its gateway could not listen
 * ("MCP gateway port … is held by pid 473", its own pid) and it never
 * registered.
 */
export const watchFromItsOwnThread = (
  options: { end?: LoopEnd; who?: LoopOwner } = {}
): (() => void) => {
  who = options.who ?? who;
  const shared = new Float64Array(new SharedArrayBuffer(3 * 8));
  shared[BEAT] = Date.now();
  shared[SECTION] = -1;
  const doingMemory = new Uint8Array(new SharedArrayBuffer(DOING_BYTES));
  const echo = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      data(socket, data) {
        socket.write(data);
      },
    },
  });
  echo.unref();
  const worker = new Worker(WATCHDOG_URL, { ref: false, smol: true });
  worker.postMessage({
    kind: "start",
    beat: shared.buffer,
    doing: doingMemory.buffer,
    port: echo.port,
    who,
    ...(options.end ? { end: options.end } : {}),
  } satisfies WatchdogMessage);
  watchdog = { doing: doingMemory, shared, worker };
  return () => {
    worker.terminate();
    echo.stop(true);
    watchdog = undefined;
  };
};

/**
 * Starts the watch: each stall of `lateMs` ({@link LATE_MS} unless the
 * process asks finer) or more is one line through `say` once it ends, and
 * handed to `held` with its length; one that lasts, or a loop that runs its
 * timers but takes in nothing, is said while it lasts, from a thread of its
 * own once that is started ({@link watchFromItsOwnThread}).
 */
export const watchLoop = (
  say: (line: string) => void,
  options: {
    /** Each stall said, by its length in ms, after its line. */
    held?: (ms: number) => void;
    lateMs?: number;
    /** Whose loop, as its lines say it. */
    name?: LoopOwner;
  } = {}
): (() => void) => {
  const { held, lateMs = LATE_MS } = options;
  who = options.name ?? who;
  watching = true;
  let expected = performance.now() + TICK_MS;
  let posted = "";
  const timer = setInterval(() => {
    const now = performance.now();
    const late = now - expected;
    expected = now + TICK_MS;
    if (late >= lateMs) {
      say(stallLine(late));
      held?.(late);
    }
    longest = undefined;
    // The tick's own look at named work is over: the tally keeps it.
    for (const { count, ms, name } of named.values()) {
      counted(name, ms, count);
    }
    named.clear();
    if (watchdog) {
      watchdog.shared[BEAT] = Date.now();
      const state = {
        kind: "state",
        phase: currentPhase,
        flying: flyingWords() || "nothing counted",
      } satisfies WatchdogMessage;
      const said = `${state.phase}\0${state.flying}`;
      if (said !== posted) {
        posted = said;
        watchdog.worker.postMessage(state);
      }
    }
  }, TICK_MS);
  timer.unref();
  return () => {
    clearInterval(timer);
    watching = false;
  };
};
