/**
 * The overlay's pictures. A choice's ({@link elementPicture}) is one element
 * alone. A mark's ({@link cropPicture}): the page cropped round a box (the page's px), its ink
 * on it, at the screen's density up to 2 and inside {@link PICTURE_AREA}.
 *
 * The browser gives a page no screenshot of its own rect, so the crop is
 * drawn: only what stands in the box is, a part at a time (parts.ts says
 * which, in what order, and what stands round each), each by
 * modern-screenshot as an image of its own. A part is laid out as it is on
 * the page: its document's own faces, its computed style, its size, and its
 * place on the picture's pixels ({@link lay}). The parts of one document
 * share one modern-screenshot context, and every context one default-style
 * sandbox.
 *
 * Then the person's ink is filled over it from the ink layer's own paths,
 * which stand in the page's px.
 */

import { OVERLAY_TOP } from "@cawco/core/house-root";
import { FORM_CONTROLS, UNSHOWN_ELEMENTS } from "@cawco/core/pin-name";
import { createContext, destroyContext, domToCanvas } from "modern-screenshot";
import { type Box, isFrame, meets, pageBox } from "./frames";
import { holdLines } from "./lines";
import { NON_INHERITED } from "./non-inherited";
import {
  CLEAR,
  holdsLines,
  laidOut,
  ownText,
  type Part,
  partsIn,
  WHOLE,
} from "./parts";

/** The pixels a picture may hold, so its PNG stays inside a send's bound. Our call. */
const PICTURE_AREA = 1_200_000;
/** Parts drawn whole in a thumbnail at most; past it, the rest are their boxes alone. A mark's picture draws every one. Our call. */
const THUMBNAIL_PARTS = 60;
/** How far past its box a part is drawn, px: its shadow, its ring, what overflows it. Our call. */
const BLEED = 64;
/**
 * The styles a thumbnail's parts are drawn with, a thumbnail's alone: what
 * lays a box out (CSS 2.1's box, position, table and text properties,
 * flexbox, grid, multi-column, inline layout's baselines and trims, transforms) and paints it at a
 * glance. Any other picture's parts copy them all. Copying every computed property (about 400 in
 * WebKit, each read and compared) of every element was 6 ms an element on
 * WebKit, on the dashboard's thread; modern-screenshot's own bound for it is
 * `includeStyleProperties` ("This can be useful for performance-critical
 * scenarios"). Our list.
 */
const THUMBNAIL_STYLES = [
  "display",
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  "float",
  "box-sizing",
  "width",
  "height",
  "min-width",
  "min-height",
  "max-width",
  "max-height",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "flex-direction",
  "flex-wrap",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "order",
  "align-items",
  "align-self",
  "align-content",
  "justify-content",
  "justify-items",
  "justify-self",
  "row-gap",
  "column-gap",
  "grid-template-columns",
  "grid-template-rows",
  "grid-template-areas",
  "grid-auto-flow",
  "grid-auto-columns",
  "grid-auto-rows",
  "grid-column-start",
  "grid-column-end",
  "grid-row-start",
  "grid-row-end",
  "overflow-x",
  "overflow-y",
  "visibility",
  "opacity",
  "transform",
  "transform-origin",
  "translate",
  "rotate",
  "scale",
  "zoom",
  "aspect-ratio",
  "object-fit",
  "object-position",
  "clear",
  "column-count",
  "column-width",
  "table-layout",
  "border-collapse",
  "border-spacing",
  "direction",
  "writing-mode",
  "color",
  "background-color",
  "background-image",
  "background-size",
  "background-position-x",
  "background-position-y",
  "background-repeat",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-style",
  "border-right-style",
  "border-bottom-style",
  "border-left-style",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "box-shadow",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "text-align",
  "text-indent",
  "-webkit-line-clamp",
  "-webkit-box-orient",
  "text-transform",
  "text-decoration-line",
  "text-overflow",
  "white-space",
  "overflow-wrap",
  "word-break",
  "vertical-align",
  "alignment-baseline",
  "baseline-shift",
  "baseline-source",
  "text-box-trim",
  "text-box-edge",
  "list-style-type",
  "fill",
  "stroke",
  "stroke-width",
];
/**
 * The styles any other picture's parts are drawn with: every property the
 * browser computes for `view`'s root but the page's custom ones (`--name`).
 * Those lay out and paint nothing themselves, and no computed value names
 * one ("var() … substituted" at computed-value time, css-variables-1 3), but
 * both browsers list them among an element's computed style where they are
 * registered (`@property`) or set, and a copy said them all on every
 * element: in the dashboard 44 KB each, a 67 MB image of one screen, which
 * WebKit never drew.
 */
const computedNames = (view: Window) =>
  [...view.getComputedStyle(view.document.documentElement)].filter(
    (name) => !name.startsWith("--")
  );

/**
 * The longest a picture's clone holds the page's thread before it lets it
 * go for a task. modern-screenshot clones a part as one chain of promises,
 * every element's computed style read and compared, and never yields: a part
 * holding a frame of 400 elements was 120 ms in one go, on the dashboard's
 * own thread under WebKit, which runs every frame there. Our call: half a
 * frame at 60 Hz.
 */
const SLICE_MS = 8;

/**
 * A breath for the clone to take at each node it copies (modern-screenshot
 * awaits `onCloneEachNode`): once `SLICE_MS` has run since the last, a
 * timer's task lets the thread go to the page and the dashboard. No worker
 * can take the work: it reads the page's live DOM and styles.
 */
const breather = () => {
  let from = performance.now();
  return async () => {
    if (performance.now() - from < SLICE_MS) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    from = performance.now();
  };
};

