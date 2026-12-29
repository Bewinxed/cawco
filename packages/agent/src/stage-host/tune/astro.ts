/**
 * An Astro component as Tune reads it (Tune plan v3 §3.4, §4.1's Astro
 * row): the project's own Astro compiler (`@astrojs/compiler-rs`, which
 * Astro 7 compiles with) parses it into ESTree, its frontmatter a program
 * and its template JSX, every offset the file's own. The setter core's one
 * walk reads it as it reads JSX:
 *
 * - The template is a program of its own beside the frontmatter, so a name
 *   inside `{items.map((item) => <li class={item.cls}>)}` is bound by the
 *   function round it, and every other name by the frontmatter.
 * - `class="…"`, `class={…}` and `class:list={…}` each `mergesInto` the
 *   tag's class: Astro joins `class` with `class:list`, so the walk reads
 *   every one, and a spread beside them.
 * - `Astro` is Astro's own global: a prop read off `Astro.props` comes from
 *   a use site the page never names (Astro renders on the server).
 * - Each `<style>` Astro extracts (not `is:inline`) is a style block, in
 *   the order its sheets are indexed, scoped unless `is:global`.
 * - A value written with no quotes (`class=px-4`) is an attribute's text,
 *   as HTML's is: the compiler gives a string for it, and no quotes stand
 *   round it.
 * - A file the compiler reports an error in is refused with its words.
 */

import { tuneWords } from "@cawco/core/words/tune";
import type { Code, Node, StyleBlock } from "./source";

/** A message of the compiler's about the file. */
interface AstroDiagnostic {
  severity: "error" | "warning" | "information" | "hint";
  text: string;
}

/** The project's Astro compiler's `parse`: the file's AST as ESTree and JSX. */
export type AstroParse = (source: string) => {
  ast: unknown;
  diagnostics: AstroDiagnostic[];
};

/** Whether a value is a node of the AST. */
const isNode = (value: unknown): value is Node =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Node).type === "string" &&
  typeof (value as Node).start === "number";

/**
 * Every node under `node`, depth first, each `TemplateElement` set to its
 * text alone: the compiler spans it from its opening backtick or `}` to its
 * `${` or closing backtick, where Babel and the walk span the text between.
 */
function settled(node: Node, text: string): void {
  if (node.type === "TemplateElement") {
    const raw = (node.value as { raw?: unknown } | undefined)?.raw;
    if (
      typeof raw === "string" &&
      (text[node.start] === "`" || text[node.start] === "}")
    ) {
      node.start += 1;
      node.end = node.start + raw.length;
    }
  }
  for (const value of Object.values(node)) {
    for (const one of Array.isArray(value) ? value : [value]) {
      if (isNode(one)) {
        settled(one, text);
      }
    }
  }
}

/** A JSX attribute's name as written (`class`, `class:list`, `is:inline`). */
const nameOfAttribute = (attribute: Node): string => {
  const name = attribute.name as
    { name?: unknown; namespace?: { name?: unknown } } | undefined;
  if (typeof name?.name === "string") {
    return typeof name.namespace?.name === "string"
      ? `${name.namespace.name}:${name.name}`
      : name.name;
  }
  return "";
};

/** The attributes of a JSX element's opening tag. */
const attributesOf = (element: Node): Node[] => {
  const opening = element.openingElement as Node | undefined;
  const list = opening?.attributes;
  return Array.isArray(list) ? list.filter(isNode) : [];
};

/** Each element of the template, depth first. */
function* elementsIn(node: Node): Generator<Node> {
  if (node.type === "JSXElement") {
    yield node;
  }
  for (const value of Object.values(node)) {
    for (const one of Array.isArray(value) ? value : [value]) {
      if (isNode(one)) {
        yield* elementsIn(one);
      }
    }
  }
}

/** The style blocks Astro extracts from the template, in order: each `<style>` but an `is:inline` one. */
function styleBlocks(body: Node, text: string): StyleBlock[] {
  const out: StyleBlock[] = [];
  for (const element of elementsIn(body)) {
    const opening = element.openingElement as Node | undefined;
    const closing = element.closingElement as Node | undefined;
    const tag = (opening?.name as { name?: unknown } | undefined)?.name;
    const names = attributesOf(element).map(nameOfAttribute);
    if (tag === "style" && opening && closing && !names.includes("is:inline")) {
      out.push({
        start: opening.end,
        text: text.slice(opening.end, closing.start),
        scoped: !names.includes("is:global"),
      });
    }
  }
  return out;
}

const QUOTES = new Set(['"', "'"]);

/** Reads each attribute as the walk takes it: a class one (`class`, `class:list`) as one Astro joins into the tag's class, a value with no quotes as text. */
function attributesRead(body: Node, text: string): void {
  for (const element of elementsIn(body)) {
    for (const attribute of attributesOf(element)) {
      const { value } = attribute;
      if (
        isNode(value) &&
        value.type === "Literal" &&
        !QUOTES.has(text[value.start] ?? "")
      ) {
        const { end, start } = value;
        attribute.value = [{ type: "Text", start, end, data: value.value }];
      }
      const name = nameOfAttribute(attribute);
      if (
        attribute.type === "JSXAttribute" &&
        (name === "class" || name === "class:list")
      ) {
        attribute.mergesInto = "class";
      }
    }
  }
}

/** An Astro file read with the project's compiler into Tune's `Code`. */
export function astroCode(file: string, text: string, parse: AstroParse): Code {
  const { ast, diagnostics } = parse(text);
  const error = diagnostics.find((one) => one.severity === "error");
  if (error) {
    throw new Error(`the project's Astro compiler reports: ${error.text}`);
  }
  if (!isNode(ast)) {
    throw new Error("the project's Astro compiler gave no syntax tree.");
  }
  const frontmatter = (ast.frontmatter as { program?: unknown } | null)
    ?.program;
  const nodes = Array.isArray(ast.body) ? ast.body.filter(isNode) : [];
  const template: Node = {
    type: "Program",
    start: nodes[0]?.start ?? text.length,
    end: nodes.at(-1)?.end ?? text.length,
    body: nodes,
  };
  const programs = [...(isNode(frontmatter) ? [frontmatter] : []), template];
  for (const program of programs) {
    settled(program, text);
  }
  attributesRead(template, text);
  return {
    file,
    text,
    classKey: "class",
    fragment: null,
    programs,
    styles: styleBlocks(template, text),
    opaque: [
      {
        name: "Astro",
        why: "Astro's own global: its props come from a use site the page doesn't name",
        said: tuneWords.fromAstroProps,
      },
    ],
  };
}
