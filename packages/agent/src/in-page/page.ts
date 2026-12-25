/**
 * What runs inside a page the agent drives with Playwright (artifact-picture.ts,
 * frame-picture.ts, stage-render.ts, chromium.ts). A function here is handed to
 * `page.evaluate` and runs in the browser, so it is checked against the DOM
 * where the rest of the agent is checked against Bun; it closes over nothing
 * but its arguments and the page's own globals, declared below.
 */
import type { LayoutRead } from "@cawco/core/layout-guides";
import type {
  FramePictureRead,
  Interaction,
  PartAsk,
  PartStood,
  StripRead,
  StripStand,
  SweepAt,
} from "@cawco/core/stage";
import type { PartRead } from "@cawco/core/stage-graph";
import type {
  MeasureRepeatAsk,
  StageMeasuring,
  TraceFrame,
} from "@cawco/core/stage-measure";

/** The field a build's page stands beside its story, as that page answers it (stage-host canvas/typed-beside.ts `FieldBeside`). */
interface FieldBeside {
  at: { x: number; y: number };
  clips: () => boolean;
  holds: () => string | null;
}

declare global {
  interface Window {
    /** What the stage page answers for its sweep and its pictures (stage-host canvas runtime.ts `CanvasState`). */
    __cawcoCanvas?: PageCanvas | undefined;
    /** When the page last painted a larger element or ended a request, in its `performance.now()` (artifact-picture.ts `watchReadiness`). */
    __cawcoChangedAt?: number | undefined;
    /** The dashboard stand-in's door for a hello, put on the page before its own scripts run (chromium.ts `HOST_STAND_IN`). */
    __cawcoDeliver: (data: unknown) => void;
    /** The down page the proxy served, as the stand-in heard it. */
    __cawcoDown?: { down?: unknown; why?: unknown } | undefined;
    /** Stands a field beside a build's story, and what the page last stood (stage-host canvas/typed-beside.ts). */
    __cawcoField?: (() => FieldBeside) | undefined;
    __cawcoFieldBeside?: FieldBeside | undefined;
    /** What the page says to its host, as the stand-in hears it. */
    __cawcoHeard?: ((data: unknown) => void) | undefined;
    /** Whether the page's origin lock turned it away. */
    __cawcoLocked?: boolean | undefined;
    /** Whether the page has painted its largest contentful element at least once. */
    __cawcoPainted?: boolean | undefined;
    /** Its own fetches and XHRs in flight. */
    __cawcoPending?: number | undefined;
    /** How many words the page has said to its host, as the stand-in heard them: each one a sign of its life. */
    __cawcoSaid?: number | undefined;
    /** Whether the page's doc has synced with the hub (its `cawco:sync`, `synced`): it has joined its artifact. */
    __cawcoSynced?: boolean | undefined;
  }
}

/** What the stage page keeps on `__cawcoCanvas`, as far as the agent reads it. */
interface PageCanvas extends Partial<StageMeasuring> {
  /** Each of `files` the page isn't drawing drawn for the report (canvas rig.ts). */
  draw?: (files: string[]) => void;
  /** The states files the page is drawing now (canvas rig.ts); none on a page that reads nothing. */
  drawing?: () => string[];
  drawn: string[];
  lacks?: (key: string) => { h: number; w: number } | null;
  layout?: (key: string) => Promise<LayoutRead | null>;
  part?: (key: string, ask: PartAsk) => PartStood | { refused: string } | null;
  parts?: (key: string) => PartRead[] | null;
  picture?: (key: string) => FramePictureRead | null;
  pose?: (
    key: string
  ) => Promise<{ h: number; w: number } | { refused: string } | null>;
  reports: number;
  settled?: (key: string) => boolean;
  standAt?: (key: string, t: number) => StripStand | null;
  stateNamed?: (
    name: string,
    interaction?: Interaction,
    direction?: string
  ) => Promise<{ key: string } | { refused: string }>;
  strip?: (
    key: string
  ) => Promise<Omit<StripRead, "points"> | { refused: string } | null>;
  sweepAt: SweepAt | null;
  sweeps: string[];
  swept: boolean;
}

