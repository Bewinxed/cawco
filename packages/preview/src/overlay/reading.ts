/**
 * What the overlay reads of the page's elements: the content under a point,
 * what holds it, its anchor, its description and its label, and where an
 * anchor stands now (core `findAnchor`), in this page and its same-origin
 * frames. Two documents run it: a page the person comments on (page.ts),
 * and a framed preview once the page holding it first asks after one of its
 * elements (framed-reader.ts). It writes nothing to the page.
 */

import {
  ANCHOR_IDENTITIES,
  type AnchorFound,
  type AnchorLookup,
  type ChainLink,
  findAnchor,
  generatedId,
  type PageAnchor,
  type PinnedElement,
  stableSelector,
} from "@cawco/core/comments/anchor";
import { readFileSpot } from "@cawco/core/file-spot";
import { UNSHOWN_ELEMENTS } from "@cawco/core/pin-name";
import type { PreviewElement } from "@cawco/core/preview/protocol";
import { childElements, drawnBy, MutationWatch } from "@cawco/core/realm";
import { interactionOf } from "@cawco/core/stage";
import { quote } from "@cawco/providers/quote";
import {
  EMBED_ARTIFACT,
  EMBED_PLACE,
  type Embeds,
  type Remote,
} from "./embeds";
import {
  fileSpotAt,
  inViewer,
  markable,
  spotElement,
  spotOf,
  viewerLoading,
} from "./file-spot";
import {
  deepElementAt,
  frameDocument,
  frameLoading,
  frameOrigin,
  framesOf,
  isFrame,
  rectOf,
} from "./frames";
import { designSheet, frameScheme, frameWidth, pageView } from "./made-view";
import { changesPage, contentNearIn, OVERLAY_OWN, ownNode } from "./own-nodes";
import { reactStackPlaces } from "./react-stack";
import { scrollerRound } from "./scrollers";
import { spotName } from "./spot-name";
import {
  allIn,
  hitsAt,
  holds,
  isWhole,
  oneIn,
  pageOrder,
  textsIn,
  treesOf,
  watchTrees,
  wholeOf,
} from "./trees";

/** What a document gives the reading of its elements. */
export interface ReadingDeps {
  /** Its frames of another origin, whose elements stand in it as stand-ins (embeds.ts). */
  embeds: Embeds;
  /** The page as it was served, or morphed to since; "" for none. */
  pageHash: () => string;
  /** React 19 places arrived by their source maps: whatever named an element by one while it loaded reads it again. */
  placed: () => void;
  /** This page is a sheet: its story's words change with its source, under the one host page. */
  sheet: () => boolean;
}

let embeds: Embeds;
let pageHash: ReadingDeps["pageHash"];
let placed: ReadingDeps["placed"];
let sheet: ReadingDeps["sheet"];

/** This document's elements read with `deps`: once, before any is. */
export function readWith(deps: ReadingDeps): void {
  ({ embeds, pageHash, placed, sheet } = deps);
}

/** An element's stamp, its place and then its tag, where the stage stamped it (agent stage-host `stamp`). */
const INSPECTOR_PATH = /^(.*?):(\d+):(\d+)(?::[\w.$-]+)?$/u;

/** A computed colour with no alpha: the element paints nothing with it. */
export const CLEAR = /^(?:transparent|rgba\(.*,\s*0\)|.*\/\s*0\))$/u;

/**
 * Whether `el` draws a box of its own (a computed border, a background
 * colour or image): the chosen line sits on its border box. A bare element
 * (a text container, a label-and-field group) takes the line `c-target-gap`
 * outside, so it never touches the glyphs; the outline's corners grow with
 * the offset.
 */
export function drawsBox(el: Element): boolean {
  const standIn = embeds.read(el);
  if (standIn) {
    return standIn.remote.boxed;
  }
  const own = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
  const sides = ["Top", "Right", "Bottom", "Left"] as const;
  return (
    !CLEAR.test(own.backgroundColor) ||
    own.backgroundImage !== "none" ||
    sides.some(
      (side) =>
        (Number.parseFloat(own[`border${side}Width`]) || 0) > 0 &&
        !["none", "hidden"].includes(own[`border${side}Style`])
    )
  );
}

export const CORNERS = [
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomRightRadius",
  "borderBottomLeftRadius",
] as const;

/**
 * `el`'s four corners as the outline takes them, `rect` its box on screen:
 * each its own computed radius scaled as it is drawn, square where the
 * element is square. An embed's overlay reads them for its parent
 * (embeds.ts).
 */
export function cornersOf(el: Element, rect: DOMRect): string[] {
  const own = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
  const laidWidth = el instanceof HTMLElement ? el.offsetWidth : 0;
  const scale = laidWidth > 0 ? rect.width / laidWidth : 1;
  // A computed corner is one or two lengths (px) or percentages; a percentage is of the box, which the highlight shares.
  return CORNERS.map((corner) =>
    own[corner]
      .split(" ")
      .map((part) => {
        const px = part.endsWith("px") ? Number.parseFloat(part) : Number.NaN;
        // The element's own corner, square where it is square: the target
        // takes the shape of what it marks.
        return Number.isNaN(px) ? part : `${px * scale}px`;
      })
      .join(" ")
  );
}

interface Fiber {
  _debugOwner?: Fiber;
  /** React 18 and before: where its element is written. */
  _debugSource?: {
    fileName: string;
    lineNumber: number;
    columnNumber?: number;
  };
  /** React 19: an Error captured where its element was created (./react-stack.ts). */
  _debugStack?: unknown;
  type?: { name?: string } | string;
}

/** One entry of Svelte's dev stack (`__svelte_meta.parent`): a block or a component's call site, its column 0-based. */
interface DevStackEntry {
  column: number;
  componentTag?: string;
  file: string;
  line: number;
  parent?: DevStackEntry | null;
  type: string;
}

type DevElement = Element & {
  __svelte_meta?: {
    loc?: { file: string; line: number; column: number };
    parent?: DevStackEntry | null;
  };
  __vueParentComponent?: { type?: { __file?: string } };
};

/**
 * Whether a dev source's file is one on disk: a plugin's virtual module (an
 * `unplugin-icons` icon's `~icons/…`, a `virtual:` or `\0` id, a `/@…` path)
 * is not, and gives way to the place it is used.
 */
const onDisk = (file: string): boolean =>
  !(
    file.startsWith("~") ||
    file.startsWith("virtual:") ||
    file.startsWith("\0") ||
    file.startsWith("/@") ||
    file.includes("?")
  );

/** The component call sites a Svelte element stands in, innermost first (its dev stack's `component` entries). */
const svelteCalls = (el: DevElement): DevStackEntry[] => {
  const calls: DevStackEntry[] = [];
  for (let at = el.__svelte_meta?.parent; at; at = at.parent) {
    if (at.type === "component") {
      calls.push(at);
    }
  }
  return calls;
};

