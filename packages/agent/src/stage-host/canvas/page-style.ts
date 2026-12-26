/**
 * The canvas page's own style (design graph §2): the page drawn on
 * CawCo's tokens (DESIGN.md), scoped to its own root so the project's CSS
 * never reaches it, its rules on classes no project writes: the stage
 * (stage.ts) and its rings, a section that didn't load, the
 * skeleton while one is on its way, the rig. The design graph's controls (the Animation face, the
 * agent's dials) are the panel's, never this page's.
 */

import { EMPTY_CSS } from "@cawco/preview/empty-page";

/** What the page keeps below a drawing at its own window, px (the stage's gutter at its foot; its top is the screen's, the head floating over it): a width's document at that window stands as tall as the window less it (runtime.ts `sizeFrame`). None on a page that keeps none. */
export const WINDOW_INSET = "--cawco-window-inset";

/** The page's own rules: the page, a section that didn't load, the skeleton, the rig, the stage and its rings. */
const PAGE_CSS = `${EMPTY_CSS}
/* How far past its sides a drawing's ink stands before the frame cuts it, as one length: Chrome takes overflow-clip-margin
   as a bare length alone and drops a calc() (computed 0px, so every ring on a drawing's sides was cut). Registered, it
   computes the token sum to px on the frame, and the margin reads that px. */
@property --stage-ink-reach { syntax: "<length>"; inherits: false; initial-value: 0px; }
html.cawco-canvas-page { color-scheme: light dark; }
html.cawco-canvas-page[data-theme="light"] { color-scheme: light; }
html.cawco-canvas-page[data-theme="dark"] { color-scheme: dark; }
/* Something on its way (DESIGN.md's Real Wait Rule): nothing until the wait has lasted the grace, then what stands for it,
   holding its room from the first, so nothing moves. */
.cawco-waiting { animation: cawco-wait 1ms var(--duration-loop) both; }
/* The skeleton recipe: a surface-hover block, pulsing down to 0.5 and back once a --duration-loop on
   ease-in-out (transitions.dev Skeleton loader and reveal), still without motion. */
.cawco-stand-in-body { inline-size: calc(var(--spacing) * 60); max-inline-size: 100vw; block-size: calc(var(--spacing) * 24);
  border-radius: var(--radius-sm); background: var(--color-ui); }
@media (prefers-reduced-motion: no-preference) {
  .cawco-waiting { animation-duration: var(--duration-base); animation-timing-function: var(--ease-out); }
  .cawco-stand-in-body { animation: cawco-pulse var(--duration-loop) var(--ease-in-out) infinite; }
}
@keyframes cawco-wait { from { opacity: 0; } }
@keyframes cawco-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
/* A width's document (frame-doc.ts): a viewport as wide as its width and as tall as its screen, which the mode sizes
   (runtime.ts \`sizeFrame\`), and as big as what its drawing paints past that (layers.ts \`holdLayers\`); its document's own page drawn in it, no border of its own. */
.cawco-width-frame { display: block; box-sizing: content-box; inline-size: max(var(--view-w, 100%), var(--drawn-w, 0px)); block-size: max(var(--view-h, 100dvh), var(--drawn-h, 0px));
  border: 0; margin: 0; padding: 0; background: transparent; }
/* One opened behind the frame it is to take the place of (frame-doc.ts \`openFrame\`): laid out over it, unseen, so it moves nothing. */
.cawco-width-frame[data-behind] { position: absolute; inset-block-start: 0; inset-inline-start: 0; visibility: hidden; pointer-events: none; }
/* The rig's width's document (rig.ts): a viewport like any other, laid out and drawn where nobody sees it, under the page,
   so its frames come and its loops run as a drawing's in view do. */
.cawco-rig { position: fixed; inset-block-start: 0; inset-inline-start: 0; z-index: -1; opacity: 0; pointer-events: none; }

/* The stage (stage.ts): the component on the page it lives on, the page's gutter round it (the head's inset in the panel),
   the page itself the scroller, never scaled. Beside the drawing the gutter gives way to it (stage.ts sets --stage-gutter):
   a 1440 drawing in a 1440 window stands edge to edge, and the page never scrolls sideways for a gutter. A drawing wider
   than the page scrolls sideways. No scrollbar's gutter stands empty beside the drawing (the preview proxy's floor keeps
   one): a strip of the panel showed through it. Its ground is the drawing's (stage.ts sets --stage-ground), so the room under
   the head, the gutter and the edge's fade never frame a drawing in another colour; the page's own where it paints none.
   It keeps its scroll sideways alone, from the browser's own swipe back: kept down too, WebKit gave it no wheel begun over the
   drawing, whose document is a frame of its own, and the panel round it scrolls nothing past its end. */
html.cawco-stage-page { overflow: auto; overscroll-behavior: contain auto; scrollbar-gutter: auto;
  background: var(--stage-ground, var(--color-bg));
  scroll-padding-block-start: var(--stage-room, 0px);
  /* Where a drawing's top stands on the page: the column's padding over it, the head's room in it. */
  --stage-top: calc(var(--spacing-groups) + var(--stage-room, 0px));
  /* What the column keeps below a drawing whose screen is the window's (runtime.ts \`sizeFrame\`, the design graph's Adapt): its
     gutter alone. The window's top is the screen's too, the head floating over it as a bar over a screen, so an h-dvh app
     stands from the window's top, as tall as the window less the gutter at its foot, and reads the head's room as its top
     inset (--stage-room, stage.ts), the way a page reads a safe area's. */
  ${WINDOW_INSET}: var(--spacing-groups); }
/* The stage's floating head (the panel's StagePane) over the page's top: the column pads its top by its room (--stage-room,
   said by the panel), so the drawing at rest stands clear of it and scrolls beneath it, and the scroll edge effect under it
   blurs and fades what scrolls there into the page's ground, clear at rest (DESIGN.md, The Title Bars Follow Liquid Glass Rule). */
html.cawco-stage-page::before { content: ""; position: fixed; inset-inline: 0; inset-block-start: 0; z-index: 2147483000;
  block-size: var(--stage-room, 0px); pointer-events: none; opacity: 0;
  background: linear-gradient(to bottom, var(--stage-ground, var(--color-bg)) 40%, transparent);
  backdrop-filter: blur(var(--spacing-items)); mask-image: linear-gradient(to bottom, black 50%, transparent);
  transition: opacity var(--duration-fast, 150ms) ease-out; }
html.cawco-stage-page.cawco-stage-scrolled::before { opacity: 1; }
/* The page's body is the query container a drawing at the page's own window sizes itself by (runtime.ts sizeBody, Adapt):
   \`100cqi\` is the window's width inside its scroller's gutters, answered by the browser in the layout that resizes the window. */
html.cawco-stage-page body { margin: 0; min-block-size: 100%; container-type: inline-size; }
html.cawco-stage-page .cawco-canvas { display: flex; flex-direction: column; align-items: flex-start; gap: var(--spacing-items);
  box-sizing: border-box; inline-size: max-content; min-inline-size: 100%; min-block-size: 100dvh;
  padding: var(--stage-top) var(--stage-gutter, var(--spacing-groups)) var(--spacing-groups); }
/* A whole screen at the page's own window (stage.ts \`screenKey\`: a drawing as tall as its screen under Adapt) stands from the
   window's top, under the head, and scrolls inside itself beneath it; any other drawing stands under the column's padding,
   clear of the head, its inset none: the head's room is a drawing's to keep clear only where it stands under it. */
html.cawco-stage-page.cawco-stage-screen .cawco-canvas { padding-block-start: 0; }
/* What stands where a design couldn't be drawn (fault.ts) is no drawing of any width: whatever the last drawing left the column
   (a screen's top under the head, a window's width with no gutter), it stands clear of the head inside the page's gutter. */
html.cawco-stage-page .cawco-canvas:has(> [data-slot="empty"]) { padding: var(--stage-top) var(--spacing-groups) var(--spacing-groups); }
.cawco-canvas > [data-slot="empty"] { scroll-margin-block-start: var(--spacing-groups); inline-size: calc(100cqi - 2 * var(--spacing-groups)); }
/* The drawing: its width's document laid out at its width and as tall as its screen, shown at its own width and as tall as it
   and the layers its story opened stand (stage.ts \`laid\`, layers.ts \`holdLayers\`): no paper stands beside a component held to
   its measure, and a popover stands whole where its kit placed it. Its height held while the next drawing mounts, so the page's
   scroll stays where it stood. What spills past its sides is cut, but no nearer than a popover's shadow reaches (DESIGN.md,
   Shadows: the overlay's 48px blur): cut at the gutter, a popover's shadow stood as a grey box beside it, its hard sides
   running down past its foot. */
.cawco-stage-frame { position: relative; inline-size: calc(var(--layers-left, 0px) + var(--frame-w) + var(--layers-right, 0px));
  max-inline-size: var(--frame-most, none);
  block-size: max(var(--held-h, 0px), var(--against-h, 0px), calc(var(--layers-top, 0px) + var(--frame-h, 0px) + var(--layers-bottom, 0px)));
  --stage-ink-reach: calc(2 * var(--spacing-sections)); overflow: clip; overflow-clip-margin: var(--stage-ink-reach); }
.cawco-stage-frame[hidden] { display: none; }
/* A press on another states file (stage.ts \`reach\`): the drawing that stood is the wait's stand-in at once, dimmed and
   pulsing as the skeleton recipe does, until the next one mounts in its place. */
.cawco-stage-frame[data-arriving] > .cawco-width-frame { opacity: 0.5; pointer-events: none; }
@media (prefers-reduced-motion: no-preference) {
  .cawco-stage-frame[data-arriving] > .cawco-width-frame { animation: cawco-pulse var(--duration-loop) var(--ease-in-out) infinite; }
}
/* Another states file cross-fading into the drawing's frame (stage.ts \`crossFade\`): the browser's pictures of the two. */
::view-transition-old(cawco-stage-drawing), ::view-transition-new(cawco-stage-drawing) {
  animation-duration: var(--duration-base, 200ms); animation-timing-function: var(--ease-in-out, ease-in-out); }
/* Compare (stage.ts compare): the hub's picture of the state compared with, laid hidden under the drawing at its width; side
   by side it stands the gap past it, and flipped it stands in its place, each drawing's corner on the other's (stage.ts
   \`arrange\` says how far in its own stands). Placed by the left edge, as the boxes its rings are read in are. */
.cawco-stage-against { position: absolute; inset-block-start: var(--against-y, 0px); left: var(--against-x, 0px); max-inline-size: none; visibility: hidden; pointer-events: none; }
.cawco-stage-frame.cawco-stage-beside { max-inline-size: none;
  inline-size: calc(var(--frame-w) + var(--spacing-groups) + max(var(--layers-left, 0px) + var(--frame-w) + var(--layers-right, 0px), var(--against-x, 0px) + var(--against-w, 0px))); }
.cawco-stage-beside > .cawco-stage-against { left: calc(var(--against-x, 0px) + var(--frame-w) + var(--spacing-groups)); visibility: visible; }
.cawco-stage-flipped > .cawco-stage-against { visibility: visible; }
.cawco-stage-flipped > .cawco-width-frame { visibility: hidden; }
/* Side by side, each drawing named over its own column. */
.cawco-stage-names { display: flex; gap: var(--spacing-groups); font: var(--font-weight-normal) var(--text-sm) / var(--leading-sm) var(--font-sans); color: var(--color-tx-2); }
.cawco-stage-names[hidden] { display: none; }
.cawco-stage-names > span { inline-size: var(--frame-w); min-inline-size: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* A difference's ring: outside the element's box on its own shape, solid for what came in or changed, dashed for what
   went, in the stage's own layer over both drawings, taking no press. */
.cawco-stage-rings { position: absolute; inset: 0; pointer-events: none; }
.cawco-change-ring { --ring-out: calc(var(--spacing-inside) + 2px); position: absolute; box-sizing: border-box;
  left: calc(var(--ring-x) - var(--ring-out)); top: calc(var(--ring-y) - var(--ring-out));
  inline-size: calc(var(--ring-w) + 2 * var(--ring-out)); block-size: calc(var(--ring-h) + 2 * var(--ring-out));
  border: 2px solid var(--color-label-green); border-radius: calc(var(--ring-r) + var(--spacing-inside)); }
.cawco-change-ring[data-kind="went"] { border-style: dashed; }
/* The ring on what a row of the design graph's Animation face rests on: the change ring's stroke round the thing as it
   stands at the playhead's moment, in the same layer, taking no press. */
.cawco-lit-ring { --ring-out: calc(var(--spacing-inside) + 2px); position: absolute; box-sizing: border-box;
  pointer-events: none; left: calc(var(--ring-x) - var(--ring-out)); top: calc(var(--ring-y) - var(--ring-out));
  inline-size: calc(var(--ring-w) + 2 * var(--ring-out)); block-size: calc(var(--ring-h) + 2 * var(--ring-out));
  border: 2px solid var(--color-label-green); border-radius: var(--radius-sm); }
.cawco-lit-ring[hidden] { display: none; }
/* The alignment guides (guides.ts): a layer of the stage's own over the drawing, at its px, taking no press. One hue per kind of
   edge, a near-miss and an off-token spacing in red with its px, an on-token spacing washed green (theme.css --color-c-guide-*). */
.cawco-guides { position: absolute; inset-block-start: 0; inset-inline-start: 0; inline-size: 100%; block-size: 100%;
  overflow: visible; pointer-events: none; z-index: 1; font-size: var(--text-sm); }
.cawco-guides[hidden] { display: none; }
.cawco-guides line { stroke-width: 1px; shape-rendering: crispEdges; }
.cawco-guides [data-kind="start"] { stroke: var(--color-label-cyan); }
.cawco-guides [data-kind="end"] { stroke: var(--color-label-purple); }
.cawco-guides [data-kind="centre"] { stroke: var(--color-label-blue); }
.cawco-guides [data-kind="baseline"] { stroke: var(--color-label-green); stroke-dasharray: 2 2; }
.cawco-guides rect[data-kind="surface"] { fill: none; stroke: var(--color-label-orange); stroke-width: 1px; }
.cawco-guides rect[data-kind="on-token"] { fill: color-mix(in oklab, var(--color-success) 14%, transparent); }
.cawco-guides rect[data-kind="off-token"] { fill: color-mix(in oklab, var(--color-danger) 30%, transparent); }
.cawco-guides line[data-kind="miss"] { stroke: var(--color-danger); stroke-width: var(--spacing-inside); }
/* An element whose ring, shadow or outline a clip cuts (guides.ts \`clippedEdges\`): its box outlined in the miss red, dashed. */
.cawco-guides rect[data-kind="clipped"] { fill: none; stroke: var(--color-danger); stroke-width: 2px; stroke-dasharray: 2 2; }
/* Two paddings stacked into one edge: the strip they make, washed in the miss red. */
.cawco-guides rect[data-kind="stacked"] { fill: color-mix(in oklab, var(--color-danger) 22%, transparent); }
/* A box carrying a radius or isolation it never draws: its box outlined, dashed, in the surface amber. */
.cawco-guides rect[data-kind="inert"] { fill: none; stroke: var(--color-label-orange); stroke-width: 1px; stroke-dasharray: 4 3; }
/* The first line under a chain of padded boxes: its box outlined in the miss red. */
.cawco-guides rect[data-kind="chain"] { fill: none; stroke: var(--color-danger); stroke-width: 1px; }
/* Lines one under another on more than one start: each start in the miss red. */
.cawco-guides line[data-kind="starts"] { stroke: var(--color-danger); stroke-width: 2px; }
/* A finding's label: its number and its numbers in the mono face, on the page's ground ringed in the miss red, its leader a
   hairline to what it measures. Its size is set on it (guides.ts \`labelGuides\`), so it reads at its own size at any zoom. */
.cawco-guides line[data-kind="finding-leader"] { stroke: var(--color-danger); stroke-width: 1px; shape-rendering: auto; }
.cawco-guides rect[data-kind="finding-back"] { fill: var(--color-bg); stroke: var(--color-danger); stroke-width: 1px; }
.cawco-guides [data-kind="finding"] text { font-family: var(--font-mono); font-variant-numeric: tabular-nums; fill: var(--color-danger);
  dominant-baseline: central; }
/* The token a value has (guides.ts \`tokenLabels\`): the finding's label in the text's own ink, since nothing is wrong. */
.cawco-guides line[data-kind="token-leader"] { stroke: var(--color-tx-3); stroke-width: 1px; shape-rendering: auto; }
.cawco-guides rect[data-kind="token-back"] { fill: var(--color-bg); stroke: var(--color-tx-3); stroke-width: 1px; }
.cawco-guides [data-kind="token"] text { font-family: var(--font-mono); font-variant-numeric: tabular-nums; fill: var(--color-tx-2);
  dominant-baseline: central; }
.cawco-stage-waiting { display: grid; gap: var(--spacing-items); inline-size: 100%; }
/* No drawing has laid out yet, so nothing has written \`--frame-w\`: it stands across the page until one has. */
.cawco-stage-waiting > .cawco-stand-in-body { inline-size: min(var(--frame-w, 100%), 100%); }
.cawco-sr { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
`;