/**
 * Whether a document is ready (artifact-picture.ts `watchReadiness`): its
 * fonts loaded, its content painted, nothing of its own in flight, all of it
 * still for `settle` ms, no decision page's Preview or Canvas still waiting
 * in its view (its bones in its well: a SkeletonOf, busy while it waits)
 * and no picture in its view still loading.
 * A frame's painted content is its words as well.
 */
/** When the page last painted or ended a request of its own, as its readiness watch counts it (agent artifact-picture.ts `watchReadiness`). */
export const changedAtNow = (): number | undefined => window.__cawcoChangedAt;

export const documentReady = ({
  framed,
  inFlight,
  settle,
}: {
  framed: boolean;
  /** The requests it may hold in flight and stand ready (core `PICTURE_LIMITS.inFlightMost`). */
  inFlight: number;
  settle: number;
}): boolean => {
  const inView = (one: Element): boolean => {
    const box = one.getBoundingClientRect();
    return box.height > 0 && box.top < innerHeight && box.bottom > 0;
  };
  const waiting = [
    ...document.querySelectorAll(
      '[data-slot="media"] [data-slot="skeleton-of"][aria-busy="true"]'
    ),
  ].some(inView);
  // A picture not yet loaded may stand at no height, so only its place counts.
  const loading = [...document.querySelectorAll("img")].some((one) => {
    const box = one.getBoundingClientRect();
    return one.complete === false && box.top < innerHeight && box.bottom >= 0;
  });
  const painted =
    window.__cawcoPainted === true ||
    (framed && !!document.body?.textContent?.trim());
  return (
    !(waiting || loading) &&
    painted &&
    document.readyState === "complete" &&
    document.fonts.status === "loaded" &&
    (window.__cawcoPending ?? 0) <= inFlight &&
    performance.now() - (window.__cawcoChangedAt ?? 0) >= settle
  );
};

/** How much of the scroller `selector` names lies out of its view; 0 where the page has none. */
export const hiddenLength = (selector: string): number => {
  const scroller = document.querySelector(selector);
  return scroller ? scroller.scrollHeight - scroller.clientHeight : 0;
};

/** What the page heard of its host: a down page, and whether its lock turned it away. */
export const heardOfHost = () => ({
  down: window.__cawcoDown,
  locked: window.__cawcoLocked === true,
});

/** Whether the page has joined its artifact's doc, and how many words it has said to its host ({@link hearHost}). */
export const joinedNow = () => ({
  said: window.__cawcoSaid ?? 0,
  synced: window.__cawcoSynced === true,
});

/** The quiet counts from now. */
export const markChanged = (): void => {
  window.__cawcoChangedAt = performance.now();
};

/** The document's whole length, once its fonts are loaded. */
export const documentHeight = async (): Promise<number> => {
  await document.fonts.ready;
  return document.documentElement.scrollHeight;
};

/**
 * Holds the document's time animations: a finite one at its end, or where
 * the page itself holds it paused, an endless one at its start, save those
 * that run on a scroller's clock (chromium.ts `holdTimeAnimations`).
 */
export const holdAnimations = (): void => {
  for (const run of document.getAnimations()) {
    if (run.timeline?.constructor.name !== "DocumentTimeline") {
      continue;
    }
    if (Number.isFinite(run.effect?.getComputedTiming().endTime)) {
      if (run.playState !== "paused") {
        run.finish();
      }
    } else {
      run.cancel();
    }
  }
};

/** The stage's sweep as it stands now, and the files it is reading: null before its runtime has booted. */
export const sweepNow = () => {
  const state = window.__cawcoCanvas;
  return state
    ? {
        drawing: state.drawing?.() ?? [],
        drawn: [...state.drawn],
        reports: state.reports,
        swept: state.swept,
        sweepAt: state.sweepAt,
        sweeps: [...state.sweeps],
      }
    : null;
};