/** A stamped component root's call site (`data-insp-path="<file>:<line>:<column>:<Tag>"`), its tag capitalised. */
const STAMPED_CALL = /^(.*):(\d+):(\d+):([A-Z][\w.$]*)$/u;
/** A frame's story place (`data-cawco-source="<file>:<line>:<column>"`). */
const STORY_PLACE = /^(.*):(\d+):(\d+)$/u;

/**
 * On a sheet (live components): the components `el` stands in, each where
 * it is used, innermost first, then the story whose frame holds it; and the
 * sheet's story file with that story. Svelte's own dev stack names the
 * components; elsewhere, a stamped component root names its call site. Null
 * outside a sheet's frame.
 */
function sheetChain(el: Element): Pick<PageAnchor, "chain" | "sheet"> | null {
  const frame = el.closest<HTMLElement>("[data-cawco-story]");
  const story = frame?.dataset.cawcoStory;
  const place = frame?.dataset.cawcoSource?.match(STORY_PLACE);
  if (!(frame && story && place)) {
    return null;
  }
  // The nearest element Svelte's dev compile marked (a tapped icon's <path> may carry none of its own).
  let marked: DevElement | null = el as DevElement;
  while (marked && marked !== frame && !marked.__svelte_meta) {
    marked = marked.parentElement as DevElement | null;
  }
  const meta = marked && marked !== frame ? marked : null;
  const chain: ChainLink[] = (meta ? svelteCalls(meta) : []).map((call) => ({
    component: call.componentTag ?? "component",
    file: call.file,
    line: call.line,
    column: call.column + 1,
  }));
  if (!meta) {
    for (
      let at: Element | null = el;
      at && at !== frame;
      at = at.parentElement
    ) {
      const call = at.getAttribute("data-insp-path")?.match(STAMPED_CALL);
      if (call) {
        chain.push({
          component: call[4],
          file: call[1],
          line: Number(call[2]),
          column: Number(call[3]),
        });
      }
    }
  }
  chain.push({
    component: story,
    file: place[1],
    line: Number(place[2]),
    column: Number(place[3]),
  });
  const file = frame.dataset.cawcoFile ?? place[1];
  const interaction = frame.dataset.cawcoInteraction;
  const direction = frame.dataset.cawcoDirection;
  return {
    chain,
    sheet: {
      file,
      story,
      ...(direction ? { direction } : {}),
      ...(interaction && frame.dataset.cawcoScheme
        ? {
            state: {
              interaction: interactionOf(interaction) ?? "rest",
              scheme: frameScheme(frame),
              width: frameWidth(frame),
            },
          }
        : {}),
    },
  };
}

/**
 * React 19 elements' places, by their stacks' source maps. As maps arrive,
 * whatever named an element by one while it loaded reads it again: the
 * hover label, the page's sources by line, and the pins, whose anchors take
 * the place read now (pins.ts `reanchor`).
 */
const stackPlace = reactStackPlaces(() => {
  sourcesRead = new WeakMap();
  placed();
});

/**
 * Where a React element is written: its fiber's place, else the place its
 * owners' are, innermost first. React 18 gives it as `_debugSource`, React
 * 19 as `_debugStack` mapped through its module's source map. Its place is
 * unknown (`file` null, its component named where one is) where React
 * captured none, and while a map it waits on loads.
 */
function reactSource(
  el: Element
): Omit<NonNullable<PreviewElement["source"]>, "of"> | null {
  const key = Object.keys(el).find((name) => name.startsWith("__reactFiber$"));
  let fiber = key ? (el as unknown as Record<string, Fiber>)[key] : undefined;
  if (!fiber) {
    return null;
  }
  let component: string | undefined;
  for (; fiber; fiber = fiber._debugOwner) {
    const loc = fiber._debugSource;
    const place = loc
      ? {
          file: loc.fileName,
          line: loc.lineNumber,
          column: loc.columnNumber ?? null,
        }
      : stackPlace(fiber._debugStack);
    if (place === "pending") {
      break;
    }
    if (place) {
      return { ...place, framework: "react" };
    }
    if (typeof fiber.type !== "string") {
      component ??= fiber.type?.name;
    }
  }
  return {
    file: null,
    line: null,
    column: null,
    framework: "react",
    ...(component ? { component } : {}),
  };
}

type Source = NonNullable<PreviewElement["source"]>;

function sourceAt(el: DevElement, of: Source["of"]): Source | null {
  const loc = el.__svelte_meta?.loc;
  if (loc && onDisk(loc.file)) {
    // Svelte's line is 1-based, its column 0-based.
    return { ...loc, column: loc.column + 1, framework: "svelte", of };
  }
  if (loc) {
    // A virtual component's own element (an icon's svg): its call site in a real file.
    const call = svelteCalls(el).find((one) => onDisk(one.file));
    return call
      ? {
          file: call.file,
          line: call.line,
          column: call.column + 1,
          framework: "svelte",
          of: `ancestor:${call.componentTag ?? "component"}`,
        }
      : null;
  }
  const inspector = el.getAttribute("data-insp-path")?.match(INSPECTOR_PATH);
  if (inspector) {
    return {
      file: inspector[1],
      line: Number(inspector[2]),
      column: Number(inspector[3]),
      framework: "code-inspector",
      of,
    };
  }
  const react = reactSource(el);
  if (react) {
    return { ...react, of };
  }
  const file = el.__vueParentComponent?.type?.__file;
  if (file) {
    return { file, line: null, column: null, framework: "vue", of };
  }
  return null;
}

/** A file in dependency code: from the project's root (a React 19 place) or absolute. */
const DEPENDENCY_FILE = /(?:^|\/)node_modules\//u;

/**
 * The nearest source the agent can actually edit. A leaf often belongs to a
 * library component — a text-morph glyph, an icon's path — whose file sits in
 * node_modules; the ancestor that *uses* that component is the line to change,
 * so the walk keeps going past dependency code and only settles for it when
 * nothing else is on the way up.
 */
function sourceOf(element: Element): PreviewElement["source"] {
  let fallback: Source | null = null;
  for (let el: DevElement | null = element; el; el = drawnBy(el)) {
    const of = el === element ? "self" : (`ancestor:${el.localName}` as const);
    const found = sourceAt(el, of);
    if (!found) {
      continue;
    }
    // Only a real file outside dependency code ends the walk; a component
    // name with no file, or a file in node_modules, is kept in case nothing
    // better is on the way up.
    if (found.file && !DEPENDENCY_FILE.test(found.file)) {
      return found;
    }
    fallback ??= found;
  }
  return fallback;
}

/** Whether `selector` names exactly one element of `doc`. */
const namesOne = (doc: Document, selector: string): boolean => {
  try {
    return allIn(doc, selector).length === 1;
  } catch {
    return false;
  }
};

/**
 * What names `el` alone in its document by what it is (core
 * `ANCHOR_IDENTITIES`): its id, its test id, its choice, or its option
 * within the choice that holds it. Null when none does.
 */
