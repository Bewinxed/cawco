/**
 * A question an agent asks about an element of an artifact's screen
 * (tsk-699, `artifact_ask`), drawn on the artifact's live preview: the
 * element lit where it stands, the question floating beside it. It is the
 * asker's question (core asks.ts, its `on`), so his answer reaches the
 * session as any question's does, and only his own press answers it.
 *
 * Each question stands on one element, named the way a pin's anchor names
 * it (comments/anchor.ts: its selector, and the text it reads, which finds
 * it again once the page is rebuilt), or on the whole layout (no element).
 * Its options either each give a value the element takes (`sets`: its
 * text, its attributes, its class among them), which the preview's overlay
 * puts on the real element as he moves between them, or are words alone.
 *
 * Its mode follows from that, never from the agent: options with values
 * are pictures, side by side, while each shows the element at its real
 * size, else switched in place on the element; options of words alone are
 * a plain form; an element the page no longer has still asks, at the
 * page's top, saying what it was about; several open on one artifact are a
 * walk (dashboard cawco/question).
 *
 * The overlay and the pane speak of it in {@link ASK_MESSAGES}.
 */
import { z } from "zod";
import type { HelloArtifact } from "./artifact-picture";
import type { PageAnchor } from "./comments/anchor";

/** An attribute's name, as HTML writes one. */
const ATTRIBUTE_NAME = /^[a-zA-Z_:][-a-zA-Z0-9_:.]*$/u;

/**
 * What picking an option has the element take: its whole text, and its
 * attributes (null removes one). The element wears it on the real page as
 * he moves to that option, and its picture is drawn wearing it.
 */
export const OPTION_SET = z.object({
  text: z.string().optional(),
  attrs: z
    .record(z.string().regex(ATTRIBUTE_NAME), z.string().nullable())
    .optional(),
});
export type OptionSet = z.infer<typeof OPTION_SET>;

/** The element a question stands on: its CSS selector in the page, and the text it reads, which finds it again where the selector no longer does. */
export const ASKED_ELEMENT = z.object({
  selector: z.string().min(1),
  text: z.string().optional(),
});
export type AskedElement = z.infer<typeof ASKED_ELEMENT>;

/**
 * One question's place: its element (none: the whole layout); where the
 * element stood when it was asked (`near`: the elements beside it and its
 * section's heading, read off the page then, nearest first), where a
 * question whose element the page no longer has asks; and, when its
 * options are values, each option's, in their order.
 */
export const ELEMENT_ASK = z.object({
  element: ASKED_ELEMENT.optional(),
  near: z.array(ASKED_ELEMENT).optional(),
  sets: z.array(OPTION_SET).optional(),
});
export type ElementAsk = z.infer<typeof ELEMENT_ASK>;

/** What an ask asked on an artifact holds (core asks.ts `on`): the artifact, by id, and each of its questions' places, in their order. */
export const ASKED_ON = z.object({
  artifact: z.string(),
  asks: z.array(ELEMENT_ASK).min(1),
});
export type AskedOn = z.infer<typeof ASKED_ON>;

/** What `on` reads as, or null when it is none (an ask on no artifact) or does not read. */
export const askedOn = (on: unknown): AskedOn | null => {
  const read = ASKED_ON.safeParse(on);
  return read.success ? read.data : null;
};

/** The anchor the overlay finds an asked element by, as a pin's (comments/anchor.ts `findAnchor`): its selector, then its text. */
export const askedAnchor = (element: AskedElement): PageAnchor => ({
  selector: element.selector,
  source: null,
  ...(element.text ? { text: element.text } : {}),
});

/** What holds an element as its own block, judged with it, by what it is: its card, its row, its section. */
const BLOCKS =
  "article, section, li, tr, fieldset, form, aside, dialog, details, [role=article], [role=listitem], [role=row], [role=region], [role=group]";

/** A colour that paints nothing. */
const CLEAR = /^(?:transparent|rgba\([^)]*,\s*0\))$/u;

