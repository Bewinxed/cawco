/**
 * The room a host's floating chrome takes over the top and the foot of a
 * page an agent wrote, and over the foot of CawCo's file viewer (page.ts
 * `takesRoom`: never of an app on a preview), given the page as iOS insets a
 * scroll view under its floating bars: its content starts clear of the head, scrolls up beneath
 * it, ends clear of the tools, and the page's own ground fills the room.
 *
 * It is the root's padding, the one place inside the page's scroll that is
 * round its content and under its ground: a body's gradient runs on through
 * it, where a margin or a border would show the gradient's end above its
 * start. The root is as tall as it asks to be with the room inside it
 * (`border-box`), so a page of `height: 100%` still fits its window. A page
 * of `100vh` is taller by the room, and scrolls by it.
 *
 * No padding moves what the page fixes to its window (a top bar), and
 * no scroll brings it out from under the head, so a box fixed in the head's
 * room stands that much lower, as iOS lays a fixed box out inside the
 * inset ({@link clearFixed}). A sticky box is where the page put it with the
 * page at its top.
 */
import { drawnBy } from "@cawco/core/realm";
import { positionOf } from "./frames";
import { ownNode } from "./own-nodes";
import { pageScrolls } from "./scrollers";
import { hitsAt } from "./trees";

/** The rule, a child of the overlay's host: a revision's morph writes the root's attributes as the new HTML has them, and leaves the host be. */
export const pageRoomRule = document.createElement("style");

/** The room over the page's content and under it now, px; 0 where the page takes none. */
let room = { foot: 0, head: 0 };
export const roomOverHead = () => room.head;
/** The room at both ends, px: what it adds to the page's height. */
export const roomRound = () => room.head + room.foot;

/** What the page's own styles say of what the rule sets: read once they stand ({@link readRoot}). */
let own = {
  boxSizing: "border-box",
  paddingBottom: "0px",
  paddingTop: "0px",
  scrollPaddingBottom: "0px",
  scrollPaddingTop: "0px",
};

/** The page holds its window's scroll, and the room alone runs its foot past it. */
let unheld = false;

const write = () => {
  pageRoomRule.textContent = roomRound()
    ? `:root {
  box-sizing: ${own.boxSizing} !important;
  padding-top: calc(${own.paddingTop} + ${room.head}px) !important;
  padding-bottom: calc(${own.paddingBottom} + ${room.foot}px) !important;
  scroll-padding-top: max(${own.scrollPaddingTop}, ${room.head}px) !important;
  scroll-padding-bottom: max(${own.scrollPaddingBottom}, ${room.foot}px) !important;
  ${unheld ? "overflow-y: auto !important;" : ""}
}`
    : "";
};

/**
 * Reads the page's own root and writes the rule over it: its padding stays,
 * inside the room; its `scroll-padding` stays where it clears more than the
 * chrome; and one that pads its sides keeps the box it sized itself in. A page
 * that holds its window's scroll (an app's shell, `100vh` and `overflow:
 * hidden`) has its foot run past the window by the room, where nothing would
 * reach it, so there its window scrolls. One that hides more than the room
 * hides it on purpose, and stays held.
 */
const readRoot = () => {
  const root = document.documentElement;
  // Read with no room, a page scrolled into it is taken back to its own end.
  const stood = scrollY;
  pageRoomRule.textContent = "";
  const style = getComputedStyle(root);
  const sides =
    Number.parseFloat(style.paddingLeft) +
    Number.parseFloat(style.paddingRight);
  const length = (value: string) => (value === "auto" ? "0px" : value);
  own = {
    boxSizing: sides > 0 ? style.boxSizing : "border-box",
    paddingBottom: style.paddingBottom,
    paddingTop: style.paddingTop,
    scrollPaddingBottom: length(style.scrollPaddingBottom),
    scrollPaddingTop: length(style.scrollPaddingTop),
  };
  const held = !pageScrolls();
  unheld = false;
  write();
  if (held) {
    const { clientHeight, scrollHeight } = document.scrollingElement ?? root;
    const past = scrollHeight - clientHeight;
    unheld = past > 0 && past <= Math.ceil(roomRound());
    write();
  }
  if (scrollY < stood) {
    scrollTo({ behavior: "instant", left: scrollX, top: stood });
  }
};