function identityOf(el: Element): string | null {
  const doc = el.ownerDocument;
  // A framework's minted id (React's `useId`, Radix's) names whatever its next render hands it to: no identity.
  if (el.id && !generatedId(el.id) && namesOne(doc, `#${CSS.escape(el.id)}`)) {
    return `#${CSS.escape(el.id)}`;
  }
  for (const name of ANCHOR_IDENTITIES) {
    const value = el.getAttribute(name);
    if (!value) {
      continue;
    }
    const own = `[${name}="${CSS.escape(value)}"]`;
    if (namesOne(doc, own)) {
      return own;
    }
    // An option's value repeats from one choice to the next: named within its own.
    const holder = el.parentElement?.closest("[data-cawco-choice]");
    const choice = name === "data-option" && holder && identityOf(holder);
    if (choice && namesOne(doc, `${choice} ${own}`)) {
      return `${choice} ${own}`;
    }
  }
  return null;
}

/**
 * `element`'s selector in its own document (a frame's, for an element
 * inside one): from the nearest of it and its ancestors named by identity
 * ({@link identityOf}), else from the page's root, its body, down by places.
 */
export function selectorOf(element: Element): string {
  const doc = element.ownerDocument;
  const path: string[] = [];
  for (
    let el: Element | null = element;
    el;
    // The cards' root and its element are named by their host (namedBy).
    el =
      el.parentElement && isWhole(el.parentElement)
        ? wholeOf(doc)
        : el.parentElement
  ) {
    const identity = identityOf(el);
    if (identity) {
      path.unshift(identity);
      break;
    }
    if (el === doc.body || el === doc.documentElement) {
      path.unshift(el.localName);
      break;
    }
    let index = 1;
    for (
      let sibling = el.previousElementSibling;
      sibling;
      sibling = sibling.previousElementSibling
    ) {
      if (sibling.localName === el.localName) {
        index += 1;
      }
    }
    path.unshift(`${CSS.escape(el.localName)}:nth-of-type(${index})`);
  }
  return path.join(" > ");
}

/**
 * The page's own deepest element at each of the viewport's points, seen
 * through the overlay's host and its ink and pin layers (a pin's disc on a
 * card is not what a stroke over the card marks): the first of the
 * browser's hits there (`elementsFromPoint`) that is the page's, into every
 * same-origin frame it lands on.
 */
export function elementsAt(
  points: [x: number, y: number][]
): (Element | null)[] {
  return points.map(([x, y]) => {
    const element =
      hitsAt(document, x, y).find((hit) => !hit.closest(OVERLAY_OWN)) ?? null;
    // In the file viewer, the spot holding the hit: a PDF's page, never a word its text layer draws.
    return markable(deepElementAt(element, x, y));
  });
}

/** How much of the page's extent a container covers, each way, to be the page's own box. Our call. */
const PAGE_SHARE = 0.9;

/**
 * Whether `el` is the page's own box rather than content on it: its
 * document's root or body, or a container nearly as wide and as tall as the
 * body (a `main` holding every card). The body's box, not the document's
 * scroll: the overlay's own layers stand in that. An element that draws
 * words of its own is content whatever it covers: a page of one card, its
 * margins collapsed through the body, has a body exactly the card's height
 * (decision-pages (h): the mockup's `.box` read as the page, so a Comment
 * tap on it pinned the whole page). So is a frame, and what an embed names
 * in one: a decision page's Preview at a desk's 1440 by 900 is nearly as big
 * as the panel's body, and read as the page, a stroke on it stood on the body,
 * which never moves as the page's scroller does.
 */
export function pageSized(el: Element): boolean {
  const doc = el.ownerDocument;
  if (isWhole(el) || !doc.body) {
    return true;
  }
  if (isContent(el)) {
    return false;
  }
  const page = wholeOf(doc).getBoundingClientRect();
  const { width, height } = el.getBoundingClientRect();
  return (
    width >=
      PAGE_SHARE * Math.min(page.width, doc.documentElement.clientWidth) &&
    height >= PAGE_SHARE * page.height
  );
}

/**
 * Whether a kept anchor's box, `w` wide and `h` tall, is nearly as wide and
 * as tall as `doc`'s body now ({@link PAGE_SHARE}): it was the page's own
 * box. Never on a body with no extent, which every box would cover.
 */
function pageSizedBox(doc: Document, box: { h: number; w: number }): boolean {
  if (!doc.body) {
    return false;
  }
  const page = wholeOf(doc).getBoundingClientRect();
  return (
    page.width > 0 &&
    page.height > 0 &&
    box.w >=
      PAGE_SHARE * Math.min(page.width, doc.documentElement.clientWidth) &&
    box.h >= PAGE_SHARE * page.height
  );
}

/** How far round a press it looks for content when the press itself lands on the page's own box, px. Our call. */
const NEAR_RINGS = [6, 12, 20, 32] as const;
const NEAR_WAYS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
] as const;

/**
 * What a press at the viewport's `x`, `y` names: the smallest element under
 * it; when that is the page's own box (a press in the gap between two
 * paragraphs, or in the page's padding), the nearest content round it within
 * {@link NEAR_RINGS}. With nothing else there, the page as a whole: its
 * document's body (core `wholePage`), never a page-sized container, which
 * holds every word the page says and names none of them.
 */
export function contentAt(x: number, y: number): Element | null {
  const [hit = null] = elementsAt([[x, y]]);
  if (!(hit && pageSized(hit))) {
    return hit;
  }
  const round = NEAR_RINGS.flatMap((r) =>
    NEAR_WAYS.map(([dx, dy]): [number, number] => [x + dx * r, y + dy * r])
  );
  return (
    elementsAt(round).find((near) => !!near && !pageSized(near)) ??
    hit.ownerDocument.body ??
    hit
  );
}

/**
 * What a mark at the viewport's `x`, `y` stands on so it moves with what it
 * covers: what a press names, or where that is the page's own box the content
 * nearest there, however far, in the scroller holding it (ink.ts `reachIn`,
 * for a stroke over an embed's own gap).
 */
export function nearestContent(x: number, y: number): Element | null {
  const el = contentAt(x, y);
  if (!el || el !== el.ownerDocument.body) {
    return el;
  }
  const [hit] = elementsAt([[x, y]]);
  return (
    contentNearIn((hit && scrollerRound(hit)) ?? el, x, y, pageSized) ?? el
  );
}

/** The selectors of the frames `el` stands in, outermost first, each in its parent's document. */
const frameSelectors = (el: Element): string[] => framesOf(el).map(selectorOf);

/** An element's own dev source, none of its ancestors': what a pin's file:line finds it by. */
function ownSource(el: Element): Source | null {
  return sourceAt(el as DevElement, "self");
}

/** Elements whose text is never what an element shows. */
const UNSHOWN: ReadonlySet<string> = new Set(UNSHOWN_ELEMENTS);

/**
 * What an element with no words of its own reads as, in this order: the
 * name it is given (`aria-label`, an image's `alt`, `title`, a field's
 * `placeholder` and `name`), else where it leads or what it shows (`href`,
 * `src`). A picture repeated card by card is told apart by these alone.
 */
