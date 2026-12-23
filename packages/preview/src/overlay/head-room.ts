/**
 * The room a host's floating head takes over the top of a page an agent
 * wrote (page.ts `takeHeadRoom`), given the page as iOS insets a scroll view
 * under a floating bar: its content starts clear of the head, scrolls up
 * beneath it, and the page's own ground fills the room.
 *
 * It is the root's padding, the one place inside the page's scroll that is
 * over its content and under its ground: a body's gradient runs on through
 * it, where a margin or a border would show the gradient's end above its
 * start. The root is as tall as it asks to be with the room inside it
 * (`border-box`), so a page of `height: 100%` still fits its window. A page
 * of `100vh` is taller by the room, and scrolls by it.
 *
 * What the page places against its window or its first screen (a fixed box,
 * a sticky one once stuck, one placed absolutely with no positioned box
 * round it) stands where the page put it: no padding moves it.
 */
import { pageScrolls } from "./scrollers";

/** The rule, a child of the overlay's host: a revision's morph writes the root's attributes as the new HTML has them, and leaves the host be. */
export const headRoomRule = document.createElement("style");

/** The head's room over the page's content now, px; 0 where the page takes none. */
let room = 0;
export const roomOverHead = () => room;

/** What the page's own styles say of what the rule sets: read once they stand ({@link readRoot}). */
let own = { boxSizing: "border-box", padding: "0px", scrollPadding: "0px" };

/** The page holds its window's scroll, and the room alone runs its foot past it. */
let unheld = false;

const write = () => {
  headRoomRule.textContent = room
    ? `:root {
  box-sizing: ${own.boxSizing} !important;
  padding-top: calc(${own.padding} + ${room}px) !important;
  scroll-padding-top: max(${own.scrollPadding}, ${room}px) !important;
  ${unheld ? "overflow-y: auto !important;" : ""}
}`
    : "";
};

/**
 * Reads the page's own root and writes the rule over it: its padding stays,
 * under the room; its `scroll-padding` stays where it clears more than the
 * head; and one that pads its sides keeps the box it sized itself in. A page
 * that holds its window's scroll (an app's shell, `100vh` and `overflow:
 * hidden`) has its foot run past the window by the room, where nothing would
 * reach it, so there its window scrolls. One that hides more than the room
 * hides it on purpose, and stays held.
 */
const readRoot = () => {
  const root = document.documentElement;
  headRoomRule.textContent = "";
  const style = getComputedStyle(root);
  const sides =
    Number.parseFloat(style.paddingLeft) +
    Number.parseFloat(style.paddingRight);
  own = {
    boxSizing: sides > 0 ? style.boxSizing : "border-box",
    padding: style.paddingTop,
    scrollPadding:
      style.scrollPaddingTop === "auto" ? "0px" : style.scrollPaddingTop,
  };
  const held = !pageScrolls();
  unheld = false;
  write();
  if (held) {
    const { clientHeight, scrollHeight } = document.scrollingElement ?? root;
    const past = scrollHeight - clientHeight;
    unheld = past > 0 && past <= Math.ceil(room);
    write();
  }
};

/** Gives the page `px` under its host's head; before its own styles stand, over a root that says nothing of its own. */
export function giveHeadRoom(px: number): void {
  if (px === room) {
    return;
  }
  room = px;
  if (document.readyState === "loading") {
    write();
  } else {
    readRoot();
  }
}

/** The page's own styles stand, or a revision brought others: the room is given over them as they are now. */
export function headRoomAgain(): void {
  if (room) {
    readRoot();
  }
}
