/**
 * Whether each house edge-fade scroller (`.kit-edge-fade` across,
 * `.kit-edge-fade-block` down) runs past its box, so the fade stands only
 * then: one watch over the document (`watchEdgeFades`, from the app's root
 * and the decision host), which sets `data-fade-runs` on a scroller while
 * its content is longer than it along its axis by a pixel or more.
 * edge-fade.css draws no fade on a scroller without it.
 *
 * Why: the fade's lengths ride a scroll timeline, and Chromium leaves one
 * whose range has collapsed to nothing (the content shrank to fit, a card
 * that overflowed while it rose) at its end, 100%, "finished", rather than
 * inactive: the start fade then stood in full over a box that does not
 * scroll (measured: scrollTop 0, scrollHeight 715 = clientHeight 715,
 * `--fade-start` 40px; a question's body at 101/101). A box that does not
 * run past has no fade to draw.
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

/** Whether a scroller runs past its box along its fade's axis. */
const runs = (node: Element): boolean =>
  node.classList.contains("kit-edge-fade-block")
    ? node.scrollHeight - node.clientHeight >= 1
    : node.scrollWidth - node.clientWidth >= 1;

/** Starts the watch over `root`; hands back its stop. */
export function watchEdgeFades(root: ParentNode = document): () => void {
  /** Each scroller watched, by the stop of its watch: its parts' (`observeChildren`) and the changes in it (`insideOf`). */
  const watched = new Map<Element, () => void>();
  /** Scrollers to read in the next delivery. */
  const due = new Set<Element>();
  /** What the delivery read, written in the next frame. */
  const verdicts = new Map<Element, boolean>();
  /**
   * Read inside the delivery, on the layout the frame has just done; written
   * in the next frame (frameObserver `read`). Read in a frame callback of
   * its own instead, a second frame after the resize, every scroller's
   * `scrollHeight` laid the page out there under the frame's other writes
   * (a rail drag on nightly 7148: 2ms a frame).
   */
  const sizes = frameObserver(
    () => {
      for (const [node, runsPast] of verdicts) {
        if (
          node.isConnected &&
          node.hasAttribute("data-fade-runs") !== runsPast
        ) {
          node.toggleAttribute("data-fade-runs", runsPast);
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
            verdicts.set(node, runs(node));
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
  return () => {
    changes.disconnect();
    for (const stop of watched.values()) {
      stop();
    }
    watched.clear();
    sizes.disconnect();
  };
}