/** A family name as fonts are matched: unquoted, in lower case. */
const familyKey = (name: string) =>
  name
    .trim()
    .replace(/^["']|["']$/gu, "")
    .toLowerCase();

/** The families only `doc`'s own font faces give (its `@font-face`), by {@link familyKey}. */
const webFamilies = (doc: Document) =>
  new Set([...doc.fonts].map((face) => familyKey(face.family)));

/**
 * `el`'s copied `font-family` without the families in `web`: a
 * thumbnail's, null for any other picture. A thumbnail embeds none of the
 * page's faces: they made a 33-part thumbnail of a page set in Atkinson
 * Hyperlegible 1.3 MB of SVG instead of 42 KB and 55 to 84 ms on WebKit
 * instead of 42, and a thumbnail is drawn again each time the page settles.
 * Asked for families it lacks, WebKit looks each one up and misses for every
 * face the part sets: on a phone page cloned whole that was half its image's
 * load, 160 ms of the dashboard's thread in one task. So a thumbnail draws
 * in the system's face, its lines broken where the page's own face broke
 * them (lines.ts): its wider letters run a little past the page's, which at
 * 90 px reads the same.
 */
function dropWebFamilies(el: Node, web: Set<string> | null) {
  if (!web) {
    return;
  }
  const { style } = el as HTMLElement;
  const value = style?.getPropertyValue("font-family");
  if (!value) {
    return;
  }
  const families = value.split(",");
  const kept = families.filter((name) => !web.has(familyKey(name)));
  // None left: the declaration stands, so the element never takes its parent's.
  if (kept.length > 0 && kept.length < families.length) {
    style.setProperty(
      "font-family",
      kept.map((name) => name.trim()).join(", "),
      style.getPropertyPriority("font-family")
    );
  }
}

const HTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";
/**
 * What a copy's own box resolves: its size (modern-screenshot always copies
 * it, its defaults never hold it) and the origins whose default, 50% 50%, is
 * read back in px of the box ("The transform-origin property is a resolved
 * value special case property like height", drafts.csswg.org/css-transforms-1;
 * `perspective-origin` the same, css-transforms-2). A twin's box is not the
 * copy's, so its value would match only by chance: a frame's copy scaled from
 * `0px 0px` lost its origin to a twin's and drew off its place.
 */
const SIZES = new Set([
  "width",
  "height",
  "transform-origin",
  "perspective-origin",
]);

/** A name's group as modern-screenshot's diff counts it: the name up to its last hyphen, "" for none. */
const groupOf = (name: string) => {
  const at = name.lastIndexOf("-");
  return at > 0 ? name.slice(0, at) : "";
};

/** The attributes that change a tag's own style, carried by its twin. */
const twinAttributes = (el: Element) => {
  if (el.namespaceURI === SVG_NS) {
    return ["stroke", "fill"];
  }
  return el.localName === "input" ? ["type"] : [];
};

const twinKey = (el: Element) =>
  [
    el.namespaceURI === SVG_NS ? "svg" : "",
    el.localName,
    ...twinAttributes(el).map((name) => el.getAttribute(name) ?? ""),
  ].join(":");

/** `el`'s twin, placed in `blank`'s body: an SVG shape inside an `svg` of its own. */
function placeTwin(blank: Document, el: Element): Element {
  const svg = el.namespaceURI === SVG_NS;
  const made = svg
    ? blank.createElementNS(SVG_NS, el.localName)
    : blank.createElement(el.localName);
  for (const name of twinAttributes(el)) {
    const value = el.getAttribute(name);
    if (value !== null) {
      made.setAttribute(name, value);
    }
  }
  made.textContent = " ";
  if (svg && el.localName !== "svg") {
    const root = blank.createElementNS(SVG_NS, "svg");
    root.append(made);
    blank.body.append(root);
  } else {
    blank.body.append(made);
  }
  return made;
}

/**
 * The browser's own style for an element with no style of its own: a twin of
 * its tag (an input's type and an SVG shape's `stroke` and `fill` with it),
 * standing in a {@link blankFrame} of ours, read a property at a time as
 * asked; the frame goes with {@link UaDefaults.close}.
 */
interface UaDefaults {
  close: () => void;
  /** A property's value on `el`'s twin, or on its `pseudo` (`::before`) when given: the twin found once, each name read once. */
  of: (el: Element, pseudo?: string) => (name: string) => string;
}

/**
 * A hidden frame in `doc` holding a blank standards-mode document (as the
 * picture's SVG draws in), written at once: its body stands from the first
 * read, with no navigation to land later. It stands inside the overlay's host
 * when it has one, so none of the page's observers see it.
 */
function blankFrame(doc: Document): HTMLIFrameElement {
  const frame = doc.createElement("iframe");
  frame.width = "0";
  frame.height = "0";
  frame.style.cssText = "position:fixed;visibility:hidden;border:0";
  (
    doc.querySelector("cawco-overlay")?.shadowRoot ?? doc.documentElement
  ).append(frame);
  const blank = frame.contentDocument;
  blank?.open();
  blank?.write("<!DOCTYPE html><title></title><body>");
  blank?.close();
  return frame;
}

function uaDefaults(doc: Document): UaDefaults {
  let frame: HTMLIFrameElement | null = null;
  const twins = new Map<
    string,
    { read: Map<string, string>; style: CSSStyleDeclaration }
  >();
  const sandbox = () => {
    frame ??= blankFrame(doc);
    return frame;
  };
  const twinOf = (el: Element, pseudo: string | null) => {
    const key = `${twinKey(el)}:${pseudo ?? ""}`;
    let twin = twins.get(key);
    if (!twin) {
      const blank = sandbox().contentDocument;
      const view = blank?.defaultView;
      if (!(blank && view)) {
        return null;
      }
      twin = {
        read: new Map(),
        style: view.getComputedStyle(placeTwin(blank, el), pseudo),
      };
      twins.set(key, twin);
    }
    return twin;
  };
  return {
    of: (el, pseudo) => {
      const twin = twinOf(el, pseudo ?? null);
      if (!twin) {
        return () => "";
      }
      return (name) => {
        let value = twin.read.get(name);
        if (value === undefined) {
          value = twin.style.getPropertyValue(name);
          twin.read.set(name, value);
        }
        return value;
      };
    },
    close: () => {
      frame?.remove();
      frame = null;
      twins.clear();
    },
  };
}

/**
 * `el`'s copied style without what restates its tag's default. modern-screenshot
 * copies a property whenever the parent's copy declares it, inherited or not,
 * and a whole group (a name up to its last hyphen) when one member is copied,
 * so a page's copy grew to say every element's defaults over again: on the
 * heavy phone page 485 KB of declarations, an 864 KB SVG for the dashboard's
 * thread to decode. A non-inherited property ({@link NON_INHERITED}) takes its
 * tag's default whatever the parent says, so one equal to it is dropped, unless
 * a member of its group says something of its own (a `border-top-width` of 0
 * stays with a `solid` style). Inherited ones stay: the parent's copy may differ.
 * `parent` is the parent's copy, as modern-screenshot left it.
 */
function slim(
  el: Element,
  parent: CSSStyleDeclaration | null,
  defaults: UaDefaults
) {
  const { style } = el as HTMLElement;
  if (!style?.length) {
    return;
  }
  // Each a call into a copy's style, so the cheap tests go first and the
  // priority, which only a dropped name needs, last.
  const fallback = defaults.of(el);
  const says = (name: string) =>
    SIZES.has(name) ||
    (!NON_INHERITED.has(name) && parent?.getPropertyValue(name)) ||
    style.getPropertyValue(name) !== fallback(name) ||
    style.getPropertyPriority(name) !== "";
  for (const name of silent(Array.from(style), says)) {
    style.removeProperty(name);
  }
}

/**
 * Of `names`, the non-inherited ones that say nothing and share no group with
 * one that does: what {@link slim} drops. A name is asked only when its answer
 * can change that: a non-inherited one whose group no name has spoken for yet,
 * then an inherited one whose group holds a quiet name.
 */
function silent(names: string[], says: (name: string) => unknown) {
  const speaking = new Set<string>();
  const quiet: string[] = [];
  const inherited: string[] = [];
  for (const name of names) {
    const group = groupOf(name);
    if (!NON_INHERITED.has(name)) {
      inherited.push(name);
    } else if (!(group && speaking.has(group))) {
      if (says(name)) {
        speaking.add(group);
      } else {
        quiet.push(name);
      }
    }
  }
  const open = new Set(
    quiet.map(groupOf).filter((group) => group && !speaking.has(group))
  );
  for (const name of inherited) {
    const group = groupOf(name);
    if (open.has(group) && says(name)) {
      speaking.add(group);
      open.delete(group);
    }
  }
  return new Set(
    quiet.filter((name) => {
      const group = groupOf(name);
      return !(group && speaking.has(group));
    })
  );
}

/**
 * modern-screenshot's rule for a copied `::before` or `::after`, in the form
 * it writes into the picture's `<style>`: its selectors, each the class it
 * made for the copy (`u`, four base-36 letters and a count: its `uuid`) and
 * the pseudo-element (`.uk3f912::before`), one a line, then a declaration a
 * line. Matched only from a line's start and only as that form: the same
 * sheet holds the `@font-face` rules the library embeds, each font file a
 * data URL of hundreds of KB on one line with no brace in it, and a
 * selector taken as any run of text but braces was tried from every
 * character of it, each try reading on to the line's end: on a decision
 * page, 6 s of WebKit's thread in one task per pass over a 205 KB sheet,
 * twice a part (the match and the replace), so a mark's picture held the
 * page and, on WebKit, the dashboard beside it for 40 s.
 */
const PSEUDO_RULE =
  /^(\.u[\da-z]+::?[-\w]+(?:,\n\.u[\da-z]+::?[-\w]+)* )\{\n {2}([^{}]*)\n\}\n/gmu;
const DECLARATION = /^([-\w]+): (.*?)( !important)?;$/su;

/**
 * A copied pseudo-element's rule without what restates its default, by
 * {@link slim}'s measure (an inherited name always stays, as does its
 * `content`); null to leave it as it is, when nothing goes or any part of it
 * is not in the form above.
 */
function slimRule(
  svg: SVGSVGElement,
  selectors: string,
  body: string,
  defaults: UaDefaults
): string | null {
  const hosts: { host: Element; pseudo: string }[] = [];
  for (const selector of selectors.trim().split(",\n")) {
    const at = selector.indexOf("::");
    const host =
      at > 1 ? svg.getElementsByClassName(selector.slice(1, at))[0] : null;
    if (!host) {
      return null;
    }
    hosts.push({ host, pseudo: selector.slice(at) });
  }
  const lines = body.split("\n  ");
  const declared = new Map<string, { important: boolean; value: string }>();
  for (const line of lines) {
    const parts = DECLARATION.exec(line);
    if (!parts) {
      return null;
    }
    declared.set(parts[1], { value: parts[2], important: Boolean(parts[3]) });
  }
  const fallbacks = hosts.map(({ host, pseudo }) => defaults.of(host, pseudo));
  const says = (name: string) => {
    const { value, important } = declared.get(name) ?? {};
    return (
      name === "content" ||
      important ||
      SIZES.has(name) ||
      !NON_INHERITED.has(name) ||
      fallbacks.some((fallback) => fallback(name) !== value)
    );
  };
  const dropped = silent([...declared.keys()], says);
  if (dropped.size === 0) {
    return null;
  }
  const kept = lines.filter(
    (line) => !dropped.has(DECLARATION.exec(line)?.[1] ?? "")
  );
  return `${selectors}{\n  ${kept.join("\n  ")}\n}\n`;
}

/** {@link slimRule} for every rule of `svg`'s own `<style>`, a breath between rules. */
async function slimPseudoRules(
  svg: SVGSVGElement,
  defaults: UaDefaults,
  breathe: () => Promise<void>
) {
  const sheet = svg.querySelector(":scope > style");
  const text = sheet?.textContent;
  if (!(sheet && text)) {
    return;
  }
  const slimmed: (string | null)[] = [];
  for (const [, selectors, body] of text.matchAll(PSEUDO_RULE)) {
    slimmed.push(slimRule(svg, selectors, body, defaults));
    await breathe();
  }
  let next = 0;
  sheet.textContent = text.replace(PSEUDO_RULE, (whole) => {
    const rule = slimmed[next] ?? whole;
    next += 1;
    return rule;
  });
}

/** {@link slim} for each element child of `node`, whose own copy still stands as made. */
function slimChildren(node: Node, defaults: UaDefaults) {
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return;
  }
  const { style } = node as HTMLElement;
  for (const child of (node as Element).children) {
    slim(child, style ?? null, defaults);
  }
}

/**
 * What an `<svg>` part's copy carries of the page's computed style: what
 * changes how SVG paints a shape or sets its words. modern-screenshot draws an
 * `<svg>` root as it stands, never cloned or styled ("Skip processing for SVG
 * elements that don't have external resources to embed",
 * dom-to-foreign-object-svg.ts in 4.7.0), and that image holds none of the
 * page's stylesheet: a `fill: none` polyline drew as a black wedge, an 11px
 * sans label in the image's own serif. Our list.
 */
const SVG_STYLES = [
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-opacity",
  "opacity",
  "visibility",
  "display",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "letter-spacing",
  "text-anchor",
  "dominant-baseline",
  "color",
  "marker-start",
  "marker-mid",
  "marker-end",
];
/**
 * modern-screenshot's own test for an `<svg>` it clones and styles itself
 * rather than drawing it as it stands: one naming a resource to embed
 * (dom-to-foreign-object-svg.ts `SVG_EXTERNAL_RESOURCE_REGEX`, 4.7.0).
 */
const SVG_EMBEDS = /\bx?link:?href\s*=\s*["'](?!data:)[^"']+["']/iu;

/** A face's `font-weight` descriptor as the weights it covers: `100 900`, `500`, `bold`; NaN for any other word. */
const WEIGHT_WORDS: Record<string, number> = { normal: 400, bold: 700 };
const SPACES = /\s+/u;
const weightsOf = (descriptor: string): [number, number] => {
  const [from = 400, to = from] = descriptor
    .trim()
    .split(SPACES)
    .filter(Boolean)
    .map((word) => WEIGHT_WORDS[word] ?? Number(word));
  return [from, to];
};

/** A face's `unicode-range` descriptor as code point ranges (`U+0000-00FF, U+4??`); none for an empty one. */
const CODE_POINT_PREFIX = /^u\+/iu;
const WILDCARD = /\?/gu;
const rangesOf = (descriptor: string) =>
  descriptor
    .split(",")
    .map((part) => part.trim().replace(CODE_POINT_PREFIX, ""))
    .filter(Boolean)
    .map((part) => {
      const [low, high = low] = part.split("-");
      return [
        Number.parseInt(low.replace(WILDCARD, "0"), 16),
        Number.parseInt(high.replace(WILDCARD, "F"), 16),
      ] as const;
    });

/** What a part's words set in one family: its weights, styles (the first word) and code points. */
interface FamilyUse {
  points: Set<number>;
  styles: Set<string>;
  weights: Set<number>;
}

/** One of a page's `@font-face` rules and the address its `url()`s resolve against: its sheet's, else the document's. */
interface FaceRule {
  base: string;
  rule: CSSFontFaceRule;
}

/**
 * `doc`'s `@font-face` rules: its sheets' and adopted sheets', inside
 * `@import`, `@media`, `@supports` and `@layer` too. A sheet of another
 * origin (a font service's `<link>`, as Google Fonts') shows the page none of
 * its rules, so its text is fetched and read into a sheet of our own:
 * modern-screenshot's `embedWebFont` passes such a sheet over ("Error while
 * reading CSS rules", 4.7.0), and a design-graph page set in Atkinson
 * Hyperlegible from Google Fonts was pictured in the system's wider face, its
 * lines breaking anew. A sheet that can't be fetched is `failed`.
 */
async function faceRulesOf(
  doc: Document,
  failed: (message: string) => void
): Promise<FaceRule[]> {
  const view = doc.defaultView ?? window;
  const found: FaceRule[] = [];
  const reads: Promise<void>[] = [];
  const walk = (rules: CSSRuleList, base: string) => {
    for (const rule of rules) {
      // By name, not `instanceof`: a picture's page may be another window's.
      const kind = rule.constructor.name;
      if (kind === "CSSFontFaceRule") {
        found.push({ base, rule: rule as CSSFontFaceRule });
      } else if (kind === "CSSImportRule") {
        readSheet((rule as CSSImportRule).styleSheet);
      } else if ("cssRules" in rule) {
        walk((rule as CSSGroupingRule).cssRules, base);
      }
    }
  };
  const fetchSheet = async (href: string) => {
    const text = await once(sheetTexts, href, sheetTextOf);
    if (text === null) {
      failed(
        `A font of the mark's picture was not drawn: ${href} could not be read.`
      );
      return;
    }
    // A constructed sheet drops `@import` rules; a font service's sheet is faces alone.
    const sheet = new view.CSSStyleSheet();
    sheet.replaceSync(text);
    walk(sheet.cssRules, href);
  };
  function readSheet(sheet: CSSStyleSheet | null) {
    if (!sheet) {
      return;
    }
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      // Another origin's sheet: the browser reads none of its rules out.
      if (sheet.href) {
        reads.push(fetchSheet(sheet.href));
      }
      return;
    }
    walk(rules, sheet.href ?? doc.baseURI);
  }
  for (const sheet of [...doc.styleSheets, ...doc.adoptedStyleSheets]) {
    readSheet(sheet);
  }
  await Promise.all(reads);
  return found;
}