export interface PageStyleOptions {
  /** The house faces' `@font-face` rules, set in the page. */
  faces: string;
  /** CawCo's tokens, `:root` scoped to the page's own root. */
  tokens: string;
}

/**
 * The page's own sheet, set once at the head of its head, before every
 * sheet of the project's; a mode adds its rules to it. Its tokens stand on
 * the page's root, the root the project's own tokens set (`:root`), at the
 * same weight, so the later wins: first, the project's draw its stories in
 * its own faces and sizes, whether its sheets come as links (a build's
 * page) or as the dev server's styles after it. Appended after a build's
 * links, CawCo's own tokens drew every built story in CawCo's faces and
 * rail, not the project's.
 */
export class PageStyle {
  readonly #sheet: HTMLStyleElement;

  constructor(options: PageStyleOptions) {
    this.#sheet = document.createElement("style");
    this.#sheet.dataset.cawcoCanvas = "";
    this.#sheet.textContent = `${options.faces}\n${options.tokens.replaceAll(":root", ".cawco-canvas-page")}\n${PAGE_CSS}`;
    document.head.prepend(this.#sheet);
    document.documentElement.classList.add("cawco-canvas-page");
  }

  /** Rules a mode adds to the page's own, on its own classes. */
  style(css: string): void {
    this.#sheet.textContent += `\n${css}`;
  }

  /** A duration token's milliseconds, from the page's own tokens. */
  duration(token: string, fallback: number): number {
    const value = getComputedStyle(document.documentElement)
      .getPropertyValue(token)
      .trim();
    const ms = value.endsWith("ms")
      ? Number.parseFloat(value)
      : Number.parseFloat(value) * 1000;
    return Number.isFinite(ms) && ms > 0 ? ms : fallback;
  }
}
