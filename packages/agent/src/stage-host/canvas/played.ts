/**
 * A story's play, run on its live instance: the one way every page does it.
 * The canvas page plays with it (stage.ts: a drawing opened at its story, a
 * move, a picture; rig.ts: a move's read), and a page of a build loads it
 * with the first story it mounts that has a play (mount.ts), so what a
 * person sees of a story is what its agent's picture shows.
 *
 * A play is the agent's act. It answers no design's pick (answer.ts), takes
 * no focus the person has (held-focus.ts), scrolls nothing of theirs
 * (held-scroll.ts) and makes no sound until they press in the story
 * (sound.ts).
 *
 * In a build it is a module of its own beside the mount (build.ts
 * `buildMount`): what it takes from the files the mount holds too, it takes
 * from the mount's, whose state is the page's.
 */

import { readWithin } from "@cawco/core/bounded";
import { isA, MutationWatch, viewOf } from "@cawco/core/realm";
import { MOTION_MS, MOVE_QUIET_MS, PLAY_MS } from "@cawco/core/stage-measure";
import {
  type CanvasQueries,
  queriesIn,
  type UserEvent,
  userEventIn,
} from "@cawco/core/stage-play";
import { rehearsed } from "./answer";
import { borrowFocus, focusOfPage } from "./held-focus";
import { holdPageScroll, stillPage } from "./held-scroll";
import {
  frameTick,
  heldPaused,
  land,
  type PlayFn,
  REST_MS,
  statesOwn,
  untilSettled,
} from "./page";
import { emptyReach, rewriteSheet } from "./pseudo";
import { hush } from "./sound";
import { forceable, forceableBy } from "./state-class";

/** A play that ran past its limit ({@link PLAY_MS}). */
export class PlayTooLong extends Error {}

/** How often a running play's time is counted, ms: a stretch no frame was drawn in is none of its time. */
const COUNTED_MS = 500;

/** What a play runs on: a story's live instance. */
export interface PlayOn {
  args: Readonly<Record<string, unknown>>;
  /** The page draws other things beside the story: only what is pressed in its body lets it sound. */
  beside?: boolean;
  /** What it mounted into. */
  body: HTMLElement;
  /** The floating layers its `canvas` searches after its body. */
  layers: () => readonly HTMLElement[];
  /** What its loaders brought. */
  loaded: Record<string, unknown>;
  /** Runs each query of its `canvas`. */
  query?: <T>(query: () => T) => T;
  /** Its props changed in place. */
  update: (next: Record<string, unknown>) => void;
  /** A hand of its own (a measuring page's real input); scripted events for none. */
  user?: UserEvent | null;
}

/** `play` run on `on`, told as the agent's own; answers the args it left. */
export async function runPlay(
  play: PlayFn,
  { args, beside, body, layers, loaded, query, update, user }: PlayOn
): Promise<Record<string, unknown>> {
  let current = { ...args };
  // Its hovers and presses are drawn by the state classes (core stage-play.ts).
  forceable(body.ownerDocument);
  const played = hush(viewOf(body), beside ? body : null);
  const canvas: CanvasQueries = queriesIn(body, layers, query);
  const acts = async () => {
    await play({
      args: current,
      canvasElement: body,
      canvas,
      loaded,
      userEvent: user ?? userEventIn(body, layers),
      step: async (_name: string, run: () => Promise<void>) => await run(),
      update: async (next: Record<string, unknown>) => {
        current = { ...current, ...next };
        update(next);
        await frameTick();
      },
    });
  };
  try {
    await rehearsed(acts);
  } finally {
    played();
  }
  return current;
}

/** The play pressed inside drawing `body`: the person's focus goes back where it was, or off the drawing. */
export function giveBack(body: HTMLElement, had: Element | null): void {
  const doc = body.ownerDocument;
  if (!body.contains(focusOfPage(doc))) {
    return;
  }
  if (isA(had, "HTMLElement") && had !== doc.body && had.isConnected) {
    had.focus({ preventScroll: true });
  } else {
    const active = focusOfPage(doc);
    if (isA(active, "HTMLElement") || isA(active, "SVGElement")) {
      active.blur();
    }
  }
}

/** Waits until no animation in `seen` has run for {@link MOVE_QUIET_MS}, at most {@link MOTION_MS}. */
async function quietOf(seen: ReadonlyMap<Animation, number>): Promise<void> {
  const end = performance.now() + MOTION_MS;
  let quiet = performance.now();
  while (performance.now() < end) {
    await frameTick();
    if (
      [...seen.keys()].some(
        (one) => one.playState === "running" && !statesOwn(one)
      )
    ) {
      quiet = performance.now();
    } else if (performance.now() - quiet > MOVE_QUIET_MS) {
      return;
    }
  }
}

/** How a run on a drawing is watched ({@link acted}). */
interface Watched {
  /** Every animation of the drawing now. */
  animations: () => Animation[];
  /** Hears each animation the run set off, with when it was first seen, ms after the run began. */
  began?: (animation: Animation, first: number) => void;
  body: HTMLElement;
  /** How long the run may take, ms: the time its window draws frames in, so one out of view waits for its own. */
  most?: number;
  /** Hears the run done and its own frame drawn, its motions still on their way. */
  ran?: () => void;
  /** Each animation it sets off landed as it is seen. */
  still: boolean;
}

