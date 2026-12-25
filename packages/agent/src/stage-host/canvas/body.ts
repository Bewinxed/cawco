/**
 * A story's body, the element it mounts into, dressed and sized by the one
 * rule every page that mounts a story follows: the canvas page
 * (runtime.ts) and a build's own entry (mount.ts).
 */

import {
  directionKey,
  type Interaction,
  type Scheme,
  type Story,
} from "@cawco/core/stage";
import { SCREEN_UNITS } from "./screen";

/**
 * A story's body and the frame round it, wherever it mounts: the body's
 * floor; and a frame as wide as its body, grown on each side round what its
 * story shows past it (layers.ts `holdLayers`), cut to its
 * crop where its story names one (ink.ts `holdCrop`).
 */
export const STORY_CSS = `.cawco-frame-body { position: relative; min-inline-size: 24px; min-block-size: 16px; }
.cawco-column-frame { position: relative; box-sizing: content-box; padding-block: var(--layers-top, 0px) var(--layers-bottom, 0px);
  padding-inline: var(--layers-left, 0px) var(--layers-right, 0px); }`;

/**
 * A document stories draw in (a width's document, frame-doc.ts; a build's
 * own page, preview-page.ts): no margin, and no scroll of its own (its
 * viewport is as tall as what it draws), so a wheel or a finger on it
 * scrolls the page holding it, whatever the project's root does with its
 * overscroll (CawCo's holds its own); its root and body as tall as the
 * viewport, never as what they hold, so a drawing mounting resizes neither
 * (an app's observer of the root, as the dashboard's `deliverWithRoot` is,
 * delivered it again in the same frame and the browser held it back:
 * "ResizeObserver loop completed with undelivered notifications" at every
 * mount); and its drawings one under another from its top, in by what the one
 * the design graph stands there paints over and before itself (layers.ts
 * `holdLayers`).
 */
export const DOCUMENT_CSS = `${SCREEN_UNITS}
html.cawco-frame-page, html.cawco-frame-page body { margin: 0; block-size: 100%; }
html.cawco-frame-page { overflow: hidden; overscroll-behavior: auto; }
#cawco-frame { display: flex; flex-direction: column; align-items: flex-start;
  padding-block-start: var(--layers-top, 0px); padding-inline: var(--layers-left, 0px) var(--layers-right, 0px); }`;

/**
 * What the canvas page sets at the head of each width's document, ahead of
 * the project's sheets: the document, its stories' bodies, and a probe held
 * still while its values are read (rig.ts `probe`): no keyframes run and no
 * transition starts in it. A list of the drawing's at its end hands a wheel
 * or a finger on to the page, though its own style keeps it (a kit's
 * `overscroll-behavior: contain`, which holds it with nothing to scroll
 * too): a screen as tall as its window is brought clear of the panel's
 * tools by a scroll begun anywhere on it.
 */
export const FRAME_CSS = `
${DOCUMENT_CSS}
${STORY_CSS}
html.cawco-frame-page body * { overscroll-behavior-y: auto !important; }
.cawco-held, .cawco-held *, .cawco-held *::before, .cawco-held *::after {
  animation-name: none !important; transition-property: none !important; }
`;

declare const STORY_BODY: unique symbol;
/** An element a story mounts into, made by the document it stands in: {@link storyBody} alone makes one. */
export type StoryBody = HTMLElement & { readonly [STORY_BODY]: true };

/**
 * A body for a story, made by `doc`, the document it is to stand in. One
 * the page made and moved there stays an instance of the page's classes,
 * and hands every child first read through it out as one too: the story's
 * own `el instanceof HTMLElement` then answers false (core realm.ts).
 */
export function storyBody(doc: Document): StoryBody {
  const body = doc.createElement("div");
  body.className = "cawco-frame-body";
  return body as HTMLElement as StoryBody;
}

/** A drawing's body, made by `doc`: a {@link storyBody} the page's rules and the overlay know for the one a person sees. */
export function drawingBody(doc: Document): StoryBody {
  const body = storyBody(doc);
  body.classList.add("cawco-stage-drawing");
  body.toggleAttribute("data-stage-drawing", true);
  return body;
}

/** The project's page background and ink, which a body stands on under its own scheme. */
export interface BodyGround {
  background: string;
  color: string;
}

const BODY_RULE = /(^|,)\s*(body|html|:root)\s*(,|$)/u;

