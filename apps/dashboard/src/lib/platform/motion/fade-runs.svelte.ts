/**
 * The house edge fades (`.kit-edge-fade` across, `.kit-edge-fade-block`
 * down), drawn from where each scroller stands: one watch over the document
 * (`watchEdgeFades`, from the app's root and the decision host). It sets
 * `data-fade-runs` on a scroller while its content is longer than it along
 * its axis by a pixel or more (edge-fade.css draws no fade without it), and
 * writes each edge's fade length: `--fade-start` grows with the scroll over
 * the fade's length (`--fade-len`) from the leading edge, and `--fade-end`
 * runs out over the last fade's length of it. Its sizes are read inside the
 * size observer's delivery; its place on each scroll, which writes the two
 * lengths only when one changes, so a long scroll writes nothing between
 * its first and last fade's length.
 *
 * Why not the scroller's scroll timeline, as the fades once rode: in
 * WebKit any scroll-driven animation in a page with container queries
 * re-resolved the page's style, its container queries and three layouts
 * with them every frame it stood, at rest too (the phone's board and
 * sheets kept a core busy with nothing moving), and Chromium leaves a
 * timeline whose range has collapsed (the content shrank to fit) at its
 * end, which stood the start fade in full over a box that does not scroll.
 *
 * A scroller is read when it or one of its parts changes size (one
 * ResizeObserver, frameObserver; its parts are its children, each observed
 * as it comes and let go of as it goes, `observeChildren`), and when
 * anything is put in or taken out inside it (a MutationObserver over its
 * own subtree), inside the next delivery, and written in the frame after.
 * The watch over the document finds scrollers, and lets go of each one
 * that has left the page, with its parts: each element put in is looked
 * through for them, and an element whose class changed is one or not by
 * its own class. A scroller that left was once only dropped from the
 * watch: it stayed observed with every part it ever had, kept by the
 * shared observer for the page's life, and a part taken out in the flush
 * after a delivery was reported shallower than that delivery had reached
 * ("ResizeObserver loop completed with undelivered notifications",
 * frame-observer). What
 * changes outside every scroller (a transcript's rows, a streamed record)
 * is looked at no further: read on its nearest scroller from one
 * MutationObserver over the whole document, every change on the page walked
 * up its ancestors (`closest`), a fling through find's 2,009 places spent
 * 86ms there at 4x.
 */
import { frameObserver } from "../frame-observer";

const FADES = ".kit-edge-fade, .kit-edge-fade-block";

/** A scroller as last read: how far it scrolls along its fade's axis, and the fade's length, in px. */
interface Run {
  block: boolean;
  len: number;
  span: number;
}

/** What a scroller reads off itself, inside a delivery: its run, and where it stands. */
const readRun = (node: Element): { at: number; run: Run } => {
  const block = node.classList.contains("kit-edge-fade-block");
  return {
    at: block ? node.scrollTop : Math.abs(node.scrollLeft),
    run: {
      block,
      span: block
        ? node.scrollHeight - node.clientHeight
        : node.scrollWidth - node.clientWidth,
      len:
        Number.parseFloat(
          getComputedStyle(node).getPropertyValue("--fade-len")
        ) || 0,
    },
  };
};

/** Each edge's fade length for a scroller standing `at` along its run. */
const lengthsAt = (run: Run, at: number) => ({
  start: Math.min(run.len, Math.max(0, at)),
  end: Math.min(run.len, Math.max(0, run.span - at)),
});

/** Writes a fade length, only when it changed. */
const writeLength = (node: HTMLElement, name: string, px: number) => {
  const value = `${px}px`;
  if (node.style.getPropertyValue(name) !== value) {
    node.style.setProperty(name, value);
  }
};

/** A scroller's fades as it stands: whether it runs past its box, and each edge's length. */
const draw = (node: Element, run: Run, at: number) => {
  const runsPast = run.span >= 1;
  if (node.hasAttribute("data-fade-runs") !== runsPast) {
    node.toggleAttribute("data-fade-runs", runsPast);
  }
  if (node instanceof HTMLElement) {
    const { start, end } = lengthsAt(run, at);
    writeLength(node, "--fade-start", start);
    writeLength(node, "--fade-end", end);
  }
};

