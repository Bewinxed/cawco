/**
 * Conversations are mounted ONCE, by `PaneHost`, and docked into whichever
 * group holds them. A group never renders a `SessionPane`; it renders a slot
 * per tab and the host moves the pane's DOM into it.
 *
 * Every tree change used to remount. A split replaces the target leaf with
 * a branch, so both halves are new components; a move takes the conversation
 * out of one leaf's `mounted` and into another's; the phone-to-desk switch
 * swaps the whole grid. Each time the transcript rebuilt every row, virtua
 * re-measured from nothing, the scroll offset and the half-typed message were
 * gone, and for the length of that rebuild the pane was blank. Moving a DOM
 * node between parents keeps the component, its state and its measurements;
 * only the scroll offsets need carrying across, because a scrolling box is
 * destroyed with the layout box and comes back at zero.
 */

import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { moveInto } from "#lib/platform/move-node.js";

/**
 * Each tab's slot, by conversation id: where its pane is docked. Changes only
 * when a slot is registered or goes, never on a switch.
 */
export const slots = new SvelteMap<string, HTMLElement>();

/**
 * How each group holds its tab's pane: showing it, on screen or mid-swipe
 * (`shown`); its chosen tab (`active`); that, in the group the keyboard
 * is in (`focused`); and the group one the person sees (`seen`), as every
 * group on a grid is and a deck's focused one alone.
 */
export interface PaneFront {
  active: boolean;
  focused: boolean;
  seen: boolean;
  shown: boolean;
}

const sameFront = (a: PaneFront | undefined, b: PaneFront): boolean =>
  a?.shown === b.shown &&
  a.active === b.active &&
  a.focused === b.focused &&
  a.seen === b.seen;

/**
 * Each pane's {@link PaneFront}, by conversation id. Kept apart from `slots`
 * and written only when an answer changes, so a switch wakes the two panes
 * whose answer changed and nothing else: Svelte marks everything under a
 * changed signal before it asks whether anything's value changed. Stored
 * with the element, every switch handed every slot a new record: each
 * pane's props were evaluated again, and so was everything that read the
 * slots. Read off the tree in each pane's props (PaneHost, `leaf.active`),
 * every switch marked every row of every pane under its `active` (29 tabs:
 * 28,000 marks and 32,000 effects scheduled a switch, two panes' worth
 * changed).
 */
export const paneFronts = new SvelteMap<string, PaneFront>();

/**
 * The conversations whose transcript is built and has not drawn its first
 * picture yet: its placeholder still stands over a transcript not yet
 * measured. Written by the pane (`SessionPane`); a pane still waiting for
 * its history, or for its turn to build, is not one of them.
 *
 * A group lays such a pane out while it is hidden, and skips only those that
 * have drawn (PaneLeaf `.pane-settling`). A transcript draws once every row
 * in view is measured, and a skipped subtree is never measured: built in the
 * background behind `content-visibility: hidden`, a tab's transcript waited
 * for the click that showed it and then drew in front of the reader, over
 * 50-320ms of its skeleton.
 */
export const settling = new SvelteSet<string>();

/**
 * The conversations whose pane stands in the page, drawing its rows or its
 * own wait for them. Written by `PaneHost`, which builds it. Until then a
 * slot sliding in stands the transcript's bones in its place (PaneLeaf), so
 * neither a finger nor the settle after it uncovers a blank pane.
 */
export const builtPanes = new SvelteSet<string>();

/** Holds `id` in `settling` for as long as `veiled()` says its pane is still drawing. */
export function settleWhile(id: () => string, veiled: () => boolean): void {
  $effect(() => {
    const pane = id();
    if (!veiled()) {
      return;
    }
    settling.add(pane);
    return () => settling.delete(pane);
  });
}

/**
 * A group's slot for one tab, and how the group holds it. Registered as it
 * mounts, for as long as the group keeps it mounted, and following what
 * `read` answers from then on.
 */
