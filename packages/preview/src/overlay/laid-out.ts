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
 */

/** One container's probe and what waits for its next notice. */
interface Probe {
  due: Set<() => void>;
  node: HTMLElement;
  observer: ResizeObserver;
}

const probes = new WeakMap<Node, Probe>();

const probeIn = (container: Node): Probe => {
  let probe = probes.get(container);
  if (!probe) {
    const node = document.createElement("div");
    node.style.cssText =
      "position:fixed;left:0;top:0;width:1px;height:1px;visibility:hidden;pointer-events:none;contain:strict";
    container.appendChild(node);
    const made: Probe = {
      due: new Set(),
      node,
      observer: new ResizeObserver(() => {
        made.observer.unobserve(node);
        const now = [...made.due];
        made.due.clear();
        for (const run of now) {
          run();
        }
      }),
    };
    probe = made;
    probes.set(container, probe);
  }
  return probe;
};

/**
 * `run` in the next frame's rendering step, after its layout
 * ({@link probeIn}), through a probe of `container`'s (a shadow root of the
 * overlay's, which stands drawn over the page). Returns what takes the ask
 * back; null where the probe isn't drawn (its container out of the
 * document), and nothing is asked.
 */
export function inLaidOutFrame(
  container: Node,
  run: () => void
): (() => void) | null {
  const probe = probeIn(container);
  if (!probe.node.isConnected) {
    return null;
  }
  probe.due.add(run);
  probe.observer.observe(probe.node);
  return () => {
    probe.due.delete(run);
  };
}