/** The file at `url` as a data URL, null when it can't be fetched. */
async function dataUrlOf(url: string): Promise<string | null> {
  const response = await fetch(url).catch(() => null);
  if (!response?.ok) {
    return null;
  }
  const blob = await response.blob();
  return await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

/** The text of the sheet at `href`, null when it can't be fetched. */
async function sheetTextOf(href: string): Promise<string | null> {
  const response = await fetch(href).catch(() => null);
  return response?.ok ? await response.text().catch(() => null) : null;
}

/**
 * Each font file's data URL, and each sheet of another origin's text, by
 * its address, fetched once while the overlay stands: a page's every picture
 * reads the same few. A font service's sheet varies by browser and is kept
 * by none (Google Fonts': `cache-control: private`, `vary: User-Agent`), so
 * WebKit fetched it anew for each picture, 150 ms of one. One that failed
 * is forgotten, so the next picture asks again.
 */
const fontFiles = new Map<string, Promise<string | null>>();
const sheetTexts = new Map<string, Promise<string | null>>();

function once(
  kept: Map<string, Promise<string | null>>,
  url: string,
  read: (url: string) => Promise<string | null>
): Promise<string | null> {
  let data = kept.get(url);
  if (!data) {
    data = read(url).then((got) => {
      if (got === null) {
        kept.delete(url);
      }
      return got;
    });
    kept.set(url, data);
  }
  return data;
}

/** A `src` descriptor's entries: commas outside parentheses. */
const SRC_ENTRIES = /,(?![^(]*\))/u;
const CSS_URL = /url\((["']?)([^"')]+)\1\)/u;

/**
 * `face` as one `@font-face` rule whose `src` is its `local()` entries and,
 * after those before it, its first `url()` entry's file as a data URL, the
 * browser's first pick (a face service lists woff2 first). A face of the
 * machine's alone is said as it stands: its descriptors are the page's (a
 * `size-adjust`, an `ascent-override`), and drawn without them its words run
 * to another width. "" when its file can't be fetched, `failed` hearing which.
 */
async function embedded(
  { base, rule }: FaceRule,
  failed: (message: string) => void
): Promise<string> {
  const entries = rule.style.getPropertyValue("src").split(SRC_ENTRIES);
  const first = entries.findIndex((one) => CSS_URL.test(one));
  const descriptors = Array.from({ length: rule.style.length }, (_, i) =>
    rule.style.item(i)
  )
    .filter((name) => name !== "src")
    .map((name) => `${name}: ${rule.style.getPropertyValue(name)};`)
    .join(" ");
  const said = (src: string[]) =>
    `@font-face { ${descriptors} src: ${src.map((one) => one.trim()).join(", ")}; }`;
  const url = CSS_URL.exec(entries[first] ?? "")?.[2];
  if (!url) {
    return said(entries);
  }
  const at = url.startsWith("data:") ? url : new URL(url, base).href;
  const data = at.startsWith("data:")
    ? at
    : await once(fontFiles, at, dataUrlOf);
  if (!data) {
    failed(
      `A font of the mark's picture was not drawn: ${at} could not be fetched.`
    );
    return "";
  }
  return said([
    ...entries.slice(0, first),
    entries[first].replace(CSS_URL, `url("${data}")`),
  ]);
}

/** Of `faces`, those a use of their family draws with: its style, then its weights, then its code points; a style or weight none covers keeps them all, as the browser's match falls to the nearest. */
function facesFor(faces: FaceRule[], use: FamilyUse) {
  const styled = faces.filter(({ rule }) =>
    use.styles.has(
      rule.style.getPropertyValue("font-style").split(" ")[0] || "normal"
    )
  );
  const byStyle = styled.length > 0 ? styled : faces;
  const weighted = byStyle.filter(({ rule }) => {
    const [from, to] = weightsOf(rule.style.getPropertyValue("font-weight"));
    return (
      Number.isNaN(from) ||
      [...use.weights].some((weight) => weight >= from && weight <= to)
    );
  });
  const byWeight = weighted.length > 0 ? weighted : byStyle;
  return byWeight.filter(({ rule }) => covers(rule, use.points));
}

/** Whether `rule`'s `unicode-range` holds any of `points` (an empty one holds them all). */
function covers(rule: CSSFontFaceRule, points: Iterable<number>) {
  const ranges = rangesOf(rule.style.getPropertyValue("unicode-range"));
  if (ranges.length === 0) {
    return true;
  }
  for (const point of points) {
    if (ranges.some(([low, high]) => point >= low && point <= high)) {
      return true;
    }
  }
  return false;
}

/** A computed `content`'s strings, their escapes read (`"\f101"`, an icon font's glyph); none for `none`, `normal` or a counter. */
const CONTENT_STRING = /"((?:[^"\\]|\\.)*)"/gu;
const CSS_ESCAPE = /\\(?:([\da-f]{1,6})\s?|(.))/giu;
const contentWords = (content: string) =>
  [...content.matchAll(CONTENT_STRING)]
    .map(([, text]) =>
      text.replace(CSS_ESCAPE, (_, hex: string | undefined, char: string) =>
        hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : char
      )
    )
    .join("");

const CONTROLS: ReadonlySet<string> = new Set(FORM_CONTROLS);

/** The words `one` draws itself and the style they are set in: its own text, a control's value or placeholder; then its `::before` and `::after` strings. */
function wordsOf(
  one: Element,
  view: Window
): { style: CSSStyleDeclaration; words: string }[] {
  let words = "";
  for (const node of one.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      words += node.textContent ?? "";
    }
  }
  if (CONTROLS.has(one.localName)) {
    const control = one as HTMLInputElement;
    words += `${control.value ?? ""}${control.placeholder ?? ""}`;
  }
  const found = [{ style: view.getComputedStyle(one), words }];
  for (const pseudo of ["::before", "::after"]) {
    const style = view.getComputedStyle(one, pseudo);
    found.push({ style, words: contentWords(style.content) });
  }
  return found.filter(({ words: said }) => said.trim());
}

