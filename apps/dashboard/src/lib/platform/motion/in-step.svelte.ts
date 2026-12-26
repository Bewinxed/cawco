/**
 * A CSS loop begun in step with every other, without restyling the page as
 * it mounts. A mark whose loop turns on after it mounted (a class or an
 * attribute that starts it later) takes `loopInStep`, placed again each time
 * its loop starts.
 *
 * A loop that must beat as one with its kind (the live breath, a skeleton's
 * pulse: The One Loop Rule) stands where the wall clock stands in it, never
 * where its own first frame put it. Each mark found its run as it mounted
 * (`getAnimations()`) and moved it; that call brings the page's style up to
 * date first, so every mark mounted restyled the page in the task that
 * mounted it, once a mark while the rows that held them were still being
 * written: a hidden pane's transcript built with its skeletons, 550 reads
 * and 1.6s of a 29-tab load at 4x CPU; a dot mounted after a write, 5.7ms
 * against 0.1ms (sidebar-lab anim-reads, dotmount).
 *
 * Here a mark takes a negative `animation-delay` (its `--loop-at`): an
 * infinite loop delayed by minus `t` stands `t` into its run, so with `t`
 * the wall clock's time modulo an hour (a multiple of every loop's length:
 * the breath's 2s and its multiples, the pulse's 1s), each loop stands
 * where the wall clock does in it, as core's `breathPhase` places a breath
 * (and a previewed page's pills with it). The delay is the effect's own, so
 * `animation-play-state` stays with CSS and the rest rule still holds a
 * mark nobody sees (motion/rest.ts).
 *
 * As it mounts the delay is read off the document timeline's time
 * (`currentTime`, which restyles nothing), where the loop most often
 * starts, so its first painted frame stands in step or within a frame of
 * it. Where it starts is the engine's: Chromium starts a loop on the frame
 * after its style is made, WebKit on the timeline's time when it is made,
 * and a mark mounted in a long task stood off by the task's length in one
 * engine or the other, whichever time was read. So each mark's own loop is
 * read in the first frame that lays it out, inside that frame's
 * ResizeObserver delivery (frameObserver `inside`), where its style is the
 * one the frame has just made, and placed exactly from its own start time.
 * Only that mark's loops are read (`Element.getAnimations`):
 * read as every loop of the page (`document.getAnimations()`) in a task
 * queued after the frame, the read brought the page's style up to date
 * first, under whatever that task's neighbours had written (a question
 * card's growth: 113ms at 4x CPU in Chromium for its one mark). A loop held
 * still from its start (a mark mounted out of sight) has no start time to
 * read, and keeps the delay it mounted with; a mark in a pane put away is
 * read as it is shown (frameObserver `skipObserved`).
 *
 * A loop is placed after it runs by its own start time (`startTime`), never
 * by its delay: the delay is the one its mark mounted with, written before
 * the loop was made, and nothing restyles the mark again. A loop starts
 * again each time its mark comes back in view (`data-offscreen` takes it off
 * the animation path, design.css), so the phone's sidebar starts every loop
 * in sight at each open. Placed by a new `--loop-at` there, twice a start,
 * each write re-timed a loop WebKit runs on its compositor through the
 * mark's style, and the memory each one took was given back only under
 * memory pressure: the sidebar's WebContent grew 2.7MB a switch, 327MB to
 * 592MB over 100 switches between two conversations (iOS 27.3 Simulator,
 * Mobile Safari), with the DOM and the JS heap flat. 3,600 such writes on
 * the sidebar's 12 running loops took 34MB, the same moves by `startTime`
 * 1MB. A start time set on a running loop changes no play state, so the
 * rest rule still holds it.
 *
 * The same read holds a stepped loop (a dot-matrix strip) flat between its
 * steps (held-steps.ts), so the engine restyles it only when its frame
 * changes, not in every frame the page renders.
 */
import { HOUR_MS } from "@cawco/core/time";
import type { Attachment } from "svelte/attachments";
import {
  type FrameObserver,
  frameObserver,
} from "#lib/platform/frame-observer.js";
import { drawsServed } from "#lib/platform/served-root/served-root.js";
import { holdBetweenSteps } from "./held-steps";