const NAMED_BY = [
  "aria-label",
  "alt",
  "title",
  "placeholder",
  "name",
  "href",
  "src",
] as const;

/** Any element given a name ({@link NAMED_BY}). */
const NAMED_ANY = NAMED_BY.map((name) => `[${name}]`).join(",");

/** The name an element is given, the first of {@link NAMED_BY} it carries, white space run together; "" for none. */
function givenName(el: Element): string {
  for (const attribute of NAMED_BY) {
    const name = el.getAttribute(attribute)?.replace(/\s+/gu, " ").trim();
    if (name) {
      return name;
    }
  }
  return "";
}

/**
 * The element's text as a pin keeps it: its words in order, white space
 * run together; with none, its name ({@link NAMED_BY}).
 */
export function textOf(el: Element): string {
  return wordsOf(el) || givenName(el);
}

/** The element's words, as {@link textOf} reads them. */
function wordsOf(el: Element): string {
  return readWords(el, Number.POSITIVE_INFINITY) ?? "";
}

/**
 * The element's words ({@link wordsOf}), read no further than `most`
 * characters: null once they run longer, so a look for words of a known
 * length reads no more of a long element than those.
 */
function readWords(el: Element, most: number): string | null {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let text = "";
  let parent: Node | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (UNSHOWN.has(node.parentElement?.localName ?? "")) {
      continue;
    }
    // Words of another element than the last are words apart.
    text += `${parent && node.parentNode !== parent ? " " : ""}${node.textContent ?? ""}`;
    parent = node.parentNode;
    if (text.length > most) {
      text = text.replace(/\s+/gu, " ").trimStart();
      // One space past `most` may yet be trimmed from the end.
      if (text.length > most + 1) {
        return null;
      }
    }
  }
  return text.replace(/\s+/gu, " ").trim();
}

/**
 * What a page's mark stands on, read from `el` as it is now: inside a frame,
 * the frames it stands in too. A mark on the page as a whole (its root or
 * body) is named by that alone and keeps none of its words, which change
 * from one state of the page to the next and say nothing of where it stands.
 */
/**
 * The hash `doc` was served with: this page's as it stands, a same-origin
 * frame's as its overlay's tag says it. On a sheet there is none: its story's
 * words change with its source, under the one host page.
 */
const documentHash = (doc: Document): string | null => {
  if (sheet()) {
    return null;
  }
  return doc === document
    ? pageHash() || null
    : (doc.querySelector<HTMLElement>("script[data-page-hash]")?.dataset
        .pageHash ?? null);
};

/** What a person calls `el` (./spot-name.ts), kept on its anchor when it says anything. */
function nameOf(el: Element): { name?: string } {
  const name = spotName(el);
  return name ? { name } : {};
}

/**
 * `el`'s anchor; in the file viewer with where in the file it stands
 * (./file-spot.ts), at `point` on it (fractions of its box, a pin's
 * `point`) when the mark stands at one.
 */
export function anchorOf(
  el: Element,
  point?: { x: number; y: number }
): PageAnchor {
  const remote = embeds.anchorOf(el);
  if (remote) {
    return remote;
  }
  const { x, y, width, height } = rectOf(el);
  const frames = frameSelectors(el);
  const doc = el.ownerDocument;
  const whole = isWhole(el);
  const selector = whole ? el.localName : selectorOf(el);
  const hash = documentHash(doc);
  // On a sheet its frame says the view it was made in; off one, the window does.
  const onSheet = sheetChain(el) ?? designSheet(doc);
  // The artifact it stands in: the nearest frame showing one, itself among them, or the component of one drawn in the page.
  const shown = [...framesOf(el), el]
    .findLast((one) => one.closest(`[${EMBED_ARTIFACT}]`))
    ?.closest(`[${EMBED_ARTIFACT}]`)
    ?.getAttribute(EMBED_ARTIFACT);
  return {
    ...(frames.length > 0 ? { frames } : {}),
    ...(shown ? { embed: { artifact: shown } } : {}),
    selector,
    source: sourceOf(el),
    ...(onSheet ?? { view: pageView(doc) }),
    ...(whole ? {} : { text: textOf(el) }),
    ...(whole ? {} : nameOf(el)),
    ...(hash && !stableSelector(selector) ? { page: hash } : {}),
    ...fileOf(el, point),
    box: {
      x: Math.round(x + scrollX),
      y: Math.round(y + scrollY),
      w: Math.round(width),
      h: Math.round(height),
    },
  };
}

/** Where in the viewer's file `el` at `point` stands, as an anchor keeps it; nothing outside the viewer. */
function fileOf(
  el: Element,
  point: { x: number; y: number } | undefined
): Pick<PageAnchor, "file"> {
  const file = fileSpotAt(el, point);
  return file ? { file } : {};
}

/** The same-origin frame `selector` names in `within`, by its document; null when it is not there or not of this origin. */
function frameIn(within: Document, selector: string): Document | null {
  let frame: Element | null = null;
  try {
    frame = oneIn(within, selector);
  } catch {
    return null;
  }
  return isFrame(frame) ? frameDocument(frame) : null;
}

/**
 * Whether the artifact a mark stands in or on holds its place on this page
 * and its frame has yet to come (decisions host Preview.svelte: a frame mounts
 * on its turn, as its card nears the view).
 */
function embedToCome(anchor: PageAnchor): boolean {
  const shown = anchor.embed?.artifact;
  if (!shown) {
    return false;
  }
  const named = `"${CSS.escape(shown)}"`;
  return (
    !oneIn(document, `[${EMBED_ARTIFACT}=${named}]`) &&
    !!oneIn(document, `[${EMBED_PLACE}=${named}]`)
  );
}

/**
 * Whether an anchor's frames lead to one still loading: its mark is not
 * found yet, and is not gone either.
 */
export function waiting(anchor: PageAnchor): boolean {
  // A mark in the viewer's file while its spots are still being laid out.
  if (!anchor.frames?.length && readFileSpot(anchor.file) && viewerLoading()) {
    return true;
  }
  const remote = embeds.find(anchor);
  if (remote) {
    return remote.state === "waiting";
  }
  if (embedToCome(anchor)) {
    return true;
  }
  let within: Document | null = document;
  for (const selector of anchor.frames ?? []) {
    let frame: Element | null = null;
    try {
      frame = oneIn(within, selector);
    } catch {
      return false;
    }
    if (!isFrame(frame)) {
      return false;
    }
    if (frameLoading(frame)) {
      return true;
    }
    within = frameDocument(frame);
    if (!within) {
      return false;
    }
  }
  return false;
}

/** The most anchors {@link locate} keeps what it found of. Our call: every pin a page may hold, and a draft. */
const FOUND_MOST = 512;

/**
 * What an anchor reads of the page (core `findAnchor`): its elements, their
 * words, their dev source, and the attributes that name them (an id, a test
 * id, a choice's, an option's, the names {@link textOf} reads, the
 * inspector's path). A style, a class or a transform written as the page
 * animates moves an element, and is read where a mark is drawn, never here.
 */