/** Whether the page has set the global `name`. */
export const setNow = (name: string): boolean => name in window;

/** The text of the element `id` names, as the page holds it now (the stage's plans, core `CANVAS_PLAN_ID`): null when it has none; no wait for it to appear. */
export const textNow = (id: string): string | null =>
  document.getElementById(id)?.textContent ?? null;

/** The stage's own page draws each of `files` it isn't drawing already, for the report. */
export const drawNow = (files: string[]): void => {
  window.__cawcoCanvas?.draw?.(files);
};

/** The page's host hears what the page says to it: its lock turned it away (`locked` names that message), the proxy served its down page, or its doc's link to the hub stands synced; each word counted. */
export const hearHost = (locked: string): void => {
  window.__cawcoHeard = (data) => {
    if (typeof data !== "object" || data === null || !("type" in data)) {
      return;
    }
    window.__cawcoSaid = (window.__cawcoSaid ?? 0) + 1;
    if (data.type === "cawco:sync" && "state" in data) {
      window.__cawcoSynced = data.state === "synced";
    }
    if (data.type === locked) {
      window.__cawcoLocked = true;
    } else if (data.type === "cawco:down") {
      window.__cawcoDown = {
        down: "down" in data ? data.down : undefined,
        why: "why" in data ? data.why : undefined,
      };
    }
  };
};

/** The hello the dashboard would send, to the page's stand-in host. */
export const deliverHello = (hello: unknown): void => {
  window.__cawcoDeliver(hello);
};

/** The state story `name` stands at in `interaction`, or null where the page holds no stage. */
export const stateNamedNow = ([name, interaction, direction]: readonly [
  string,
  Interaction,
  string | null,
]) =>
  window.__cawcoCanvas?.stateNamed?.(
    name,
    interaction,
    direction ?? undefined
  ) ?? null;

/** The stage posed at state `key`: the room the window lacks for it, why it can't be posed there, or null. */
export const poseNow = async (key: string) =>
  (await window.__cawcoCanvas?.pose?.(key)) ?? null;

/** Whether the window holds state `key` whole at its own size: the stage lacks no room for it. */
export const roomHeld = (key: string): boolean => {
  const room = window.__cawcoCanvas?.lacks?.(key);
  return !!room && room.w === 0 && room.h === 0;
};

/** Whether state `key`'s drawing has settled. */
export const settledNow = (key: string) =>
  window.__cawcoCanvas?.settled?.(key) ?? false;

/** State `key`'s drawing as it stands, for its picture. */
export const pictureNow = (key: string) =>
  window.__cawcoCanvas?.picture?.(key) ?? null;

/** The alignment guides on over state `key`'s drawing, and what they read; null where the stage doesn't stand at it. */
export const layoutNow = (key: string) =>
  window.__cawcoCanvas?.layout?.(key) ?? null;

/** The parts of the drawing posed at `key` as Compare matches them; null where the page holds no stage or it isn't posed there. */
export const partsNow = (key: string) =>
  window.__cawcoCanvas?.parts?.(key) ?? null;

/** The piece of the drawing posed at `key` a read names; null where the page holds no stage or it isn't posed there. */
export const partNow = ([key, ask]: readonly [string, PartAsk]) =>
  window.__cawcoCanvas?.part?.(key, ask) ?? null;

/** What moved the drawing posed at `key` into its state, run again and held for {@link standNow}; null where the page holds no stage or it isn't posed there. */
export const stripNow = async (key: string) =>
  (await window.__cawcoCanvas?.strip?.(key)) ?? null;

/** The strip's motion held `t` ms into its run, once a frame has drawn it; null where it isn't posed there. */
export const standNow = async ([key, t]: readonly [string, number]) => {
  const stood = window.__cawcoCanvas?.standAt?.(key, t) ?? null;
  await new Promise((drawn) =>
    requestAnimationFrame(() => requestAnimationFrame(drawn))
  );
  return stood;
};

