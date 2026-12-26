/**
 * The kit's empty state (DESIGN.md, Empty states; the dashboard's
 * empty-state.svelte) for a document that holds none of the dashboard's CSS:
 * a preview origin's own page (own-page.ts), and the design graph's canvas
 * where a design can't be drawn (agent stage-host canvas/fault.ts). One
 * reading measure at its room's start: the figure centred over it, the
 * title, one line, then the ways on. The document gives it the house's
 * tokens and the room round it.
 */

import { commonWords } from "@cawco/core/words/common";
import { shellWords } from "@cawco/core/words/shell";
import { FIGURE_CSS } from "./figures";

export const HTML_ESCAPED: Record<string, string> = {
  "&": "&amp;",
  '"': "&quot;",
  "<": "&lt;",
  ">": "&gt;",
};
export const escapeHtml = (text: string): string =>
  text.replaceAll(/[&"<>]/gu, (char) => HTML_ESCAPED[char] ?? char);

/** What marks an element as the empty state, whose rules are these. */
export const EMPTY_SLOT = "empty";

/**
 * Its look: the title and body roles, the kit's primary and quiet buttons at
 * the small size, and the house well for the error's own words, which
 * scrolls inside past a dozen lines (dashboard FaultDetails.svelte). Show
 * details is the platform's own disclosure: its press stands in the ways'
 * row and what it opens on a row of its own under them.
 */
export const EMPTY_CSS = `${FIGURE_CSS}
[data-slot=empty] *{box-sizing:border-box}
[data-slot=empty]{display:grid;grid-template-columns:minmax(0,1fr);justify-items:start;gap:var(--spacing-items);inline-size:100%;max-inline-size:60ch;color:var(--color-tx);font:var(--type-body-weight) var(--text-base)/var(--leading-base) var(--font-sans);-webkit-font-smoothing:antialiased}
[data-slot=empty] .empty-figure{justify-self:center;max-inline-size:100%;margin-block-end:var(--spacing-items)}
[data-slot=empty] .empty-glyph{inline-size:var(--spacing-icon-20);block-size:var(--spacing-icon-20);color:var(--color-tx-2)}
[data-slot=empty] h1{margin:0;font:var(--type-title-weight) var(--text-lg)/var(--leading-lg) var(--font-heading);letter-spacing:var(--type-title-tracking);text-wrap:balance;overflow-wrap:anywhere}
[data-slot=empty] p{margin:0;color:var(--color-tx-2);text-wrap:pretty;overflow-wrap:anywhere}
[data-slot=empty] p:empty{display:none}
[data-slot=empty] [data-box]{display:flex;flex-wrap:wrap;align-items:center;gap:var(--spacing-items);margin-block-start:var(--spacing-items);inline-size:100%;min-inline-size:0}
[data-slot=empty] :is(button,summary){display:inline-flex;flex:none;align-items:center;gap:var(--spacing-inside);block-size:var(--spacing-control-sm);margin:0;padding-inline:calc(var(--spacing) * 3);border:0;border-radius:var(--radius-sm);font:var(--type-label-weight) var(--text-base)/1 var(--font-sans);letter-spacing:var(--tracking-tight);cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent;transition-property:background-color,scale;transition-duration:var(--duration-fast);transition-timing-function:var(--ease-out)}
[data-slot=empty] button{background:var(--color-accent);box-shadow:var(--edge-flat-shadow),var(--lift-shadow);color:var(--color-on-accent)}
[data-slot=empty] button svg{inline-size:var(--spacing-icon-16);block-size:var(--spacing-icon-16);flex:none}
[data-slot=empty] summary{list-style:none;color:var(--color-tx-2)}
[data-slot=empty] summary::-webkit-details-marker{display:none}
[data-slot=empty] details{display:contents}
[data-slot=empty] details::details-content{flex:0 0 100%;min-inline-size:0}
[data-slot=empty] details[open] [data-closed],[data-slot=empty] details:not([open]) [data-opened]{display:none}
@media (hover:hover){[data-slot=empty] button:hover{background:color-mix(in oklab,var(--color-accent) 92%,black)}[data-slot=empty] summary:hover{background:var(--color-ui);color:var(--color-tx)}}
@media (prefers-reduced-motion:no-preference){[data-slot=empty] :is(button,summary):active{scale:var(--press-scale)}}
[data-slot=empty] :is(button,summary):focus-visible{outline:var(--focus-ring-w) solid var(--color-accent);outline-offset:var(--focus-ring-offset)}
[data-slot=empty] pre{margin:0;max-block-size:calc(var(--spacing) * 48);overflow:auto;padding:var(--spacing-items) calc(var(--spacing) * 3);border-radius:var(--radius-sm);background:var(--ground-down);box-shadow:var(--sunk);color:var(--color-tx-2);font:var(--font-weight-normal) var(--text-sm)/var(--leading-code) var(--font-mono);font-variant-ligatures:none;white-space:pre-wrap;overflow-wrap:anywhere}
[data-slot=empty] pre [data-code]{display:block;inline-size:max-content;margin-block-start:var(--spacing-items);white-space:pre;overflow-wrap:normal}
`;

/** Solar's refresh glyph (bold duotone), as the dashboard's Try again draws it. */
const REFRESH =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><path d="M12.0789 2.25C7.2854 2.25 3.34478 5.913 2.96055 10.5833H2.00002C1.69614 10.5833 1.42229 10.7667 1.30655 11.0477C1.19081 11.3287 1.25606 11.6517 1.47178 11.8657L3.15159 13.5324C3.444 13.8225 3.91567 13.8225 4.20808 13.5324L5.88789 11.8657C6.10361 11.6517 6.16886 11.3287 6.05312 11.0477C5.93738 10.7667 5.66353 10.5833 5.35965 10.5833H4.4668C4.84652 6.75167 8.10479 3.75 12.0789 3.75C14.8484 3.75 17.2727 5.20845 18.6156 7.39279C18.8325 7.74565 19.2944 7.85585 19.6473 7.63892C20.0002 7.42199 20.1104 6.96007 19.8934 6.60721C18.2871 3.99427 15.3873 2.25 12.0789 2.25Z"/><path d="M20.8412 10.4666C20.5491 10.1778 20.0789 10.1778 19.7868 10.4666L18.1005 12.1333C17.8842 12.3471 17.8185 12.6703 17.934 12.9517C18.0496 13.233 18.3236 13.4167 18.6278 13.4167H19.5269C19.1456 17.2462 15.876 20.25 11.8828 20.25C9.10034 20.25 6.66595 18.7903 5.31804 16.6061C5.10051 16.2536 4.63841 16.1442 4.28591 16.3618C3.93342 16.5793 3.82401 17.0414 4.04154 17.3939C5.65416 20.007 8.56414 21.75 11.8828 21.75C16.6907 21.75 20.6476 18.0892 21.0332 13.4167H22.0002C22.3044 13.4167 22.5784 13.233 22.694 12.9517C22.8096 12.6703 22.7438 12.3471 22.5275 12.1333L20.8412 10.4666Z" opacity=".5"/></g></svg>';

/** The error's own words, folded under Show details: `text` as it was said, then the `code` it points at, whose columns stay in line. */
export interface EmptyDetails {
  code?: string | null;
  text: string;
}

/** The ways on from a failure: Try again (`[data-again]`, which its document hears), and Show details where there are any. */
export const failedWays = (details: EmptyDetails | null): string => {
  const code = details?.code
    ? `<span data-code>${escapeHtml(details.code)}</span>`
    : "";
  const folded = details
    ? `<details><summary><span data-closed>${escapeHtml(shellWords.showDetails)}</span><span data-opened>${escapeHtml(shellWords.hideDetails)}</span></summary><pre tabindex="0">${escapeHtml(details.text)}${code}</pre></details>`
    : "";
  return `<div data-box><button type="button" data-again>${REFRESH}${escapeHtml(commonWords.tryAgain)}</button>${folded}</div>`;
};

/** An empty state's parts: `line` and `title` are text, `picture` and `ways` markup. */
export interface EmptyParts {
  line: string;
  /** Its figure (figures.ts), or a glyph (`.empty-glyph`) where nothing failed. */
  picture: string;
  title: string;
  ways?: string;
}

/** A figure in the box its sheet paints. */
export const figureBox = (svg: string): string =>
  `<div class="empty-figure">${svg}</div>`;

/** What stands in the element marked {@link EMPTY_SLOT}. */
export const emptyMarkup = ({
  line,
  picture,
  title,
  ways = "",
}: EmptyParts): string =>
  `${picture}<h1>${escapeHtml(title)}</h1><p>${escapeHtml(line)}</p>${ways}`;