export const slot =
  (read: () => { front: PaneFront; id: string }): Attachment<HTMLElement> =>
  (node) => {
    let held: string | null = null;
    const release = () => {
      if (held !== null && slots.get(held) === node) {
        slots.delete(held);
        paneFronts.delete(held);
      }
    };
    const hold = ({ front, id }: { front: PaneFront; id: string }) => {
      if (id !== held) {
        release();
        held = id;
      }
      if (slots.get(id) !== node) {
        slots.set(id, node);
      }
      if (!sameFront(paneFronts.get(id), front)) {
        paneFronts.set(id, front);
      }
    };
    untrack(() => hold(read()));
    $effect(() => {
      const next = read();
      untrack(() => hold(next));
    });
    return release;
  };

/** Within this of the end, a scrolling box is "at the bottom" — the transcript's own threshold. */
const TAIL = 120;

/**
 * The host's wrapper around one pane. Follows its slot wherever it goes.
 *
 * Scroll offsets and focus are recorded as they happen, not read at the
 * move: the old slot is torn out of the DOM before this effect runs, and a
 * detached box reports zero for everything. A box that was at its tail is
 * put back at the tail rather than at the same number, because the new
 * slot may be a different width.
 *
 * The scroll listener reads nothing. It hears every scroll of every box in
 * the pane, and any geometry read there — the offset getters included —
 * laid the page out inside the event, once per scroll event of a streaming
 * transcript. The boxes that scrolled are read together inside the next
 * frame's ResizeObserver delivery (frameObserver `readNext`), on the layout
 * that frame has just done. Read in a task queued behind the frame instead,
 * the hover and the rows' writes had dirtied the page by then, and each
 * wheel notch's read restyled it (conversation-frames: 42 passes a leg).
 */
export function dock(node: HTMLElement, id: string) {
  const scrolled = new Map<
    HTMLElement,
    { top: number; left: number; tail: boolean }
  >();
  const unread = new Set<HTMLElement>();
  let focused: HTMLElement | null = null;

  const read = () => {
    for (const el of unread) {
      if (el.isConnected) {
        scrolled.set(el, {
          top: el.scrollTop,
          left: el.scrollLeft,
          tail: el.scrollHeight - el.scrollTop - el.clientHeight < TAIL,
        });
      }
    }
    unread.clear();
  };
  const reader = frameObserver(null, { read });
  const onscroll = (event: Event) => {
    const el = event.target;
    if (!(el instanceof HTMLElement)) {
      return;
    }
    unread.add(el);
    reader.readNext();
  };
  const onfocusin = (event: FocusEvent) => {
    focused = event.target instanceof HTMLElement ? event.target : null;
  };
  const onfocusout = (event: FocusEvent) => {
    if (
      event.relatedTarget instanceof Node &&
      !node.contains(event.relatedTarget)
    ) {
      focused = null;
    }
  };
  node.addEventListener("scroll", onscroll, { capture: true, passive: true });
  node.addEventListener("focusin", onfocusin);
  node.addEventListener("focusout", onfocusout);

  $effect(() => {
    const into = slots.get(id);
    if (!into || into === node.parentElement) {
      return;
    }
    // Moved, never appended: the pane's frames (a pick's live directions,
    // its preview's stage) keep their pages across the layout's line.
    moveInto(into, node);
    // Every box's place read before any is written: each `scrollHeight`
    // read after another box's scroll was written laid the page out again
    // (a split: a forced layout a box that had scrolled, 49ms in one, the
    // live dashboard, 2026-12-29). Read together, the page is laid out once.
    const back: [HTMLElement, number, number][] = [];
    for (const [el, at] of scrolled) {
      if (el.isConnected) {
        back.push([el, at.tail ? el.scrollHeight : at.top, at.left]);
      } else {
        scrolled.delete(el);
      }
    }
    for (const [el, top, left] of back) {
      el.scrollTop = top;
      el.scrollLeft = left;
    }
    if (focused?.isConnected && document.activeElement !== focused) {
      focused.focus({ preventScroll: true });
    }
  });
  return {
    destroy() {
      reader.disconnect();
      node.removeEventListener("scroll", onscroll, true);
      node.removeEventListener("focusin", onfocusin);
      node.removeEventListener("focusout", onfocusout);
    },
  };
}
