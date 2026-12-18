/**
 * What differs between two drawings of one component at one width (the
 * design graph's Compare, stage.ts): the state compared with, as the hub's
 * render of it read its parts (core `ComparedStill`), and the kept state,
 * the stage's one live drawing. An element is a part a person reads: a
 * form control, an element with words of its own, an image or a glyph
 * with a name, or a house part (`data-slot`). Each is matched by what a
 * person calls it, else by its part's name and place, else by its words;
 * what only the kept one has came in, what only the compared one has went,
 * and a matched pair whose words, value or availability differ changed. A
 * part inside a part that came in or went is said by its outermost part
 * alone. A drawing's parts are read the same way wherever it stands
 * ({@link partsRead}), the hub's render reading the compared one.
 */

import { childElements, isA, styleOf } from "@cawco/core/realm";
import type {
  DifferenceRead,
  DrawingBox,
  PartRead,
} from "@cawco/core/stage-graph";
import { graphWords as words } from "@cawco/core/words/graph";
import { rectOf } from "@cawco/preview/overlay/frames";
import { quote } from "@cawco/providers/quote";
import { nameOf, wordsOf } from "./names";

const READ =
  "input, textarea, select, button, img, svg[aria-label], [data-slot]";

/** Whether the element has words of its own (a text node of its own that isn't blank). */
const ownWords = (el: Element): boolean =>
  [...el.childNodes].some(
    (node) =>
      node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== ""
  );

const drawn = (el: Element): boolean => {
  const box = rectOf(el);
  return box.width > 0 && box.height > 0;
};

/** Its place: each ancestor's tag and its rank among its siblings of that tag, up to `root`. */
function placeOf(el: Element, root: Element): string {
  const steps: string[] = [];
  let at: Element | null = el;
  while (at && at !== root) {
    const tag = at.localName;
    const rank = at.parentElement
      ? [...childElements(at.parentElement)]
          .filter((one) => one.localName === tag)
          .indexOf(at)
      : 0;
    steps.push(`${tag}${rank}`);
    at = at.parentElement;
  }
  return steps.reverse().join("/");
}

/**
 * The parts of the drawing at `root` as Compare matches them, each with
 * its box in the drawing's own px (`scale`: how the stage draws it) from
 * the corner of `frame`, what shows it (its picture's corner, where the
 * rings stand: a frame cut to its crop shows the drawing from inside it),
 * and the parts that hold it: what crosses from the hub's render as it is
 * read here.
 */
export function partsRead(
  root: Element,
  frame: Element,
  scale: number
): PartRead[] {
  /** Each part's element, by its place in the list. */
  const placed = new Map<Element, number>();
  const parts: PartRead[] = [];
  for (const el of root.querySelectorAll("*")) {
    // A decoration a reader is never told of (a menu's chevron) is no part:
    // its wrapper changing named "Native select icon removed".
    const hider = el.closest("[aria-hidden='true']");
    if (
      !((el.matches(READ) || ownWords(el)) && drawn(el)) ||
      (hider && hider !== root && root.contains(hider))
    ) {
      continue;
    }
    const slot = el.getAttribute("data-slot");
    parts.push({
      // Its name and its element: a kit wrapper is named by the one control
      // it holds, and the two are two parts.
      ident: `${nameOf(el)}#${el.localName}`,
      key: slot ? `${slot}@${placeOf(el, root)}` : placeOf(el, root),
      name: nameOf(el),
      partName: nameOf(el.closest("[data-slot]") ?? el),
      text: ownWords(el) ? wordsOf(el) : "",
      value:
        isA(el, "HTMLInputElement") ||
        isA(el, "HTMLTextAreaElement") ||
        isA(el, "HTMLSelectElement")
          ? el.value
          : "",
      disabled: "disabled" in el && el.disabled === true,
      box: boxIn(el, frame, scale),
      radius: radiusOf(el),
      holders: holdersOf(el, root, placed),
    });
    placed.set(el, parts.length - 1);
  }
  return parts;
}

/** The places of the parts `placed` holds that hold `el`, its nearest first, up to `root`. */
const holdersOf = (
  el: Element,
  root: Element,
  placed: Map<Element, number>
): number[] => {
  const held: number[] = [];
  for (let at = el.parentElement; at && at !== root; at = at.parentElement) {
    const place = placed.get(at);
    if (place !== undefined) {
      held.push(place);
    }
  }
  return held;
};

