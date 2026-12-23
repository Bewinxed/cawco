/**
 * The next frame's rendering step, once the browser has computed its style
 * and laid it out, and before it paints: HTML's "update the rendering" runs
 * the frame callbacks, then style and layout, then "broadcast active resize
 * observations", then paints. A read made there forces nothing of the
 * page's (no style or layout is due), and a write made there is styled,
 * laid out and painted in that same frame. A read in a frame callback
 * instead runs before the frame's style, and pays the page's pending
 * restyle in a task of the overlay's (395 ms of 10,595 elements in
 * Chromium at 4x as a menu opened with 400 rows more); a notice an
 * IntersectionObserver posts comes after the frame is painted, so what it
 * writes shows a frame later.
 *
 * A ResizeObserver reports a box it starts observing from no size, so a
 * node of the overlay's own (one pixel, never seen) observed anew is
 * reported in the next frame's step, whatever the page does.
 *
 * The step calls each observer that has a notice in the order the document
 * holds them, so a page's own observer ahead of the overlay's runs first
 * and may write a style there (the dashboard's highlight, placing its ghost
 * in frame-observer.ts's delivery), which a read of the overlay's after it
 * pays: the marks' paint paid 15 ms of such a restyle in WebKit with 400
 * rows more. The spec keeps them in the order they were made; WebKit keeps
 * an observer in its list only while it observes something
 * (Document::addResizeObserver at its first observation, out again at its
 * last), so one that observes anew goes last. The overlay's one observer is
 * made as its script runs, before any script of the page's, and observes
 * the document's root for good, which keeps it first in both.
 * Within its notice, what only reads runs before what writes: the foot-bar
 * read's hit test run after the marks' paint (a ghost put in, the hover's
 * and the bands' styles) paid their restyle, 4 to 38 ms in WebKit with 0
 * and 100 rows more.
 *
 * What runs there may ask for the next frame's step in turn, or watch
 * another box. One observed anew within the step is not told of in it, and
 * the page hears so as an error of its window ("ResizeObserver loop
 * completed with undelivered notifications"), which its error reports take
 * for its own: 2 as Tune turned on and at each pick 4 in WebKit and 7 in
 * Chromium, none with Tune not pressed. So a box asked for within a step is
 * observed as the next frame begins ({@link observeSoon}).
 */

import { observersOf, SizeWatch } from "@cawco/core/realm";

/** One container's probe and what waits for its next notice: the reads, then the writes. */
interface Probe {
  node: HTMLElement;
  reads: Set<() => void>;
  writes: Set<() => void>;
}

const probes = new WeakMap<Node, Probe>();
/** Each probe by its node, for the notice. */
const byNode = new WeakMap<Element, Probe>();

/** Every probe's notice, heard first in each frame's step ({@link inLaidOutFrame}), and the size watches' ({@link FirstSizeWatch}). */
let notices: ResizeObserver | null = null;
/** The frame the probes' notice last came in, by the time its animations stand at, which holds from one frame's start to the next's. */
let noticedIn: CSSNumberish | null = null;
/** Whether this frame's step has told the probes: it goes on, with what a notice awaited, or is over, and the next frame's is asked for alike. */
const stepping = (): boolean =>
  noticedIn !== null && noticedIn === document.timeline.currentTime;
/** The size watches each element of this window is heard for. */
const watchedBy = new WeakMap<Element, Set<FirstSizeWatch>>();

/** The probes' one observer made: by the overlay's entry as its script runs, before any script of the page's (overlay.ts), else at first use. */
export function watchLaidOut(): ResizeObserver {
  if (notices) {
    return notices;
  }
  notices = new (observersOf(window).ResizeObserver)((entries) => {
    noticedIn = document.timeline.currentTime;
    const reads: (() => void)[] = [];
    const writes: (() => void)[] = [];
    const heard = new Map<FirstSizeWatch, ResizeObserverEntry[]>();
    for (const entry of entries) {
      const { target } = entry;
      const probe = byNode.get(target);
      if (probe) {
        notices?.unobserve(target);
        reads.push(...probe.reads);
        writes.push(...probe.writes);
        probe.reads.clear();
        probe.writes.clear();
      }
      for (const watch of watchedBy.get(target) ?? []) {
        heard.set(watch, [...(heard.get(watch) ?? []), entry]);
      }
    }
    for (const run of reads) {
      run();
    }
    // Each watch's read with the reads, what it writes with the writes.
    for (const [watch, each] of heard) {
      const write = watch.heard(each);
      if (write) {
        writes.push(write);
      }
    }
    for (const run of writes) {
      run();
    }
  });
  // Observed for good: the observer stays in the document's list, at its place from now (above).
  notices.observe(document.documentElement);
  return notices;
}

