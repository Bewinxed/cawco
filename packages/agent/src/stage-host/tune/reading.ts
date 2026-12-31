/**
 * A file as its own parser reads it, laid out flat: every part of it (an
 * element, an attribute, a node of a script, a rule, a declaration), where
 * it stands and what it stands in, with the classes and the declarations
 * each holds. A write is held to what it means by the parts before it and
 * after it (intact.ts), one way in every language Tune writes.
 *
 * Spans are offsets in the file's own text. What a parser gives no part of
 * (a comment in a script, white space) is in none.
 */

import { STYLESHEET } from "@cawco/core/tune-files";
import {
  APPLY,
  type CssNode,
  type CssParse,
  endOf,
  writtenEnd,
} from "./css-source";
import { propertyName } from "./shorthand";
import {
  attributeName,
  childrenOf,
  codeOf,
  isImportantDirective,
  type Node,
  nodeAt,
  type Parsers,
} from "./source";

/** A stretch of a file's text. */
export interface Stretch {
  end: number;
  start: number;
}

/** A class as a file writes it (`text`) and as its parser reads it (`read`: an entity or an escape undone). */
interface ClassRead extends Stretch {
  kind: "class";
  read: string;
  text: string;
}

/** A declaration a file writes: its name as CSS compares it, its value as written. */
export interface DeclaredRead extends Stretch {
  important: boolean;
  kind: "declaration";
  name: string;
  value: Stretch & { text: string };
}

/** What a write can mean to change. */
export type Fact = ClassRead | DeclaredRead;

/** One part of a file. */
export interface Part extends Stretch {
  /** The classes or the declaration it holds itself; null for a part that holds neither. */
  facts: Fact[] | null;
  /** Where the classes it holds stand: inside its quotes; none for any other part. */
  inner?: Stretch;
  /** What it is, as its parser calls it. */
  kind: string;
  /** What it says that is no class and no declaration: its name, a value, a selector. */
  says: string;
  /** The part it stands in; null at the top. */
  up: Part | null;
}

/** An attribute's value written with no quotes (`class=px-4`), and what of it is text rather than code. */
interface Unquoted extends Stretch {
  text: string;
  /** It is a `style:` directive's, which holds one value: what is put at its end stands after it. */
  whole: boolean;
}

/** A file read. */
export interface FileRead {
  parts: Part[];
  text: string;
  unquoted: Unquoted[];
}

/** What reads a project's files: its PostCSS and its component compilers. */
export interface Readers {
  css: CssParse;
  parsers: Parsers;
}

const WORD = /\S+/gu;
const SPACES = /\s+/gu;
const NOT_LINE_END = /[^\n]/gu;
/** What an `@apply` ends its list with that is no class. */
const BANG = "!important";
/** A character written by its name or its number, whose `;` ends no declaration. */
const ENTITY = /&#?\w+;/gu;
/** A comment as a script's parser hangs it on the nodes beside it. */
const COMMENTS = new Set(["CommentBlock", "CommentLine", "Block", "Line"]);
const STRINGS = new Set(["Literal", "StringLiteral"]);
const QUOTES = new Set(['"', "'"]);
const IMPORTANT_TAIL = /\s*!\s*important\s*$/iu;
/** The keys a recipe takes one more class by (`looks.item({ class: "px-4" })`), which name no class themselves. */
const CLASS_KEYS = new Set(["class", "className"]);
/** The fields of a node that say something where they hold no node: its name, its value, how it is written. */
const SAYING = [
  "name",
  "value",
  "data",
  "operator",
  "kind",
  "computed",
  "async",
  "await",
  "optional",
  "static",
];

/** `text` with one space for each run of white space, none round it. */
export const said = (text: string): string => text.replace(SPACES, " ").trim();

/** What a node says of itself ({@link SAYING}). */
const saysOf = (node: Node): string =>
  SAYING.flatMap((key) => {
    const value = node[key];
    return value === undefined || typeof value === "object"
      ? []
      : [`${key}=${String(value)}`];
  }).join(" ");