/** The page's main thread turns: said by any answer at all (stage-render.ts `movedLive`). */
export const answersNow = () => true;

/** One repeat of a measured move (core `MeasureRepeatAsk`); null where the page holds no stage. */
export const measureNow = (ask: MeasureRepeatAsk) =>
  window.__cawcoCanvas?.measure?.(ask) ?? null;

/** Where each of a trace's forced layouts was forced, by its stack, in order; null where the stage's own code forced it or the page holds no stage. */
export const forcedAllNow = (stacks: readonly (readonly TraceFrame[])[]) =>
  Promise.all(
    stacks.map((stack) => window.__cawcoCanvas?.forcedAt?.(stack) ?? null)
  );

/**
 * The element a trace named, as the stage names it and where it is
 * written: called on the element itself (CDP `Runtime.callFunctionOn`,
 * stage-measure.ts), its source text the function declaration.
 */
export function namedNow(this: Element) {
  return window.__cawcoCanvas?.named?.(this) ?? null;
}

/**
 * Each asked element looked for on the page (core element-asks.ts
 * `ARTIFACT_FIND`) by its selector, as it is asked now: its text finds it
 * again only once the page is rebuilt (the overlay's anchor). One found answers where it
 * stands (`near`: the element before it, the one after it, the last
 * heading before it, then the box round it, each by a selector and its
 * opening words, for the overlay to find again once the page no longer has
 * it); one not found answers the elements whose words hold its text
 * (`like`), by selector, for the agent to ask again with.
 */
export const findElements = (
  elements: readonly { selector: string; text?: string }[]
): ({ near: { selector: string; text?: string }[] } | { like: string[] })[] => {
  /** Words cut to what names an element again, as a pin's anchor reads them. */
  const OPENING = 80;
  const wordsOf = (el: Element) =>
    (el.textContent ?? "").replace(/\s+/gu, " ").trim();
  /** An element named by its id where it has one, else by its place under the nearest ancestor that has. */
  const selectorOf = (el: Element): string => {
    const path: string[] = [];
    for (
      let at: Element | null = el;
      at && at !== document.documentElement;
      at = at.parentElement
    ) {
      if (at.id) {
        path.unshift(`#${CSS.escape(at.id)}`);
        return path.join(" > ");
      }
      const same = at.parentElement
        ? [...at.parentElement.children].filter(
            (one) => one.localName === at?.localName
          )
        : [at];
      path.unshift(
        same.length > 1
          ? `${at.localName}:nth-of-type(${same.indexOf(at) + 1})`
          : at.localName
      );
    }
    return path.join(" > ");
  };
  const named = (el: Element) => {
    const words = wordsOf(el).slice(0, OPENING);
    return { selector: selectorOf(el), ...(words ? { text: words } : {}) };
  };
  const bySelector = (selector: string): Element | null => {
    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  };
  /** The deepest elements whose words hold `text`. */
  const reading = (text: string): Element[] => {
    const wanted = text.replace(/\s+/gu, " ").trim().toLowerCase();
    if (!wanted) {
      return [];
    }
    const hits = [...document.body.querySelectorAll("*")].filter((el) =>
      wordsOf(el).toLowerCase().includes(wanted)
    );
    return hits.filter(
      (el) => !hits.some((one) => one !== el && el.contains(one))
    );
  };
  const nearOf = (el: Element) => {
    const worded = (one: Element | null | undefined): one is Element =>
      !!one && wordsOf(one) !== "";
    const before = el.previousElementSibling;
    const after = el.nextElementSibling;
    const order = [...document.body.querySelectorAll("*")];
    const headings = ["h1", "h2", "h3", "h4", "h5", "h6"];
    const heading = order
      .slice(0, order.indexOf(el))
      .filter((one) => headings.includes(one.localName) && !one.contains(el))
      .at(-1);
    return [before, after, heading, el.parentElement]
      .filter(worded)
      .filter((one, at, all) => all.indexOf(one) === at)
      .map(named);
  };
  return elements.map(({ selector, text }) => {
    const found = bySelector(selector);
    if (found) {
      return { near: nearOf(found) };
    }
    return {
      like: text ? reading(text).slice(0, 3).map(selectorOf) : [],
    };
  });
};

