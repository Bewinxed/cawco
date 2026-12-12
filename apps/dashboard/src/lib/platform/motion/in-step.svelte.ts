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
 * one the frame has just made: its loop's own start time, and the delay
 * from it, exact. Only that mark's loops are read (`Element.getAnimations`):
 * read as every loop of the page (`document.getAnimations()`) in a task
 * queued after the frame, the read brought the page's style up to date
 * first, under whatever that task's neighbours had written (a question
 * card's growth: 113ms at 4x CPU in Chromium for its one mark). A loop held
 * still from its start (a mark mounted out of sight) has no start time to
 * read, and keeps the delay it mounted with; a mark in a pane put away is
 * read as it is shown (frameObserver `skipObserved`).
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

const now = (): number =>
  Number(document.timeline.currentTime ?? performance.now());

/** The marks mounted and not yet laid out, each with its delay. */
const due = new Map<Element, Step>();

/**
 * The delay from a loop's own start, once it has one; a loop held still
 * from its start (out of sight) has none, and a mark that mounted with no
 * delay (`inStep`, in a served region) takes the wall clock's now.
 */
function take(loop: Animation, step: Step): void {
  const set = () => {
    if (loop.startTime !== null) {
      step.delay = delayAt(Number(loop.startTime));
    } else if (step.delay === undefined) {
      step.delay = delayAt(now());
    }
  };
  // Chromium hands a loop run on the compositor its start time once the
  // compositor has started it, which can be after the frame that drew it.
  if (loop.pending) {
    loop.ready.then(set, () => undefined);
  } else {
    set();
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
        if (!step) {
          continue;
        }
        for (const loop of target.getAnimations()) {
          if (loop instanceof CSSAnimation) {
            take(loop, step);
            const hold = holdBetweenSteps(loop);
            if (hold) {
              holds.push(hold);
            }
          }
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
      // starts from its own new start: placed again, as `loopInStep` places
      // a loop each time it starts.
      const started = (event: Event) => {
        if (event.target !== node || due.has(node)) {
          return;
        }
        step.delay = delayAt(now());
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
 * A mark whose loop turns on after it mounted (a status glyph that starts to
 * breathe as its session goes to work), in step as `inStep` puts one that
 * mounts breathing: its `--loop-at` written on the element itself as it is
 * attached and each time a loop starts on it, then read again from the
 * loop's own start once the frame has painted. For an element whose `style`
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
    step.delay = delayAt(now());
    stop?.();
    stop = readWhenLaid(node, step);
  };
  const started = (event: Event) => {
    if (event.target === node) {
      place();
    }
  };
  place();
  node.addEventListener("animationstart", started);
  return () => {
    stop?.();
    node.removeEventListener("animationstart", started);
  };
}
