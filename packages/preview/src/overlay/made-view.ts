/**
 * Whether this view draws the page as a mark was made (core comments
 * made-view.ts): only then does it write where the mark stands (pins.ts
 * and ink.ts `settled`). The view a mark is made in is kept on its anchor
 * (reading.ts `anchorOf`): a sheet's frame state, or off a sheet the window's
 * width and the scheme the page is drawn in. Its page's width thresholds
 * are read off its document's style (each `@media` and `@container` rule,
 * a sheet's own `media`) and off the queries its script asked `matchMedia`
 * (boot.ts `watchMedia`).
 */
import type { PageAnchor } from "@cawco/core/comments/anchor";
import {
  type MadeAway,
  type MadeView,
  madeViewOf,
  showsAsMade,
  widthThresholds,
} from "@cawco/core/comments/made-view";
import { eachRule } from "@cawco/core/scheme-media";
import type { SheetOnPage } from "@cawco/core/stage";
import { storyWords } from "@cawco/core/stage-graph";
import { markOf } from "./boot";
import { allIn } from "./trees";

/**
 * Whether `el` is drawn in a box of its own in this view: none under a
 * `display: none`, or in what a `content-visibility: hidden` or a closed
 * `<details>` skips (`checkVisibility`, CSSOM View), and none where it lays
 * out no box (`getClientRects`). A mark stands only on what is drawn: a box
 * of none is the page's origin.
 */
export const drawnHere = (el: Element): boolean =>
  el.getClientRects().length > 0 && el.checkVisibility();

/**
 * A drawing's width on a sheet: its own (`data-cawco-width`), else its body
 * as laid out (unscaled by a card's zoom), null when it lays out none.
 */
export const frameWidth = (frame: HTMLElement): number | null => {
  const width = Number(frame.dataset.cawcoWidth);
  return Number.isFinite(width)
    ? width
    : (frame.querySelector<HTMLElement>(".cawco-frame-body") ?? frame)
        .offsetWidth || null;
};

/** A drawing's scheme on a sheet (`data-cawco-scheme`): the page's own unless it names one. */
export const frameScheme = (frame: HTMLElement): MadeView["scheme"] => {
  const scheme = frame.dataset.cawcoScheme;
  return scheme === "light" || scheme === "dark" ? scheme : "page";
};

/**
 * The scheme `doc`'s page is drawn in: the one the overlay drew it in
 * (page.ts `themeRoot`, the root's `data-theme`), else the one it prefers.
 */
const pageScheme = (doc: Document): "light" | "dark" => {
  const drawn = doc.documentElement.dataset.theme;
  if (drawn === "light" || drawn === "dark") {
    return drawn;
  }
  return doc.defaultView?.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
};

/** Off a sheet: the view `doc` draws its page in now, its window's width as `@media` and `matchMedia` answer it. */
export const pageView = (
  doc: Document
): { scheme: "light" | "dark"; width: number } => ({
  scheme: pageScheme(doc),
  width: doc.defaultView?.innerWidth ?? 0,
});

/** One page of a design folder: its file, and the one state its sheet says it is. */
export interface DesignPage {
  file: string;
  story: string;
}

/** The address the stage serves the design's page `file` at, as its canvas frames it (stage-host canvas pages.ts `show`). */
export const pageAddress = (file: string): URL =>
  new URL(`../${file}`, location.href);

/**
 * The pages of the design folder this document's stage shows, one at a time
 * in the one frame it holds (stage-host canvas pages.ts), as its sheets say
 * them; none anywhere else.
 */
export const designPages = (): DesignPage[] =>
  document.querySelector('[data-slot="design-holder"]')
    ? Object.values(
        (window as { __cawcoSheetsOnPage?: Record<string, SheetOnPage> })
          .__cawcoSheetsOnPage ?? {}
      ).flatMap(({ file, stories: [story] }) =>
        story ? [{ file, story: story.name }] : []
      )
    : [];

/** The design's page `doc` is, in the frame its stage holds ({@link designPages}); null for any other document. */
export const designPageOf = (doc: Document): DesignPage | null =>
  // Never this document itself: a browser logs its asking for the host's frame, of another origin.
  doc !== document &&
  doc.defaultView?.frameElement?.closest('[data-slot="design-holder"]')
    ? (designPages().find(
        ({ file }) => pageAddress(file).pathname === doc.location.pathname
      ) ?? null)
    : null;

/** The view a mark on a design's page is made in, as its sheet keeps it: the page's own window and scheme, forced into no interaction. */
export const designSheet = (
  doc: Document
): Pick<PageAnchor, "sheet"> | null => {
  const page = designPageOf(doc);
  return page
    ? {
        sheet: { ...page, state: { interaction: "rest", ...pageView(doc) } },
      }
    : null;
};