/** What a build's measured page said of its shape at rest (agent stage-render.ts `measureBuilt`), and when. */
interface ShapeHeard {
  at: number;
  /** What its story threw, once it said it can't show it, and it never says a shape; "" where nothing threw (its crop names nothing it draws). */
  failed: string | null;
  shape: { floats: boolean; height: number; width: number | null } | null;
}

/**
 * Run before a build's own Preview page loads, opened on its own to be
 * measured: what it tells the page holding it (itself, here) of its shape at
 * rest, and whether its window places something of it, kept with when (`size`, core `CANVAS_EMBED_SIZE`), and that it can't
 * draw its story (`failed`, core `CANVAS_EMBED_FAILED`).
 */
export function hearShapes(said: { failed: string; size: string }): void {
  const heard: ShapeHeard = { at: 0, failed: null, shape: null };
  Object.assign(window, { __cawcoShape: heard });
  addEventListener("message", ({ data }) => {
    if (data?.type === said.failed) {
      heard.failed = typeof data.threw === "string" ? data.threw : "";
    } else if (data?.type === said.size && data.stands === "rest") {
      heard.shape = {
        floats: data.floats === true,
        height: data.height,
        width: data.width,
      };
      heard.at = performance.now();
    }
  });
  // Its window made as tall as it: what it said before was read in another.
  addEventListener("resize", () => {
    heard.at = performance.now();
  });
}

/** The shape a measured page said, once it has stood unchanged `stillMs` in a window `tall` px tall; what it `threw` once it said it can't show its story, "" where nothing did; null until then. */
export function shapeStill({
  stillMs,
  tall,
}: {
  stillMs: number;
  tall: number;
}): ShapeHeard["shape"] | { threw: string } {
  const heard = (window as unknown as { __cawcoShape?: ShapeHeard })
    .__cawcoShape;
  if (heard && heard.failed !== null) {
    return { threw: heard.failed };
  }
  return heard?.shape &&
    innerHeight === tall &&
    performance.now() - heard.at >= stillMs
    ? heard.shape
    : null;
}

/** A field stood beside the story of a build's page, and where to press it; null on a page that stands none. */
export function fieldBeside(): { x: number; y: number } | null {
  window.__cawcoFieldBeside = window.__cawcoField?.();
  return window.__cawcoFieldBeside?.at ?? null;
}

/** What the field {@link fieldBeside} stood holds, the focus still on it, and whether what the clipboard does reaches it. */
export function fieldHolds(): { clips: boolean; text: string | null } {
  const field = window.__cawcoFieldBeside;
  // Read first: what is told of the clipboard may move the focus itself.
  const text = field?.holds() ?? null;
  return { clips: field?.clips() ?? false, text };
}

/** The text of each rule a build's page holds in a sheet its scripts made: a `<style>` they put in it, or one they adopted; never a file the build links, the canvas's own, nor one the page's HTML (`served`) says itself, the app's shell's, which no other page carries. */
export const rulesMade = (served: string): string[] =>
  [...document.styleSheets, ...document.adoptedStyleSheets].flatMap((sheet) => {
    const { ownerNode } = sheet;
    const own =
      ownerNode instanceof HTMLElement &&
      ("cawcoCanvas" in ownerNode.dataset ||
        (!!ownerNode.textContent && served.includes(ownerNode.textContent)));
    return sheet.href || own
      ? []
      : [...sheet.cssRules].map((rule) => rule.cssText);
  });
