/**
 * Where an element stood as it was chosen, by which the one that stands
 * there is found once the page draws it anew (tune.ts `standsForSteps`): in
 * its own document, or in the one that comes in its place where its frame,
 * or the whole page, loads again.
 */
import { isA } from "@cawco/core/realm";
import {
  type TuneAsk,
  type TuneTraced,
  tuneAskOf,
  tuneTracedOf,
} from "@cawco/core/stage-tune";
import { frameDocument, framesOf, isFrame } from "./frames";

/** Where an element stood as it was chosen. */
export interface Stood {
  /** What stands round it, from its document down ({@link aroundOf}): the same round the one at its path, the page put nothing in or out on the way there. Null for one in a shadow root. */
  around: string | null;
  /** The class text it carried. */
  classes: string | null;
  /** Once its window has left the document it stood in: where the frame that window is of stands, by its place and each outer frame's from the page's document down (none for the page's own), so it is found in the document that frame shows now. Null while that document stands. */
  frames: number[][] | null;
  id: string;
  /** Its line (tune.ts `lineKeyOf`), as the page's files stand: an edit that moves it moves this. Null for one no line of the project's draws. */
  key: string | null;
  /** Its child index at each level, from its document down; null for one in a shadow root, or once an edit may have moved it. */
  path: number[] | null;
  /** Its place among the elements its line draws in its document, and how many those are; null until it is read. */
  place: { among: number; at: number } | null;
  /** Whether its node is known to draw it still: not once an edit of its file or of one it is used in has landed, until it is found again. */
  sure: boolean;
  /** Its words ({@link wordsOf}). */
  text: string;
  /** The keys of the uses it is drawn through, innermost first, as the page's files stand. */
  uses: string[];
}

/** Where `el` stands: its child index at each level, from its document down. */
export const pathOf = (el: Element): number[] => {
  const path: number[] = [];
  for (let at: Element | null = el; at?.parentElement; at = at.parentElement) {
    path.unshift([...at.parentElement.children].indexOf(at));
  }
  return path;
};

/** What stands round `el` at each level, from its document down: the tag and the id of the one on the way to it, or, for one with no id, its place among those of its tag there and how many they are. */
export const aroundOf = (el: Element): string => {
  const levels: string[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) {
    const { id, localName, parentElement } = at;
    const alike = [...(parentElement?.children ?? [])].filter(
      (one) => one.localName === localName
    );
    levels.unshift(
      id
        ? `${localName}#${id}`
        : `${localName}:${alike.indexOf(at)}/${alike.length}`
    );
  }
  return levels.join(">");
};

/** The element standing at `path` in `doc`; null where none does. */
const standingAt = (doc: Document, path: number[]): Element | null => {
  let at: Element | null = doc.documentElement;
  for (const index of path) {
    at = at?.children[index] ?? null;
  }
  return at;
};

/** The element standing at `path` in `doc`, if its tag is `tag`; null where none does. */
export const atPath = (
  doc: Document,
  path: number[],
  tag: string
): Element | null => {
  const at = standingAt(doc, path);
  return at?.localName === tag ? at : null;
};

/** Where the frames `node`'s document is shown in stand, outermost first ({@link Stood.frames}). */
export const framePaths = (node: Node): number[][] =>
  framesOf(node).map(pathOf);

/** The document `el` stood in as it is now: the one its frame shows, where its window has left the one it stood in ({@link Stood.frames}); null where that frame is gone from the page. */
export const itsDocument = (
  el: Element,
  { frames }: Pick<Stood, "frames">
): Document | null => {
  if (!frames) {
    return el.ownerDocument;
  }
  let doc: Document | null = document;
  for (const path of frames) {
    const frame: Element | null = doc && standingAt(doc, path);
    doc = isFrame(frame) ? frameDocument(frame) : null;
  }
  return doc;
};

