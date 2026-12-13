/**
 * The one clock every dot-matrix mark steps on (an agent mark, a status
 * glyph, a spinner, a progress bar's leading edge): it wakes at the next
 * moment any mark on show changes its frame, writes the frame of each mark
 * that changes as its strip's one `transform`, and sleeps until the next.
 * Between changes neither the page nor the compositor does anything.
 *
 * A CSS loop never rests. Run on the compositor (Chromium; WebKit's
 * threaded compositor on Linux), it drew every display frame while it ran,
 * 60 or 240 a second, for a picture that changes a few times a second:
 * on a board of 91 marks, 602 compositor frames in 10s (renderer and viz
 * 1.9s of CPU), and 21.8s of CPU in headless WebKit's software compositor.
 * Where Core Animation can't run a stepped loop (iOS and macOS Safari:
 * "if (m_someKeyframesUseStepsTimingFunction ...) return false;" under
 * `USE(CA)`, KeyframeEffect::canBeAccelerated), the page restyled each
 * mark at each of its steps instead.
 *
 * Each mark plays its strip's timeline (the generated frame tables,
 * tokens/dot-matrix-frames.ts and tokens/agent-mark-frames.ts): a loop
 * stands where the wall clock stands in it, at its own phase, so every
 * mark of a kind beats as one wherever and whenever it mounted (The One
 * Loop Rule); one that plays once (done, failed) plays from the moment it
 * mounts and holds its last frame, and then breathes its lit squares
 * (`SETTLED`, `--dm-breath`).
 *
 * Nothing is written for a mark nobody can see: off screen, in a subtree
 * an ancestor skips or hides (`watchShown`), in a hidden tab, or held where
 * the stylesheet held a loop (an inert surface behind the one in front, a
 * sheet still sliding in, a swap slot not showing, a pane put away). Under
 * reduced motion a mark holds its rest frame (dot-matrix.css), but a
 * spinner keeps turning (The Reduced Motion Rule).
 */
import type { Attachment } from "svelte/attachments";
import { watchShown } from "#lib/platform/rendered.js";

/**
 * A timeline: its loop's length (`t`, ms), and from each moment in it
 * (`at`, ms, the first 0) the value it shows (`v`: a frame's place in its
 * strip, or a level).
 */
export interface DotLine {
  readonly at: readonly number[];
  /** Plays once from its start and holds its last value. */
  readonly once?: true;
  /** Where in its loop it starts, as a share of the loop. */
  readonly phase?: number;
  readonly t: number;
  readonly v: readonly number[];
}

/** A strip: its frames' step down it, px, and its timeline. */
export interface DotStrip {
  readonly line: DotLine;
  readonly step: number;
}

/** Where the stylesheet held a loop still that stands in view (design.css). */
const HELD =
  '[inert]:not([data-leaving]), [data-coming-in], [data-offscreen], .icon-swap > [data-active="false"]';

interface Run {
  readonly clear: () => void;
  readonly keep: boolean;
  last: number | undefined;
  readonly line: DotLine;
  readonly node: Element;
  shown: boolean;
  /** Its start on the page's clock; null: a loop that stands where the wall clock does. */
  readonly start: number | null;
  /** It will change no more: a once line at its end. */
  readonly still?: () => void;
  readonly write: (value: number) => void;
}

/** The place in its line at `now` (the page's clock), or null before its start. */
function placeIn(run: Run, now: number): number | null {
  const { line, start } = run;
  if (start !== null) {
    const into = now - start;
    if (into < 0) {
      return null;
    }
    return line.once ? Math.min(into, line.t) : into % line.t;
  }
  const wall = performance.timeOrigin + now + (line.phase ?? 0) * line.t;
  return ((wall % line.t) + line.t) % line.t;
}