/** `el` and every element inside it, into open shadow roots too, as the library clones them. */
function* within(el: Element): Generator<Element> {
  yield el;
  for (const child of el.shadowRoot?.children ?? []) {
    yield* within(child);
  }
  for (const child of el.children) {
    yield* within(child);
  }
}

/**
 * `words`, set in `style`, told into `uses`: each code point to the first
 * family in its `font-family` with a face of the page's whose
 * `unicode-range` holds it, beside the style and weight it is set in.
 */
function useWords(
  uses: Map<string, FamilyUse>,
  byFamily: Map<string, FaceRule[]>,
  style: CSSStyleDeclaration,
  words: string
) {
  const transform = style.getPropertyValue("text-transform");
  const said =
    { uppercase: words.toUpperCase(), lowercase: words.toLowerCase() }[
      transform
    ] ?? words;
  let left = new Set([...said].map((char) => char.codePointAt(0) ?? 0));
  for (const family of style.getPropertyValue("font-family").split(",")) {
    const key = familyKey(family);
    const faces = byFamily.get(key) ?? [];
    const taken = new Set(
      [...left].filter((point) =>
        faces.some(({ rule }) => covers(rule, [point]))
      )
    );
    if (taken.size === 0) {
      continue;
    }
    let use = uses.get(key);
    if (!use) {
      use = { points: new Set(), styles: new Set(), weights: new Set() };
      uses.set(key, use);
    }
    use.styles.add(style.getPropertyValue("font-style").split(" ")[0]);
    use.weights.add(Number(style.getPropertyValue("font-weight")));
    for (const point of taken) {
      use.points.add(point);
    }
    // A family of the machine's faces alone may not be on it: the next one may draw them.
    if (
      faces.some(({ rule }) => CSS_URL.test(rule.style.getPropertyValue("src")))
    ) {
      left = new Set([...left].filter((point) => !taken.has(point)));
    }
  }
}

/**
 * The `@font-face` rules the words drawn inside `el` set, each font file in
 * it a data URL: one `<style>`'s text, "" for none. A part's image is an SVG
 * document of its own, holding none of the page's sheets, so a face it lacks
 * falls to the system's, whose wider letters broke a line the page kept
 * whole. Only faces of the page's own families, and of those only the ones a
 * code point falls to: each character goes to the first family in its
 * `font-family` whose faces' `unicode-range` holds it, as the browser's
 * fallback does; then each family's faces by style, weight and range
 * ({@link facesFor}). A file that can't be fetched leaves its face out,
 * `failed` hearing which.
 */
async function facesOf(
  el: Element,
  view: Window,
  rules: FaceRule[],
  failed: (message: string) => void
): Promise<string> {
  if (rules.length === 0) {
    return "";
  }
  const byFamily = new Map<string, FaceRule[]>();
  for (const face of rules) {
    const key = familyKey(face.rule.style.getPropertyValue("font-family"));
    byFamily.set(key, [...(byFamily.get(key) ?? []), face]);
  }
  const uses = new Map<string, FamilyUse>();
  for (const one of within(el)) {
    for (const { style, words } of wordsOf(one, view)) {
      useWords(uses, byFamily, style, words);
    }
  }
  const chosen = [...uses].flatMap(([family, use]) =>
    facesFor(byFamily.get(family) ?? [], use)
  );
  const texts = await Promise.all(chosen.map((face) => embedded(face, failed)));
  return texts.filter(Boolean).join("\n");
}

/**
 * A picture's {@link facesOf}: the faces a part standing on an element sets,
 * of its own document's (a frame's document has its own sheets), each
 * document's rules read once, at its first part; none for a `thumbnail`,
 * which drops the page's web families instead ({@link dropWebFamilies}).
 */
function pictureFaces(
  thumbnail: boolean,
  failed: (message: string) => void
): (el: Element, view: Window) => Promise<string> {
  const read = new Map<Window, Promise<FaceRule[]>>();
  return async (el, view) => {
    if (thumbnail) {
      return "";
    }
    const rules = read.get(view) ?? faceRulesOf(view.document, failed);
    read.set(view, rules);
    return await facesOf(el, view, await rules, failed);
  };
}

/** A `<style>` of the SVG namespace holding `text`, for a part's image. */
const sheetOf = (doc: Document, text: string) => {
  const sheet = doc.createElementNS(SVG_NS, "style");
  sheet.textContent = text;
  return sheet;
};

/** How {@link partRoot} copies an `<svg>`: the page's window, its defaults, the slices, and a thumbnail's web families to drop. */
interface SvgCopying {
  breathe: () => Promise<void>;
  defaults: UaDefaults;
  view: Window;
  web: Set<string> | null;
}