/** A mark's delay, as its element's `--loop-at` carries it to its `animation-delay`. */
interface Step {
  delay: string | undefined;
}

/** Minus where the wall clock stands in every loop at `at` on the document timeline, as an `animation-delay`. */
const delayAt = (at: number): string =>
  `-${(performance.timeOrigin + at) % HOUR_MS}ms`;

/** A delay's milliseconds: none is none. */
const msOf = (delay: string | undefined): number =>
  delay === undefined ? 0 : Number.parseFloat(delay);

const now = (): number =>
  Number(document.timeline.currentTime ?? performance.now());

/** The marks mounted and not yet laid out, each with its delay. */
const due = new Map<Element, Step>();

/**
 * A running loop moved to stand where the wall clock does in it: its start
 * time put back to the last time, at or before its own start, at which the
 * wall clock plus its mark's delay stood on a whole hour, so it runs as if
 * that delay had been the wall clock's at its own start. A loop held still
 * from its start (out of sight) has no start time, and a mark that mounted
 * with no delay (`inStep`, in a served region) takes the wall clock's now,
 * written while its loop does not run.
 *
 * A loop still pending has no start time yet, and is read again in the
 * next frame's delivery: false. Chromium hands a loop run on the compositor
 * its start time once the compositor has started it, which can be after
 * the frame that drew it, and WebKit starts each loop the sidebar's open
 * restarts after the frame that lays it out. Waited for by its `ready`
 * instead, every such loop stayed in the page for good: WebKit keeps an
 * animation's `ready` promise for as long as the animation, as a root of
 * the page's global, and the promise resolves to the animation, so neither
 * was ever let go. 14 a sidebar open, each with its keyframes (iOS 27.3
 * Simulator heap: 280 more CSSAnimations after 20 switches).
 */
function take(loop: Animation, step: Step): boolean {
  if (loop.pending) {
    return false;
  }
  if (loop.startTime === null) {
    if (step.delay === undefined) {
      step.delay = delayAt(now());
    }
    return true;
  }
  const start = Number(loop.startTime);
  const off =
    (((start + performance.timeOrigin + msOf(step.delay)) % HOUR_MS) +
      HOUR_MS) %
    HOUR_MS;
  // Within a millisecond of its place, it stays as it runs.
  if (off >= 1 && off <= HOUR_MS - 1) {
    loop.startTime = start - off;
  }
  return true;
}

/** `node`'s loop read again in the next frame's delivery, while it is in the page. */
function readNextFrame(node: Element, step: Step): void {
  requestAnimationFrame(() => {
    if (node.isConnected && !due.has(node)) {
      readWhenLaid(node, step);
    }
  });
}

/** A loop runs on without end; a wave that plays once ends by itself. */
const endless = (loop: CSSAnimation): boolean =>
  loop.effect?.getTiming().iterations === Number.POSITIVE_INFINITY;

/**
 * `target`'s loops placed, each stepped one's hold put in `holds`, and the
 * mark read again in the next frame while any of them is still pending. A
 * wave that plays once (a mark turning done) keeps its own start: moved back
 * to where the wall clock stands, it was over in the frame it began.
 */
function readMark(target: Element, step: Step, holds: (() => void)[]): void {
  let pending = false;
  for (const loop of target.getAnimations()) {
    if (loop instanceof CSSAnimation) {
      if (endless(loop)) {
        pending = !take(loop, step) || pending;
      }
      const hold = holdBetweenSteps(loop);
      if (hold) {
        holds.push(hold);
      }
    }
  }
  if (pending) {
    readNextFrame(target, step);
  }
}

/**
 * Each mark's own loop, read in the delivery of the first frame that lays
 * it out: its style is that frame's, so the read restyles nothing.
 */