const ANCHOR_READS: MutationObserverInit = {
  attributeFilter: ["id", ...ANCHOR_IDENTITIES, ...NAMED_BY, "data-insp-path"],
  characterData: true,
  childList: true,
  subtree: true,
};

/**
 * The page's changes an anchor may read otherwise after, counted: each
 * document {@link locate} reads (the page's, each same-origin frame's) is
 * watched from its first read, the overlay's own nodes left out, and the
 * window's width counts too (a kept box read as the page's own, core
 * `pageOf`). While the count stands, what {@link locate} found stands
 * unread, so a draw the page's scroll, a resize of a box or a timer asked
 * for reads none of it again.
 */
let changesSeen = 0;
/** Whether a change wrote words alone: a text node's data, or text nodes alone put in or taken out. */
export const wordsAlone = (record: MutationRecord): boolean =>
  record.type === "characterData" ||
  (record.type === "childList" &&
    ![...record.addedNodes, ...record.removedNodes].some(
      (node) => node.nodeType === Node.ELEMENT_NODE
    ));
/**
 * The page's own changes among `records`, counted ({@link changesSeen}), and
 * read for what they may make an anchor find ({@link heardChanges}).
 */
const tally = (records: MutationRecord[]) => {
  const page = records.filter(changesPage);
  if (page.length > 0) {
    changesSeen += 1;
    heardChanges(page);
  }
};
const anchorReads = new MutationWatch(tally);
const readDocs = new WeakSet<Document>();
addEventListener("resize", () => {
  changesSeen += 1;
});

/** The page's changes counted as they stand now, `doc` watched from here on: changes not yet delivered (a write this very task) taken first. */
function tallyNow(doc: Document) {
  if (!readDocs.has(doc)) {
    readDocs.add(doc);
    watchTrees(anchorReads, doc, ANCHOR_READS);
  }
  tally(anchorReads.takeRecords());
}

/** The count of the page's changes as they stand now ({@link changesSeen}). */
function changesNow(doc: Document): number {
  tallyNow(doc);
  return changesSeen;
}

/**
 * What {@link locate} found for an anchor, in which document, at which count
 * of the page's changes ({@link changesSeen}); null where nothing was. One
 * that found nothing keeps the element its selector named then
 * ({@link namedBy}), and is looked for again only once a change may make it
 * find something (`stale`, {@link mayFind}).
 */
interface Kept {
  anchor: PageAnchor;
  doc: Document;
  found: AnchorFound<Element> | null;
  named: Element | null;
  seen: number;
  stale: boolean;
}
/** What each anchor found, by the anchor as kept: its frames, its selector, its words and its source. */
const foundBy = new Map<string, Kept>();
export const foundKey = (anchor: PageAnchor) =>
  JSON.stringify([
    anchor.frames ?? [],
    anchor.selector,
    anchor.text ?? "",
    anchor.page ?? "",
    anchorSource(anchor) ?? "",
  ]);

/** Forgets what every anchor found: the page was drawn again in place (a morph, an HMR update), its nodes holding other parts now. */
export function forgetFound() {
  foundBy.clear();
  sourcesRead = new WeakMap();
}

/**
 * The document `anchor` stands in: down its frames from this page's; null
 * when one is not there, not of this origin, or navigating: its document has
 * no root until its first bytes come, so it holds no page to read or to
 * judge a mark by, and its load places the marks again (frames.ts
 * `watchFrames`).
 */
export function documentOf(anchor: PageAnchor): Document | null {
  let within: Document | null = document;
  for (const selector of anchor.frames ?? []) {
    within = within && frameIn(within, selector);
  }
  return within?.documentElement ? within : null;
}

/**
 * The element `was` found, while it is still in its document and the
 * anchor's selector still names that very element: its words changed in
 * place (a live count, a clock, a status line inside a chosen card), which
 * the anchor's text test cannot tell from another element standing in its
 * place, but the same node at the same place is the mark's. A node taken
 * out, or another put where it stood, is not.
 */
function stillThere(
  anchor: PageAnchor,
  doc: Document,
  was: Kept | undefined
): AnchorFound<Element> | null {
  const el = was?.found?.el;
  // A frame's last document keeps its elements after the frame goes to another page.
  if (!(el?.isConnected && el.ownerDocument === doc)) {
    return null;
  }
  return namedBy(doc, anchor.selector) === el ? { by: "place", el } : null;
}

/**
 * Where a page's anchor stands now (core `findAnchor`: down its frames, then
 * file:line, then selector, then text, else the element it last found, still
 * at its place: {@link stillThere}); one that leads into a frame of another
 * origin, where its embed found it (embeds.ts). What it found stands while
 * it still answers the anchor ({@link stillFinds}): the page changing
 * elsewhere (an animation, a toast, a streamed reply) moves no mark and
 * reads nothing of the page, and only an anchor whose element left, or no
 * longer reads as it was found by, is looked for afresh. What found nothing
 * is looked for again once a change may make it find something
 * ({@link mayFind}), or the page grew to its kept box (core `pageOf`). What
 * it finds is how a pin's anchor is written again with its element's words
 * as they read now (pins.ts `reanchor`).
 */
export function locate(anchor: PageAnchor): AnchorFound<Element> | null {
  const remote = embeds.find(anchor);
  if (remote) {
    return remote.state === "found" ? { by: remote.by, el: remote.el } : null;
  }
  const doc = documentOf(anchor);
  if (!doc) {
    return null;
  }
  const seen = changesNow(doc);
  const key = foundKey(anchor);
  const was = foundBy.get(key);
  if (was?.doc === doc && stands(was, seen)) {
    was.seen = seen;
    return was.found;
  }
  const found = findAnchorHere(anchor) ?? stillThere(anchor, doc, was);
  foundBy.delete(key);
  foundBy.set(key, {
    anchor,
    doc,
    found,
    named: found ? null : namedBy(doc, anchor.selector),
    seen,
    stale: false,
  });
  if (foundBy.size > FOUND_MOST) {
    const [oldest] = foundBy.keys();
    if (oldest !== undefined) {
      foundBy.delete(oldest);
    }
  }
  return found;
}

/** Whether what `entry` found stands at the page's count of changes `seen`. */
function stands(entry: Kept, seen: number): boolean {
  const { anchor, doc, found } = entry;
  if (entry.seen === seen) {
    return found === null || found.el.isConnected;
  }
  if (found) {
    return stillFinds(anchor, found, doc);
  }
  return !(
    entry.stale ||
    (anchor.box &&
      !stableSelector(anchor.selector) &&
      pageSizedBox(doc, anchor.box))
  );
}

/** Whether words `now` hold an anchor's `text` (core `findAnchor`'s `holds`): the same, or those and more as they stream on. */
const holdsWords = (now: string, text: string): boolean =>
  now === text || (text !== "" && now.startsWith(text));

/** Whether `el` is one `selector` names; false for a selector the browser cannot read. */
function matchesSelector(el: Element, selector: string): boolean {
  try {
    return el.matches(selector) || namedBy(el.ownerDocument, selector) === el;
  } catch {
    return false;
  }
}

