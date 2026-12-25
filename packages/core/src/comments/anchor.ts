/** Where a pin stands on a page, and how a revision of the page finds it again. */

import type { FileSpot } from "../file-spot";
import type { PreviewElement } from "../preview/protocol";
import type { MediaScheme } from "../scheme-media";
import type { Interaction } from "../stage";

/**
 * What a page's mark stands on: the element, by where it is written, its
 * selector and its text. An element inside a same-origin frame names the
 * frames it stands in, outermost first, each by its selector in the document
 * that holds it; its selector, source and text are read in the innermost
 * frame's document.
 */
export interface PageAnchor {
  /** The element's box in the page when it was anchored, px: what the moved tray shows. */
  box?: { h: number; w: number; x: number; y: number };
  /**
   * On a sheet: the components the element stands in, innermost first, each
   * where it is used (Svelte's `__svelte_meta.parent` component entries, or
   * a stamped component root's call site), then the story that mounts them.
   */
  chain?: ChainLink[];
  /**
   * The artifact whose frame holds it, when that frame shows one (a decision
   * page's Preview, dashboard decisions host Preview.svelte
   * `data-cawco-artifact`): a design graph, a dev server's preview, a page.
   */
  embed?: { artifact: string };
  /**
   * Where it stands in a file that is no HTML page, shown by CawCo's file
   * viewer (file-spot.ts): a point on the image or on a PDF's page, a text's
   * line or lines, or the file as a whole. The element is the viewer's spot
   * for it; this is what finds it again and what the agent is told.
   */
  file?: FileSpot;
  /**
   * The frames it stands in, outermost first, each by its selector in its
   * parent's document; none at the top. A frame of another origin is read
   * through its own overlay (@cawco/preview overlay embeds.ts), and the
   * selector, source, text, chain and sheet are read in the innermost frame's
   * document either way.
   */
  frames?: string[];
  /**
   * What a person calls the spot, read off the element as the page drew it
   * (@cawco/preview overlay spot-name.ts: its label and what it is, "Search
   * comments field"): the pin's name (core pin-name.ts), never a
   * component's name or its text run together.
   */
  name?: string;
  /**
   * Named by its place alone: the hash of the document it stands in, as it was
   * served when the anchor was read. While the document is that one, the words at its place have changed
   * only by the page's own running, so the element there is the mark's
   * ({@link findAnchor}); a revision may have put another there.
   */
  page?: string;
  selector: string;
  /**
   * On a design graph: its states file (from the toolchain root), the
   * story whose frame holds the element, and the frame's state; on a design
   * folder, the page the element stands in, one of its directions, by its
   * file and the one state it is: the
   * interaction it is forced into, its scheme and its width (px; null when it
   * fits its content).
   */
  sheet?: {
    /** The design's direction the frame is drawn in, by its key (core stage.ts `directionKey`), where its directions are arg values over this states file. */
    direction?: string;
    file: string;
    state?: {
      interaction: Interaction;
      // Indexed off the array, not a named type: the apps' schema names this field's enum.
      scheme: (typeof STORY_SCHEMES)[number];
      width: number | null;
    };
    story: string;
  };
  source: PreviewElement["source"];
  /** The element's text. */
  text?: string;
  /**
   * Off a sheet: the view the mark was made in, its window's width (px, as
   * `@media` and `matchMedia` answer it) and the scheme the page was drawn
   * in. A view that draws the page otherwise leaves the mark where it
   * stands (made-view.ts `showsAsMade`). A sheet's frame says its own
   * (`sheet.state`).
   */
  view?: { scheme: MediaScheme; width: number };
}

/**
 * One link of a sheet's chain: a component, by its name, at the place it is
 * used (1-based line and column); the last link is the story, by its
 * export's name, at the export in the story file.
 */
export interface ChainLink {
  column: number;
  component: string;
  file: string;
  line: number;
}

/** A canvas's mark stands on one of its elements, by id. */
interface CanvasAnchor {
  element: string;
}

export type Anchor = PageAnchor | CanvasAnchor;

/** An element under a pin, as the overlay describes it, without its markup. */
export type PinnedElement = Omit<PreviewElement, "html">;

/**
 * The colour scheme a page or a component's stories are shown in: the
 * page's own, light, dark, or both side by side.
 */
