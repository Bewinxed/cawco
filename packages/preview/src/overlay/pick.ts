/**
 * The pick: a press on an option (`data-option`) inside a choice
 * (`data-cawco-choice`) is heard at the window, in capture, before anything
 * on the page hears it, and written at once: a one-pick choice takes the
 * option, and a press on the option it holds lets it go (the choice is
 * written with no option: cleared); a several-pick choice
 * (`data-cawco-multiple`) toggles it among its picks. A press that leaves
 * words selected in the choice (a drag over an option's line, a double or
 * triple click on its words) is the person reading them, never a pick. Only
 * a press of the person's own picks: a click a script dispatches is not
 * trusted, and picks nothing. The overlay runs it against the page's doc
 * (page.ts).
 *
 * In Comment mode the overlay's layer takes the press, so the page never
 * hears it; the overlay hands a press on an option's own pick mark
 * ({@link markAt}) to the pick `listenForPicks` answers (page.ts
 * `commentAt`): the mark picks, or lets go, in every mode (the owner:
 * "clicking the pick should click the pick"). A press anywhere else on the
 * option, its words and its picture included, comments. The mark says so
 * itself (`data-option-mark`, the kit's keycap), and is never read off what
 * the option's control holds: once its words stood inside it, a person
 * commenting on them picked. An option that draws no mark (one an agent
 * wrote, one under a finger) picks out of Comment mode alone.
 */

import { rectOf } from "./frames";

/** The choice an option belongs to. */
export const choiceOf = (option: Element): Element | null =>
  option.closest("[data-cawco-choice]");

/** The option `el` stands in, when that option is a choice's: its pick control. */
const optionOf = (el: Element): Element | null => {
  const option = el.closest("[data-option]");
  return option && choiceOf(option) ? option : null;
};

/** The option whose own pick mark is drawn at the viewport's `x`, `y`, `el` standing there: within the mark's edge, no room round it. */
export const markAt = (el: Element, x: number, y: number): Element | null => {
  const option = optionOf(el);
  const drawn = [
    ...(option?.querySelectorAll("[data-option-mark]") ?? []),
  ].some((mark) => {
    const box = rectOf(mark);
    return (
      mark.checkVisibility() &&
      x >= box.left &&
      x < box.right &&
      y >= box.top &&
      y < box.bottom
    );
  });
  return drawn ? option : null;
};

export interface PickWiring {
  /** Writes a choice's pick: one option, several, or none. */
  choose: (choice: string, option: string | string[] | null) => Promise<void>;
  /** Whether a press reaches the page now (the overlay's Interact mode). */
  interacting: () => boolean;
  /** The options a choice holds picked now. */
  picked: (choice: string) => readonly string[];
  /** A refused write, which the host and the page were already told of. */
  refused: () => void;
}

/** The words selected in `at`'s document, and the range they stand in; none when nothing is. */
function selected(at: Window): { range: Range; words: string } | null {
  const selection = at.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }
  const range = selection.getRangeAt(0);
  const words = range.toString().trim();
  return words ? { range, words } : null;
}

/** Where a selection stands as a press begins, by its range's ends: read with no style or layout, which its words would take (`Range.toString` lays the text out). Null for none. */
interface SelectionEnds {
  end: Node;
  endOffset: number;
  start: Node;
  startOffset: number;
}

function selectionEnds(at: Window): SelectionEnds | null {
  const selection = at.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }
  const range = selection.getRangeAt(0);
  return {
    start: range.startContainer,
    startOffset: range.startOffset,
    end: range.endContainer,
    endOffset: range.endOffset,
  };
}

/** Whether `range` stands where `ends` did. */
const standsAt = (range: Range, ends: SelectionEnds | null): boolean =>
  ends !== null &&
  range.startContainer === ends.start &&
  range.startOffset === ends.startOffset &&
  range.endContainer === ends.end &&
  range.endOffset === ends.endOffset;

/** Writes the pick a press on `option` makes: taken, let go, or toggled among its choice's picks. */
function press(option: Element, wiring: PickWiring): void {
  const holder = choiceOf(option);
  const choice = holder?.getAttribute("data-cawco-choice");
  const value = option.getAttribute("data-option");
  if (!(holder && choice && value)) {
    return;
  }
  const current = wiring.picked(choice);
  let next: string[] | string | null;
  if (holder.hasAttribute("data-cawco-multiple")) {
    next = current.includes(value)
      ? current.filter((picked) => picked !== value)
      : [...current, value];
  } else {
    next = current.includes(value) ? null : value;
  }
  wiring.choose(choice, next).catch(wiring.refused);
}

/**
 * Hears every press on an option in `at`'s document and writes its pick.
 * Answers the pick itself, for a press the page never hears (Comment mode's).
 */
export function listenForPicks(
  at: Window,
  wiring: PickWiring
): (option: Element) => void {
  /** Where the selection stood as the press began: a selection the press made is new. Every press on the page passes here, so nothing is laid out for it. */
  let before: SelectionEnds | null = null;
  const began = () => {
    before = selectionEnds(at);
  };
  // A key's press (Space, a digit) begins with its keydown: it selects nothing.
  for (const type of ["pointerdown", "keydown"] as const) {
    at.addEventListener(type, began, { capture: true, passive: true });
  }
  /** Whether the press that ended selected words inside `holder`: a read. */
  const readingIn = (holder: Element) => {
    const now = selected(at);
    return (
      !!now &&
      !standsAt(now.range, before) &&
      (holder.contains(now.range.startContainer) ||
        holder.contains(now.range.endContainer))
    );
  };
  at.addEventListener(
    "click",
    (event) => {
      // Only the person's own press picks: a click a script dispatched or
      // called (`el.click()`) is never trusted (DOM `Event.isTrusted`). The
      // node it began on is its composed path's first: inside an open shadow
      // root (a decision page's cards as a custom element) `target` is the
      // root's host, which stands in no option.
      const [pressed] = event.composedPath();
      if (!(
        event.isTrusted &&
        wiring.interacting() &&
        pressed instanceof Element
      )) {
        return;
      }
      const option = optionOf(pressed);
      const holder = option && choiceOf(option);
      if (!(option && holder)) {
        return;
      }
      if (readingIn(holder)) {
        event.preventDefault();
        return;
      }
      press(option, wiring);
    },
    true
  );
  return (option) => press(option, wiring);
}
