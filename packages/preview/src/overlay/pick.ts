/**
 * The pick: a press on an option (`data-option`) inside a choice
 * (`data-cawco-choice`) is heard at the window, in capture, before anything
 * on the page hears it, and written at once: a one-pick choice takes the
 * option, and a press on the option it holds lets it go (the choice is
 * written with no option: cleared); a several-pick choice
 * (`data-cawco-multiple`) toggles it among its picks. On a decision page
 * only its cards hold choices: an element of the project's components in
 * them that carries `data-option` for its own ends picks nothing. A press that leaves
 * words selected in the choice (a drag over an option's line, a double or
 * triple click on its words) is the person reading them, never a pick. Only
 * a press of the person's own picks: a click a script dispatches is not
 * trusted, and picks nothing. The one such click that picks is the kit's
 * answer to a digit the person pressed (option-group.svelte `pressDigit`):
 * it is made while their key is still on its way through the page, on the
 * option of the same choice that wears that digit. The overlay runs it
 * against the page's doc (page.ts).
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
import { asksIn, cardsOf, treeOf } from "./trees";

/** The choice an option belongs to. */
export const choiceOf = (option: Element): Element | null =>
  option.closest("[data-cawco-choice]");

/** The option `el` stands in, when that option is a choice's of the page's: its pick control. */
const optionOf = (el: Element): Element | null => {
  const option = el.closest("[data-option]");
  return option &&
    choiceOf(option) &&
    treeOf(option) === asksIn(el.ownerDocument)
    ? option
    : null;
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
  /** The press on a card's option just heard is a pick: the witness lets it through ({@link press}). */
  picks: () => void;
  /** The pick of `choice` was refused, and why. */
  refused: (choice: string, error: unknown) => void;
}

/**
 * The range `selection` holds as `root` has it; nothing where the browser has
 * no word for it. Safari 17 and 18 took the roots one after another, and
 * refuse the object the standard settled on with a TypeError.
 */
function composedIn(
  selection: Selection,
  root: ShadowRoot
): StaticRange | undefined {
  try {
    return selection.getComposedRanges?.({ shadowRoots: [root] })[0];
  } catch (error) {
    if (!(error instanceof TypeError)) {
      throw error;
    }
    const older: unknown = Reflect.apply(
      selection.getComposedRanges,
      selection,
      [root]
    );
    const first: unknown = Array.isArray(older) ? older[0] : undefined;
    return first instanceof StaticRange ? first : undefined;
  }
}

/** The words selected in `at`'s document, and the range they stand in; none when nothing is. */
function selected(at: Window): { range: Range; words: string } | null {
  const selection = at.getSelection();
  const cards = cardsOf(at.document);
  // A selection in the cards' root is told of it by name alone.
  const composed = cards && selection && composedIn(selection, cards);
  const range = at.document.createRange();
  if (composed) {
    range.setStart(composed.startContainer, composed.startOffset);
    range.setEnd(composed.endContainer, composed.endOffset);
  } else if (selection && selection.rangeCount > 0) {
    const own = selection.getRangeAt(0);
    range.setStart(own.startContainer, own.startOffset);
    range.setEnd(own.endContainer, own.endOffset);
  }
  const words = range.toString().trim();
  return words ? { range, words } : null;
}

/** The digit an option wears as its key, 1 to 9 (the kit's option group, option-group-item.svelte `digit`). */
const DIGIT_ATTRIBUTE = "data-digit";

/** The choice whose options hear key `event`: that of the option it was pressed on, where the option wears a digit. */
const digitChoiceOf = (event: KeyboardEvent): Element | null => {
  const [pressed] = event.composedPath();
  const worn =
    pressed instanceof Element ? pressed.closest(`[${DIGIT_ATTRIBUTE}]`) : null;
  return worn && choiceOf(worn);
};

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
  wiring.picks();
  wiring.choose(choice, next).catch((error: unknown) => {
    wiring.refused(choice, error);
  });
}

/**
 * Hears every press on an option in `at`'s document and writes its pick.
 * Answers the pick itself, for a press the page never hears (Comment mode's).
 */
export function listenForPicks(
  at: Window,
  wiring: PickWiring
): (option: Element) => void {
  /** The words selected as the press began: a selection the press made is new. */
  let before = "";
  const began = () => {
    before = selected(at)?.words ?? "";
  };
  // A key's press (Space, a digit) begins with its keydown: it selects nothing.
  for (const type of ["pointerdown", "keydown"] as const) {
    at.addEventListener(type, began, { capture: true, passive: true });
  }
  /** The person's last key, and the choice it was pressed in where that choice's options wear digits. A key held down repeats, and is one press. */
  let digit: { choice: Element; event: KeyboardEvent } | null = null;
  at.addEventListener(
    "keydown",
    (event) => {
      const choice =
        event.isTrusted && !event.repeat ? digitChoiceOf(event) : null;
      digit = choice && { choice, event };
    },
    { capture: true, passive: true }
  );
  /** Whether a click on `option` is the page's answer to the person's digit: made while that key is dispatched (DOM `Event.eventPhase`, none once it is over), on the option of its choice that wears it. */
  const byDigit = (option: Element): boolean =>
    digit !== null &&
    digit.event.eventPhase !== Event.NONE &&
    choiceOf(option) === digit.choice &&
    option.getAttribute(DIGIT_ATTRIBUTE) === digit.event.key;
  /** Whether the press that ended selected words inside `holder`: a read. */
  const readingIn = (holder: Element) => {
    const now = selected(at);
    return (
      !!now &&
      now.words !== before &&
      (holder.contains(now.range.startContainer) ||
        holder.contains(now.range.endContainer))
    );
  };
  at.addEventListener(
    "click",
    (event) => {
      // Only the person's own press picks: a click a script dispatched or
      // called (`el.click()`) is never trusted (DOM `Event.isTrusted`), and
      // picks only as the answer to their digit (`byDigit`). The node it
      // began on is its composed path's first: inside an open shadow root (a
      // decision page's cards as a custom element) `target` is the root's
      // host, which stands in no option.
      const [pressed] = event.composedPath();
      if (!(wiring.interacting() && pressed instanceof Element)) {
        return;
      }
      const option = optionOf(pressed);
      const holder = option && choiceOf(option);
      if (!(option && holder && (event.isTrusted || byDigit(option)))) {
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