/** The project's page background and ink, as its body's rules in `sheets` write them; another origin's sheet is not read. */
export function bodyGroundIn(sheets: Iterable<CSSStyleSheet>): BodyGround {
  let background = "";
  let color = "";
  const visit = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (
        "selectorText" in rule &&
        "style" in rule &&
        BODY_RULE.test(String(rule.selectorText))
      ) {
        const { style } = rule as CSSStyleRule;
        background =
          style.getPropertyValue("background-color") ||
          style.getPropertyValue("background") ||
          background;
        color = style.getPropertyValue("color") || color;
      } else if ("cssRules" in rule && !("selectorText" in rule)) {
        visit((rule as CSSGroupingRule).cssRules);
      }
    }
  };
  for (const sheet of sheets) {
    try {
      visit(sheet.cssRules);
    } catch {
      // cross-origin: not read
    }
  }
  return { background: background || "Canvas", color: color || "CanvasText" };
}

/** The properties of text and of pointing that an element takes from what holds it, but its line height ({@link standInBody}) and its ink and scheme ({@link wearScheme}). */
const TAKEN = [
  "accent-color",
  "caret-color",
  "cursor",
  "direction",
  "font-family",
  "font-feature-settings",
  "font-kerning",
  "font-optical-sizing",
  "font-size",
  "font-stretch",
  "font-style",
  "font-variant",
  "font-variation-settings",
  "font-weight",
  "hyphens",
  "letter-spacing",
  "line-break",
  "list-style-position",
  "list-style-type",
  "overflow-wrap",
  "pointer-events",
  "quotes",
  "scrollbar-color",
  "tab-size",
  "text-align",
  "text-indent",
  "text-rendering",
  "text-shadow",
  "text-transform",
  "text-wrap",
  "white-space",
  "word-break",
  "word-spacing",
  "-webkit-font-smoothing",
  "-webkit-tap-highlight-color",
  "-webkit-text-size-adjust",
];

/**
 * Element `el`, slotted into a tree of its page's (a decision page's card),
 * given what an element standing in the page's body takes from it: a slot
 * hands it the card's text instead. A line height written as a number is
 * kept as one, told by the height a text twice the size stands at.
 */
export function standInBody(el: HTMLElement): void {
  const doc = el.ownerDocument;
  const probe = doc.createElement("div");
  doc.body.append(probe);
  const style = getComputedStyle(probe);
  for (const name of TAKEN) {
    el.style.setProperty(name, style.getPropertyValue(name));
  }
  const { lineHeight } = style;
  const size = Number.parseFloat(style.fontSize);
  const tall = Number.parseFloat(lineHeight);
  probe.style.fontSize = `${size * 2}px`;
  const ofItsText =
    Math.abs(Number.parseFloat(style.lineHeight) - tall * 2) < 1;
  el.style.lineHeight = ofItsText ? String(tall / size) : lineHeight;
  probe.remove();
}

/** Body `body` drawn in `scheme`, on the project's own `ground`. */
export function wearScheme(
  body: HTMLElement,
  scheme: Scheme,
  ground: BodyGround
): void {
  body.style.colorScheme = scheme;
  body.dataset.theme = scheme;
  body.classList.toggle("dark", scheme === "dark");
  body.style.backgroundColor = ground.background;
  body.style.color = ground.color;
}

/** Whether a body holds nothing with a height: its content measured with the body's floor let go. */
export function heightless(body: HTMLElement): boolean {
  const { blockSize, minBlockSize } = body.style;
  body.style.blockSize = "";
  body.style.minBlockSize = "0px";
  const height = body.offsetHeight;
  body.style.blockSize = blockSize;
  body.style.minBlockSize = minBlockSize;
  return height === 0;
}

/** A story as its body is marked: its states file, its place in it, and the state it is drawn in. */
export interface BodyMarks {
  /** The args a design's direction sets over it: a pin made on it names that direction. */
  args?: Record<string, unknown> | undefined;
  file: string;
  interaction: Interaction;
  scheme: Scheme | "page";
  story: Pick<Story, "column" | "line" | "name">;
  variant?: unknown;
  /** The width it is drawn at, px; null where it has none. */
  width: number | null;
}

/** Body `body` marked with what it draws, read by the overlay's pins (page.ts `sheetChain`) and the probe kit. */
export function markBody(body: HTMLElement, of: BodyMarks): void {
  const { args, file, interaction, scheme, story, variant, width } = of;
  const set = (name: string, value: string | null) => {
    if (value === null) {
      delete body.dataset[name];
    } else {
      body.dataset[name] = value;
    }
  };
  set("cawcoStory", story.name);
  set("cawcoFile", file);
  set("cawcoSource", `${file}:${story.line}:${story.column}`);
  set("cawcoInteraction", interaction);
  set("cawcoScheme", scheme);
  set("cawcoWidth", width === null ? null : String(width));
  set("cawcoVariant", variant ? JSON.stringify(variant) : null);
  set("cawcoDirection", args ? directionKey({ file, args }) : null);
}