/** Whether a box paints itself: a ground, a picture, a border or a shadow. */
const paintsBox = (style: CSSStyleDeclaration): boolean =>
  !CLEAR.test(style.backgroundColor) ||
  style.backgroundImage !== "none" ||
  style.boxShadow !== "none" ||
  (["Top", "Right", "Bottom", "Left"] as const).some(
    (side) =>
      (Number.parseFloat(style[`border${side}Width`]) || 0) > 0 &&
      !["none", "hidden"].includes(style[`border${side}Style`])
  );

/**
 * The element's own block, judged with it (a badge's card, a button's row,
 * a field's form): the nearest box round it that is one by what it is, or
 * that paints itself, narrower than the page. Null where the nearest such
 * box spans the page, or there is none: the element stands alone.
 */
export function ownBlock(el: Element): Element | null {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view) {
    return null;
  }
  for (
    let at = el.parentElement;
    at && at !== doc.body && at !== doc.documentElement;
    at = at.parentElement
  ) {
    if (at.matches(BLOCKS) || paintsBox(view.getComputedStyle(at))) {
      return at.getBoundingClientRect().width <
        doc.documentElement.clientWidth - 1
        ? at
        : null;
    }
  }
  return null;
}

/** `el`'s box in its viewport. */
export const viewBoxOf = (el: Element): ViewBox => {
  const rect = el.getBoundingClientRect();
  return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
};

/** A box in the page's viewport, px. */
export interface ViewBox {
  h: number;
  w: number;
  x: number;
  y: number;
}

/**
 * Where an asked element stands in the page's viewport, px, the corners it
 * draws (its `border-radius`), and its own block's box ({@link ownBlock}),
 * which the float stands beside, as the overlay tells it; null when the
 * page has no such element.
 */
export interface AskedBox extends ViewBox {
  block?: ViewBox;
  /** The element is gone: the box is where it stood (the first of its `near` the page still has). */
  gone?: true;
  radius: string;
}

/** An option's picture: the element wearing it, drawn at its real size (CSS px), base64 PNG. */
export interface AskedPicture {
  h: number;
  png: string;
  w: number;
}

/**
 * The machine call that looks for asked elements on an artifact's page as
 * the panel draws it (agent artifact-picture.ts `findInArtifact`), asked
 * by `artifact_ask` before anything is asked: the page's URL, opened as
 * `artifact_read`'s picture opens it, and the elements. It answers, for
 * each, null where the page has no such element, else where it stands
 * (`near`: the elements beside it and its section's heading, nearest
 * first), and, for one not found, the elements whose words read its text
 * (`like`), by selector.
 */
export const ARTIFACT_FIND = "artifactFind";

export interface FindAsk extends HelloArtifact {
  elements: AskedElement[];
  url: string;
  width: number;
}

const FOUND = z.union([
  z.object({ near: z.array(ASKED_ELEMENT) }),
  z.object({ like: z.array(z.string()) }),
]);
export const ELEMENTS_FOUND = z.object({ found: z.array(FOUND) });

export type ElementsFound = z.infer<typeof ELEMENTS_FOUND>;

/**
 * The messages between the pane and the page's overlay about the
 * questions open on the page, each by the question's key:
 *
 * - `track` (pane → page): the questions to find and follow, each by its
 *   element (none: the whole layout); one left out is let go, its element
 *   wearing what it wore before.
 * - `at` (page → pane): where each stands now in the page's viewport, or
 *   null where the page has no such element; told as they move.
 * - `wear` (pane → page): an element wears an option's values now, or,
 *   with none, what it wore before.
 * - `scroll` (pane → page): the page brings an element into view a third
 *   of the way down, or scrolls by `by` px.
 * - `picture` (pane → page) and `pictures` (page → pane): each option's
 *   picture of an element, null where it could not be drawn.
 */
export const ASK_MESSAGES = {
  track: "cawco:asks",
  at: "cawco:ask-at",
  wear: "cawco:ask-wear",
  scroll: "cawco:ask-scroll",
  picture: "cawco:ask-picture",
  pictures: "cawco:ask-pictures",
} as const;