/** The drawings of `sheet`'s story in `doc`, whichever direction each is drawn in. */
const drawingsOf = (
  doc: Document,
  sheet: NonNullable<PageAnchor["sheet"]>
): HTMLElement[] =>
  [
    ...doc.querySelectorAll<HTMLElement>(
      `[data-cawco-story="${CSS.escape(sheet.story)}"]`
    ),
  ].filter((frame) => (frame.dataset.cawcoFile ?? sheet.file) === sheet.file);

/** The drawing of `sheet`'s story in `doc`, in the mark's direction where both name one, the first that shows it; null where this view shows another. */
const drawingOf = (
  doc: Document,
  sheet: NonNullable<PageAnchor["sheet"]>
): HTMLElement | null =>
  drawingsOf(doc, sheet).find(
    ({ dataset }) =>
      !(sheet.direction && dataset.cawcoDirection) ||
      dataset.cawcoDirection === sheet.direction
  ) ?? null;

/** Whether `doc` shows what `sheet` names: the design's page it is, else a drawing of its story. */
const shows = (
  doc: Document,
  sheet: NonNullable<PageAnchor["sheet"]>
): boolean => {
  const page = designPageOf(doc);
  return page ? page.file === sheet.file : drawingOf(doc, sheet) !== null;
};

/** The width conditions one sheet's rules hold, read once per count of its rules. */
const readSheets = new WeakMap<
  CSSStyleSheet,
  { conditions: string[]; rules: number }
>();
/** A sheet of another origin's, fetched and read by its address: its conditions, or null where it could not be. */
const fetched = new Map<string, string[] | null>();
/** The addresses of the sheets being fetched now. */
const loading = new Set<string>();

/** The conditions of each `@media` and `@container` rule of `sheet` at any depth, and its own and each import's `media`. */
const conditionsIn = (sheet: CSSStyleSheet): string[] => {
  const conditions = [sheet.media.mediaText];
  eachRule(sheet, (rule) => {
    if (rule instanceof CSSMediaRule || rule instanceof CSSContainerRule) {
      conditions.push(rule.conditionText);
    } else if (rule instanceof CSSImportRule) {
      conditions.push(rule.media.mediaText);
    }
  });
  return conditions;
};

/**
 * A sheet of another origin's, which keeps its rules from the page: fetched
 * by its address (a CDN answers any origin) and read as a sheet of its own
 * (`CSSStyleSheet.replaceSync`, never applied). Undefined while it loads,
 * null where it can't be read.
 */
const foreignConditions = (href: string): string[] | null | undefined => {
  if (!(fetched.has(href) || loading.has(href))) {
    loading.add(href);
    readForeign(href).then((read) => {
      fetched.set(href, read);
      loading.delete(href);
    });
  }
  return fetched.get(href);
};

/** The conditions of a sheet of another origin's, fetched by its address; null where it can't be fetched or read. */
const readForeign = async (href: string): Promise<string[] | null> => {
  const [answer] = await Promise.allSettled([
    fetch(href, { credentials: "omit", mode: "cors" }).then((got) =>
      got.ok ? got.text() : null
    ),
  ]);
  if (answer.status === "rejected" || answer.value === null) {
    return null;
  }
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(answer.value);
  return conditionsIn(sheet);
};

/** A document's width thresholds as last read ({@link thresholdsOf}), and what they were read from. */
interface KeptThresholds {
  /** The queries its script asked, the sheets fetched by address, then each sheet and its count of rules: changed, they are read again. */
  from: unknown[];
  thresholds: number[] | null;
}
const keptThresholds = new WeakMap<Document, KeptThresholds>();

/**
 * What `doc`'s thresholds are read from, read without a rule's text: the
 * queries its script asked (a set that only grows), how many sheets of
 * another origin have been fetched, and each sheet with its count of
 * rules, or -1 where it keeps them from the page.
 */
const thresholdsFrom = (doc: Document): unknown[] => {
  const from: unknown[] = [
    markOf(doc.defaultView ?? window)?.media.size ?? 0,
    fetched.size,
  ];
  for (const sheet of Array.from(doc.styleSheets)) {
    from.push(sheet, rulesIn(sheet) ?? -1);
  }
  return from;
};

/** How many rules `sheet` holds; null for another origin's, which keeps them from the page (read by its address: {@link foreignConditions}). */
const rulesIn = (sheet: CSSStyleSheet): number | null => {
  try {
    return sheet.cssRules.length;
  } catch {
    return null;
  }
};

