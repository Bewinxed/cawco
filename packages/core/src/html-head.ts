/**
 * Something put into the head of a page someone else wrote: a project's own
 * document (a stage's, a design's build), a decision page's. HTML lets a page
 * leave out its `<html>`, `<head>` and `<body>` tags, start and end (the
 * spec's "optional tags",
 * html.spec.whatwg.org/multipage/syntax.html#optional-tags), a parser opening
 * each element on its own, so a page is never taken to write `</head>`: what
 * was put before that tag alone was dropped, unsaid, from a page without it.
 */
const HEAD_END = /<\/head\s*>/iu;
const BODY_START = /<body\b[^>]*>/iu;
const HTML_START = /<html\b[^>]*>/iu;
const DOCTYPE = /<!doctype\b[^>]*>/iu;

/**
 * `html` with `markup` at the end of its head, as Vite puts a plugin's head
 * tags (its `injectToHead`): before `</head>`; with none, before `<body>`;
 * with neither, after `<html>`, then after the doctype, then first. Each is
 * before any of the body's content, so a page with no head tags holds it
 * in the head its parser opens.
 */
export function intoHead(html: string, markup: string): string {
  const before = [HEAD_END, BODY_START].find((tag) => tag.test(html));
  if (before) {
    return html.replace(before, (tag) => `${markup}${tag}`);
  }
  const after = [HTML_START, DOCTYPE].find((tag) => tag.test(html));
  return after
    ? html.replace(after, (tag) => `${tag}${markup}`)
    : `${markup}${html}`;
}