export const PREVIEW_SCHEMES = ["page", "light", "dark", "both"] as const;
type PreviewScheme = (typeof PREVIEW_SCHEMES)[number];

/** The schemes one story is drawn in: one at a time, never both. */
export const STORY_SCHEMES = [
  "page",
  "light",
  "dark",
] as const satisfies readonly PreviewScheme[];

/**
 * How a page looks an anchor up, in a document `D`: the same-origin frame
 * `selector` names in `within` (its document, or null when it is not there,
 * not loaded, or of another origin), then, in the document the anchor's frames
 * lead to, every element whose dev source is `file` at `line` (in document
 * order; none when nothing matches), the element `selector` names, and the
 * deepest element whose text is `text`, null when nothing matches; and an
 * element's text as an anchor keeps it.
 */
export interface AnchorLookup<E, D> {
  bySelector: (within: D, selector: string) => E | null;
  bySource: (within: D, file: string, line: number) => E[];
  byText: (within: D, text: string) => E | null;
  /** Whether an element is content, never the page's own box however much of it it covers: it draws words of its own. */
  content: (el: E) => boolean;
  frame: (within: D, selector: string) => D | null;
  /** The document's page as a whole: its body; null when it has none. */
  page: (within: D) => E | null;
  /** Whether a box in the page (an anchor's, as it was kept) is nearly as wide and as tall as the document's page now: the page's own box. */
  pageSized: (within: D, box: NonNullable<PageAnchor["box"]>) => boolean;
  /** Whether the page is the one the anchor was read on: not revised since ({@link PageAnchor.page}). */
  samePage: (anchor: PageAnchor, within: D) => boolean;
  textOf: (el: E) => string;
  /** The top document, where an anchor's frames start. */
  top: D;
}

/** Where an anchor stands now, and by which part of it ({@link findAnchor}). */
export interface AnchorFound<E> {
  /**
   * `place`: the element it last found, still named by its selector, whose
   * words changed in place, which its text test cannot tell from another
   * element standing there.
   */
  by: "source" | "selector" | "text" | "page" | "place";
  el: E;
}

/**
 * The attributes that name an element by what it is, not where it stands,
 * after its `id`: a test id, and a decision card's choice and option. An
 * anchor's selector starts at the nearest of the element and its ancestors
 * one of them names alone ({@link stableSelector}).
 */
export const ANCHOR_IDENTITIES = [
  "data-testid",
  "data-cawco-choice",
  "data-option",
  "data-cawco-artifact",
] as const;

/**
 * The selectors of a document's own root and body: a mark on one stands on
 * the page as a whole (a press in its padding with no content near), which
 * is there whatever the page says from one state to the next.
 */
const PAGE_ROOTS = new Set(["html", "body"]);

/** Whether a mark stands on the page as a whole ({@link PAGE_ROOTS}), not on an element of it. */
export const wholePage = (anchor: Pick<PageAnchor, "selector">): boolean =>
  PAGE_ROOTS.has(anchor.selector);

/**
 * The ids a framework or library mints as the page runs, each by the exact
 * form its generator writes, alone or inside an id an author builds on one:
 * - Svelte's `$props.id()`: `c` and a counter in the browser, `s` and one on
 *   the server (svelte internal client `props_id`, server renderer `uid`),
 *   standing as a whole word of the id (`c12`, `c12-label`, `field-s3`);
 * - React's `useId`: `:r3:` and `:R1d6:` (18), `«r3»` (19.0), `_r_3_` (19.1
 *   on), and every id built on one, so any colon or guillemet (Radix's
 *   `radix-:r1:`, Headless UI's `headlessui-menu-button-:r1:`, Zag and
 *   Ark's `menu::r1::trigger`);
 * - Vue's `useId`: `v-` and its counters (`v-0`, `v-1-0`, runtime-core
 *   helpers `useId`);
 * - the libraries that prefix a counter or a random run of their own:
 *   bits-ui's `bits-c695` (`createId` over `$props.id()`) and `bits-12`
 *   (its `useId` counter), Melt's, Radix's, Headless UI's, React Aria's,
 *   Reach's, MUI's and Downshift's.
 */
