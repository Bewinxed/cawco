/**
 * A page a preview's origin answers with itself, in place of the preview's
 * (a hop that did not answer, down-page.ts; no pass, hub preview-access.ts):
 * the kit's empty state (DESIGN.md, Empty states; the dashboard's
 * empty-state.svelte) on the well's ground, a Solar duotone mark, the title
 * in the title role and the line in muted body. It is served from a
 * preview's own origin, which holds none of the dashboard's CSS, so the
 * values it needs stand here as the dashboard's tokens hold them
 * (apps/dashboard src/lib/tokens/theme.css), each scheme by `light-dark()`
 * under the reader's `prefers-color-scheme` (`color-scheme: light dark`).
 */

export const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  '"': "&quot;",
  "<": "&lt;",
  ">": "&gt;",
};
export const escapeHtml = (text: string): string =>
  text.replaceAll(/[&"<>]/gu, (char) => HTML_ESCAPES[char] ?? char);

/** Solar's duotone marks (@iconify-json/solar), as the dashboard picks them: the archive for a version that can't come back, the padlock for a page shut to who opened it, the exclamation mark for the rest. */
const MARKS = {
  gone: '<path fill="currentColor" d="M12 2c4.713 0 7.07 0 8.535 1.464c.757.758 1.123 1.754 1.3 3.192V10H2.164V6.656c.176-1.438.541-2.434 1.299-3.192C4.928 2 7.285 2 11.999 2" opacity=".5"/><path fill="currentColor" fill-rule="evenodd" d="M2 14c0-2.8 0-4.2.545-5.27A5 5 0 0 1 4.73 6.545C5.8 6 7.2 6 10 6h4c2.8 0 4.2 0 5.27.545a5 5 0 0 1 2.185 2.185C22 9.8 22 11.2 22 14s0 4.2-.545 5.27a5 5 0 0 1-2.185 2.185C18.2 22 16.8 22 14 22h-4c-2.8 0-4.2 0-5.27-.545a5 5 0 0 1-2.185-2.185C2 18.2 2 16.8 2 14m10.75-3a.75.75 0 0 0-1.5 0v4.19l-1.22-1.22a.75.75 0 1 0-1.06 1.06l2.5 2.5a.75.75 0 0 0 1.06 0l2.5-2.5a.75.75 0 1 0-1.06-1.06l-1.22 1.22z" clip-rule="evenodd"/>',
  alert:
    '<g fill="currentColor"><path d="M11.25 15.333V2C11.25 1.58579 11.5858 1.25 12 1.25C12.4142 1.25 12.75 1.58579 12.75 2V15.333C12.75 15.7472 12.4142 16.083 12 16.083C11.5858 16.083 11.25 15.7472 11.25 15.333Z" opacity=".5"/><path d="M12 21.25C12.4142 21.25 12.75 21.5858 12.75 22C12.75 22.4142 12.4142 22.75 12 22.75C11.5858 22.75 11.25 22.4142 11.25 22C11.25 21.5858 11.5858 21.25 12 21.25Z"/></g>',
  lock: '<g fill="currentColor"><path d="M2 16C2 13.1716 2 11.7574 2.87868 10.8787C3.75736 10 5.17157 10 8 10H16C18.8284 10 20.2426 10 21.1213 10.8787C22 11.7574 22 13.1716 22 16C22 18.8284 22 20.2426 21.1213 21.1213C20.2426 22 18.8284 22 16 22H8C5.17157 22 3.75736 22 2.87868 21.1213C2 20.2426 2 18.8284 2 16Z" opacity=".5"/><path d="M12 13.25C12.4142 13.25 12.75 13.5858 12.75 14V18C12.75 18.4142 12.4142 18.75 12 18.75C11.5858 18.75 11.25 18.4142 11.25 18V14C11.25 13.5858 11.5858 13.25 12 13.25Z"/><path d="M12 1.25C15.7279 1.25 18.75 4.27208 18.75 8V10.0547C18.3135 10.0221 17.8174 10.0092 17.25 10.0039V8C17.25 5.10051 14.8995 2.75 12 2.75C9.10051 2.75 6.75 5.10051 6.75 8V10.0039C6.18264 10.0092 5.68651 10.0221 5.25 10.0547V8C5.25 4.27208 8.27208 1.25 12 1.25Z"/></g>',
} as const;

/**
 * The dashboard's values the page draws with (theme.css): the warm neutral
 * ramp's steps it reads, the well's ground, the inks, the outline button's
 * edge and hover, the focus ring, the type roles and the house spacing.
 */
const STYLE = `
:root{color-scheme:light dark;
--n1:light-dark(oklch(99.3% 0.004 85),oklch(18.4% 0.004 70));
--n3:light-dark(oklch(94.4% 0.01 84),oklch(24.8% 0.006 70));
--n4:light-dark(oklch(92% 0.011 83),oklch(28.2% 0.007 70));
--n8:light-dark(oklch(73.5% 0.017 78),oklch(48.8% 0.012 74));
--n9:oklch(52% 0.016 76);
--n11:light-dark(oklch(49.5% 0.014 74),oklch(77.8% 0.012 78));
--n12:light-dark(oklch(29.5% 0.01 70),oklch(93.4% 0.01 82));
--well:light-dark(oklch(96.7% 0.008 84),var(--n1));
--raised:light-dark(var(--n1),var(--n3));
--hover:var(--n4);
--edge:light-dark(color-mix(in oklab,var(--n8),var(--n9) 50%),color-mix(in oklab,var(--n9),var(--n11) 10%));
--focus:light-dark(oklch(55% 0.165 33),oklch(76% 0.12 34));
--sans:"Source Sans 3",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
--mono:"Source Code Pro",ui-monospace,"SF Mono",monospace;
--s1:4px;--s2:7px;--s3:11px;--s6:21px}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;min-block-size:100%}
body{background:var(--well);color:var(--n12);font:400 0.875rem/1.5 var(--sans);-webkit-font-smoothing:antialiased;padding-inline:var(--s6)}
[data-slot=empty]{display:flex;flex-direction:column;align-items:flex-start;gap:var(--s2);padding-block:var(--s6);max-inline-size:60ch;min-inline-size:0}
svg{inline-size:20px;block-size:20px;flex:none;color:var(--n11);margin-block-end:var(--s1)}
h1{margin:0;font:500 clamp(1.125rem,1.048rem + 0.3155vi,1.25rem)/1.25 var(--sans);letter-spacing:-0.01em;text-wrap:balance;overflow-wrap:anywhere}
p{margin:0;color:var(--n11);text-wrap:pretty;overflow-wrap:anywhere}
[data-box]{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s2);margin-block-start:var(--s2);inline-size:100%;min-inline-size:0}
button{display:inline-flex;align-items:center;block-size:30px;padding-inline:var(--s3);border-radius:10px;font:500 0.8125rem/1.4 var(--sans);letter-spacing:-0.01em;color:var(--n12);cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent;transition-property:background-color,scale;transition-duration:150ms;transition-timing-function:ease-out}
button{border:1px solid var(--edge);background:var(--raised)}
[data-details]{border-color:transparent;background:transparent;color:var(--n11)}
@media (hover:hover){button:hover{background:var(--hover)}}
@media (prefers-reduced-motion:no-preference){button:active{scale:0.96}}
button:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
pre[hidden]{display:none}
pre{flex-basis:100%;margin:var(--s1) 0 0;max-block-size:12rem;overflow:auto;padding:var(--s1) var(--s3);border:1px solid light-dark(color-mix(in oklab,var(--n4) 34%,var(--n3)),oklch(35.4% 0.009 70));border-radius:7px;background:var(--raised);color:var(--n11);font:400 0.75rem/1.6 var(--mono);font-variant-ligatures:none;white-space:pre-wrap;overflow-wrap:anywhere}
`.replaceAll("\n", "");

/** An own page's parts: `title` and `words` are text, the rest markup. */
export interface OwnPage {
  /** Its actions, under the words. */
  acts?: string;
  mark: keyof typeof MARKS;
  /** What its `<main>` says of it, as attributes. */
  marked?: string;
  /** What its head says of it, as `<meta>` tags. */
  meta: string;
  /** Its scripts, after its content. */
  scripts: string;
  title: string;
  words: string;
}

export const ownPage = ({
  acts = "",
  mark,
  marked = "",
  meta,
  scripts,
  title,
  words,
}: OwnPage): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">${meta}<title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body><main data-slot="empty"${marked}><svg viewBox="0 0 24 24" aria-hidden="true">${MARKS[mark]}</svg><h1>${escapeHtml(title)}</h1><p>${escapeHtml(words)}</p>${acts}</main>${scripts}</body></html>`;
