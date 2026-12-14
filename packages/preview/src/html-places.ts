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
 */

import { type DefaultTreeAdapterMap, parse } from "parse5";

type ParentNode = DefaultTreeAdapterMap["parentNode"];
type Element = DefaultTreeAdapterMap["element"];

/** One attribute as written: its name's start to its value's end, and its value's own span inside any quotes. */
export interface HtmlAttribute {
  end: number;
  name: string;
  start: number;
  /** The value's text and span (inside its quotes); null for an attribute written with no value. */
  value: { end: number; start: number; text: string } | null;
}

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
  text: string,
  start: number,
  end: number,
  name: string
): HtmlAttribute["value"] {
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
  return { start: from, end: to, text: text.slice(from, to) };
}

/** `element` as written, with the elements under it; null where the parser made it with no tag of the file's. */
function elementOf(
  text: string,
  starts: number[],
  element: Element,
  children: HtmlElement[]
): HtmlElement | null {
  const where = element.sourceCodeLocation;
  const open = where?.startTag;
  if (!(where && open)) {
    return null;
  }
  NAME.lastIndex = open.startOffset + 1;
  const name = NAME.exec(text)?.[0] ?? "";
  const attributes = Object.entries(where.attrs ?? {}).map(
    ([key, at]): HtmlAttribute => ({
      name: key,
      start: at.startOffset,
      end: at.endOffset,
      value: valueSpan(text, at.startOffset, at.endOffset, key),
    })
  );
  attributes.sort((a, b) => a.start - b.start);
  return {
    tag: element.tagName,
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
function elementsUnder(
  text: string,
  starts: number[],
  node: ParentNode
): HtmlElement[] {
  const out: HtmlElement[] = [];
  for (const child of childrenOf(node)) {
    if (!("tagName" in child)) {
      continue;
    }
    const children = elementsUnder(text, starts, child);
    const own = elementOf(text, starts, child, children);
    if (own) {
      out.push(own);
    } else {
      out.push(...children);
    }
  }
  return out;
}

/** The elements `text` writes, outermost first, parsed as the browser parses a page. */
export function htmlElements(text: string): HtmlElement[] {
  return elementsUnder(
    text,
    lineStarts(text),
    parse(text, { sourceCodeLocationInfo: true })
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
