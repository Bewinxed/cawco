/**
 * The folds a stylesheet is running now (design.css `fold`: a grid track's
 * own height transition), for what stands round one: a `reflow` list reads
 * its rows past a fold in flight (motion/rows), and a `morph` box follows one
 * instead of tweening against it (motion/morph). No script starts one, so
 * they are heard from the transition's own events, which bubble; the first
 * comes in the frame after the one it starts in, before which the fold
 * stands where it set out from anyway. A `morph` that measures in that frame
 * asks for them instead (`foldRunsIn`).
 */
const HEIGHTS = new Set(["grid-template-rows", "margin-top"]);

/** Each element a track is moving, and its runs: weakly, since one taken off the page with its fold still running says its end to no one here. */
const running = new WeakMap<HTMLElement, CSSTransition[]>();

interface Hearer {
  /** It moves no more, or turned back: what it set out from is where it stands. */
  landed?: (node: HTMLElement) => void;
  ran: (node: HTMLElement, runs: CSSTransition[]) => void;
}
const hearers = new Set<Hearer>();

/** The height runs on `node` now, its track's among them; none without it. */
const runsOf = (node: HTMLElement): CSSTransition[] => {
  const runs = node
    .getAnimations()
    .filter(
      (run): run is CSSTransition =>
        run instanceof CSSTransition &&
        HEIGHTS.has(run.transitionProperty) &&
        run.playState === "running"
    );
  return runs.some((run) => run.transitionProperty === "grid-template-rows")
    ? runs
    : [];
};

/**
 * One Svelte takes away (ui/collapsible `Unfold`) has landed as its outro
 * ends, told before it leaves the page: its transition's own end may come
 * after that, to no one.
 */
const gone = ({ target }: Event): void => {
  if (target instanceof HTMLElement && running.delete(target)) {
    for (const hearer of hearers) {
      hearer.landed?.(target);
    }
  }
};

const heard = (event: TransitionEvent): void => {
  const node = event.target;
  if (
    event.propertyName !== "grid-template-rows" ||
    !(node instanceof HTMLElement)
  ) {
    return;
  }
  const was = running.get(node);
  const now = runsOf(node);
  if (was && now.length > 0 && now.every((run) => was.includes(run))) {
    return;
  }
  if (was) {
    running.delete(node);
    for (const hearer of hearers) {
      hearer.landed?.(node);
    }
  }
  if (now.length > 0) {
    running.set(node, now);
    for (const hearer of hearers) {
      hearer.ran(node, now);
    }
  }
};

let listening = false;
/** Hears every fold a stylesheet runs, until what it answers is called. @browser */
export function hearCssFolds(hearer: Hearer): () => void {
  if (!listening) {
    listening = true;
    for (const type of [
      "transitionrun",
      "transitionend",
      "transitioncancel",
    ] as const) {
      document.addEventListener(type, heard);
    }
    document.addEventListener("outroend", gone, { capture: true });
  }
  hearers.add(hearer);
  return () => {
    hearers.delete(hearer);
  };
}

/** The height runs of every fold the stylesheet is running inside `node` now. */
export const foldRunsIn = (node: HTMLElement): CSSTransition[] =>
  [...node.querySelectorAll<HTMLElement>(".fold")].flatMap(runsOf);

/**
 * Runs `read` with each of `runs` stood at one end of its way: where it set
 * out from (0), or where it lands (1). Over a transition no style wins, so
 * each is put there on its own clock, and back before anything is drawn.
 */
export function atRunsEnd<T>(
  runs: readonly CSSTransition[],
  end: 0 | 1,
  read: () => T
): T {
  const was = runs.map((run) => run.currentTime);
  for (const run of runs) {
    run.currentTime = end * Number(run.effect?.getComputedTiming().endTime);
  }
  const value = read();
  runs.forEach((run, i) => {
    run.currentTime = was[i];
  });
  return value;
}