/** {@link partRoot}'s styles: each element of `copy` says what its twin in the live `el` computes, as {@link partRoot} measures, a breath between elements. */
async function styleCopy(
  el: Element,
  copy: Element,
  styleOf: (one: Element) => CSSStyleDeclaration,
  { breathe, defaults, web }: SvgCopying
) {
  const copied = [copy, ...copy.querySelectorAll("*")];
  for (const [i, one] of [el, ...el.querySelectorAll("*")].entries()) {
    const style = styleOf(one);
    const parent = one === el ? null : one.parentElement;
    const fallback = defaults.of(one);
    const target = (copied[i] as SVGElement).style;
    for (const name of SVG_STYLES) {
      const value = style.getPropertyValue(name);
      const reached =
        parent && !NON_INHERITED.has(name)
          ? styleOf(parent).getPropertyValue(name)
          : fallback(name);
      if (value !== reached || one.hasAttribute(name)) {
        target.setProperty(name, value);
      }
    }
    dropWebFamilies(copied[i], web);
    await breathe();
  }
}

/**
 * The node a part standing on `el`, laid as `laid`, hands modern-screenshot.
 * An `<svg>` it would draw as it stands is a detached copy, placed in an
 * `<svg>` of the image's size, each of
 * whose elements (a `<marker>`'s in its `<defs>` too) says inline the
 * {@link SVG_STYLES} it computes on the page, and carries `faces`, the
 * `@font-face` rules its words set ({@link facesOf}); any other element is
 * itself. A value is said only where the copy would not come to it alone:
 * one the element sets by attribute always, else an inherited one unlike its
 * parent's, a non-inherited one (and the root's every one) unlike its tag's
 * default, as {@link slim} measures. A breath between elements. A part's
 * root is never a lone shape ({@link leftOut}).
 */
async function partRoot(
  el: Element,
  laid: Laid,
  faces: string,
  copying: SvgCopying
): Promise<Element> {
  if (
    !(el.namespaceURI === SVG_NS && el.localName === "svg") ||
    SVG_EMBEDS.test(el.innerHTML)
  ) {
    return el;
  }
  const { view } = copying;
  const copy = el.cloneNode(true) as SVGSVGElement;
  const computed = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (one: Element) => {
    let style = computed.get(one);
    if (!style) {
      style = view.getComputedStyle(one);
      computed.set(one, style);
    }
    return style;
  };
  await styleCopy(el, copy, styleOf, copying);
  const { h, image, left, top, w } = laid;
  for (const [name, value] of Object.entries({
    x: left,
    y: top,
    width: w,
    height: h,
  })) {
    copy.setAttribute(name, String(value));
    copy.style.setProperty(name, `${value}px`);
  }
  // What an `<svg>` inside another clips to its box, one in a page may not.
  copy.style.setProperty("overflow", styleOf(el).overflow);
  const doc = copy.ownerDocument;
  const holder = doc.createElementNS(SVG_NS, "svg");
  holder.setAttribute("width", String(image.w * density()));
  holder.setAttribute("height", String(image.h * density()));
  holder.setAttribute("viewBox", `0 0 ${image.w} ${image.h}`);
  if (faces) {
    holder.append(sheetOf(doc, faces));
  }
  holder.append(copy);
  return holder;
}

/** What holds a table's rows. */
const ROWED = new Set(["table", "thead", "tbody", "tfoot"]);
const isRow = (node: Node): node is HTMLTableRowElement =>
  (node as Element).localName === "tr";

/** Whether the picture's crop `shown` meets any cell of `row`, in `part` (its own box is one row's, and a cell may span more), or it is its table's first, whose collapsed border sets where the rows start. */
const rowShows = (row: HTMLTableRowElement, part: Part, shown: Box) =>
  row.closest("table")?.rows[0] === row ||
  [...row.cells].some((cell) => meets(part.boxOf(cell), shown));

/**
 * `copy`, of `live`, a table or a group of its rows, with a row in the place
 * of each run of rows left out ({@link takeTwin}), as tall as the run, so the
 * rows the crop shows stand where they do on the page, and a table of
 * thousands of rows costs the few it shows.
 */
function holdRows(live: Element, copy: Element, kept: ReadonlyMap<Node, Node>) {
  const rows = [...live.children].filter(isRow);
  if (
    live.localName === "table" &&
    [...(live as HTMLTableElement).rows].some((row) => !kept.has(row))
  ) {
    // Its rows have their heights; its own would share out what is left of it among them.
    const { style } = copy as HTMLElement;
    style.setProperty("height", "auto");
    style.removeProperty("block-size");
  }
  if (rows.every((row) => kept.has(row))) {
    return;
  }
  const copies = [...copy.children].filter(isRow);
  let run: DOMRect[] = [];
  const close = (before: Element | null) => {
    const last = run.at(-1);
    if (last) {
      const row = copy.ownerDocument.createElementNS(HTML_NS, "tr");
      row.setAttribute("style", `height:${last.bottom - run[0].top}px`);
      copy.insertBefore(row, before);
      run = [];
    }
  };
  for (const row of rows) {
    if (kept.has(row)) {
      close(copies.shift() ?? null);
    } else {
      run.push(row.getBoundingClientRect());
    }
  }
  close(null);
}

/**
 * Whether the library copies the live `node` into the copy of `part`, told
 * into `twins` when its copy will be heard: not one {@link SKIPPED}, nothing
 * inside an element whose box alone is drawn, no row of a table the crop
 * `shown` shows none of, and nothing of another document's. The library copies a frame as its document's root; the copy
 * stands there empty, and what the frame shows is drawn over it as parts of
 * its own (parts.ts).
 */
function takeTwin(node: Node, part: Part, twins: Node[], shown: Box) {
  if (part.kind === "box" || node.ownerDocument !== part.el.ownerDocument) {
    return false;
  }
  if (
    node.nodeType === Node.ELEMENT_NODE &&
    (node as Element).matches(SKIPPED)
  ) {
    return false;
  }
  if (isRow(node) && !rowShows(node, part, shown)) {
    return false;
  }
  if (node.nodeType !== Node.TEXT_NODE) {
    twins.push(node);
  }
  return true;
}

const PNG_PREFIX = /^data:image\/png;base64,/u;
/** What a picture never draws: the overlay's own UI and layers, and what has no box. */
const SKIPPED = [
  OVERLAY_TOP,
  "cawco-overlay",
  "svg[data-cawco-ink]",
  "svg[data-cawco-pins]",
  "cawco-pins",
  "[data-cawco-stand-ins]",
  ...UNSHOWN_ELEMENTS,
  "link",
  "meta",
].join(", ");
/**
 * Whether `el` is left out of a picture: one {@link SKIPPED}, or an `<svg>`
 * standing at `at` with an empty box, which draws nothing ("A value of zero
 * disables rendering of the element", SVG 1.1 struct.html, `width` and
 * `height`); walked into, its shapes would be parts, and the library draws a
 * lone shape bare.
 */
const leftOut = (el: Element, at: Box) =>
  el.matches(SKIPPED) ||
  (el.namespaceURI === SVG_NS &&
    el.localName === "svg" &&
    (at.w === 0 || at.h === 0));

/** The colour `view`'s document gives its canvas: its root's background, else its body's; null for none. */
const saidGround = (view: Window) => {
  const doc = view.document;
  for (const el of [doc.documentElement, doc.body]) {
    const colour = el ? view.getComputedStyle(el).backgroundColor : "";
    if (colour && !CLEAR.has(colour)) {
      return colour;
    }
  }
  return null;
};

/**
 * The page's canvas: the colour it gives it, else the browser's own in the
 * scheme the root draws in (`Canvas`, dark under a dark `color-scheme`), as
 * the page is painted on it.
 */
export const groundOf = (view: Window) =>
  saidGround(view) ?? canvasOf(view, view.document.documentElement);

/**
 * A frame's canvas: the colour its document gives it, else none, so what
 * stands under the frame shows through, unless the frame and its document
 * draw in two schemes: then the browser's own in the document's ("the
 * embedded document's canvas … opaque", css-color-adjust-1 2.4).
 */
const frameGround = (frame: Element, view: Window) => {
  const said = saidGround(view);
  if (said) {
    return said;
  }
  const own = canvasOf(view, view.document.documentElement);
  const outer = frame.ownerDocument.defaultView ?? window;
  return own === canvasOf(outer, frame) ? null : own;
};