const boxIn = (el: Element, origin: Element, scale: number): DrawingBox => {
  // Both in the page's viewport (the drawing's width's document mapped, frame-doc.ts), as the rings over it are placed.
  const a = rectOf(el);
  const b = rectOf(origin);
  return {
    x: (a.left - b.left) / scale,
    y: (a.top - b.top) / scale,
    w: a.width / scale,
    h: a.height / scale,
  };
};

/** One part of a list, by its place in it: what a pair or an outermost read keeps. */
interface Part extends PartRead {
  at: number;
}

/** The parts of `list` by what a person calls them, only the names one part holds. */
const byOneName = (list: Part[]): Map<string, Part> => {
  const counts = new Map<string, number>();
  for (const part of list) {
    counts.set(part.ident, (counts.get(part.ident) ?? 0) + 1);
  }
  return new Map(
    list
      .filter((part) => counts.get(part.ident) === 1)
      .map((part) => [part.ident, part])
  );
};

/**
 * Each part of `after` matched to its part of `before`: by what a person
 * calls it, where one part on each side holds that name; else by its
 * part's name and place; else by its words. Paired by place first, the
 * Time zone menu of Every hour was matched to the day menu standing where
 * it stands in Every week ("Menu “Time zone”: 1 → Asia/Qatar").
 */
function pair(before: Part[], after: Part[]): Map<Part, Part> {
  const pairs = new Map<Part, Part>();
  const unpaired = new Set(before);
  const byKey = new Map(before.map((part) => [part.key, part]));
  const take = (part: Part, match: Part | undefined) => {
    if (match && unpaired.has(match)) {
      pairs.set(part, match);
      unpaired.delete(match);
    }
  };
  const named = byOneName(before);
  const namedAfter = byOneName(after);
  for (const part of after) {
    if (namedAfter.get(part.ident) === part) {
      take(part, named.get(part.ident));
    }
  }
  for (const part of after) {
    if (!pairs.has(part)) {
      take(part, byKey.get(part.key));
    }
  }
  for (const part of after) {
    if (!pairs.has(part) && part.text) {
      take(
        part,
        [...unpaired].find((one) => one.text === part.text)
      );
    }
  }
  return pairs;
}

/** What a matched pair says changed: its words, else its value; null when neither did. */
function saidOf(part: Part, was: Part): [string, string] | null {
  if (part.text !== was.text) {
    return [was.text, part.text];
  }
  if (part.value !== was.value) {
    return [was.value, part.value];
  }
  return null;
}

const radiusOf = (el: Element): string =>
  styleOf(el).borderTopLeftRadius.split(" ")[0] ?? "0px";

/** The parts of `list` no other part of it holds. */
const outermost = (list: Part[]): Part[] => {
  const here = new Set(list.map((part) => part.at));
  return list.filter((part) => !part.holders.some((at) => here.has(at)));
};

const listed = (list: PartRead[]): Part[] =>
  list.map((part, at) => ({ ...part, at }));

/**
 * The differences from `compared` to `kept`, the parts of two drawings of
 * one component at one width ({@link partsRead}). Each box is in its own
 * drawing's px: what went, in the compared one's.
 */
export function differences(
  compared: PartRead[],
  kept: PartRead[]
): DifferenceRead[] {
  const before = listed(compared);
  const after = listed(kept);
  const pairs = pair(before, after);
  const matched = new Set(pairs.values());
  const mark = (
    part: Part,
    kind: DifferenceRead["kind"],
    line: string
  ): DifferenceRead => ({ kind, line, box: part.box, radius: part.radius });
  const found: DifferenceRead[] = outermost(
    after.filter((part) => !pairs.has(part))
  ).map((part) => mark(part, "came", words.cameIn(part.name)));
  for (const [part, was] of pairs) {
    const said = saidOf(part, was);
    if (said || part.disabled !== was.disabled) {
      found.push(
        mark(
          part,
          "changed",
          said
            ? // In the order the two drawings stand side by side, the kept
              // one first (its value is `part`'s, the compared one's `was`'s).
              words.changed(part.partName, quote(said[1]), quote(said[0]))
            : words.changedPlain(part.partName)
        )
      );
    }
  }
  for (const part of outermost(before.filter((one) => !matched.has(one)))) {
    found.push(mark(part, "went", words.went(part.name)));
  }
  return found.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
}