/** The classes written in `text` from `start` to `end`, `read` the whole as its parser reads it. */
function classesAt(
  text: string,
  { end, start }: Stretch,
  read: string | null
): ClassRead[] {
  const written = [...text.slice(start, end).matchAll(WORD)];
  const undone = read?.match(WORD) ?? [];
  return written
    .map(({ 0: word, index }, at): ClassRead => ({
      kind: "class",
      start: start + index,
      end: start + index + word.length,
      text: word,
      read: undone.length === written.length ? (undone[at] ?? word) : word,
    }))
    .filter((one) => one.text !== BANG);
}

/** Reads one file's parts in. */
class Reading {
  readonly parts: Part[] = [];
  readonly unquoted: Unquoted[] = [];
  readonly #css: CssParse;
  readonly #file: string;
  readonly #styles: readonly Stretch[];
  readonly #text: string;

  constructor(
    file: string,
    text: string,
    css: CssParse,
    styles: readonly Stretch[]
  ) {
    this.#css = css;
    this.#file = file;
    this.#styles = styles;
    this.#text = text;
  }

  #add(part: Part): Part {
    this.parts.push(part);
    return part;
  }

  /** `node` and all it holds, but a style block's text, which is read as a stylesheet. `as` a class object's `key`; or a `condition` a class stands under (`class:px-4={size === "lg"}`), whose strings are no classes. */
  node(node: Node, up: Part | null, as: "condition" | "key" | null = null) {
    if (
      COMMENTS.has(node.type) ||
      this.#styles.some((one) => one.start <= node.start && node.end <= one.end)
    ) {
      return;
    }
    const part = this.#add(
      as === "condition"
        ? this.#plain(node, up)
        : this.#partOf(node, up, as === "key")
    );
    const value = this.#valueOf(node);
    if (node.type === "StyleDirective") {
      part.facts = this.#directive(node);
      if (part.facts) {
        return;
      }
    }
    const isStyle =
      value !== null &&
      node.type !== "StyleDirective" &&
      attributeName(node).toLowerCase() === "style" &&
      this.#inline(value, part);
    const key =
      node.computed === true || node.shorthand === true
        ? null
        : nodeAt(node, "key");
    const under =
      as === "condition" || node.type === "ClassDirective" ? "condition" : null;
    for (const child of childrenOf(node)) {
      if (!(isStyle && child.type === "Text")) {
        this.node(child, part, under ?? (child === key ? "key" : null));
      }
    }
  }

  /** An attribute's value where some of it is text, its parts and its whole, one with no quotes round it noted; null for any other node. */
  #valueOf(node: Node): (Stretch & { parts: Node[] }) | null {
    const parts = Array.isArray(node.value) ? (node.value as Node[]) : [];
    const [first] = parts;
    const last = parts.at(-1);
    if (!(first && last && parts.some((one) => one.type === "Text"))) {
      return null;
    }
    const { start } = first;
    const { end } = last;
    if (!QUOTES.has(this.#text[start - 1] ?? "")) {
      const text = parts
        .filter((one) => one.type === "Text")
        .map((one) => this.#text.slice(one.start, one.end))
        .join("");
      this.unquoted.push({
        start,
        end,
        text,
        whole: node.type === "StyleDirective",
      });
    }
    return { start, end, parts };
  }

  /** `node` as a part that holds no class: what it says is its own fields', a template's text its own. */
  #plain(node: Node, up: Part | null): Part {
    const { end, start, type } = node;
    return {
      kind: type,
      start,
      end,
      says:
        type === "TemplateElement"
          ? this.#text.slice(start, end)
          : saysOf(node),
      up,
      facts: null,
    };
  }

  /** `node` as a part: a string, a template's text, an attribute's, a class object's key or a `class:` directive holds classes. */
  #partOf(node: Node, up: Part | null, isKey: boolean): Part {
    const { end, start, type } = node;
    const holding = (inner: Stretch, read: unknown): Part => ({
      kind: type,
      start,
      end,
      says: "",
      up,
      inner,
      facts: classesAt(
        this.#text,
        inner,
        typeof read === "string" ? read : null
      ),
    });
    if (isKey && CLASS_KEYS.has(String(node.name ?? node.value))) {
      return this.#plain(node, up);
    }
    if (STRINGS.has(type) && typeof node.value === "string") {
      const isQuoted = QUOTES.has(this.#text[start] ?? "");
      return holding(
        isQuoted ? { start: start + 1, end: end - 1 } : { start, end },
        node.value
      );
    }
    if (type === "TemplateElement") {
      const value = node.value as { cooked?: unknown } | undefined;
      return holding({ start, end }, value?.cooked);
    }
    if (type === "Text" && up?.kind.endsWith("Attribute")) {
      return holding({ start, end }, node.data);
    }
    if (type === "ClassDirective") {
      const from = this.#text.indexOf(":", start) + 1;
      const name = String(node.name);
      return holding({ start: from, end: from + name.length }, name);
    }
    if (type === "Identifier" && isKey) {
      return holding({ start, end }, node.name);
    }
    return this.#plain(node, up);
  }

  /** The declaration a `style:` directive gives by a value written as text; null for one code gives. */
  #directive(node: Node): Fact[] | null {
    const { value } = node;
    const [only, more] = Array.isArray(value)
      ? (value as Node[])
      : [value as Node | undefined];
    if (more || !only) {
      return null;
    }
    const literal =
      only.type === "ExpressionTag" ? nodeAt(only, "expression") : null;
    const isText = literal
      ? STRINGS.has(literal.type) && typeof literal.value === "string"
      : only.type === "Text";
    if (!isText) {
      return null;
    }
    const at = literal
      ? { start: literal.start + 1, end: literal.end - 1 }
      : { start: only.start, end: only.end };
    const written = this.#text.slice(at.start, at.end);
    const text = written.replace(IMPORTANT_TAIL, "");
    return [
      {
        kind: "declaration",
        start: node.start,
        end: node.end,
        name: propertyName(attributeName(node)),
        important: text !== written || isImportantDirective(node),
        value: { start: at.start, end: at.start + text.length, text },
      },
    ];
  }

  /** A `style` attribute's declarations, what code or a character's name stands for in it read as a word; whether it is read as declarations and nothing else. */
  #inline(
    { end, parts, start }: Stretch & { parts: Node[] },
    up: Part
  ): boolean {
    let text = this.#text.slice(start, end);
    for (const one of parts) {
      if (one.type !== "Text") {
        const held = this.#text
          .slice(one.start, one.end)
          .replace(NOT_LINE_END, "_");
        text = `${text.slice(0, one.start - start)}${held}${text.slice(one.end - start)}`;
      }
    }
    text = text.replace(ENTITY, (one) => "_".repeat(one.length));
    let nodes: CssNode[];
    try {
      nodes = this.#css(text, { from: this.#file }).nodes ?? [];
    } catch {
      return false;
    }
    if (nodes.some(({ type }) => type !== "decl" && type !== "comment")) {
      return false;
    }
    for (const node of nodes) {
      this.#rule(node, text, start, up);
    }
    return true;
  }

  /** Style block or stylesheet `text`, at `start` in the file. */
  sheet(text: string, start: number): void {
    const up = this.#add({
      kind: "stylesheet",
      start,
      end: start + text.length,
      says: "",
      up: null,
      facts: null,
    });
    let nodes: CssNode[];
    try {
      nodes = this.#css(text, { from: this.#file }).nodes ?? [];
    } catch {
      // One no build reads: it stands whole, or a write in it is refused.
      up.says = text;
      return;
    }
    for (const node of nodes) {
      this.#rule(node, text, start, up);
    }
  }

  /** A node of the CSS `text`, which stands at `offset` in the file. */
  #rule(node: CssNode, text: string, offset: number, up: Part): void {
    const at = node.source?.start?.offset ?? 0;
    const start = at + offset;
    const base = { start, up, says: "", facts: null };
    if (node.type === "decl") {
      const from = at + (node.prop ?? "").length + between(node).length;
      const written = node.raws.value?.raw ?? node.value ?? "";
      const end = offset + writtenEnd(text, 0, node);
      const value = {
        start: from + offset,
        end: from + offset + written.length,
        text: this.#text.slice(from + offset, from + offset + written.length),
      };
      this.#add({
        ...base,
        kind: "declaration",
        end,
        facts: [
          {
            kind: "declaration",
            start,
            end,
            name: node.prop ?? "",
            important: node.important === true,
            value,
          },
        ],
      });
      return;
    }
    const bodied = node.nodes !== undefined;
    const end = bodied
      ? endOf(text, node.source?.end?.offset ?? at) + offset
      : headEnd(node, start);
    if (node.type === "atrule" && `@${node.name}` === APPLY) {
      const listed = paramsOf(node);
      const inner = { start: headEnd(node, start) - listed.length, end };
      this.#add({
        ...base,
        kind: APPLY,
        end,
        inner,
        facts: classesAt(this.#text, inner, null),
      });
      return;
    }
    const part = this.#add({
      ...base,
      kind: node.type,
      end,
      says: preludeOf(node, text.slice(at, end - offset)),
    });
    for (const child of node.nodes ?? []) {
      this.#rule(child, text, offset, part);
    }
  }
}