/** Starts the watch over `root`; hands back its stop. */
export function watchEdgeFades(
  root: ParentNode & EventTarget = document
): () => void {
  /** Each scroller watched, by the stop of its watch: its parts' (`observeChildren`) and the changes in it (`insideOf`). */
  const watched = new Map<Element, () => void>();
  /** Scrollers to read in the next delivery. */
  const due = new Set<Element>();
  /** What the delivery read, written in the next frame. */
  const verdicts = new Map<Element, { at: number; run: Run }>();
  /** Each scroller's run as last read, which a scroll is drawn from. */
  const runs = new WeakMap<Element, Run>();
  /**
   * Read inside the delivery, on the layout the frame has just done; written
   * in the next frame (frameObserver `read`). Read in a frame callback of
   * its own instead, a second frame after the resize, every scroller's
   * `scrollHeight` laid the page out there under the frame's other writes
   * (a rail drag on nightly 7148: 2ms a frame).
   */
  const sizes = frameObserver(
    () => {
      for (const [node, { at, run }] of verdicts) {
        if (node.isConnected) {
          runs.set(node, run);
          draw(node, run, at);
        }
      }
      verdicts.clear();
    },
    {
      read: (entries) => {
        for (const { target } of entries) {
          const scroller = watched.has(target) ? target : target.parentElement;
          if (scroller && watched.has(scroller)) {
            due.add(scroller);
          }
        }
        for (const node of due) {
          if (node.isConnected) {
            verdicts.set(node, readRun(node));
          }
        }
        due.clear();
      },
    }
  );
  /** A scroller read in the next delivery, though nothing in it resized (a part put in or taken out). */
  const soon = (node: Element) => {
    due.add(node);
    sizes.readNext();
  };
  /**
   * The scroller a change inside one is read on: the nearest watched one
   * round it (a scroller inside another is read for its own).
   */
  const scrollerOf = (record: MutationRecord): Element | null => {
    for (let at: Node | null = record.target; at; at = at.parentNode) {
      if (at instanceof Element && watched.has(at)) {
        return at;
      }
    }
    return null;
  };
  /**
   * Parts put into a scroller or taken out of it, at any depth: the scroller
   * read again, the nearest watched one round the change. One observer a
   * scroller, let go of with it (`unwatch`): a MutationObserver keeps every
   * node it was ever asked to observe until it is disconnected (it has no
   * `unobserve`), and one shared by every scroller kept each one that left
   * the page, and all it held, for as long as the page lived (a tab's
   * details popover opened and shut: two a time).
   */
  const insideOf = (node: Element): MutationObserver => {
    const inside = new MutationObserver((records) => {
      if (records.some((record) => scrollerOf(record) === node)) {
        soon(node);
      }
    });
    inside.observe(node, { childList: true, subtree: true });
    return inside;
  };
  const watch = (node: Element) => {
    if (watched.has(node)) {
      return;
    }
    sizes.observe(node);
    const stopParts = sizes.observeChildren(node);
    const inside = insideOf(node);
    watched.set(node, () => {
      stopParts();
      inside.disconnect();
    });
    soon(node);
  };
  /** A scroller that has left the page, let go of with its parts. */
  const unwatch = (node: Element, stopParts: () => void) => {
    watched.delete(node);
    stopParts();
    sizes.unobserve(node);
    due.delete(node);
    verdicts.delete(node);
  };
  /**
   * Every scroller at or under `node`. The document (or a shadow root) is no Element:
   * the first sweep over it (`found(root)`, the root layout's mount, which
   * runs after the page under it has mounted) must still read the scrollers
   * already standing, or one that grows without a node put into it (a list
   * drawn whole at its first render) is never read.
   */
  const found = (node: Node) => {
    if (node instanceof Element && node.matches(FADES)) {
      watch(node);
    }
    if (
      node instanceof Element ||
      node instanceof Document ||
      node instanceof DocumentFragment
    ) {
      for (const inner of node.querySelectorAll(FADES)) {
        watch(inner);
      }
    }
  };
  /** The scrollers a change in the document made: what it put in, or the element whose class it set. */
  const discover = (record: MutationRecord) => {
    if (record.type === "attributes") {
      // A class makes only its own element a scroller.
      if (record.target instanceof Element && record.target.matches(FADES)) {
        watch(record.target);
      }
      return;
    }
    for (const added of record.addedNodes) {
      if (added instanceof Element) {
        found(added);
      }
    }
  };
  const changes = new MutationObserver((records) => {
    for (const record of records) {
      discover(record);
    }
    for (const [node, stopParts] of watched) {
      if (!node.isConnected) {
        unwatch(node, stopParts);
      }
    }
  });
  changes.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class"],
  });
  found(root);
  // A scroll moves the fades in that frame, from the run last read: scroll
  // events do not bubble, so one listener hears every scroller from above.
  // Where it stands is read in the event and written in the frame's
  // callbacks, after every scroll listener: written in the event, the
  // fades' styles were dirty under the scroller's own listeners, and the
  // tab strip's read of its place styled the page again for them (WebKit:
  // 15ms of a swipe's frames).
  const moved = new Map<Element, number>();
  let drawing = 0;
  const scrolled = (event: Event) => {
    const { target } = event;
    if (!(
      target instanceof Element &&
      runs.has(target) &&
      watched.has(target)
    )) {
      return;
    }
    const block = runs.get(target)?.block;
    moved.set(target, block ? target.scrollTop : Math.abs(target.scrollLeft));
    drawing ||= requestAnimationFrame(() => {
      drawing = 0;
      for (const [node, at] of moved) {
        const run = runs.get(node);
        if (run && node.isConnected) {
          draw(node, run, at);
        }
      }
      moved.clear();
    });
  };
  root.addEventListener("scroll", scrolled, { capture: true, passive: true });
  return () => {
    root.removeEventListener("scroll", scrolled, { capture: true });
    cancelAnimationFrame(drawing);
    changes.disconnect();
    for (const stop of watched.values()) {
      stop();
    }
    watched.clear();
    sizes.disconnect();
  };
}
