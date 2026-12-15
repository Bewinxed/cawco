/**
 * The elements an HTML file writes, each with its own place in the file's
 * text, read by parse5 (MIT, the WHATWG parser the spec's own tree builder
 * follows) with its source locations: what the preview proxy stamps a page
 * served as written with (agent served-stamp.ts), and what Tune's host
 * reads an HTML file's tags and attributes by (stage-host tune source.ts).
 * A page with no build has no parser of its project's own: the browser is
 * its parser, and parse5 builds the tree the browser does.
 *
 * Every offset is into the text as given; a line and column are counted
 * the way Tune's host counts them (1-based, lines split at `\n`), never
 * parse5's own, which joins `\r\n`. An element the parser opens with no tag
 * of its own (an `<html>`, `<head>`, `<body>` or `<tbody>` the file leaves
 * out) has no place and is passed through to its children. Of an
 * attribute written twice the first stands, as in the browser.
 *
 * A server's template (Django, Jinja, Twig, Liquid, Nunjucks, Hugo, ERB,
 * Blade, PHP) is read as the HTML it writes round its own syntax: each
 * construct (`{{ }}`, `{% %}`, `{# #}`, `<% %>`, `<? ?>`, `{!! !!}`) is
 * read as white space of its own length, so a quote or a `>` inside one
 * neither ends a tag nor opens a value, and one before the doctype leaves
 * the page's shape alone (PortBay's stampers skip them the same way). An
 * element names the constructs in its start tag outside any value (`<div
 * {% if a %}class="x"{% endif %}>`), which may write its attributes; an
 * attribute that is Blade's directive (`@class([...])`) is marked as the
 * template's; a value with constructs in it names their spans.
 */

import { type DefaultTreeAdapterMap, parse } from "parse5";

type ParentNode = DefaultTreeAdapterMap["parentNode"];
type Element = DefaultTreeAdapterMap["element"];

/** One attribute as written: its name's start to its value's end, and its value's own span inside any quotes. */
export interface HtmlAttribute {
  end: number;
  name: string;
  start: number;
  /** A template's directive (Blade's `@class([...])`): what it gives is the template's to say. */
  templated: boolean;
  /** The value's text and span (inside its quotes), with the spans of the template constructs in it; null for an attribute written with no value. */
  value: {
    end: number;
    start: number;
    templates: { end: number; start: number }[];
    text: string;
  } | null;
}

/**
 * A file whose markup is HTML: a page with no build, or a server's
 * template written round HTML (Django's and Jinja's, Twig's, Liquid's,
 * Nunjucks', a Go template of Hugo's, ERB, Blade and PHP, Handlebars,
 * Mustache, EJS).
 */
export const HTML_FILE =
  /\.(?:html?|djhtml|jinja2?|j2|twig|liquid|njk|erb|php|hbs|handlebars|mustache|ejs|gohtml|tmpl)$/u;