/**
 * Whether the element `found` names still answers `anchor` by what it was
 * found by, in `doc`, read off that element alone: by its source, still
 * written at the anchor's line; by its selector, an identity it still
 * carries, or the anchor's words it still reads; by its words, those words;
 * by its place, a selector that still names it; the page, still the body. A
 * mark in the file viewer stands on a spot the viewer lays out again, and
 * is looked for afresh.
 */
function stillFinds(
  anchor: PageAnchor,
  found: AnchorFound<Element>,
  doc: Document
): boolean {
  const { by, el } = found;
  if (
    !el.isConnected ||
    el.ownerDocument !== doc ||
    (!anchor.frames?.length && readFileSpot(anchor.file))
  ) {
    return false;
  }
  const text = anchor.text?.trim() ?? "";
  switch (by) {
    case "page":
      return el === doc.body;
    case "source":
      return sourceKeyOf(el) === anchorSource(anchor);
    case "selector":
      return stableSelector(anchor.selector)
        ? matchesSelector(el, anchor.selector)
        : holdsWords(textOf(el), text);
    case "text":
      return textOf(el) === text;
    case "place":
      return matchesSelector(el, anchor.selector);
    default:
      return false;
  }
}

/** `file:line`, as a document's sources key one ({@link sourcesRead}). */
const sourceKey = (file: string, line: number) => `${file}:${line}`;

/** `el`'s own source ({@link ownSource}) by its key; null where it has none with a line. */
function sourceKeyOf(el: Element): string | null {
  const own = ownSource(el);
  return own?.file && own.line !== null ? sourceKey(own.file, own.line) : null;
}

/** The source an anchor finds its element by (core `findAnchor`: its own, with a line), by its key; null for none. */
const anchorSource = ({ source }: PageAnchor): string | null =>
  source?.file && source.line !== null && source.of === "self"
    ? sourceKey(source.file, source.line)
    : null;

/**
 * A document's elements by their own source ({@link sourceKeyOf}): what core
 * `findAnchor` asks `bySource`. Read whole once, as the first anchor asks,
 * then kept as the page's changes put elements in, take them out or write
 * their inspector's path ({@link heardChanges}), so a look costs the
 * elements one line writes, never the page's.
 */
interface SourcesRead {
  by: Map<string, Set<Element>>;
  keyOf: WeakMap<Element, string>;
}
let sourcesRead = new WeakMap<Document, SourcesRead>();

/** `root` and each element under it, the overlay's own left out. */
function eachPageElement(root: Element, visit: (el: Element) => void) {
  if (ownNode(root)) {
    return;
  }
  visit(root);
  let own: Element | null = null;
  for (const el of root.querySelectorAll("*")) {
    if (own?.contains(el)) {
      continue;
    }
    if (el.matches(OVERLAY_OWN)) {
      own = el;
      continue;
    }
    visit(el);
  }
}

/** `doc`'s sources as they stand now ({@link SourcesRead}): changes not yet delivered taken first. */
function sourcesOf(doc: Document): SourcesRead {
  tallyNow(doc);
  const held = sourcesRead.get(doc);
  if (held) {
    return held;
  }
  const read: SourcesRead = { by: new Map(), keyOf: new WeakMap() };
  sourcesRead.set(doc, read);
  for (const tree of treesOf(doc)) {
    for (const el of (tree === doc ? doc.body : tree)?.children ?? []) {
      eachPageElement(el, (one) => indexSource(read, one));
    }
  }
  return read;
}

/** `el` kept under its own source now, and under no other. */
function indexSource(read: SourcesRead, el: Element) {
  const key = sourceKeyOf(el);
  const was = read.keyOf.get(el) ?? null;
  if (was === key) {
    return;
  }
  if (was !== null) {
    dropSource(read, el, was);
  }
  if (key !== null) {
    const same = read.by.get(key);
    if (same) {
      same.add(el);
    } else {
      read.by.set(key, new Set([el]));
    }
    read.keyOf.set(el, key);
  }
}

/** `el` kept under no source: taken out of the page. */
function unindexSource(read: SourcesRead, el: Element) {
  const was = read.keyOf.get(el);
  if (was !== undefined) {
    dropSource(read, el, was);
  }
}

function dropSource(read: SourcesRead, el: Element, key: string) {
  const same = read.by.get(key);
  same?.delete(el);
  if (same?.size === 0) {
    read.by.delete(key);
  }
  read.keyOf.delete(el);
}

/** `els` in the order the page holds them. */
function inPageOrder(els: Element[]): Element[] {
  return els.length < 2 ? els : els.sort(pageOrder);
}

/** The elements of `doc`'s body whose own source is `file` at `line`, in page order. */
function writtenAt(doc: Document, file: string, line: number): Element[] {
  const same = sourcesOf(doc).by.get(sourceKey(file, line));
  return same
    ? inPageOrder(
        [...same].filter(
          (el) => el.ownerDocument === doc && !!doc.body && holds(doc.body, el)
        )
      )
    : [];
}

/**
 * Each text node in `doc`'s body that shows words, with those words (white
 * space run together), read once per count of the page's changes: where a
 * look for an anchor's words starts ({@link readingAs}).
 */
const textsRead = new WeakMap<
  Document,
  { seen: number; texts: [Text, string][] }
>();
function textsOf(doc: Document): [Text, string][] {
  const seen = changesNow(doc);
  const held = textsRead.get(doc);
  if (held?.seen === seen) {
    return held.texts;
  }
  const texts: [Text, string][] = [];
  for (const node of textsIn(doc)) {
    const words = UNSHOWN.has(node.parentElement?.localName ?? "")
      ? ""
      : node.data.replace(/\s+/gu, " ").trim();
    if (words) {
      texts.push([node, words]);
    }
  }
  textsRead.set(doc, { seen, texts });
  return texts;
}

/**
 * Each element from `from` up, below the body, whose words are `text`,
 * added to `matches`. Each is read no further than `text`'s length, and
 * words only lengthen upward, so the climb ends at the first that reads
 * longer, or at one `read` already holds (another climb read it and what
 * stands over it).
 */
function wordsUp(
  from: Element | null,
  text: string,
  read: Set<Element>,
  matches: Element[]
) {
  for (let el = from; el && !isWhole(el); el = drawnBy(el)) {
    if (read.has(el)) {
      return;
    }
    read.add(el);
    const words = readWords(el, text.length);
    if (words === null) {
      return;
    }
    if (words === text) {
      matches.push(el);
    }
  }
}

/**
 * The deepest element of `doc`'s body whose text ({@link textOf}) is
 * `text`, the first in page order where several are: its words, climbed to
 * from each text node they could start with; or, with no words, its name.
 * Reads the page's text nodes and the elements that start reading as
 * `text`, never each element's whole subtree.
 */