/** The most of an element's words kept to tell it by, characters. Ours: a card's, so what is kept of `<body>` isn't its page. */
const WORDS_KEPT = 400;
/** What an element's words tell it by: all of them, or of many how many and both their ends. */
export const wordsOf = ({ textContent }: Element): string => {
  const words = textContent ?? "";
  return words.length > WORDS_KEPT
    ? `${words.length}:${words.slice(0, WORDS_KEPT / 2)}${words.slice(-WORDS_KEPT / 2)}`
    : words;
};

/** Where `el` stands, by its line `key` and its `uses`, but for its place among its line's, which is read in steps. */
export const stoodAt = (
  el: Element,
  { key, uses }: Pick<Stood, "key" | "uses">
): Stood => ({
  around: isA(el.getRootNode(), "Document") ? aroundOf(el) : null,
  classes: el.getAttribute("class"),
  frames: null,
  id: el.id,
  key,
  path: isA(el.getRootNode(), "Document") ? pathOf(el) : null,
  place: null,
  sure: true,
  text: wordsOf(el),
  uses,
});

/* A chosen element whose document went ---------------------------------- */

/** Where the page keeps, across its own reload, the elements chosen on it. */
const LEFT_KEY = "cawco-tune-left";

/**
 * A chosen element as what finds it again in the document that comes in
 * place of its own, with no node of that one: where it stood, and what the
 * host is asked where its line is now by (its own place and its uses', and
 * the texts they are of).
 */
export interface Left {
  ask: TuneAsk | null;
  id: string;
  stood: Stood;
  tag: string;
  traced: TuneTraced | null;
}

/** `left` with nothing of the ask and its answer but the places they name and the texts those are of. */
export const placesAlone = ({ ask, id, stood, tag, traced }: Left): Left => ({
  ask: ask && { ...ask, classes: [], declared: [], reads: {}, winners: [] },
  id,
  stood,
  tag,
  traced: traced && { ...traced, scales: {}, winners: [] },
});

/** The page's own chosen elements kept for the page that loads in its place; none where the browser keeps nothing for it. */
export const keepLeft = (left: readonly Left[]): void => {
  try {
    sessionStorage.setItem(LEFT_KEY, JSON.stringify(left));
  } catch {
    // Over what the browser keeps for a page: the panel is told of each that its page is gone.
  }
};

const isPath = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((one) => typeof one === "number");
const isText = (value: unknown): value is string => typeof value === "string";

/** Where an element stood, read back; null for no shape {@link keepLeft} keeps. */
const stoodFrom = (value: Partial<Stood> | null | undefined): Stood | null =>
  value &&
  (value.classes === null || isText(value.classes)) &&
  Array.isArray(value.frames) &&
  value.frames.every(isPath) &&
  isText(value.id) &&
  (value.key === null || isText(value.key)) &&
  (value.path === null || isPath(value.path)) &&
  isText(value.text) &&
  Array.isArray(value.uses) &&
  value.uses.every(isText)
    ? {
        around: isText(value.around) ? value.around : null,
        classes: value.classes,
        frames: value.frames,
        id: value.id,
        key: value.key,
        path: value.path,
        place:
          typeof value.place?.among === "number" &&
          typeof value.place.at === "number"
            ? { among: value.place.among, at: value.place.at }
            : null,
        sure: false,
        text: value.text,
        uses: value.uses,
      }
    : null;

/** What the page before this one kept ({@link keepLeft}), once. */
export const takeLeft = (): Left[] => {
  let kept: unknown;
  try {
    kept = JSON.parse(sessionStorage.getItem(LEFT_KEY) ?? "[]");
    sessionStorage.removeItem(LEFT_KEY);
  } catch {
    return [];
  }
  return (Array.isArray(kept) ? kept : []).flatMap(
    (one: Partial<Left> | null): Left[] => {
      const stood = stoodFrom(one?.stood);
      return one && stood && isText(one.id) && isText(one.tag)
        ? [
            {
              ask: tuneAskOf(one.ask),
              id: one.id,
              stood,
              tag: one.tag,
              traced: tuneTracedOf(one.traced),
            },
          ]
        : [];
    }
  );
};