const MINTED_FORMS =
  /(?:^|[-_:])[cs]\d+(?:$|[-_:])|[:«»]|_[rR]_[0-9a-z]+_|^v-\d+(?:-\d+)*$|^(?:bits|melt|radix|headlessui|react-aria|reach|mui|downshift)-/u;

/**
 * Whether an id reads as a random run (a nanoid, a hash, a uuid, a
 * timestamp mixed into letters): its run changes kind (lower, upper, digit,
 * other) at least once every four characters, dashes and underscores
 * skipped, a capital opening a lower word counted once. Playwright's
 * selector generator `isGuidLike`, as written there: what keeps it from
 * naming an element by an id no next draw writes again, where an author's
 * `step-2` or `section-12` changes kind once.
 */
const randomRun = (id: string): boolean => {
  let last: "lower" | "upper" | "digit" | "other" | undefined;
  let changes = 0;
  for (const c of id) {
    if (c === "-" || c === "_") {
      continue;
    }
    let kind: "lower" | "upper" | "digit" | "other" = "other";
    if (c >= "a" && c <= "z") {
      kind = "lower";
    } else if (c >= "A" && c <= "Z") {
      kind = "upper";
    } else if (c >= "0" && c <= "9") {
      kind = "digit";
    }
    if (!(kind === "lower" && last === "upper") && last && last !== kind) {
      changes += 1;
    }
    last = kind;
  }
  return changes >= id.length / 4;
};

/**
 * Whether an element's id is one the page mints as it runs, never one its
 * author wrote: an id a framework or library generates, in the form its
 * generator writes ({@link MINTED_FORMS}), or a random run ({@link
 * randomRun}). Such an id is not the same every time the page draws: it
 * counts per page, so two views of one page, or one view after a remount,
 * name one element by two ids, or another element by the same one; an
 * element with one anchors by its next rule. Every other id is its
 * author's, digits and all (`step-2`), and names its element.
 */
export const generatedId = (id: string): boolean =>
  MINTED_FORMS.test(id) || randomRun(id);

/** A selector's leading `#id`, its escapes as written. */
const LEADING_ID = /^#((?:\\[0-9a-f]{1,6}\s?|\\.|[^\s>+~.#:[\\])+)/iu;
/** One escape in a CSS identifier: a code point in hex (and the space that may end it), or a character as itself. */
const CSS_ESCAPE = /\\(?:([0-9a-f]{1,6})\s?|(.))/giu;

/** The id a selector starts at, as `CSS.escape` writes it (`#bits-c695 > span`, `#\\31 23`), read back; null when it starts elsewhere. */
const leadingId = (selector: string): string | null => {
  const id = selector.match(LEADING_ID)?.[1];
  return id === undefined
    ? null
    : id.replace(CSS_ESCAPE, (_all, hex, char) =>
        hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : char
      );
};

/**
 * Whether a selector names its element by identity: it starts at an id its
 * author wrote ({@link generatedId}) or one of {@link ANCHOR_IDENTITIES}, or
 * it is the page's root or body, so it finds the same element however the
 * page moved round it. A path of places from the page's root
 * (`body > section:nth-of-type(2) > h2:nth-of-type(1)`) names whatever
 * stands there now, and so does an id the page minted.
 */
export const stableSelector = (selector: string): boolean => {
  if (PAGE_ROOTS.has(selector)) {
    return true;
  }
  const id = leadingId(selector);
  return id === null
    ? ANCHOR_IDENTITIES.some((name) => selector.startsWith(`[${name}=`))
    : !generatedId(id);
};

/**
 * The page as a whole, where an anchor's kept box was the page's own: a
 * press in its padding kept on the page-sized container that held it. Never
 * for a selector that is the element's identity (`stable`), nor for content
 * the selector still names reading its text: a page of one card has a body
 * the card's height.
 */
function pageOf<E, D>(
  anchor: PageAnchor,
  doc: D,
  lookup: AnchorLookup<E, D>,
  named: { el: E | null; holds: (el: E) => boolean; stable: boolean }
): E | null {
  const { el, holds, stable } = named;
  if (stable || (el !== null && holds(el) && lookup.content(el))) {
    return null;
  }
  return anchor.box && lookup.pageSized(doc, anchor.box)
    ? lookup.page(doc)
    : null;
}