/** `el` heard by the probes' observer from now, or, asked within a frame's step, from the start of the next frame if it is `wanted` still then. */
const observeSoon = (el: Element, wanted: () => boolean): void => {
  if (!stepping()) {
    watchLaidOut().observe(el);
    return;
  }
  requestAnimationFrame(() => {
    if (wanted()) {
      watchLaidOut().observe(el);
    }
  });
};

/** A size watch's notice: what it reads there, then what it writes once every read of the step has run (none where it writes nothing). */
export type SizeHeard = (
  entries: readonly ResizeObserverEntry[]
) => (() => void) | undefined;

/**
 * A ResizeObserver over elements of this window heard in each frame's step
 * through the probes' observer, first (above), its read with theirs and its
 * write after every read; an element of another window's (a frame's) by an
 * observer of its window's, read and written at once. Its reads there force
 * nothing a write wrote: an observer of its own joins the list after the
 * page's in WebKit each time it watches anew (above), and read the box
 * after the page's delivery had written; heard after the probes' writes in
 * their callback, the marks' read paid the restyle of their paint, 16 to
 * 54 ms of it in WebKit with 400 rows more, where the read itself is 0.2 ms.
 */
export class FirstSizeWatch {
  readonly heard: SizeHeard;
  readonly #elsewhere: SizeWatch;

  constructor(heard: SizeHeard) {
    this.heard = heard;
    this.#elsewhere = new SizeWatch((entries) => heard(entries)?.());
  }

  observe(el: Element): void {
    if (el.ownerDocument !== document) {
      this.#elsewhere.observe(el);
      return;
    }
    const by = watchedBy.get(el) ?? new Set<FirstSizeWatch>();
    by.add(this);
    watchedBy.set(el, by);
    observeSoon(el, () => watchedBy.has(el));
  }

  unobserve(el: Element): void {
    if (el.ownerDocument !== document) {
      this.#elsewhere.unobserve(el);
      return;
    }
    const by = watchedBy.get(el);
    by?.delete(this);
    // The root stays observed for good (above); a probe is let go by its own notice.
    if (by?.size === 0) {
      watchedBy.delete(el);
      if (el !== document.documentElement && !byNode.has(el)) {
        watchLaidOut().unobserve(el);
      }
    }
  }

  disconnect(): void {
    this.#elsewhere.disconnect();
  }
}

const probeIn = (container: Node): Probe => {
  let probe = probes.get(container);
  if (!probe) {
    const node = document.createElement("div");
    node.style.cssText =
      "position:fixed;left:0;top:0;width:1px;height:1px;visibility:hidden;pointer-events:none;contain:strict";
    container.appendChild(node);
    probe = { reads: new Set(), writes: new Set(), node };
    probes.set(container, probe);
    byNode.set(node, probe);
  }
  return probe;
};

/**
 * `run` in the next frame's rendering step, after its layout
 * ({@link probeIn}), through a probe of `container`'s (a shadow root of the
 * overlay's, which stands drawn over the page): before every run that
 * writes where it only reads (`reads`). Returns what takes the ask back;
 * null where the probe isn't drawn (its container out of the document),
 * and nothing is asked.
 */
export function inLaidOutFrame(
  container: Node,
  run: () => void,
  reads = false
): (() => void) | null {
  const probe = probeIn(container);
  if (!probe.node.isConnected) {
    return null;
  }
  const due = reads ? probe.reads : probe.writes;
  due.add(run);
  observeSoon(probe.node, () => probe.reads.size + probe.writes.size > 0);
  return () => {
    due.delete(run);
  };
}