let marks: FrameObserver | null = null;
const markObserver = (): FrameObserver => {
  marks ??= frameObserver(null, {
    // Every report, not only first ones: a mark whose loop starts again
    // (`loopInStep`) is observed again to be read again.
    inside: (entries) => {
      const holds: (() => void)[] = [];
      for (const { target } of entries) {
        const step = due.get(target);
        due.delete(target);
        marks?.unobserve(target);
        if (step) {
          readMark(target, step, holds);
        }
      }
      return holds.length > 0
        ? () => {
            for (const hold of holds) {
              hold();
            }
          }
        : undefined;
    },
  });
  return marks;
};

/** `node`'s loop read once it is laid out; the returned stop lets go of it. */
function readWhenLaid(node: Element, step: Step): () => void {
  due.set(node, step);
  const observer = markObserver();
  observer.observe(node);
  return () => {
    if (due.delete(node)) {
      observer.unobserve(node);
    }
  };
}

/**
 * A mark's place in its loop: its element takes it as
 * `style:--loop-at={step.delay}` (a directive Svelte keeps over whatever
 * `style` the mark is given; its class's
 * `[animation-delay:var(--loop-at)]`) and `{@attach step.keep}`. None on
 * the server, nor as a served region hydrates.
 */
export function inStep(): {
  readonly delay: string | undefined;
  readonly keep: Attachment<Element>;
} {
  if (typeof document === "undefined") {
    return { delay: undefined, keep: () => undefined };
  }
  // A mark a served region hydrates (the rail, a pane) mounts with no
  // delay, as the server drew it, so the hydration writes nothing on it:
  // written there, every mark's style was rewritten as the region went
  // live (63 of the rail's agent marks), and again as the first frame read
  // its loop's own start. That frame's read places it, before it paints.
  const step = $state<Step>({
    delay: drawsServed() ? undefined : delayAt(now()),
  });
  return {
    get delay() {
      return step.delay;
    },
    keep: (node) => {
      let stop = readWhenLaid(node, step);
      // A loop that starts again (its mark back in view, or its pane shown
      // again: `data-offscreen` took it off the animation path, design.css)
      // starts from its own new start: placed again by it, as `loopInStep`
      // places a loop each time it starts.
      const started = (event: Event) => {
        if (event.target !== node || due.has(node)) {
          return;
        }
        stop = readWhenLaid(node, step);
      };
      node.addEventListener("animationstart", started);
      return () => {
        stop();
        node.removeEventListener("animationstart", started);
      };
    },
  };
}

/**
 * A copy of what stood on the page (motion/rows, a row that left) shows each
 * mark in it as the mark was drawn: cloned, a loop starts anew from the delay
 * its mark mounted with, some other frame of it, and a wave that plays once
 * from its first. Each loop is given the wall clock's place now, and a wave
 * its end.
 */
export function standInStep(copy: Element): void {
  const delay = delayAt(now());
  for (const mark of copy.querySelectorAll<HTMLElement>(
    '[style*="--loop-at"]'
  )) {
    mark.style.setProperty("--loop-at", delay);
  }
  for (const wave of copy.querySelectorAll<HTMLElement>(".dm-once")) {
    wave.style.animationDelay = `-${HOUR_MS}ms`;
  }
}

/**
 * A mark whose loop turns on after it mounted (a status glyph that starts to
 * breathe as its session goes to work), in step as `inStep` puts one that
 * mounts breathing: its `--loop-at` written on the element itself as it is
 * attached, then each loop that starts on it placed by its own start once
 * the frame has laid it out. For an element whose `style`
 * attribute Svelte does not rewrite; one whose `style` is bound takes
 * `inStep()` and `style:--loop-at`.
 */
export function loopInStep(node: HTMLElement | SVGElement): () => void {
  const step: Step = {
    get delay() {
      return node.style.getPropertyValue("--loop-at") || undefined;
    },
    set delay(value) {
      if (value) {
        node.style.setProperty("--loop-at", value);
      }
    },
  };
  let stop: (() => void) | null = null;
  const place = () => {
    stop?.();
    stop = readWhenLaid(node, step);
  };
  const started = (event: Event) => {
    if (event.target === node) {
      place();
    }
  };
  step.delay = delayAt(now());
  place();
  node.addEventListener("animationstart", started);
  return () => {
    stop?.();
    node.removeEventListener("animationstart", started);
  };
}