const between = (node: CssNode): string => node.raws.between ?? "";
const paramsOf = (node: CssNode): string =>
  node.raws.params?.raw ?? node.params ?? "";

/** Where the head of a group rule with no body ends. */
const headEnd = (node: CssNode, start: number): number =>
  start +
  1 +
  (node.name ?? "").length +
  (node.raws.afterName ?? "").length +
  paramsOf(node).length;

/** What a rule stands under as written: its selector, a group rule's name and what it asks; a comment's own text. */
const preludeOf = (node: CssNode, text: string): string => {
  if (node.type === "rule") {
    return said(node.raws.selector?.raw ?? node.selector ?? "");
  }
  return node.type === "atrule"
    ? said(`@${node.name ?? ""} ${paramsOf(node)}`)
    : text;
};

/** File `file` (absolute), its text `text`, read; throws what its parser throws. */
export function fileRead(
  { css, parsers }: Readers,
  file: string,
  text: string
): FileRead {
  const { parts, unquoted } = STYLESHEET.test(file)
    ? sheetRead(css, file, text)
    : codeRead({ css, parsers }, file, text);
  return { parts, text, unquoted };
}

const sheetRead = (css: CssParse, file: string, text: string): Reading => {
  const reading = new Reading(file, text, css, []);
  reading.sheet(text, 0);
  return reading;
};