/**
 * The browser's `Canvas` colour in the scheme `el`, in `view`, draws in, read
 * off a probe that takes its `color-scheme`; the probe stands for one
 * read and goes, inside `view`'s own overlay host when it has one (a mutation
 * there reaches none of the page's observers), else at its root.
 */
function canvasOf(view: Window, el: Element): string {
  const doc = view.document;
  const root = doc.documentElement;
  const probe = doc.createElement("i");
  probe.style.cssText = `all:initial;position:fixed;inline-size:0;block-size:0;visibility:hidden;color-scheme:${view.getComputedStyle(el).colorScheme};background-color:Canvas`;
  const host = doc.querySelector("cawco-overlay")?.shadowRoot ?? root;
  host.append(probe);
  const colour = view.getComputedStyle(probe).backgroundColor;
  probe.remove();
  return colour && !CLEAR.has(colour) ? colour : "#fff";
}

/** The person's ink as the ink layer draws it now, filled over the crop. */
function paintInk(ctx: CanvasRenderingContext2D) {
  for (const path of document.querySelectorAll<SVGPathElement>(
    "svg[data-cawco-ink] g[data-ink-group] path"
  )) {
    const d = path.getAttribute("d");
    // A path is drawn from its element's origin, its group moved to the element.
    const at = path.getCTM();
    if (d && at) {
      ctx.save();
      ctx.transform(at.a, at.b, at.c, at.d, at.e, at.f);
      ctx.fillStyle = path.getAttribute("fill") ?? "currentColor";
      ctx.fill(new Path2D(d));
      ctx.restore();
    }
  }
}

/** The crop `box` within the page's own extent. */
const onPage = (view: Window, box: Box): Box => {
  const root = view.document.documentElement;
  const right = Math.max(root.scrollWidth, view.innerWidth);
  const bottom = Math.max(root.scrollHeight, view.innerHeight);
  const x = Math.max(0, box.x);
  const y = Math.max(0, box.y);
  return {
    x,
    y,
    w: Math.max(1, Math.min(right, box.x + box.w) - x),
    h: Math.max(1, Math.min(bottom, box.y + box.h) - y),
  };
};

/** How a part is laid in an image of its own, in the part's px: its size, its place, the image's size and the picture's pixels each px of it gets. */
interface Laid {
  h: number;
  image: { h: number; w: number };
  k: number;
  left: number;
  top: number;
  w: number;
}

/** What the picture is of: the crop, in the page's px, and its canvas. */
interface Easel {
  box: Box;
  ctx: CanvasRenderingContext2D;
  scale: number;
}

/**
 * The screen's pixels to a px, which a part's copy is laid out at (`zoom`),
 * as the page is: a browser puts a line, a border and an edge on whole
 * pixels of the screen, half a px apart at 2, where an image's own px is
 * one pixel, and the copy's lines stood up to half a px off the page's.
 */
const density = () => window.devicePixelRatio || 1;

/** A count of pixels as px of an image `k` to one, that the library's `Math.floor(px * k)` counts back whole. */
const pxOf = (pixels: number, k: number) => (pixels + 1e-6) / k;

/**
 * `part` laid in its image, and the image put on the picture. A part that
 * only moves and scales is laid at its own fraction of a pixel and the image
 * is whole pixels of the picture, put on it one to one, so its lines and
 * edges land where the browser put them; the image is what of the part the
 * crop shows, with what it draws past its box ({@link BLEED}). One turned or
 * skewed is laid whole, and put on by its 2 by 2 about its centre, which a
 * transform keeps the drawn box's.
 */
function lay(
  part: Part,
  { box, ctx, scale }: Easel
): { laid: Laid; put: (image: HTMLCanvasElement) => void } {
  const { el, turn } = part;
  const { w, h } = laidOut(part);
  const spill =
    part.kind === "whole" &&
    part.view.getComputedStyle(el).overflow === "visible"
      ? { w: Math.max(w, el.scrollWidth), h: Math.max(h, el.scrollHeight) }
      : { w, h };
  if (turn.b === 0 && turn.c === 0 && turn.a > 0 && turn.a === turn.d) {
    const k = scale * turn.a;
    const x = (part.box.x - box.x) * scale;
    const y = (part.box.y - box.y) * scale;
    const bleed = BLEED * k;
    const from = {
      x: Math.floor(Math.max(0, x - bleed)),
      y: Math.floor(Math.max(0, y - bleed)),
    };
    const to = {
      x: Math.ceil(Math.min(ctx.canvas.width, x + spill.w * k + bleed)),
      y: Math.ceil(Math.min(ctx.canvas.height, y + spill.h * k + bleed)),
    };
    return {
      laid: {
        w,
        h,
        k,
        left: (x - from.x) / k,
        top: (y - from.y) / k,
        image: {
          w: pxOf(Math.max(1, to.x - from.x), k),
          h: pxOf(Math.max(1, to.y - from.y), k),
        },
      },
      put: (drawn) => {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(drawn, from.x, from.y);
      },
    };
  }
  const k =
    scale * Math.max(Math.hypot(turn.a, turn.b), Math.hypot(turn.c, turn.d));
  const image = {
    w: pxOf(Math.ceil((spill.w + 2 * BLEED) * k), k),
    h: pxOf(Math.ceil((spill.h + 2 * BLEED) * k), k),
  };
  return {
    laid: { w, h, k, left: BLEED, top: BLEED, image },
    put: (drawn) => {
      ctx.translate(part.box.x + part.box.w / 2, part.box.y + part.box.h / 2);
      ctx.transform(turn.a, turn.b, turn.c, turn.d, 0, 0);
      ctx.drawImage(drawn, -w / 2 - BLEED, -h / 2 - BLEED, image.w, image.h);
    },
  };
}

/** A root's `display` as its image sets it: a box of its own, never one in a line, whose strut would move it (css-display-3 2.7 "blockified"). */
const BLOCKED: Readonly<Record<string, string>> = {
  inline: "block",
  "inline-block": "block",
  "inline-flex": "flex",
  "inline-grid": "grid",
  "inline-table": "table",
};

/** The number `item`, a list's item, counts to, as its list counts it (HTML 4.4.8 "ordinal value"). */
const ordinalOf = (item: Element) => {
  const list = item.parentElement;
  if (list?.localName !== "ol") {
    return 0;
  }
  const items = [...list.children].filter(
    (child): child is HTMLLIElement => child.localName === "li"
  );
  const { reversed, start } = list as HTMLOListElement;
  const step = reversed ? -1 : 1;
  let at =
    (reversed && !list.hasAttribute("start") ? items.length : start) - step;
  for (const one of items) {
    at = one.hasAttribute("value") ? one.value : at + step;
    if (one === item) {
      break;
    }
  }
  return at;
};

/**
 * What a part's root says over its computed style, standing alone in its
 * image: its size as laid out, at its image's own place ({@link holdRoot}),
 * its transforms left to the image ({@link lay}), and the containing block of
 * what it holds. With no margin: the library deletes the root's copied
 * margins rather than zeroing them (copy-css-styles.ts in 4.7.0, its newest),
 * so a root `<p>` or `<h3>` took its tag's default 1em again and its line
 * drew 1em low. The library sets its `style` option on each part's root after
 * its copy (its `applyCssStyleWithOptions`), the workaround
 * github.com/qq15725/modern-screenshot/issues/174 names.
 */
function rootStyle({ el, item, view }: Part, { h, w }: Laid) {
  const style = view.getComputedStyle(el);
  const { display } = style;
  return {
    display: BLOCKED[display] ?? display,
    float: "none",
    height: `${h}px`,
    inset: "auto",
    // Copied beside the physical ones, and said after them.
    insetBlock: "auto",
    insetInline: "auto",
    margin: "0",
    position: "relative",
    rotate: "none",
    scale: "none",
    transform: "none",
    translate: "none",
    width: `${w}px`,
    ...(item || holdsMargins(style) ? { contain: "layout" } : {}),
    ...(display === "list-item"
      ? { counterSet: `list-item ${ordinalOf(el)}` }
      : {}),
  };
}

const FLOWS = new Set(["block", "list-item"]);

/** Whether an element in `style` keeps its children's margins inside it: a box that is no plain block, or a block formatting context (CSS 2.1 9.4.1, css-contain-2 3.3). An item of a flex or grid box is one too ({@link Part}). */
const holdsMargins = (style: CSSStyleDeclaration) =>
  !FLOWS.has(style.display) ||
  style.overflowX !== "visible" ||
  style.float !== "none" ||
  style.position === "absolute" ||
  style.position === "fixed" ||
  CONTAINED.test(style.contain);