function readingAs(doc: Document, text: string): Element | null {
  const read = new Set<Element>();
  const matches: Element[] = [];
  for (const [node, words] of textsOf(doc)) {
    if (text.startsWith(words) && !ownNode(node)) {
      wordsUp(node.parentElement, text, read, matches);
    }
  }
  for (const el of allIn(doc, NAMED_ANY)) {
    if (
      !el.closest("head") &&
      givenName(el) === text &&
      !ownNode(el) &&
      readWords(el, 0) === ""
    ) {
      matches.push(el);
    }
  }
  const ordered = inPageOrder(matches);
  return (
    ordered.find(
      (el) => !ordered.some((other) => other !== el && holds(el, other))
    ) ?? null
  );
}

/** The children a step of places counts from `at` ({@link selectorOf}): its own, and where it holds a page's cards, the cards root's after them. */
function* childrenNamed(at: Element): Generator<Element> {
  yield* childElements(at);
  const root = at === wholeOf(at.ownerDocument) && at.shadowRoot;
  for (const top of root ? childElements(root) : []) {
    if (isWhole(top)) {
      yield* childElements(top);
    }
  }
}

/** A step of a selector of places ({@link selectorOf}): a tag and its place among its kind. */
const PLACE_STEP = /^(.+):nth-of-type\((\d+)\)$/u;

/** The first element `selector` names in `doc`; null for none, or a selector the browser cannot read. */
function firstNamed(doc: Document, selector: string): Element | null {
  try {
    return oneIn(doc, selector);
  } catch {
    return null;
  }
}

/**
 * The element `selector` names in `doc`. One {@link selectorOf} writes (the
 * body, the root or an identity, then places) is walked down from its root
 * child by child, reading the children along its path and never the
 * page's; any other is asked of `querySelector`. Null when none.
 */
export function namedBy(doc: Document, selector: string): Element | null {
  const [root = "", ...steps] = selector.split(" > ");
  if (PLACE_STEP.test(root)) {
    return firstNamed(doc, selector);
  }
  let at: Element | null;
  if (root === "body") {
    at = doc.body;
  } else if (root === "html") {
    at = doc.documentElement;
  } else {
    at = firstNamed(doc, root);
  }
  for (const step of steps) {
    const place = step.match(PLACE_STEP);
    if (!place) {
      return firstNamed(doc, selector);
    }
    let left = Number(place[2]);
    let next: Element | null = null;
    for (const child of at ? childrenNamed(at) : []) {
      if (CSS.escape(child.localName) === place[1]) {
        left -= 1;
        if (left === 0) {
          next = child;
          break;
        }
      }
    }
    at = next;
  }
  return at;
}

/**
 * What a batch of the page's changes did in one document: the elements put
 * in (each under every element it brought) or renamed (`put`), the elements
 * whose words may read otherwise now (`worded`), and whether an element was
 * put in, taken out or renamed, which may change what a selector of places
 * names (`shaped`).
 */
interface Changed {
  put: Element[];
  shaped: boolean;
  worded: Element[];
}

/** `record` read into `changed`, and into `sources` where the document keeps them. */
function noteChange(
  record: MutationRecord,
  changed: Changed,
  sources: SourcesRead | undefined
) {
  const { target } = record;
  if (record.type === "attributes") {
    const el = target as Element;
    changed.put.push(el);
    changed.shaped = true;
    if (sources) {
      indexSource(sources, el);
    }
    return;
  }
  if (record.type === "characterData") {
    if (target.parentElement) {
      changed.worded.push(target.parentElement);
    }
    return;
  }
  if (target.nodeType === Node.ELEMENT_NODE) {
    changed.worded.push(target as Element);
  }
  for (const node of record.removedNodes) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      changed.shaped = true;
      if (sources) {
        unindexSource(sources, node as Element);
        for (const el of (node as Element).querySelectorAll("*")) {
          unindexSource(sources, el);
        }
      }
    }
  }
  for (const node of record.addedNodes) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      changed.shaped = true;
      eachPageElement(node as Element, (el) => {
        changed.put.push(el);
        if (sources) {
          indexSource(sources, el);
        }
      });
    }
  }
}

/**
 * The page's changes `records` taken in (each record in the order it was
 * made): the elements they put in or take out kept in each document's
 * sources ({@link sourcesRead}), and each anchor that found nothing marked
 * to be looked for again where they may make it find something
 * ({@link mayFind}). Reads the elements the records name and those over
 * them, never the page's.
 */
function heardChanges(records: MutationRecord[]) {
  const unfound = [...foundBy.values()].filter(
    (entry) => entry.found === null && !entry.stale
  );
  const byDoc = new Map<Document, Changed>();
  for (const record of records) {
    const doc = record.target.ownerDocument ?? (record.target as Document);
    const sources = sourcesRead.get(doc);
    if (!(sources || unfound.some((entry) => entry.doc === doc))) {
      continue;
    }
    let changed = byDoc.get(doc);
    if (!changed) {
      changed = { put: [], shaped: false, worded: [] };
      byDoc.set(doc, changed);
    }
    noteChange(record, changed, sources);
  }
  for (const entry of unfound) {
    const changed = byDoc.get(entry.doc);
    if (changed && mayFind(entry, changed)) {
      entry.stale = true;
    }
  }
}

/**
 * Whether `changed` may make an anchor that found nothing find something
 * (core `findAnchor`'s parts, each read off what changed alone): an element
 * put in or renamed that its source, its selector or its name names; the
 * element its selector names changing, or that element's words; an
 * element whose words changed or came, or one over it, reading its words.
 * A mark in the file viewer is looked for after any change, as the viewer
 * lays its spots out.
 */
function mayFind(entry: Kept, changed: Changed): boolean {
  const { anchor, doc } = entry;
  const namedThen = entry.named;
  if (!anchor.frames?.length && readFileSpot(anchor.file)) {
    return true;
  }
  const text = anchor.text?.trim() ?? "";
  const source = anchorSource(anchor);
  if (
    changed.put.some(
      (el) =>
        (source !== null && sourceKeyOf(el) === source) ||
        matchesSelector(el, anchor.selector) ||
        (text !== "" && givenName(el) === text)
    ) ||
    (namedThen && changed.worded.some((el) => holds(namedThen, el))) ||
    (changed.shaped && namedBy(doc, anchor.selector) !== namedThen)
  ) {
    return true;
  }
  if (text === "") {
    return false;
  }
  const read = new Set<Element>();
  const matches: Element[] = [];
  for (const el of [...changed.worded, ...changed.put]) {
    wordsUp(el, text, read, matches);
    if (matches.length > 0) {
      return true;
    }
  }
  return false;
}

/** {@link locate} in this page and its same-origin frames: core `findAnchor` alone, over the elements its source names ({@link writtenAt}) and those that read its words ({@link readingAs}). */
function findAnchorHere(anchor: PageAnchor): AnchorFound<Element> | null {
  // A mark in the viewer's file stands on its spot there: a PDF's page, a
  // text's line, the image, the file as a whole.
  const inFile = anchor.frames?.length ? null : readFileSpot(anchor.file);
  const spot = inFile && inViewer() ? spotElement(inFile) : null;
  if (spot) {
    return { by: "selector", el: spot };
  }
  return findAnchor(anchor, lookupIn(frameIn));
}