/** The index of the last moment at or before `place`. */
function indexAt(line: DotLine, place: number): number {
  let lo = 0;
  let hi = line.at.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((line.at[mid] ?? 0) <= place) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

/** The value `run` shows at `now`, or null before its start. */
function valueAt(run: Run, now: number): number | null {
  const place = placeIn(run, now);
  if (place === null) {
    return null;
  }
  return run.line.v[indexAt(run.line, place)] ?? null;
}

/** When, on the page's clock, `run`'s value next changes after `now`. */
function nextChange(run: Run, now: number): number {
  const { line } = run;
  const place = placeIn(run, now);
  if (place === null) {
    return run.start ?? Number.POSITIVE_INFINITY;
  }
  const i = indexAt(line, place);
  const next = line.at[i + 1];
  if (next !== undefined) {
    return now + (next - place);
  }
  return line.once ? Number.POSITIVE_INFINITY : now + (line.t - place);
}

/**
 * Whether a moving strip stands on a layer of its own (`will-change`):
 * in WebKit alone, whose every port says its vendor is Apple. There a
 * transform written on a box drawn with the page lays the page out and
 * repaints it ("If transform changed, and we are not composited, need to
 * do a layout", RenderElement::adjustStyleDifference): on a board of 91
 * marks at rest, 268 layouts and 2,400 paints in 10s, and 4 and 45 with
 * each strip on a layer. Chromium moves a strip drawn with the page with a
 * small repaint, and re-layerized the whole page at every change with them
 * on layers (100 strips: 0.77ms a frame against 0.16ms), so it keeps them
 * with the page. No feature says which an engine does.
 */
const LAYERED =
  typeof navigator !== "undefined" && navigator.vendor.startsWith("Apple");

const runs = new Set<Run>();
/** The timer that wakes the clock, and the moment it is set for. */
let timer: ReturnType<typeof setTimeout> | undefined;
let due = Number.POSITIVE_INFINITY;
let reduced = false;
let hidden = false;
let heard = false;

/** Whether `run` moves now: on show, the tab shown, and motion wanted for it. */
const moves = (run: Run) => run.shown && !hidden && (run.keep || !reduced);

function write(run: Run, now: number): void {
  const value = valueAt(run, now);
  if (value === null || value === run.last || run.node.closest(HELD)) {
    return;
  }
  run.last = value;
  run.write(value);
  if (nextChange(run, now) === Number.POSITIVE_INFINITY) {
    run.still?.();
  }
}

/** Every moving mark written at `now`, and the clock set for its next change. */
function stepAll(now: number): void {
  let next = Number.POSITIVE_INFINITY;
  for (const run of runs) {
    if (moves(run)) {
      write(run, now);
      next = Math.min(next, nextChange(run, now));
    }
  }
  arm(next);
}

/** The clock run now, out of turn: a mark shown again, motion wanted again. */
function tick(): void {
  clearTimeout(timer);
  timer = undefined;
  due = Number.POSITIVE_INFINITY;
  stepAll(performance.now());
}

/**
 * The clock woken by its timer: it reads at least the moment it was set
 * for, as a timer may run a hair early, so the change it woke for is
 * written.
 */
function wake(): void {
  const at = due;
  timer = undefined;
  due = Number.POSITIVE_INFINITY;
  stepAll(Math.max(performance.now(), at));
}

function arm(at: number): void {
  if (at === Number.POSITIVE_INFINITY || (timer !== undefined && due <= at)) {
    return;
  }
  clearTimeout(timer);
  due = at;
  timer = setTimeout(wake, Math.max(0, at - performance.now()));
}

/** The tab's visibility and the reduced-motion preference, heard once for every mark. */
function hear(): void {
  if (heard) {
    return;
  }
  heard = true;
  const less = matchMedia("(prefers-reduced-motion: reduce)");
  ({ matches: reduced } = less);
  ({ hidden } = document);
  less.addEventListener("change", () => {
    ({ matches: reduced } = less);
    for (const run of runs) {
      if (reduced && !run.keep) {
        run.last = undefined;
        run.clear();
      }
    }
    tick();
  });
  document.addEventListener("visibilitychange", () => {
    ({ hidden } = document);
    if (hidden) {
      clearTimeout(timer);
      timer = undefined;
      due = Number.POSITIVE_INFINITY;
    } else {
      tick();
    }
  });
}

/** `run` on the clock while it is on show; returns its stop. */
function play(run: Run): () => void {
  hear();
  runs.add(run);
  const now = performance.now();
  if (moves(run)) {
    write(run, now);
    arm(nextChange(run, now));
  }
  const watched = watchShown(run.node, (shown) => {
    run.shown = shown;
    if (shown) {
      tick();
    }
  });
  return () => {
    watched.stop();
    runs.delete(run);
  };
}

/**
 * An attachment for a dot-matrix mark: the strips under `node`
 * (`.dm-strip`, in their order) step through `strips`' frames, each strip
 * by its own step, on the one clock, all on the first strip's timeline (a
 * glyph's grids share one). `keep`: it keeps moving under reduced motion.
 * A strip that plays once breathes its lit squares once it has played.
 * Nothing for a mark with no timeline (a still one).
 */
export function dotMark(
  strips: readonly (DotStrip | undefined)[],
  { keep = false, settled }: { keep?: boolean; settled?: DotLine } = {}
): Attachment<HTMLElement> {
  return (node) => {
    const line = strips[0]?.line;
    if (!line) {
      return;
    }
    const elements = [...node.querySelectorAll<HTMLElement>(".dm-strip")];
    const placed = elements.flatMap((element, i) => {
      const strip = strips[i];
      return strip ? [{ element, step: strip.step }] : [];
    });
    const start = line.once ? performance.now() : null;
    const stops = [
      play({
        line,
        start,
        keep,
        node,
        shown: true,
        last: undefined,
        // In WebKit, on a layer of its own while it moves (`LAYERED`).
        write: (frame) => {
          for (const { element, step } of placed) {
            if (LAYERED) {
              element.style.willChange = "transform";
            }
            element.style.transform = `translateY(${-frame * step}px)`;
          }
        },
        still: LAYERED
          ? () => {
              for (const { element } of placed) {
                element.style.removeProperty("will-change");
              }
            }
          : undefined,
        clear: () => {
          for (const { element } of placed) {
            element.style.removeProperty("transform");
            element.style.removeProperty("will-change");
          }
        },
      }),
    ];
    if (start !== null && settled) {
      stops.push(
        play({
          line: settled,
          start: start + line.t,
          keep: false,
          node,
          shown: true,
          last: undefined,
          write: (level) => {
            for (const { element } of placed) {
              element.style.setProperty("--dm-breath", String(level));
            }
          },
          clear: () => {
            for (const { element } of placed) {
              element.style.removeProperty("--dm-breath");
            }
          },
        })
      );
    }
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  };
}
