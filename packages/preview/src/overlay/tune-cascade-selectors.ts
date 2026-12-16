/**
 * Selector work for the probe sheet (tune-cascade.ts), each complex
 * selector on its own, with `postcss-selector-parser` (the house's selector
 * parser, core `ladder-steps.ts`):
 *
 * - `subjectsOf`: a rule's selector list as complex selectors, each with
 *   the key its subject is filed under (tune-cascade-names.ts) and its text
 *   to append a suffix to; a complex selector whose subject is a
 *   pseudo-element is left out (it never styles the element itself);
 * - `wholeOf`: a nested rule's selector made whole through its parent's,
 *   per complex selector.
 */

import parser from "postcss-selector-parser";
import { ANY_KEY, classKey, idKey, tagKey } from "./tune-cascade-names";

type Selector = parser.Selector;
type Node = parser.Node;

/** Pseudo-elements CSS still accepts with one colon. */
const LEGACY_ELEMENTS = new Set([
  ":before",
  ":after",
  ":first-line",
  ":first-letter",
]);

const isPseudoElement = (node: Node): boolean =>
  node.type === "pseudo" &&
  (node.value.startsWith("::") ||
    LEGACY_ELEMENTS.has(node.value.toLowerCase()));

/** The nodes of a complex selector's subject: those after its last combinator. */
function subjectOf(selector: Selector): Node[] {
  const { nodes } = selector;
  let start = 0;
  for (let at = 0; at < nodes.length; at += 1) {
    if (nodes[at]?.type === "combinator") {
      start = at + 1;
    }
  }
  return nodes.slice(start).filter((one) => one.type !== "comment");
}

/** A complex selector that styles another tree's element: a shadow root's host (`:host`, `:host()`, `:host-context()`) or a slotted one (`::slotted()`). */
const crossesTrees = (selector: Selector): boolean => {
  let found = false;
  selector.walkPseudos((node) => {
    const name = node.value.toLowerCase();
    if (name === ":host" || name === ":host-context" || name === "::slotted") {
      found = true;
    }
  });
  return found;
};

/** Whether any node of the selector carries a namespace prefix (`svg|a`, `*|*`, `[xlink|href]`). */
function hasNamespace(root: parser.Root): boolean {
  let found = false;
  root.walk((node) => {
    const ns = (node as { namespace?: string | true }).namespace;
    if (ns !== undefined && ns !== "") {
      found = true;
    }
  });
  return found;
}

/**
 * The key a subject compound is filed under: its id, else its last class,
 * else its tag, else none. Only the compound's own nodes count (never one
 * inside `:is()` or `:not()`), so every element the compound matches
 * carries the key. A document in quirks mode matches classes and ids
 * without case: there they are not keys.
 */
function keyOf(subject: Node[], quirks: boolean): string {
  let cls: string | null = null;
  let tag: string | null = null;
  for (const node of subject) {
    if (node.type === "id" && !quirks) {
      return idKey(node.value);
    }
    if (node.type === "class" && !quirks) {
      cls = node.value;
    } else if (node.type === "tag") {
      tag = node.value;
    }
  }
  if (cls !== null) {
    return classKey(cls);
  }
  return tag === null ? ANY_KEY : tagKey(tag);
}

/** A parsed selector list's subjects ({@link subjectsOf}). */
function subjectsIn(
  root: parser.Root,
  quirks: boolean,
  shadow: boolean
): Subjects {
  if (hasNamespace(root)) {
    return { kind: "uncopyable", reason: "namespace" };
  }
  const list: Subject[] = [];
  for (const selector of root.nodes) {
    const one = subjectIn(selector, quirks, shadow);
    if (one === "unmarkable") {
      return {
        kind: "uncopyable",
        reason: "a selector the probe sheet can't mark",
      };
    }
    if (one !== "none") {
      list.push(one);
    }
  }
  return list.length > 0 ? { kind: "subjects", list } : { kind: "none" };
}

/** One complex selector's subject: its key and text; none where it styles no element of this tree; unmarkable where it can't take a mark. */
function subjectIn(
  selector: Selector,
  quirks: boolean,
  shadow: boolean
): Subject | "none" | "unmarkable" {
  if (crossesTrees(selector)) {
    return shadow ? "unmarkable" : "none";
  }
  const subject = subjectOf(selector);
  if (subject.length === 0) {
    return "unmarkable";
  }
  return subject.some(isPseudoElement)
    ? "none"
    : { key: keyOf(subject, quirks), text: selector.toString().trim() };
}

/** One complex selector of a rule's list: its key, and its text, which a suffix appended to adds to its subject. */
interface Subject {
  key: string;
  text: string;
}

export type Subjects =
  | { kind: "subjects"; list: Subject[] }
  /** Every complex selector's subject is a pseudo-element: the rule never styles an element itself. */
  | { kind: "none" }
  /** The rule can't be copied faithfully: the parser rejects it, or it carries a namespace prefix. */
  | { kind: "uncopyable"; reason: string };

/** Each selector parsed once for the page's life: a rebuild after a stylesheet change meets mostly the same selectors again. */
const cache = new Map<string, Subjects>();

/**
 * `selectorText`'s complex selectors, each with its subject's key
 * ({@link Subject}). One that styles another tree's element (`:host`,
 * `::slotted()`) never matches in a document's own sheet and is left out
 * there; in a shadow root's sheet it can't take a mark on its subject, and
 * the rule is not copied.
 */