/** `run` done on the drawing in `body`, and what it set off come to its end; answers how many motions still ran as the wait for them ended, landed then. The page's scroll and focus stay the person's. */
export async function acted(
  run: () => Promise<unknown>,
  { animations, began, body, most = PLAY_MS, ran, still }: Watched
): Promise<number> {
  const had = focusOfPage(body.ownerDocument);
  // The drawing's own clock: its animations' times are its document's timeline's.
  const clock = viewOf(body).performance;
  const t0 = clock.now();
  const seen = new Map<Animation, number>();
  let watching = true;
  let frames = 0;
  const scan = () => {
    for (const animation of animations()) {
      // Landed as it is read, one held paused is read once it runs.
      if (seen.has(animation) || (still && heldPaused(animation))) {
        continue;
      }
      const first = clock.now() - t0;
      seen.set(animation, first);
      if (!statesOwn(animation)) {
        began?.(animation, first);
        if (still) {
          land(animation);
        }
      }
    }
  };
  const watch = () => {
    if (watching) {
      frames += 1;
      scan();
      requestAnimationFrame(watch);
    }
  };
  /** The run done, or its time over: the time no frame was drawn in is not counted, as a play waits on frames a page out of view has none of. */
  const inTime = async () => {
    const running = run();
    let spent = 0;
    while (spent < most) {
      const before = frames;
      const slice = Math.min(COUNTED_MS, most - spent);
      const { kind } = await readWithin(slice, () => running);
      if (kind === "answered") {
        return;
      }
      spent += frames > before ? slice : 0;
    }
    throw new PlayTooLong(`The play ran past ${most / 1000} s.`);
  };
  // What already runs is the state's own, not this run's.
  for (const animation of animations()) {
    seen.set(animation, -1);
  }
  requestAnimationFrame(watch);
  let cut = 0;
  try {
    // A play's press focuses a control, which would scroll it into view: the component's own scrolls of the page are stopped while it plays (held-scroll.ts).
    await stillPage(async () => {
      await inTime();
      // The press's own frame: what it set has started its animations.
      await frameTick();
      scan();
      ran?.();
      await quietOf(seen);
      // A move longer than its read (a 30-minute fill, cut at MOTION_MS) is whole in its clips: nothing of it is left running.
      for (const [animation, since] of seen) {
        if (
          since >= 0 &&
          animation.playState === "running" &&
          !statesOwn(animation)
        ) {
          cut += 1;
          land(animation);
        }
      }
    });
  } finally {
    watching = false;
    giveBack(body, had);
  }
  return cut;
}

/** Every animation in `body` and in each layer it opened outside it, as the browser lists them. */
export const animationsOf = (
  body: HTMLElement,
  layers: readonly HTMLElement[]
): Animation[] =>
  [body, ...layers].flatMap((one) => one.getAnimations({ subtree: true }));

/** `run`, a play, on the drawing in `body` at rest, each motion it sets off landed as it starts. */
export const landed = (
  run: () => Promise<unknown>,
  { body, layers }: Pick<PlayOn, "body" | "layers">
): Promise<number> =>
  acted(run, {
    animations: () => animationsOf(body, layers()),
    body,
    still: true,
  });

/** The canvas's own style, which no story's state is written in. */
const canvasOwn = ({ ownerNode }: CSSStyleSheet): boolean =>
  isA(ownerNode, "HTMLElement") && "cawcoCanvas" in ownerNode.dataset;

const answering = new WeakSet<Document>();
/** Document `doc`'s rules answer the state classes from the first use of one, those that come later too: a build's page, whose rules nothing else rewrites. */
function answerStates(doc: Document): void {
  if (answering.has(doc)) {
    return;
  }
  answering.add(doc);
  const into = { reach: emptyReach(), refused: new Set<string>() };
  const rewrite = () => {
    for (const sheet of [...doc.styleSheets, ...doc.adoptedStyleSheets]) {
      if (!canvasOwn(sheet)) {
        rewriteSheet(sheet, into);
      }
    }
  };
  let forced = false;
  forceableBy(doc, () => {
    rewrite();
    if (forced) {
      return;
    }
    forced = true;
    new MutationWatch(rewrite).observe(doc.head, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    // A linked sheet has its rules once it has loaded.
    doc.addEventListener("load", rewrite, true);
  });
}

/**
 * `play` run on a story a build's page has just mounted (mount.ts), and the
 * story left as it leaves it: come to rest first, then played, each motion
 * landed as it starts, as the canvas page opens a story (stage.ts
 * `openPlayed`). `beside`: the page draws other things beside it, so its
 * focus is the page's to keep.
 */
export async function playMounted(play: PlayFn, on: PlayOn): Promise<void> {
  const { beside, body } = on;
  const win = viewOf(body);
  answerStates(body.ownerDocument);
  holdPageScroll(win);
  const focusBack = beside ? borrowFocus(win, body) : null;
  try {
    await stillPage(() => untilSettled(body, REST_MS));
    await landed(() => runPlay(play, on), on);
  } finally {
    focusBack?.();
  }
}
