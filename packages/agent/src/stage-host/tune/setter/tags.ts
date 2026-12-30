/**
 * Tags in a parsed file (source.ts `Code`), with the nodes round them: the
 * walk reads a tag's scope off its ancestors (the template blocks and
 * functions it stands in), so a tag is found with its path from the file's
 * root. Every span is an offset into the file's own text.
 */

import {
  attributeName,
  type Code,
  childrenOf,
  type Node,
  nameOf,
  nodeAt,
  nodesAt,
  textOf,
} from "../source";

/** A node's children under `key` (none for no node). */
export const listAt = (node: Node | null, key: string): Node[] =>
  node ? nodesAt(node, key) : [];

/** The ancestors of the first node `found` takes, outermost first, ending with it; null when none is. Only what `mayHold` says may hold it is gone through. */
function pathTo(
  root: Node,
  found: (node: Node) => boolean,
  mayHold: (node: Node) => boolean
): Node[] | null {
  if (found(root)) {
    return [root];
  }
  for (const child of childrenOf(root).filter(mayHold)) {
    const tail = pathTo(child, found, mayHold);
    if (tail) {
      return [root, ...tail];
    }
  }
  return null;
}

/** Every node under `root`, depth first. */
export function* everyNode(root: Node): Generator<Node> {
  yield root;
  for (const child of childrenOf(root)) {
    yield* everyNode(child);
  }
}

const ELEMENTS = new Set([
  "RegularElement",
  "SvelteElement",
  "JSXOpeningElement",
]);
const TAGS = new Set([...ELEMENTS, "Component", "SvelteComponent"]);
/** The tags a component's call is: a Svelte component, or a JSX tag (an element or a component alike). */
const COMPONENT_TAGS = new Set([
  "Component",
  "SvelteComponent",
  "JSXOpeningElement",
]);

/** The roots a file's tags stand under: a Svelte template, else its programs. */
const tagRoots = (code: Code): Node[] =>
  code.fragment ? [code.fragment] : code.programs;

/**
 * The tag whose node starts at `offset` among `kinds`, with its ancestors:
 * a JSX element's opening tag stands for it (an element's node starts where
 * its opening tag does).
 */
function tagPathAt(
  code: Code,
  offset: number,
  kinds: Set<string>
): Node[] | null {
  // A script's nodes each stand inside the one that holds them; a template's may be made of parts that stand apart.
  const mayHold = code.fragment
    ? () => true
    : ({ end, start }: Node) => start <= offset && offset < end;
  for (const root of tagRoots(code)) {
    const path = pathTo(
      root,
      (node) =>
        node.start === offset &&
        (kinds.has(node.type) ||
          (node.type === "JSXElement" && kinds.has("JSXOpeningElement"))),
      mayHold
    );
    const last = path?.at(-1);
    if (path && last?.type === "JSXElement") {
      const opening = nodeAt(last, "openingElement");
      return opening ? [...path, opening] : null;
    }
    if (path) {
      return path;
    }
  }
  return null;
}

/** The element written at `offset` (its tag's node last) with its ancestors. */
export const elementPathAt = (code: Code, offset: number): Node[] | null =>
  tagPathAt(code, offset, ELEMENTS);

/** Every element a file writes, in its order. */
export const elementsIn = (code: Code): Node[] =>
  tagRoots(code).flatMap((root) =>
    [...everyNode(root)].filter(({ type }) => ELEMENTS.has(type))
  );

/** The tag written at `offset`, a component's call among them, with its ancestors. */
export const tagPathAtOffset = (code: Code, offset: number): Node[] | null =>
  tagPathAt(code, offset, TAGS);

/** Whether a tag is a component's call (a Svelte component, or a JSX tag). */
export const isComponentTag = (tag: Node): boolean =>
  COMPONENT_TAGS.has(tag.type);

/** A tag's name as written (`div`, `Button`, `Foo.Bar`). */
export const tagNameOf = (code: Code, tag: Node): string => {
  const own = nameOf(tag);
  if (own) {
    return own;
  }
  const name = nodeAt(tag, "name");
  return name ? textOf(code, name) : "";
};

/** A tag's attribute named `key` (`class`, `className`), a directive's name aside. */
export const attributeNamed = (tag: Node, key: string): Node | null =>
  nodesAt(tag, "attributes").find(
    (one) =>
      (one.type === "Attribute" || one.type === "JSXAttribute") &&
      attributeName(one) === key
  ) ?? null;

/**
 * How a project's JSX writes an element's class (setter/project.ts
 * `jsxClassOf`): the attribute a tag that writes none is given, React's
 * `className` or the `class` Preact, Solid and Qwik write; and whether
 * Solid 1's `classList={{ … }}` stands beside it, its keys classes (Solid
 * 2 dropped it for `class` objects and arrays, which the walk reads as
 * any class expression).
 */
export interface JsxClass {
  key: "class" | "className";
  list: boolean;
}

/**
 * The attributes a tag's class is read from: a Svelte or HTML tag's
 * `class`; a JSX tag's own `className` or `class`, whichever it writes
 * (each framework but React takes both), else the project's; and Solid's
 * `classList`.
 */
export function classKeysOf(
  code: Code,
  tag: Node,
  jsx: JsxClass
): { key: string; list: string | null } {
  // A template's tags take `class` (Svelte's, Vue's, an HTML file's; Astro's JSX too).
  if (code.fragment || code.classKey === "class") {
    return { key: "class", list: null };
  }
  const written = ["className", "class"].find((key) =>
    attributeNamed(tag, key)
  );
  return { key: written ?? jsx.key, list: jsx.list ? "classList" : null };
}

/** Whether code can reach a tag's element to change its classes: an attachment, an action, a `bind:this`, a JSX `ref`. */
export const touchedByCode = (tag: Node): boolean =>
  nodesAt(tag, "attributes").some(
    (one) =>
      one.type === "AttachTag" ||
      one.type === "UseDirective" ||
      (one.type === "BindDirective" && attributeName(one) === "this") ||
      (one.type === "JSXAttribute" && attributeName(one) === "ref")
  );