export function subjectsOf(
  selectorText: string,
  quirks: boolean,
  shadow: boolean
): Subjects {
  const key = `${quirks ? "q" : "s"}${shadow ? "h" : "d"}\u0000${selectorText}`;
  const hit = cache.get(key);
  if (hit) {
    return hit;
  }
  let out: Subjects;
  try {
    out = subjectsIn(parser().astSync(selectorText), quirks, shadow);
  } catch {
    out = { kind: "uncopyable", reason: "selector" };
  }
  cache.set(key, out);
  return out;
}

/**
 * A nested rule's selector made whole: in each complex selector, `&` stands
 * for `:is(parent)`; one without `&` is a descendant of it (or of the
 * relative combinator it starts with). A top-level rule's is its own.
 */
export function wholeOf(selectorText: string, parent: string | null): string {
  if (parent === null) {
    return selectorText;
  }
  try {
    const root = parser().astSync(selectorText);
    return root.nodes
      .map((selector) => {
        let nests = false;
        selector.walkNesting((node) => {
          nests = true;
          node.value = `:is(${parent})`;
        });
        const text = selector.toString().trim();
        return nests ? text : `:is(${parent}) ${text}`;
      })
      .join(", ");
  } catch {
    return `:is(${parent}) :is(${selectorText})`;
  }
}

/** Whether `el` matches `selector`; false where the engine rejects it. */
/**
 * The pseudo-classes the pick itself puts the element and its ancestors
 * in: the pointer is over them as it presses (`:hover`, an ancestor's
 * `group-hover:` too) and holds them active while it is down. A press
 * prevents its default, so focus never moves with it: a focus state is the
 * page's own and is read as it stands.
 */
const PICK_STATES = new Set([":hover", ":active"]);
const PICK_STATE_TEXT = /:(?:hover|active)\b/iu;
const restCache = new Map<string, string>();

/**
 * `selectorText` as it matches with the pointer away (the probe sheet's
 * copies, so a pick reads the element at rest): each pick state a selector
 * tests made one no element is in (`:not(*)`), so `.a:hover` never
 * matches and `.a:not(:hover)` always does.
 */
export function atRest(selectorText: string): string {
  if (!PICK_STATE_TEXT.test(selectorText)) {
    return selectorText;
  }
  const hit = restCache.get(selectorText);
  if (hit !== undefined) {
    return hit;
  }
  let out = selectorText;
  try {
    out = parser((root) => {
      root.walkPseudos((node) => {
        if (PICK_STATES.has(node.value.toLowerCase())) {
          node.replaceWith(
            parser.pseudo({
              value: ":not",
              nodes: [
                parser.selector({ nodes: [parser.universal()], value: "" }),
              ],
            })
          );
        }
      });
    }).processSync(selectorText);
  } catch {
    // A selector the parser can't read: copied as it stands (subjectsOf lists it as not copied).
  }
  restCache.set(selectorText, out);
  return out;
}

export function safeMatch(el: Element, selector: string): boolean {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
}

const SELECTOR_BOUNDARY = /[\s,.:[>+~){#]/u;

/** Whether `selector` contains class token `.${name}` at a token boundary (so `.text-tx` does not match `.text-tx-2`). */
export function selectorHasClass(selector: string, name: string): boolean {
  const token = `.${CSS.escape(name)}`;
  let from = 0;
  for (;;) {
    const at = selector.indexOf(token, from);
    if (at === -1) {
      return false;
    }
    const next = selector[at + token.length];
    if (next === undefined || SELECTOR_BOUNDARY.test(next)) {
      return true;
    }
    from = at + token.length;
  }
}

/** The combinators past which a compound stands on an ancestor: a child's (`>`) and a descendant's (white space). */
const ANCESTOR_COMBINATORS = new Set([">", " "]);

/** Each selector's answer of {@link ancestorClassesOf}: a pick asks it of the same few for every part. */
const ancestorsKept = new Map<string, readonly string[]>();

/**
 * The classes a selector names on an ancestor of the element it styles:
 * each class of a compound followed by a child or descendant combinator,
 * in any complex selector of it, one inside `:where()` or `:is()` too
 * (`:where(.space-y-4 > :not(:last-child))` names `space-y-4`). None inside
 * `:not()`, which an element matches by lacking it.
 */
export function ancestorClassesOf(selector: string): readonly string[] {
  let names = ancestorsKept.get(selector);
  if (!names) {
    names = readAncestorClasses(selector);
    ancestorsKept.set(selector, names);
  }
  return names;
}

function readAncestorClasses(selector: string): string[] {
  let root: parser.Root;
  try {
    root = parser().astSync(selector);
  } catch {
    return [];
  }
  const found = new Set<string>();
  root.walk((node) => {
    if (node.type !== "selector") {
      return;
    }
    let compound: string[] = [];
    for (const one of node.nodes) {
      if (one.type === "class") {
        compound.push(one.value);
      } else if (one.type === "combinator") {
        if (ANCESTOR_COMBINATORS.has(one.value.trim() || " ")) {
          for (const name of compound) {
            found.add(name);
          }
        }
        compound = [];
      }
    }
  });
  root.walkPseudos((pseudo) => {
    if (pseudo.value.toLowerCase() === ":not") {
      pseudo.walkClasses((one) => {
        found.delete(one.value);
      });
    }
  });
  return [...found];
}