const sameFrom = (a: unknown[], b: unknown[]): boolean =>
  a.length === b.length && a.every((one, i) => one === b[i]);

/**
 * `doc`'s page's width thresholds (core `widthThresholds`); null while a
 * sheet of its keeps its rules, unread: then only the same width draws the
 * page alike. Read once per document and kept until a sheet is added,
 * taken out or given rules, or its script asks a new query
 * ({@link thresholdsFrom}): every mark judged in a draw reads the kept array.
 */
const thresholdsOf = (doc: Document): number[] | null => {
  const from = thresholdsFrom(doc);
  const kept = keptThresholds.get(doc);
  if (kept && sameFrom(kept.from, from)) {
    return kept.thresholds;
  }
  const thresholds = readThresholds(doc);
  keptThresholds.set(doc, { from, thresholds });
  return thresholds;
};

/** `doc`'s width thresholds read from its sheets' rules and its script's queries. */
const readThresholds = (doc: Document): number[] | null => {
  const conditions: string[] = [
    ...(markOf(doc.defaultView ?? window)?.media ?? []),
  ];
  for (const sheet of Array.from(doc.styleSheets)) {
    const rules = rulesIn(sheet);
    if (rules === null) {
      const foreign = sheet.href ? foreignConditions(sheet.href) : null;
      if (!foreign) {
        return null;
      }
      conditions.push(...foreign);
      continue;
    }
    let read = readSheets.get(sheet);
    if (read?.rules !== rules) {
      read = { conditions: conditionsIn(sheet), rules };
      readSheets.set(sheet, read);
    }
    conditions.push(...read.conditions);
  }
  return widthThresholds(conditions);
};

/**
 * Why this view can't judge the mark on `anchor` (core `MadeAway`), in
 * `doc`, the document its frames lead to; null where it draws the page as
 * the mark was made (core `showsAsMade`): on a sheet, its story drawn here
 * with the frame's width and scheme; off one, the window's. On a sheet
 * whose drawing of the mark's story isn't here, that story. A document not
 * here (a frame of another origin's, which its own overlay reads, or one
 * still loading, whose marks wait) holds nothing to judge it by, and its
 * marks stand as before.
 */
export const madeAway = (
  anchor: PageAnchor,
  doc: Document | null
): MadeAway | null => {
  if (doc === null) {
    return null;
  }
  if (anchor.sheet && !shows(doc, anchor.sheet)) {
    return storyAway(anchor.sheet, directionAway(doc, anchor.sheet));
  }
  const drawing = anchor.sheet ? drawingOf(doc, anchor.sheet) : null;
  const made = madeViewOf(anchor);
  if (made === undefined) {
    return null;
  }
  const now: MadeView = drawing
    ? { scheme: frameScheme(drawing), width: frameWidth(drawing) }
    : pageView(doc);
  return showsAsMade(made, now, thresholdsOf(doc))
    ? null
    : { why: "elsewhere", made };
};

/**
 * The key of the direction the mark on `sheet` was made in (core
 * `directionKey`), where `doc` shows another one of the design: its args',
 * where that very story is drawn here in others; its states file, where
 * nothing of that file is drawn here (directions that are a file each).
 * Undefined where only the story is another.
 */
const directionAway = (
  doc: Document,
  sheet: NonNullable<PageAnchor["sheet"]>
): string | undefined => {
  if (drawingsOf(doc, sheet).length > 0) {
    return sheet.direction;
  }
  const drawn = allIn<HTMLElement>(doc, "[data-cawco-story]");
  return drawn.some(
    ({ dataset }) => (dataset.cawcoFile ?? sheet.file) === sheet.file
  )
    ? undefined
    : sheet.file;
};

/**
 * A mark made on story `sheet.story` of a sheet this view shows another
 * story of: that story, named in plain words until the host names it as its
 * States menu does; with the key of its `direction` where this view shows
 * another ({@link directionAway}).
 */
export const storyAway = (
  sheet: NonNullable<PageAnchor["sheet"]>,
  direction?: string
): Extract<MadeAway, { why: "story" }> => ({
  why: "story",
  ...(direction ? { direction } : {}),
  file: sheet.file,
  state: storyWords(sheet.story),
  story: sheet.story,
});

/**
 * Whether this view shows the story the mark on `anchor` was made on: a
 * mark off a sheet, or one whose document isn't here, always. A mark on
 * another story stands nowhere in this view, even where its element's
 * source line draws in the story shown: that is another state of it.
 */
export const showsStory = (anchor: PageAnchor, doc: Document | null): boolean =>
  !(anchor.sheet && doc) || shows(doc, anchor.sheet);
