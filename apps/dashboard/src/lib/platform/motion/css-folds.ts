/**
 * The folds a stylesheet is running now (design.css `fold`: a grid track's
 * own height transition), for what stands round one: a `reflow` list reads
 * its rows past a fold in flight (motion/rows), and a `morph` box follows one
 * instead of tweening against it (motion/morph). No script starts one, so
 * they are heard from the transition's own events, which bubble; the first
 * comes in the frame after the one it starts in, before which the fold
 * stands where it set out from anyway.
 */
const HEIGHTS = new Set(["grid-template-rows", "margin-top"]);

/** Each element a track is moving, and its runs. */
const running = new Map<HTMLElement, CSSTransition[]>();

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
  }
  hearers.add(hearer);
  return () => {
    hearers.delete(hearer);
  };
}

/** A fold the stylesheet runs is moving inside `node`. */
export function cssFoldsInside(node: HTMLElement): boolean {
  for (const fold of running.keys()) {
    if (!fold.isConnected) {
      running.delete(fold);
    } else if (fold !== node && node.contains(fold)) {
      return true;
    }
  }
  return false;
}