const CONTAINED = /paint|layout|strict|content/u;

/**
 * The margin that stands out over `el`'s top from inside it: its first
 * child's, and that one's first child's, collapsed through it (CSS 2.1
 * 8.3.1). The page laid it outside `el`'s box; alone in an image, it would
 * push the box down.
 */
function marginOver(el: Element, view: Window): number {
  let over = 0;
  let under = 0;
  let at: Element | undefined = el;
  while (at) {
    const style = view.getComputedStyle(at);
    if (
      holdsMargins(style) ||
      Number.parseFloat(style.paddingTop) > 0 ||
      Number.parseFloat(style.borderTopWidth) > 0 ||
      ownText(at)
    ) {
      break;
    }
    at = [...at.children].find((child) => {
      const { display, float, position } = view.getComputedStyle(child);
      return (
        display !== "none" &&
        float === "none" &&
        position !== "absolute" &&
        position !== "fixed"
      );
    });
    if (at) {
      const { display, marginTop } = view.getComputedStyle(at);
      if (display.startsWith("inline")) {
        break;
      }
      const margin = Number.parseFloat(marginTop) || 0;
      over = Math.max(over, margin);
      under = Math.min(under, margin);
    }
  }
  return over + under;
}

/**
 * The root of `svg`'s copy put at its place in its image: in a block at
 * that place, by its margins, so the root is laid out at the fraction of a
 * pixel it has on the page; `over`, what its first child's margin pushes it
 * down ({@link marginOver}), taken off.
 */
function holdRoot(svg: SVGSVGElement, { left, top, w }: Laid, over: number) {
  const ground = svg.querySelector(":scope > foreignObject");
  const root = ground?.firstElementChild;
  if (!(ground && root)) {
    return;
  }
  const block = svg.ownerDocument.createElementNS(HTML_NS, "div");
  block.setAttribute(
    "style",
    `display:flow-root;zoom:${density()};width:${w}px;margin:${top - over}px 0 0 ${left}px`
  );
  block.append(root);
  ground.append(block);
}

/**
 * `copy`, of `live`, a scroller, showing a scrollbar only where `live` does:
 * one that takes room there. A copy whose lines come out a hair longer than
 * the page's overflowed and drew a bar the page never had, and a bar that
 * takes no room (a phone's, a Mac's) is drawn only while it scrolls.
 */
function holdBars(live: Element, copy: Element) {
  const { style } = copy as HTMLElement;
  const { clientHeight, clientWidth } = live;
  const { offsetHeight, offsetWidth } = live as HTMLElement;
  const of = (live.ownerDocument.defaultView ?? window).getComputedStyle(live);
  const px = (name: string) =>
    Number.parseFloat(of.getPropertyValue(`border-${name}-width`)) || 0;
  for (const [axis, bar] of [
    ["x", offsetHeight - clientHeight - px("top") - px("bottom")],
    ["y", offsetWidth - clientWidth - px("left") - px("right")],
  ] as const) {
    const name = `overflow-${axis}`;
    if (SCROLLS.has(style.getPropertyValue(name)) && bar < 1) {
      style.setProperty(name, "hidden");
    }
  }
}
const SCROLLS = new Set(["auto", "scroll"]);

/**
 * The copy of `live`, a box scrolled from its start whose insides are lines
 * (a `<pre>`), moved as its scroll moves it: its words are no element, so
 * what it holds goes into one block that is. Any other scrolled box is never
 * copied whole (parts.ts `Held`).
 */
function scrollLines(live: Element, copy: Element) {
  const { scrollLeft, scrollTop } = live;
  if (
    !(scrollLeft || scrollTop) ||
    WHOLE.has(live.localName) ||
    !holdsLines(live, live.ownerDocument.defaultView ?? window)
  ) {
    return;
  }
  const block = copy.ownerDocument.createElementNS(HTML_NS, "div");
  block.setAttribute(
    "style",
    `transform:translate(${-scrollLeft}px,${-scrollTop}px)`
  );
  block.append(...copy.childNodes);
  copy.append(block);
}

/**
 * A picture's parts, each drawn on `easel` as its place in the page has it:
 * clipped, faded, over what is painted before it. `close` lets go of the
 * frames the copies were made beside.
 */
function partDrawer(
  easel: Easel,
  failed: (message: string) => void,
  thumbnail: boolean
) {
  const { box, ctx } = easel;
  const home = document;
  const breathe = breather();
  const defaults = uaDefaults(home);
  const facesIn = pictureFaces(thumbnail, failed);
  const families = new Map<Window, Set<string>>();
  const webOf = (view: Window) => {
    if (!thumbnail) {
      return null;
    }
    const web = families.get(view) ?? webFamilies(view.document);
    families.set(view, web);
    return web;
  };
  // modern-screenshot's own sandbox (its `Context.sandbox`) is a frame it
  // gives a `srcdoc` and reads at once; a slice's task lets that navigation
  // land mid-clone, and the next default it reads finds a document with no
  // body yet ("Cannot read properties of null (reading 'appendChild')", the
  // heavy page's mark on Chromium). One written whole has its body from the
  // start, and one serves every document's context.
  let sandbox: HTMLIFrameElement | null = null;
  const contexts = new Map<
    Window,
    Awaited<ReturnType<typeof createContext<Element>>>
  >();
  // The part being drawn, how it is laid, and the faces it sets.
  let drawing: { faces: string; laid: Laid; part: Part } | null = null;
  // The live nodes whose copies are being made, the innermost last: the
  // library hands `filter` each live child before copying it and
  // `onCloneEachNode` each copy once its children are done, so the copy
  // heard is the last live node's (a text node's copy is never heard).
  const twins: Node[] = [];
  // What of each live element the library copies, in order, and each live node's copy once it is made.
  const taken = new Map<Node, Node[]>();
  const copyOf = new Map<Node, Node>();
  // The copies of frames, each heard first as its document's root.
  const framed = new WeakSet<Node>();
  /** `copy`, of the live element `el`, laid out and scrolled as `el` is. */
  const held = (el: Element, copy: Element) => {
    copyOf.set(el, copy);
    for (const [i, child] of (taken.get(el) ?? []).entries()) {
      copyOf.set(child, copy.childNodes[i]);
    }
    scrollLines(el, copy);
    holdBars(el, copy);
    if (ROWED.has(el.localName)) {
      holdRows(el, copy, copyOf);
    }
  };
  const heard = (node: Node, web: Set<string> | null) => {
    const last = twins.at(-1) as Element | undefined;
    if (
      last &&
      isFrame(last) &&
      !framed.has(node) &&
      (node as Element).localName === "html"
    ) {
      framed.add(node);
      return;
    }
    const live = twins.pop();
    if (framed.has(node)) {
      // A replaced element keeps its size in a line; a root element set in one has none.
      const { style } = node as HTMLElement;
      const display = style.getPropertyValue("display") || "inline";
      style.setProperty(
        "display",
        display === "inline" ? "inline-block" : display
      );
    }
    const el = live ?? (twins.length === 0 ? drawing?.part.el : undefined);
    if (el?.nodeType === Node.ELEMENT_NODE) {
      held(el as Element, node as Element);
    }
    dropWebFamilies(node, web);
    slimChildren(node, defaults);
  };
  const contextFor = async ({ el, view }: Part) => {
    let context = contexts.get(view);
    if (context) {
      return context;
    }
    const web = webOf(view);
    context = await createContext(el, {
      // Each node's children are copied before it: its own copy stands as
      // made while theirs are slimmed, and the part's root is slimmed last.
      onCloneEachNode: (node) => {
        heard(node, web);
        return breathe();
      },
      onCloneNode: (root) => {
        if (root.nodeType === Node.ELEMENT_NODE) {
          slim(root as Element, null, defaults);
        }
        if (drawing?.part.kind === "whole") {
          holdLines(drawing.part.el, view, copyOf);
        }
      },
      // The copied pseudo-elements' rules, before the SVG is serialized.
      // The image the library draws the part from is made in the SVG's
      // own document (its `createImage(dataUrl, svg.ownerDocument)`) and
      // awaited by its `load` listener. WebKit delivers no event to a
      // listener on a node of a document with scripts off, whoever added
      // it: the image loads (`complete`) and its `load` is never heard,
      // so the part waited out the library's 30 s bound (files-panel 32).
      // Adopted into this page's document, the image is made here, where
      // its `load` is heard.
      onCreateForeignObjectSvg: async (svg) => {
        await slimPseudoRules(svg, defaults, breathe);
        if (drawing) {
          const { faces, laid, part } = drawing;
          holdRoot(
            svg,
            laid,
            part.kind === "whole" && !part.item
              ? marginOver(part.el, part.view)
              : 0
          );
          // After the slimming, which reads the library's own sheet, the first.
          if (faces) {
            svg.append(sheetOf(svg.ownerDocument, faces));
          }
        }
        if (svg.ownerDocument !== home) {
          home.adoptNode(svg);
        }
      },
      // By node type, not `instanceof`: a copy's nodes are another window's.
      filter: (node) => {
        const takes = !!drawing && takeTwin(node, drawing.part, twins, box);
        if (takes) {
          // Pushed on `twins` itself when its copy will be heard; a text's never is.
          const parent =
            twins.at(node.nodeType === Node.TEXT_NODE ? -1 : -2) ??
            drawing?.part.el;
          if (parent) {
            taken.set(parent, [...(taken.get(parent) ?? []), node]);
          }
        }
        return takes;
      },
      // The parts' faces are ours ({@link facesOf}), a thumbnail's none:
      // the library's reads no sheet of another origin, and embeds every
      // face of a family any part so far has used into each part after it.
      font: false,
      ...(thumbnail
        ? {
            features: { copyScrollbar: false },
            includeStyleProperties: THUMBNAIL_STYLES,
          }
        : { includeStyleProperties: computedNames(view) }),
    });
    sandbox ??= blankFrame(home);
    context.sandbox = sandbox;
    contexts.set(view, context);
    return context;
  };
  const imageOf = async (part: Part, laid: Laid) => {
    const context = await contextFor(part);
    const faces = await facesIn(part.el, part.view);
    drawing = { faces, laid, part };
    twins.length = 0;
    taken.clear();
    copyOf.clear();
    context.scale = laid.k / density();
    context.width = laid.image.w * density();
    context.height = laid.image.h * density();
    context.style = rootStyle(part, laid);
    context.node = await partRoot(part.el, laid, faces, {
      breathe,
      defaults,
      view: part.view,
      web: webOf(part.view),
    });
    return await domToCanvas(context);
  };
  return {
    draw: async (part: Part) => {
      const { alpha, clip, colour } = part;
      const { laid, put } = lay(part, easel);
      const image = part.kind === "ground" ? null : await imageOf(part, laid);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (clip) {
        ctx.beginPath();
        ctx.rect(clip.x, clip.y, clip.w, clip.h);
        ctx.clip();
      }
      if (image) {
        put(image);
      } else if (colour) {
        ctx.fillStyle = colour;
        ctx.fillRect(part.box.x, part.box.y, part.box.w, part.box.h);
      }
      ctx.restore();
    },
    close: () => {
      defaults.close();
      for (const context of contexts.values()) {
        destroyContext(context);
      }
      sandbox?.remove();
    },
  };
}