/** A figure as words show one: its digits, grouped, pointed or a clock's, the sign ahead of it and a clock's half after it. */
const FIGURE =
  /[-+−]?\p{Nd}+(?:[.,:'’\u00a0\u202f]\p{Nd}+)*(?:\s?[ap]\.?m\b\.?)?/giu;
const DIGIT = /\p{Nd}/u;
/** `words` with every figure in them the same one: what a zoom percent, a clock or a count reads whatever it stands at. */
const figuresAside = (words: string): string => words.replace(FIGURE, "0");

/** One place in a path of them, as {@link PageAnchor.selector} writes it. */
const PLACE = /:nth-of-type\((\d+)\)/gu;

/** The selectors that differ from `selector` at one place of its path alone, for each place an element stands in `doc`, the nearest first. */
function* besideIt<E, D>(
  selector: string,
  doc: D,
  lookup: AnchorLookup<E, D>
): Generator<string> {
  for (const { 0: place, 1: at, index } of selector.matchAll(PLACE)) {
    const rest = selector.slice(index + place.length);
    for (const way of [1, -1]) {
      for (let n = Number(at) + way; n > 0; n += way) {
        const there = `${selector.slice(0, index)}:nth-of-type(${n})`;
        if (lookup.bySelector(doc, there) === null) {
          break;
        }
        yield `${there}${rest}`;
      }
    }
  }
}

/**
 * Whether `el`, at the anchor's place, is the mark's reading another figure
 * now: a live number, a clock, a percent, which one view reads otherwise
 * than another. It reads the anchor's words but for their figures, and
 * nothing beside it at any place of its path does: an element put in ahead
 * of the mark's leaves the mark's own one place along, so where two read
 * alike the place tells neither from the other.
 */
function readsLive<E, D>(
  { selector }: PageAnchor,
  text: string,
  el: E,
  doc: D,
  lookup: AnchorLookup<E, D>
): boolean {
  const words = figuresAside(text);
  const alike = (one: E | null) =>
    one !== null && figuresAside(lookup.textOf(one)) === words;
  if (!(DIGIT.test(text) && alike(el))) {
    return false;
  }
  for (const beside of besideIt(selector, doc, lookup)) {
    if (alike(lookup.bySelector(doc, beside))) {
      return false;
    }
  }
  return true;
}

/** The document an anchor's frames lead to, outermost first; null where one of them isn't there. */
function documentOf<E, D>(
  { frames = [] }: PageAnchor,
  lookup: AnchorLookup<E, D>
): D | null {
  let within: D | null = lookup.top;
  for (const frame of frames) {
    within = lookup.frame(within, frame);
    if (within === null) {
      return null;
    }
  }
  return within;
}

/**
 * Where a mark stands in the page now, and by which part of its anchor: down
 * its frames, then its source's file:line, then its selector, then its text.
 * A selector of places alone finds its element only while that element
 * still reads the anchor's text, or that text and more: one put in ahead
 * of it stands at its place now, and is never the mark's. Words that differ
 * by their figures alone are the mark's still, where nothing beside them
 * reads alike ({@link readsLive}). A selector of
 * places whose kept box was the page's own (a press in its padding, kept on
 * the page-sized container that held it, before such a press named the
 * body) stands on the page as a whole, as {@link wholePage} does, whatever
 * its container says now; content that draws words of its own and still
 * reads the anchor's is never such a container. On a page not revised since
 * ({@link AnchorLookup.samePage}), the element at its place reading other
 * words, when no element reads the anchor's: a page's own script changed them
 * while nothing was open. Null when none of them finds it: the mark goes to
 * the moved tray.
 */
export function findAnchor<E, D>(
  anchor: PageAnchor,
  lookup: AnchorLookup<E, D>
): AnchorFound<E> | null {
  const doc = documentOf(anchor, lookup);
  if (doc === null) {
    return null;
  }
  const { source } = anchor;
  const stable = stableSelector(anchor.selector);
  const named = lookup.bySelector(doc, anchor.selector);
  const text = anchor.text?.trim() ?? "";
  /**
   * Whether the element the selector names is the mark's: always by
   * identity; by places only while it reads the anchor's text, or that text
   * and more (a card whose words stream on).
   */
  const holds = (el: E) => {
    const now = lookup.textOf(el);
    return stable || now === text || (text !== "" && now.startsWith(text));
  };
  if (source?.file && source.line !== null && source.of === "self") {
    const written = lookup.bySource(doc, source.file, source.line);
    if (written.length === 1) {
      return { by: "source", el: written[0] };
    }
    const among =
      written.length > 1
        ? amongWritten(written, { el: named, holds }, text, lookup)
        : null;
    if (among) {
      return among;
    }
  }
  const page = pageOf(anchor, doc, lookup, { el: named, holds, stable });
  if (page) {
    return { by: "page", el: page };
  }
  if (named && holds(named)) {
    return { by: "selector", el: named };
  }
  if (named && readsLive(anchor, text, named, doc, lookup)) {
    return { by: "place", el: named };
  }
  const found = text ? lookup.byText(doc, text) : null;
  if (found) {
    return { by: "text", el: found };
  }
  // Its words nowhere and the page as it was: they changed where it stands.
  return named && lookup.samePage(anchor, doc)
    ? { by: "place", el: named }
    : null;
}

/**
 * The mark's element among several one line of markup writes (a component
 * in a list: each card of a transcript), never merely the first: the one its
 * selector names that still reads its text; else the one instance that
 * reads its text, wherever the list moved it; else, when no one instance
 * does, the one its selector names while that one holds the mark (by
 * identity, or a card whose text streams on: `named.holds`). Null when no
 * one of them reads its text and its selector names none that holds it.
 */
function amongWritten<E, D>(
  written: E[],
  named: { el: E | null; holds: (el: E) => boolean },
  text: string,
  lookup: AnchorLookup<E, D>
): AnchorFound<E> | null {
  const reads = (one: E) => !!text && lookup.textOf(one) === text;
  const el = named.el && written.includes(named.el) ? named.el : null;
  if (el && reads(el)) {
    return { by: "selector", el };
  }
  const reading = written.filter(reads);
  if (reading.length === 1) {
    return { by: "text", el: reading[0] };
  }
  return el && named.holds(el) ? { by: "selector", el } : null;
}

/**
 * Whether the element an anchor finds now stands otherwise in the page than
 * the anchor says: another selector, frames, embed, source, component
 * chain, states file or story, or a revision of the page (`page`). Each of
 * these reads the same in every view of one revision of the page, at any
 * width, in either scheme, in a tab or on a phone, so two
 * views never write an anchor back and forth (the pins' first loop was
 * their live words, the next an id bits-ui minted per page). A selector and
 * frames a view reads otherwise (an id that names one element where one
 * story is drawn and several where a Preview draws several) are compared only
 * once the anchor's own no longer name the element ({@link heldPlace}).
 * What a view reads of its own is never compared: the element's box, its
 * spot's name, the frame's state (its interaction, scheme and width) and its
 * words. Its words follow only across a revision this view drew
 * ({@link wordsFollow}); the state and a file's spot are the ones the mark
 * was made in ({@link madeAs}).
 */
const changedAnchor = (was: PageAnchor, now: PageAnchor): boolean =>
  was.selector !== now.selector ||
  (was.frames ?? []).join("\u0000") !== (now.frames ?? []).join("\u0000") ||
  was.embed?.artifact !== now.embed?.artifact ||
  (now.page !== undefined && was.page !== now.page) ||
  JSON.stringify(was.source) !== JSON.stringify(now.source) ||
  JSON.stringify(was.chain ?? []) !== JSON.stringify(now.chain ?? []) ||
  was.sheet?.file !== now.sheet?.file ||
  was.sheet?.story !== now.sheet?.story ||
  was.sheet?.direction !== now.sheet?.direction;

/** The page's view a design folder's page was read in, off its sheet's state. */
const pageViewOf = (sheet: PageAnchor["sheet"]): PageAnchor["view"] => {
  const state = sheet?.state;
  return state && state.scheme !== "page" && state.width !== null
    ? { scheme: state.scheme, width: state.width }
    : undefined;
};

/**
 * An anchor read off its element now, with what was read as the mark was
 * made kept as it was: where in a file it stands (`file`), and the view it
 * was made in, the frame's state on a sheet and the window's `view` off
 * one, which say the view the person commented in (its width, its scheme),
 * never the view reading it now. A mark made before its view was kept
 * takes the view that writes it. One made on a design folder's page before
 * the page was kept takes none: the page in front may be another direction
 * holding the same words.
 */
const madeAs = (was: PageAnchor, now: PageAnchor): PageAnchor => {
  const { view: _read, sheet: shown, ...read } = now;
  if (now.sheet && (was.sheet || now.chain)) {
    const state = was.sheet?.state ?? now.sheet.state;
    return {
      ...read,
      ...(was.file ? { file: was.file } : {}),
      sheet: {
        file: now.sheet.file,
        story: now.sheet.story,
        ...(now.sheet.direction ? { direction: now.sheet.direction } : {}),
        ...(state ? { state } : {}),
      },
    };
  }
  const view = was.view ?? now.view ?? pageViewOf(shown);
  return {
    ...read,
    ...(was.file ? { file: was.file } : {}),
    ...(view ? { view } : {}),
  };
};

/**
 * `now` with the frames and selector of `was`, the anchor as kept, while
 * those still name the element in this view (`named`): a view reads its
 * own selector (an author's id names its element alone where one story is
 * drawn, and a path from the root where a page draws the story several
 * times), and one that still finds the element is the mark's in every view.
 */
const heldPlace = (
  was: PageAnchor,
  now: PageAnchor,
  named: boolean
): PageAnchor => {
  if (!named) {
    return now;
  }
  const { frames: _frames, selector: _selector, ...rest } = now;
  return {
    ...rest,
    ...(was.frames?.length ? { frames: was.frames } : {}),
    selector: was.selector,
  };
};

/**
 * Whether a mark's anchor takes its element's words as they read now, the
 * element found where its words are no part of finding it (by its `source`,
 * or by its `place` alone): else a later revision, or a reload, finds no
 * element reading them, and the mark is said gone (tsk-22). Only across a
 * revision this view drew (a sheet's component swapped in place, a page's
 * revision morphed in, a dial moved: `revision`), from the words it read
 * before it to those after: words that change as the page runs (a typed
 * line, a live count, a clock, a streamed reply) change within one revision
 * and write nothing, and words one view reads of its own (a zoom percent,
 * copy a narrow layout swaps) never changed under it. One reader per
 * overlay's marks, by mark.
 */
function wordsFollow() {
  const read = new Map<string, { revision: number; words: string }>();
  return (
    id: string,
    was: PageAnchor,
    now: PageAnchor,
    by: AnchorFound<unknown>["by"],
    revision: number
  ): boolean => {
    const words = now.text ?? "";
    const before = read.get(id);
    if (before?.revision === revision) {
      return false;
    }
    read.set(id, { revision, words });
    return (
      (by === "place" || by === "source") &&
      before !== undefined &&
      before.words !== words &&
      (was.text ?? "") !== words
    );
  };
}

/** What a view reads of itself as it reads its marks' anchors again ({@link anchorRereader}). */
export interface RereadView<E> {
  /** Whether `anchor`'s frames and selector name `el` in this view now. */
  names: (anchor: PageAnchor, el: E) => boolean;
  /** How many revisions of the page this view has drawn since it opened: a count that moves only when the page is revised under it. */
  revision: () => number;
}

/**
 * How one view writes its marks' anchors again: each found element's
 * anchor as it reads now ({@link madeAs}, {@link heldPlace}), and whether
 * the page changed under the mark ({@link changedAnchor},
 * {@link wordsFollow}); one that didn't writes nothing. One per overlay's
 * marks.
 */
export function anchorRereader<E>(view: RereadView<E>) {
  const words = wordsFollow();
  return (
    id: string,
    was: PageAnchor,
    read: PageAnchor,
    found: AnchorFound<E>
  ): { anchor: PageAnchor; changed: boolean } => {
    const anchor = heldPlace(was, madeAs(was, read), view.names(was, found.el));
    // Both asked, so the words' reader hears every reading.
    const moved = changedAnchor(was, anchor);
    const reworded = words(id, was, anchor, found.by, view.revision());
    return { anchor, changed: moved || reworded };
  };
}