/** Gives the page the room its host's chrome takes at an end, px; before its own styles stand, round a root that says nothing of its own. */
export function givePageRoom(taken: Partial<typeof room>): void {
  const next = { ...room, ...taken };
  if (next.head === room.head && next.foot === room.foot) {
    return;
  }
  if (next.head !== room.head) {
    for (const el of lowered.keys()) {
      putBack(el);
    }
  }
  room = next;
  if (document.readyState === "loading") {
    write();
  } else {
    readRoot();
    clearFixed();
  }
}

/** The page's own styles stand, or a revision brought others: the room is given round them as they are now. */
export function pageRoomAgain(): void {
  if (roomRound()) {
    readRoot();
  }
}

/** An inline value a box is given while it stands lower for the head, and the page's own it stands over. */
interface Lowered {
  given: string;
  name: "max-height" | "top";
  priority: string;
  value: string;
}
/** Each box standing lower for the head ({@link clearFixed}). */
const lowered = new Map<HTMLElement, Lowered[]>();

/** Whether what a box was given still stands: the page wrote nothing over it since. */
const stands = (el: HTMLElement, { given, name }: Lowered): boolean =>
  el.style.getPropertyPriority(name) === "important" &&
  el.style.getPropertyValue(name) === given;

/** `el` at its own place: each value it was given goes, but for one the page has written over. */
const putBack = (el: HTMLElement) => {
  for (const one of lowered.get(el) ?? []) {
    if (stands(el, one)) {
      el.style.setProperty(one.name, one.value, one.priority);
    }
  }
  lowered.delete(el);
};

const give = (
  el: HTMLElement,
  name: Lowered["name"],
  length: string
): Lowered => {
  const was = {
    priority: el.style.getPropertyPriority(name),
    value: el.style.getPropertyValue(name),
  };
  el.style.setProperty(name, length, "important");
  return { given: el.style.getPropertyValue(name), name, ...was };
};

/** Where across the window a box fixed at its top is looked for, as shares of its width: a bar, or a corner's button. */
const ACROSS = [0.04, 0.25, 0.5, 0.75, 0.96];
/** Where down the head's room, as shares of it. */
const DOWN = [0.02, 0.5, 0.98];

/** The fixed box `el` stands in, in the page's own document; null in none. */
const fixedRound = (el: Element): HTMLElement | null => {
  for (let at: Element | null = el; at; at = drawnBy(at)) {
    if (positionOf(at) === "fixed") {
      return at instanceof HTMLElement ? at : null;
    }
  }
  return null;
};

/** Whether a box is the whole window's (a dialog's scrim), whose top is no control. */
const coversWindow = ({ height, width }: DOMRect): boolean =>
  width >= document.documentElement.clientWidth && height >= innerHeight;

/** The boxes the page fixes in the head's room that stand there still. */
const fixedUnderHead = (): Set<HTMLElement> => {
  const found = new Set<HTMLElement>();
  for (const down of DOWN) {
    for (const across of ACROSS) {
      const hits = hitsAt(document, innerWidth * across, room.head * down);
      for (const hit of hits) {
        const box = ownNode(hit) ? null : fixedRound(hit);
        if (
          box &&
          !lowered.has(box) &&
          !coversWindow(box.getBoundingClientRect())
        ) {
          found.add(box);
        }
      }
    }
  }
  return found;
};

/**
 * Every box the page fixes in the head's room, stood lower by it, and each
 * that is fixed no more, or that the page has placed again, given back its
 * own place. One that would run past the window's foot (a side bar as tall
 * as the window) is shorter by the room.
 */
export function clearFixed(): void {
  for (const [el, given] of lowered) {
    if (
      !el.isConnected ||
      positionOf(el) !== "fixed" ||
      !given.every((one) => stands(el, one))
    ) {
      putBack(el);
    }
  }
  if (room.head === 0) {
    return;
  }
  for (const el of fixedUnderHead()) {
    const top = Number.parseFloat(getComputedStyle(el).top) + room.head;
    if (Number.isFinite(top)) {
      const past = el.getBoundingClientRect().bottom + room.head > innerHeight;
      lowered.set(el, [
        give(el, "top", `${top}px`),
        ...(past ? [give(el, "max-height", `calc(100dvh - ${top}px)`)] : []),
      ]);
    }
  }
}