/** One construct of a template's syntax, by its opening and closing. */
const CONSTRUCTS: readonly (readonly [string, string])[] = [
  ["{!!", "!!}"],
  ["{{", "}}"],
  ["{%", "%}"],
  ["{#", "#}"],
  ["<%", "%>"],
  ["<?", "?>"],
];
/** Where a construct may open. */
const OPENER = /[{<]/u;
const NOT_NEWLINE = /[^\n]/gu;
/** A span of a file's text. */
interface Span {
  end: number;
  start: number;
}
/** Blade's directive written as an attribute (`@class([...])`, `@if($open)`): Alpine's `@click` takes no parenthesis in its name. */
const DIRECTIVE = /^@[a-z]\w*\(/iu;

/** The spans of every template construct in `text`, in order; one never closed is no construct. */
function templateSpans(text: string): { end: number; start: number }[] {
  const spans: { end: number; start: number }[] = [];
  let at = text.search(OPENER);
  while (at !== -1 && at < text.length) {
    const from = at;
    const construct = CONSTRUCTS.find(([open]) => text.startsWith(open, from));
    const close = construct
      ? text.indexOf(construct[1], from + construct[0].length)
      : -1;
    if (construct && close !== -1) {
      const end = close + construct[1].length;
      spans.push({ start: from, end });
      at = end;
    } else {
      at = from + 1;
    }
    const next = text.slice(at).search(OPENER);
    at = next === -1 ? -1 : at + next;
  }
  return spans;
}

/** `text` with each construct of `spans` read as text of its own length (its lines kept), for the HTML parser. */
const masked = (
  text: string,
  spans: readonly { end: number; start: number }[]
): string => {
  let out = "";
  let from = 0;
  for (const span of spans) {
    out +=
      text.slice(from, span.start) +
      text.slice(span.start, span.end).replace(NOT_NEWLINE, " ");
    from = span.end;
  }
  return out + text.slice(from);
};

/** The spans of `spans` that overlap `start`..`end`. */
const overlapping = (
  spans: readonly { end: number; start: number }[],
  start: number,
  end: number
): { end: number; start: number }[] =>
  spans.filter((span) => span.start < end && span.end > start);

/** One element the file writes, at its own place. */
export interface HtmlElement {
  attributes: HtmlAttribute[];
  children: HtmlElement[];
  /** 1-based, where its `<` stands. */
  column: number;
  /** Where it ends: after its end tag, else its start tag. */
  end: number;
  /** 1-based. */
  line: number;
  /** Where its tag's name ends: a stamp's attribute goes in here. */
  nameEnd: number;
  /** Where its start tag ends (after its `>`). */
  openEnd: number;
  /** Where its `<` stands. */
  start: number;
  /** Its tag's name as the browser names it (lower case, an SVG tag's own case). */
  tag: string;
  /** The template constructs in its start tag outside any attribute's value: each may write its attributes. */
  templates: Span[];
}

/** A tag's name, read where it stands (sticky). */
const NAME = /[^\s/>]+/uy;
const SPACE = /\s/u;

/** An element's children, a `<template>`'s content among them. */
const childrenOf = (node: ParentNode): ParentNode["childNodes"] =>
  node.nodeName === "template" && "content" in node
    ? [...node.childNodes, ...(node.content as ParentNode).childNodes]
    : node.childNodes;

/** Each 1-based line's first offset in `text`. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (
    let at = text.indexOf("\n");
    at !== -1;
    at = text.indexOf("\n", at + 1)
  ) {
    starts.push(at + 1);
  }
  return starts;
}

/** The 1-based line and column of `offset`, by `starts`. */
function placeAt(
  starts: number[],
  offset: number
): { column: number; line: number } {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if ((starts[mid] ?? 0) <= offset) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return { line: low + 1, column: offset - (starts[low] ?? 0) + 1 };
}

/** An attribute's value span as written from its name's start to its end (`name="v"`, `name='v'`, `name=v`); null for none. */
function valueSpan(
  read: Read,
  start: number,
  end: number,
  name: string
): HtmlAttribute["value"] {
  const { text } = read;
  let at = start + name.length;
  while (at < end && SPACE.test(text[at] ?? "")) {
    at += 1;
  }
  if (text[at] !== "=") {
    return null;
  }
  at += 1;
  while (at < end && SPACE.test(text[at] ?? "")) {
    at += 1;
  }
  const quote = text[at];
  const quoted = quote === '"' || quote === "'";
  const from = quoted ? at + 1 : at;
  const to = quoted && text[end - 1] === quote ? end - 1 : end;
  return {
    start: from,
    end: to,
    text: read.source.slice(from, to),
    templates: overlapping(read.spans, from, to),
  };
}

/** A file's text as the parser reads it (`text`, its template constructs masked), as written (`source`), and its constructs' spans. */
interface Read {
  source: string;
  spans: { end: number; start: number }[];
  starts: number[];
  text: string;
}

/** `element` as written, with the elements under it; null where the parser made it with no tag of the file's. */
function elementOf(
  read: Read,
  element: Element,
  children: HtmlElement[]
): HtmlElement | null {
  const { text, starts } = read;
  const where = element.sourceCodeLocation;
  const open = where?.startTag;
  if (!(where && open)) {
    return null;
  }
  NAME.lastIndex = open.startOffset + 1;
  const name = NAME.exec(text)?.[0] ?? "";
  const attributes = Object.entries(where.attrs ?? {}).map(
    ([key, at]): HtmlAttribute => {
      const value = valueSpan(read, at.startOffset, at.endOffset, key);
      const written = read.source.slice(
        at.startOffset,
        at.startOffset + key.length
      );
      const templated = DIRECTIVE.test(written);
      return {
        // A directive's: its name as written, its arguments and all.
        name: templated ? written : key,
        start: at.startOffset,
        end: at.endOffset,
        templated,
        value,
      };
    }
  );
  attributes.sort((a, b) => a.start - b.start);
  const values = attributes.flatMap((one) => (one.value ? [one.value] : []));
  return {
    tag: element.tagName,
    templates: overlapping(read.spans, open.startOffset, open.endOffset).filter(
      (span) =>
        !values.some((one) => one.start <= span.start && span.end <= one.end)
    ),
    start: open.startOffset,
    nameEnd: open.startOffset + 1 + name.length,
    openEnd: open.endOffset,
    end: where.endOffset,
    ...placeAt(starts, open.startOffset),
    attributes,
    children,
  };
}

/** The elements under `node`, each at its place; an element with none passes its children up. */
function elementsUnder(read: Read, node: ParentNode): HtmlElement[] {
  const out: HtmlElement[] = [];
  for (const child of childrenOf(node)) {
    if (!("tagName" in child)) {
      continue;
    }
    const children = elementsUnder(read, child);
    const own = elementOf(read, child, children);
    if (own) {
      out.push(own);
    } else {
      out.push(...children);
    }
  }
  return out;
}

/** The elements `text` writes, outermost first, parsed as the browser parses a page, a template's constructs read round. */
export function htmlElements(text: string): HtmlElement[] {
  const spans = templateSpans(text);
  const read: Read = {
    source: text,
    spans,
    starts: lineStarts(text),
    text: masked(text, spans),
  };
  return elementsUnder(
    read,
    parse(read.text, { sourceCodeLocationInfo: true })
  );
}

/** Every element of `roots`, depth first. */
export function* everyElement(
  roots: readonly HtmlElement[]
): Generator<HtmlElement> {
  for (const one of roots) {
    yield one;
    yield* everyElement(one.children);
  }
}

/** The attribute `name` of an element, as written; undefined where it has none. */
export const attributeOf = (
  element: HtmlElement,
  name: string
): HtmlAttribute | undefined =>
  element.attributes.find((one) => one.name === name);