/** What {@link drawParts} draws the parts of, and how. */
interface Drawing {
  /** The one element the picture is of (parts.ts `Asked`), on no ground. */
  alone?: Element;
  thumbnail: boolean;
}

/**
 * What the crop `box` shows, drawn part by part on a canvas `scale` pixels
 * to one of the page's: the one path of every picture. `missed` counts the
 * parts that could not be drawn, `failed` hearing why; null where the
 * browser gives no canvas.
 */
async function drawParts(
  view: Window,
  box: Box,
  scale: number,
  { alone, thumbnail }: Drawing,
  failed: (message: string) => void
): Promise<{ ctx: CanvasRenderingContext2D; missed: number } | null> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(box.w * scale));
  canvas.height = Math.max(1, Math.round(box.h * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    failed("The browser gave no canvas to draw the picture on.");
    return null;
  }
  ctx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
  if (!alone) {
    ctx.fillStyle = groundOf(view);
    ctx.fillRect(box.x, box.y, box.w, box.h);
  }
  const parts = partsIn(view, box, {
    alone,
    groundOf: frameGround,
    leftOut,
    most: thumbnail ? THUMBNAIL_PARTS : Number.POSITIVE_INFINITY,
    scale,
  });
  const drawer = partDrawer({ box, ctx, scale }, failed, thumbnail);
  let missed = 0;
  try {
    for (const part of parts) {
      try {
        await drawer.draw(part);
      } catch (reason) {
        missed += 1;
        failed(
          `A part of the picture was not drawn: ${reason instanceof Error ? reason.message : String(reason)}`
        );
      }
    }
  } finally {
    drawer.close();
  }
  return { ctx, missed };
}

/**
 * `el` alone, at its real size and the screen's density up to 2, on a clear
 * ground: its base64 PNG and its size, whole px. Null when it has no box or
 * could not be drawn whole.
 */
export async function elementPicture(
  el: Element
): Promise<{ h: number; png: string; w: number } | null> {
  const at = pageBox(el);
  if (at.w < 1 || at.h < 1) {
    return null;
  }
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const box = {
    x: Math.floor(at.x * scale) / scale,
    y: Math.floor(at.y * scale) / scale,
    w: Math.ceil(at.w),
    h: Math.ceil(at.h),
  };
  const drawn = await drawParts(
    el.ownerDocument.defaultView ?? window,
    box,
    scale,
    { alone: el, thumbnail: false },
    () => undefined
  );
  const png = drawn?.missed === 0 ? pngOf(drawn.ctx, false) : null;
  return png ? { png, w: box.w, h: box.h } : null;
}

/**
 * The page cropped to `box` (the page's px) with the person's ink, as a
 * base64 PNG of at most `area` pixels; null when nothing could be drawn,
 * `failed` hearing why. A `thumbnail` is drawn for a glance:
 * its parts carry {@link THUMBNAIL_STYLES} alone and no scrollbar styles
 * (each part's SVG stays small, and decoding it runs on the page's thread:
 * "the last step, decoding the svg+xml into an image, can't be done in a Web
 * Worker… the bigger it is, the longer the decode", modern-screenshot's
 * maintainer, github.com/qq15725/modern-screenshot/issues/18), and the
 * system's faces for the page's web fonts ({@link dropWebFamilies}). Any
 * other picture's every part carries all of its computed style and the
 * page's own faces its words set ({@link facesOf}), so what it shows is laid
 * out as the person saw it. Either's lines break where the page's do
 * (lines.ts).
 * Every picture's clone runs in slices ({@link breather}), so the page's
 * thread, and on WebKit the dashboard's, is never held for the whole of it,
 * and says no tag's default over again ({@link slim}).
 */
export async function cropPicture(
  wanted: Box,
  failed: (message: string) => void,
  { area, thumbnail }: { area: number; thumbnail: boolean } = {
    area: PICTURE_AREA,
    thumbnail: false,
  }
): Promise<string | null> {
  const view = window;
  const asked = onPage(view, wanted);
  // @limit measured: 2 is a retina screen's device pixel ratio; a picture drawn above it costs 4 times the pixels for no sharper look
  const scale = Math.min(
    2,
    view.devicePixelRatio || 1,
    Math.sqrt(area / (asked.w * asked.h))
  );
  // From a whole pixel of the picture, so what the page has on its pixels is on the picture's.
  const box = {
    ...asked,
    x: Math.round(asked.x * scale) / scale,
    y: Math.round(asked.y * scale) / scale,
  };
  const drawn = await drawParts(view, box, scale, { thumbnail }, failed);
  if (!drawn) {
    return null;
  }
  paintInk(drawn.ctx);
  return pngOf(drawn.ctx, thumbnail);
}

/**
 * The canvas as base64 PNG. A thumbnail that is one colour drew nothing of
 * the page but its ground (an app behind a port that has not painted yet,
 * or every part refused): it is no picture (null), and its card stands as
 * its kind's glyph rather than an empty box. Nothing is heard: the page is
 * not at fault.
 */
function pngOf(
  ctx: CanvasRenderingContext2D,
  thumbnail: boolean
): string | null {
  const { canvas } = ctx;
  if (thumbnail) {
    const pixels = new Uint32Array(
      ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer
    );
    const [first] = pixels;
    if (pixels.every((pixel) => pixel === first)) {
      return null;
    }
  }
  const png = canvas.toDataURL("image/png");
  return PNG_PREFIX.test(png) ? png.replace(PNG_PREFIX, "") : null;
}