const codeRead = (
  { css, parsers }: Readers,
  file: string,
  text: string
): Reading => {
  const { fragment, programs, styles } = codeOf(file, text, parsers);
  const blocks = styles.map((one) => ({
    ...one,
    end: one.start + one.text.length,
  }));
  const reading = new Reading(file, text, css, blocks);
  for (const root of fragment ? [fragment, ...programs] : programs) {
    reading.node(root, null);
  }
  for (const one of blocks) {
    reading.sheet(one.text, one.start);
  }
  return reading;
};

/** A declaration as a write means it: its value, and the rules its own text puts it in, outermost first. */
export interface Declared {
  important: boolean;
  name: string;
  value: string;
  within: string[];
}

/** A declaration's name and value as one text ({@link Declared}). */
export const declaredText = ({
  important,
  name,
  value,
}: Omit<Declared, "within">): string =>
  `${name}: ${said(value)}${important ? ` ${BANG}` : ""}`;

/** The declarations a stretch of CSS writes (a rule of its own, or declarations after a `;`), in order; null where the project's PostCSS doesn't read it. */
export function declaredIn(css: CssParse, text: string): Declared[] | null {
  let root: CssNode;
  try {
    root = css(text, { from: "written.css" });
  } catch {
    return null;
  }
  const out: Declared[] = [];
  const visit = (node: CssNode, within: string[]): void => {
    if (node.type === "decl") {
      out.push({
        name: node.prop ?? "",
        value: node.raws.value?.raw ?? node.value ?? "",
        important: node.important === true,
        within,
      });
      return;
    }
    const inside =
      node.type === "root" ? within : [...within, preludeOf(node, "")];
    for (const one of node.nodes ?? []) {
      visit(one, inside);
    }
  };
  visit(root, []);
  return out;
}
