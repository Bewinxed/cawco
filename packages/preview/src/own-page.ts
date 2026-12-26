/**
 * A page a preview's origin answers with itself, in place of the preview's
 * (a hop that did not answer, down-page.ts; no pass, hub preview-access.ts):
 * the kit's empty state (empty-page.ts) on the page's ground. It is served
 * from a preview's own origin, which holds none of the dashboard's CSS, so
 * the token build writes each token it reads into own-page-tokens.ts
 * (`bun run tokens`, checked with the rest), each scheme by `light-dark()`
 * under the reader's `prefers-color-scheme` (`color-scheme: light dark`).
 */

import {
  EMPTY_CSS,
  EMPTY_SLOT,
  type EmptyParts,
  emptyMarkup,
  escapeHtml,
} from "./empty-page";
import { OWN_PAGE_TOKENS } from "./own-page-tokens";

/** Solar's padlock (bold duotone, @iconify-json/solar), for a page shut to who opened it. */
export const LOCK =
  '<svg class="empty-glyph" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><path d="M2 16C2 13.1716 2 11.7574 2.87868 10.8787C3.75736 10 5.17157 10 8 10H16C18.8284 10 20.2426 10 21.1213 10.8787C22 11.7574 22 13.1716 22 16C22 18.8284 22 20.2426 21.1213 21.1213C20.2426 22 18.8284 22 16 22H8C5.17157 22 3.75736 22 2.87868 21.1213C2 20.2426 2 18.8284 2 16Z" opacity=".5"/><path d="M12 13.25C12.4142 13.25 12.75 13.5858 12.75 14V18C12.75 18.4142 12.4142 18.75 12 18.75C11.5858 18.75 11.25 18.4142 11.25 18V14C11.25 13.5858 11.5858 13.25 12 13.25Z"/><path d="M12 1.25C15.7279 1.25 18.75 4.27208 18.75 8V10.0547C18.3135 10.0221 17.8174 10.0092 17.25 10.0039V8C17.25 5.10051 14.8995 2.75 12 2.75C9.10051 2.75 6.75 5.10051 6.75 8V10.0039C6.18264 10.0092 5.68651 10.0221 5.25 10.0547V8C5.25 4.27208 8.27208 1.25 12 1.25Z"/></g></svg>';

/** The page round it: its ground, and the room a pane's empty state keeps at its edges. */
const STYLE = `
:root{color-scheme:light dark;${OWN_PAGE_TOKENS}}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;min-block-size:100%}
body{background:var(--ground);padding:var(--spacing-groups)}
${EMPTY_CSS}`.replaceAll("\n", "");

/** An own page's parts. */
export interface OwnPage extends EmptyParts {
  /** What its `<main>` says of it, as attributes. */
  marked?: string;
  /** What its head says of it, as `<meta>` tags. */
  meta: string;
  /** Its scripts, after its content. */
  scripts: string;
}

export const ownPage = ({
  marked = "",
  meta,
  scripts,
  ...parts
}: OwnPage): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">${meta}<title>${escapeHtml(parts.title)}</title><style>${STYLE}</style></head><body><main data-slot="${EMPTY_SLOT}"${marked}>${emptyMarkup(parts)}</main>${scripts}</body></html>`;