/** Whether `doc`, a page of a design folder read from its file alone, holds what `anchor` stands on. */
export const holdsIn = (anchor: PageAnchor, doc: Document): boolean =>
  findAnchor(anchor, { ...lookupIn(() => doc), pageSized: () => false }) !==
  null;

/** How {@link findAnchor} reads this page, down its frames by `frame`. */
function lookupIn(
  frame: AnchorLookup<Element, Document>["frame"]
): AnchorLookup<Element, Document> {
  return {
    top: document,
    frame,
    page: (within) => within.body,
    pageSized: pageSizedBox,
    samePage: ({ page }, within) => !!page && page === documentHash(within),
    content: isContent,
    bySource: writtenAt,
    bySelector: firstNamed,
    textOf,
    byText: readingAs,
  };
}

/** `el` as a pin names it: its box in the top viewport and page, its styles, and the address of the document it is in. */
export function describe(el: Element): PinnedElement {
  const remote = embeds.describe(el);
  if (remote) {
    return remote;
  }
  const { x, y, width, height } = rectOf(el);
  const computed = (el.ownerDocument.defaultView ?? window).getComputedStyle(
    el
  );
  const styles = Object.fromEntries(
    [
      "color",
      "backgroundColor",
      "fontFamily",
      "fontSize",
      "fontWeight",
      "lineHeight",
      "display",
      "position",
      "padding",
      "margin",
      "borderRadius",
    ].map((key) => [key, computed[key as keyof CSSStyleDeclaration]])
  ) as PreviewElement["styles"];
  return {
    selector: selectorOf(el),
    tag: el.localName,
    id: el.id,
    classes: [...el.classList],
    text: textOf(el),
    rect: { x, y, width, height },
    page: { x: x + scrollX, y: y + scrollY },
    styles,
    source: sourceOf(el),
    url: el.ownerDocument.location.href,
  };
}

/** The page's root's tag in Comment mode: the word the design and the commenting page use. */
const WHOLE_PAGE = "Whole page";

/** Whether `el` draws words of its own: a text node of its own that says something, not only its children's. */
const drawsWords = (el: Element): boolean =>
  [...el.childNodes].some(
    (node) => node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim()
  );

/**
 * The page's own controls: Enter on one presses it (a card's Clear, its
 * Continue, Change), and is never the pane's Enter, which opens the focused
 * pin's thread; the pane's own rule for its controls (PreviewPane
 * `PANE_CONTROL`). Enter on a card's Clear opened the newest comment's
 * thread over the page (decision-unpick, 390).
 */
export const PAGE_CONTROL =
  "a[href], button, input, select, textarea, summary, [contenteditable], [role=button], [role=checkbox], [role=link], [role=menuitem], [role=option], [role=radio], [role=switch], [role=tab]";

/**
 * Whether a press that names `el` lands on blank space it holds, not on a
 * thing: a wrapper, a card, a section, pressed between what stands in it.
 * One that draws words of its own is what it says, one that holds nothing
 * is what it draws (a picture, a swatch), and a control, or what stands in
 * one, is pressed anywhere on it alike. By what `el` is and never where its
 * parts are laid, so a pin reads the same at every width.
 */
export function holdsBlank(el: Element): boolean {
  const standIn = embeds.read(el);
  if (standIn) {
    return standIn.remote.blank;
  }
  return (
    el.namespaceURI === "http://www.w3.org/1999/xhtml" &&
    !isContent(el) &&
    !el.closest(PAGE_CONTROL) &&
    [...el.children].some((child) => !UNSHOWN.has(child.localName))
  );
}

/** Whether `el` is content however big it stands: it draws words, it is a frame, an embed named it, or it is a spot of the file viewer's (an image as big as the page is the image). */
const isContent = (el: Element): boolean =>
  drawsWords(el) || isFrame(el) || !!embeds.read(el) || spotOf(el) === el;

/**
 * What the hover label says of `el` (the page's root: {@link WHOLE_PAGE}):
 * a canvas's story frame by its story ("Story On"); else its tag, id, first
 * class, its own words when it draws some (two buttons one line writes read
 * apart), and dev source; a frame of another origin, which cannot be read
 * into, by its origin.
 */
export function labelOf(el: Element): string {
  const standIn = embeds.read(el);
  if (standIn) {
    return standIn.remote.label;
  }
  if (isWhole(el)) {
    return WHOLE_PAGE;
  }
  const story = el.getAttribute("data-cawco-story");
  if (story) {
    return `Story ${story}`;
  }
  const named = `${el.localName}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${el.classList[0]}` : ""}`;
  if (isFrame(el) && !frameDocument(el)) {
    return `${named} — ${frameOrigin(el)}`;
  }
  const words = drawsWords(el) ? wordsOf(el) : "";
  const quoted = words ? ` "${quote(words)}"` : "";
  const source = sourceOf(el);
  return `${named}${quoted}${source?.file ? ` — ${source.file}:${source.line ?? "?"}` : ""}`;
}

/** The most of an element's ancestors its composer's target chip offers, before the whole page. Our call. */
const CHAIN_MOST = 5;

/**
 * What a press on `el` may stand on, innermost first: `el`, its ancestors
 * that draw a box of their own (a wrapper exactly as big as what it holds
 * says nothing new), at most {@link CHAIN_MOST}, then the page as a whole.
 * In an embed of another origin, what holds `el` there as its embed read it
 * (embeds.ts), then its frame and what holds that here.
 */
export function chainOf(el: Element): Element[] {
  const standIn = embeds.read(el);
  if (standIn) {
    const outer = chainOf(standIn.frame);
    return [
      ...[el, ...standIn.chain, ...outer.slice(0, -1)].slice(0, CHAIN_MOST + 1),
      ...outer.slice(-1),
    ];
  }
  const doc = el.ownerDocument;
  const root = doc.body ?? doc.documentElement;
  if (isWhole(el)) {
    return [root];
  }
  const chain: Element[] = [el];
  let last = rectOf(el);
  for (
    let at = drawnBy(el);
    at && !isWhole(at) && chain.length <= CHAIN_MOST;
    at = drawnBy(at)
  ) {
    const box = rectOf(at);
    const same =
      Math.abs(box.width - last.width) < 1 &&
      Math.abs(box.height - last.height) < 1;
    if (!(same || pageSized(at))) {
      chain.push(at);
      last = box;
    }
  }
  chain.push(root);
  return chain;
}

/** What this page reads of one of its elements for a page that frames it from another origin (embeds.ts). */
export function remoteOf(el: Element): Remote {
  const rect = rectOf(el);
  const { box: _box, ...anchor } = anchorOf(el);
  return {
    anchor,
    blank: holdsBlank(el),
    box: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
    boxed: drawsBox(el),
    corners: cornersOf(el, rect),
    element: describe(el),
    label: labelOf(el),
  };
}
