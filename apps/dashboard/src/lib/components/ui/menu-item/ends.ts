/**
 * A list's end rows, marked where the list renders them (the owner's pick,
 * 2026-11-24, "super-corners, ends marked"; his rule of the same day:
 * "account for first/n/last in the roundness, on all similar lists"). A
 * rounded list container (a popover, a menu, a select, a command list)
 * calls this on its own element: its first row, when nothing drawn stands
 * above it in the container, carries `data-menu-first`, and its last row,
 * when nothing drawn stands below it, `data-menu-last`. A row
 * (`menuItemVariants`) takes the container's curve on a marked side
 * (`sc-t-concentric-*`, `sc-b-concentric-*`) and the small join radius on
 * every corner that faces a neighbour.
 *
 * A row is any `[data-menu-item]` whose nearest marking container is this
 * one, so a command list inside a popover marks its own rows. Drawn: what
 * has a box, a `display: contents` wrapper by what it holds (bits-ui's
 * command item wrappers); a separator, which stands between rows, and a
 * command's hidden input label are no such thing. A heading above the
 * first row, a separator and a second group are read as the list renders
 * them: the heading keeps the first row off the edge, the separator does
 * not. The marks follow what is added, removed, hidden or opened.
 *
 * A menu's divider parts what is over it from what is under it: one with
 * nothing drawn on a side, or straight after another, carries
 * `data-menu-stray`, which its component hides, so a menu puts a divider
 * between any two parts and asks nothing of whether each drew something.
 *
 * What is drawn is read inside a delivery (frameObserver), on the layout the
 * frame has just done, and the marks are written after every site has read:
 * read as the list mounted, or in the microtask after a change, each list
 * laid the page out between the writes of the flush that mounted it.
 */
import { frameObserver } from "#lib/platform/frame-observer.js";

const ROW = "[data-menu-item]";
const CONTAINER = "data-menu-ends";
const FIRST = "data-menu-first";
const LAST = "data-menu-last";
const DIVIDER =
  '[data-slot="dropdown-menu-separator"], [data-slot="context-menu-separator"]';
const STRAY = "data-menu-stray";
const NOT_DRAWN = '[role="separator"], [data-command-input-label]';

function drawn(el: Element): boolean {
  if (el.matches(NOT_DRAWN)) {
    return false;
  }
  if (getComputedStyle(el).display === "contents") {
    return Array.from(el.children).some(drawn);
  }
  return el.checkVisibility();
}

/** Nothing drawn stands between the row and the container's edge on `side`. */
function atEdge(row: Element, container: Element, side: "start" | "end") {
  for (
    let node: Element | null = row;
    node && node !== container;
    node = node.parentElement
  ) {
    for (
      let sibling =
        side === "start"
          ? node.previousElementSibling
          : node.nextElementSibling;
      sibling;
      sibling =
        side === "start"
          ? sibling.previousElementSibling
          : sibling.nextElementSibling
    ) {
      if (drawn(sibling)) {
        return false;
      }
    }
  }
  return true;
}

/** The container's own dividers that part nothing: first, last, or after another with nothing drawn between. */
function straysOf(container: HTMLElement): Set<Element> {
  const strays = new Set<Element>();
  /** Something is drawn over where the walk stands. */
  let above = false;
  /** The divider since which nothing is drawn. */
  let last: Element | null = null;
  const walk = (el: Element): void => {
    if (el.matches(DIVIDER)) {
      if (above && !last) {
        last = el;
      } else {
        strays.add(el);
      }
    } else if (
      getComputedStyle(el).display === "contents" ||
      (!el.hasAttribute(CONTAINER) && el.querySelector(DIVIDER))
    ) {
      Array.from(el.children).forEach(walk);
    } else if (drawn(el) && el.getBoundingClientRect().height > 0) {
      // A group whose every item is absent has a box and no height.
      above = true;
      last = null;
    }
  };
  Array.from(container.children).forEach(walk);
  return last ? strays.add(last) : strays;
}

/**
 * Which rows end the list and which dividers part nothing, read: the marks'
 * write. Only the two ends are looked for, each from its own end, so a
 * long list reads the style of a row or two: read row by row, the
 * composer's kept `/` list (some 250 commands, built again as it is lent to
 * another conversation) read every row's style in the delivery of a tab
 * switch. A list not drawn at all (put away, `content-visibility: hidden`
 * over it) has no ends, and no row of it is read.
 */
function marksOf(container: HTMLElement): () => void {
  const rows = Array.from(container.querySelectorAll(ROW)).filter(
    (row) => row.parentElement?.closest(`[${CONTAINER}]`) === container
  );
  const shows = container.checkVisibility();
  const first = shows ? rows.find(drawn) : undefined;
  const last = first && rows.findLast(drawn);
  const firstAtEdge = first && atEdge(first, container, "start");
  const lastAtEdge = last && atEdge(last, container, "end");
  const dividers = Array.from(container.querySelectorAll(DIVIDER)).filter(
    (divider) => divider.closest(`[${CONTAINER}]`) === container
  );
  const strays =
    shows && dividers.length > 0 ? straysOf(container) : new Set(dividers);
  return () => {
    for (const divider of dividers) {
      divider.toggleAttribute(STRAY, strays.has(divider));
    }
    for (const row of rows) {
      row.toggleAttribute(FIRST, row === first && Boolean(firstAtEdge));
      row.toggleAttribute(LAST, row === last && Boolean(lastAtEdge));
    }
  };
}

/** Marks `container`'s end rows as it mounts and as it changes; returns the stop. */
export function markMenuEnds(container: HTMLElement): () => void {
  container.setAttribute(CONTAINER, "");
  /** A change since the marks were last read: its first report, or a mutation. */
  let changed = true;
  const sizes = frameObserver(null, {
    inside: () => {
      if (!changed) {
        return;
      }
      changed = false;
      return marksOf(container);
    },
  });
  sizes.observe(container);
  const observer = new MutationObserver(() => {
    changed = true;
    if (!sizes.readInFrame()) {
      sizes.readNext();
    }
  });
  observer.observe(container, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["hidden", "data-state", CONTAINER],
  });
  return () => {
    observer.disconnect();
    sizes.disconnect();
    container.removeAttribute(CONTAINER);
  };
}
