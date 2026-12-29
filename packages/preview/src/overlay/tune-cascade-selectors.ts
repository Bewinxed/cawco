/**
 * Selector work for the probe sheet (tune-cascade.ts), each complex
 * selector on its own, with `postcss-selector-parser` (the house's selector
 * parser, core `ladder-steps.ts`):
 *
 * - `subjectsSteps`: a rule's selector list as complex selectors, each with
 *   the key its subject is filed under (tune-cascade-names.ts) and its text
 *   to append a suffix to; a complex selector whose subject is a
 *   pseudo-element is left out (it never styles the element itself);
 * - `atRest`: a selector as it matches with the pointer away;
 * - `wholeOf`: a nested rule's selector made whole through its parent's,
 *   per complex selector.
 *
 * A list is parsed a complex selector at a time ({@link complexSelectors}),
 * each kept for the page's life, and the stepped forms yield between them:
 * a stylesheet's longest list (the dashboard's ladder, 60 selectors) parsed
 * whole took one task of 18 ms in Firefox.
 */

import {
  compare,
  type Specificity,
  selectorSpecificity,
} from "@csstools/selector-specificity";
import parser from "postcss-selector-parser";
import { ANY_KEY, classKey, idKey, tagKey } from "./tune-cascade-names";
import { finished, type Steps } from "./tune-slices";

/**
 * A selector list's complex selectors, each as written, the white space
 * round it kept: split at each comma outside parentheses, brackets and
 * strings, an escaped character read as itself. Joined by commas they are
 * the list again.
 */
function complexSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let at = 0; at < list.length; at += 1) {
    const char = list[at];
    if (char === "\\") {
      at += 1;
    } else if (quote) {
      if (char === quote) {
        quote = "";
      }
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "(" || char === "[") {
      depth += 1;
    } else if (char === ")" || char === "]") {
      depth -= 1;
    } else if (char === "," && depth === 0) {
      out.push(list.slice(start, at));
      start = at + 1;
    }
  }
  out.push(list.slice(start));
  return out;
}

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

/** One complex selector read: its subject; none where it styles no element of this tree; why it can't be copied. */
type Read = Subject | "none" | "unmarkable" | "namespace" | "unparsed";

/** A complex selector of one class and nothing else, its name with no escape (`.flex`, `.p-4`): its subject is that class, read with no parse. */
const PLAIN_CLASS = /^\s*\.-?[A-Za-z_][\w-]*\s*$/u;

/** A selector's reading mode: in a document in quirks mode or not, in a shadow root's sheet or a document's. */
const modeOf = (quirks: boolean, shadow: boolean): number =>
  (quirks ? 2 : 0) + (shadow ? 1 : 0);

/** Each complex selector read once for the page's life, by mode: a rebuild after a stylesheet change meets mostly the same selectors again. */
const reads = [0, 1, 2, 3].map(() => new Map<string, Read>());
/** Each list's subjects, by mode. */
const cache = [0, 1, 2, 3].map(() => new Map<string, Subjects>());

/** One complex selector's subject ({@link subjectIn}). */
function readOf(piece: string, quirks: boolean, shadow: boolean): Read {
  const kept = reads[modeOf(quirks, shadow)];
  const hit = kept?.get(piece);
  if (hit) {
    return hit;
  }
  let out: Read;
  if (PLAIN_CLASS.test(piece)) {
    const text = piece.trim();
    out = { key: quirks ? ANY_KEY : classKey(text.slice(1)), text };
  } else {
    try {
      const root = parser().astSync(piece);
      const [selector] = root.nodes;
      if (hasNamespace(root)) {
        out = "namespace";
      } else if (selector && root.nodes.length === 1) {
        out = subjectIn(selector, quirks, shadow);
      } else {
        out = "unparsed";
      }
    } catch {
      out = "unparsed";
    }
  }
  kept?.set(piece, out);
  return out;
}

/** A list's subjects from its complex selectors' reads: not copied where the parser rejects one, one carries a namespace or one can't take a mark, in that order. */
function subjectsIn(read: readonly Read[]): Subjects {
  if (read.includes("unparsed")) {
    return { kind: "uncopyable", reason: "selector" };
  }
  if (read.includes("namespace")) {
    return { kind: "uncopyable", reason: "namespace" };
  }
  if (read.includes("unmarkable")) {
    return {
      kind: "uncopyable",
      reason: "a selector the probe sheet can't mark",
    };
  }
  const list = read.filter((one): one is Subject => typeof one !== "string");
  return list.length > 0 ? { kind: "subjects", list } : { kind: "none" };
}

/**
 * `selectorText`'s complex selectors, each with its subject's key
 * ({@link Subject}), a step each. One that styles another tree's element
 * (`:host`, `::slotted()`) never matches in a document's own sheet and is
 * left out there; in a shadow root's sheet it can't take a mark on its
 * subject, and the rule is not copied.
 */
export function* subjectsSteps(
  selectorText: string,
  quirks: boolean,
  shadow: boolean
): Steps<Subjects> {
  const kept = cache[modeOf(quirks, shadow)];
  const hit = kept?.get(selectorText);
  if (hit) {
    return hit;
  }
  const read: Read[] = [];
  if (selectorText.includes(",")) {
    for (const [at, piece] of complexSelectors(selectorText).entries()) {
      if (at > 0) {
        yield;
      }
      read.push(readOf(piece, quirks, shadow));
    }
  } else {
    read.push(readOf(selectorText, quirks, shadow));
  }
  const out = subjectsIn(read);
  kept?.set(selectorText, out);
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

/**
 * What a complex selector says of the element it styles and its context,
 * read once for the page's life: how many of its top-level combinators
 * step to an ancestor (white space, `>`) and to a sibling (`+`, `~`); its
 * subject compound's own tag, classes and ids (never one inside `:is()` or
 * `:not()`) and whether it is `:root`; and where it names an `@scope`'s
 * root (`:scope`, `&`): nowhere, only as a simple selector of a subject
 * compound with no combinator before it, or anywhere else.
 */
export interface Shape {
  ancestors: number;
  classes: string[];
  ids: string[];
  root: boolean;
  scope: "none" | "subject" | "inner";
  siblings: number;
  tag: string | null;
}

/** The combinators past which a compound stands on an ancestor: a child's (`>`) and a descendant's (white space). */
const ANCESTOR_COMBINATORS = new Set([">", " "]);

const shapes = new Map<string, Shape | null>();
const SCOPE_TEXT = /&|:scope/iu;

/** A complex selector's {@link Shape}; null where the parser can't read it. */
export function shapeOf(selector: string): Shape | null {
  if (shapes.has(selector)) {
    return shapes.get(selector) ?? null;
  }
  let out: Shape | null = null;
  if (PLAIN_CLASS.test(selector)) {
    out = {
      ancestors: 0,
      siblings: 0,
      tag: null,
      classes: [selector.trim().slice(1)],
      ids: [],
      root: false,
      scope: "none",
    };
  } else {
    try {
      const [complex] = parser().astSync(selector).nodes;
      if (complex) {
        out = shapeIn(complex, SCOPE_TEXT.test(selector));
      }
    } catch {
      out = null;
    }
  }
  shapes.set(selector, out);
  return out;
}

const isScopeRoot = (node: Node): boolean =>
  node.type === "nesting" ||
  (node.type === "pseudo" && node.value.toLowerCase() === ":scope");

/** A subject compound's own simple selectors read into `shape`; how many name a scope's root. */
function readSubject(subject: readonly Node[], shape: Shape): number {
  let roots = 0;
  for (const node of subject) {
    if (node.type === "tag") {
      shape.tag = node.value.toLowerCase();
    } else if (node.type === "universal") {
      shape.tag = "*";
    } else if (node.type === "class") {
      shape.classes.push(node.value);
    } else if (node.type === "id") {
      shape.ids.push(node.value);
    } else if (node.type === "pseudo" && node.value.toLowerCase() === ":root") {
      shape.root = true;
    } else if (isScopeRoot(node)) {
      roots += 1;
    }
  }
  return roots;
}

/** How many nodes of a complex selector name a scope's root, at any depth. */
function scopeRootsIn(complex: Selector): number {
  let all = 0;
  complex.walk((node) => {
    if (isScopeRoot(node)) {
      all += 1;
    }
  });
  return all;
}

function shapeIn(complex: Selector, mayName: boolean): Shape {
  const shape: Shape = {
    ancestors: 0,
    siblings: 0,
    tag: null,
    classes: [],
    ids: [],
    root: false,
    scope: "none",
  };
  let subject: Node[] = [];
  for (const node of complex.nodes) {
    if (node.type === "combinator") {
      const ancestor = ANCESTOR_COMBINATORS.has(node.value.trim() || " ");
      shape.ancestors += ancestor ? 1 : 0;
      shape.siblings += ancestor ? 0 : 1;
      subject = [];
    } else if (node.type !== "comment") {
      subject.push(node);
    }
  }
  const atTop = readSubject(subject, shape);
  const all = mayName ? scopeRootsIn(complex) : 0;
  if (all > 0) {
    shape.scope =
      all === atTop && shape.ancestors + shape.siblings === 0
        ? "subject"
        : "inner";
  }
  return shape;
}

/** Each complex selector `S` the engine takes inside `:is(S, :not(*))`, by window: `:is()` drops an argument it rejects without a word, so a probe rule copied from one would match nothing. */
const supported = new WeakMap<Window, Map<string, boolean>>();

/** Whether `view`'s engine takes `selector` as a selector (`CSS.supports("selector(…)")`). */
export function supportsSelector(
  view: Window & typeof globalThis,
  selector: string
): boolean {
  let kept = supported.get(view);
  if (!kept) {
    kept = new Map();
    supported.set(view, kept);
  }
  let ok = kept.get(selector);
  if (ok === undefined) {
    try {
      ok = view.CSS.supports(`selector(${selector})`);
    } catch {
      ok = false;
    }
    kept.set(selector, ok);
  }
  return ok;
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

/** One complex selector at rest ({@link atRest}). */
function pieceAtRest(piece: string): string {
  if (!PICK_STATE_TEXT.test(piece)) {
    return piece;
  }
  const hit = restCache.get(piece);
  if (hit !== undefined) {
    return hit;
  }
  let out = piece;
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
    }).processSync(piece);
  } catch {
    // A selector the parser can't read: copied as it stands (subjectsSteps lists it as not copied).
  }
  restCache.set(piece, out);
  return out;
}

/**
 * `selectorText` as it matches with the pointer away (the probe sheet's
 * copies, so a pick reads the element at rest), a complex selector a step:
 * each pick state a selector tests made one no element is in (`:not(*)`),
 * so `.a:hover` never matches and `.a:not(:hover)` always does.
 */
export function* atRestSteps(selectorText: string): Steps<string> {
  if (!PICK_STATE_TEXT.test(selectorText)) {
    return selectorText;
  }
  const out: string[] = [];
  for (const [at, piece] of complexSelectors(selectorText).entries()) {
    if (at > 0) {
      yield;
    }
    out.push(pieceAtRest(piece));
  }
  return out.join(",");
}

/** {@link atRestSteps} run to its end. */
export const atRest = (selectorText: string): string =>
  finished(atRestSteps(selectorText));

export function safeMatch(el: Element, selector: string): boolean {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
}

/** Each complex selector of `list` that `el` matches, asked as `as` gives it. */
export const matchingOn = (
  el: Element,
  list: string,
  as: (selector: string) => string = (one) => one
): string[] => complexSelectors(list).filter((one) => safeMatch(el, as(one)));

const specificities = new Map<string, Specificity | null>();
/** A complex selector's specificity; null where the parser can't read it. */
function specificityOf(selector: string): Specificity | null {
  let kept = specificities.get(selector);
  if (kept === undefined) {
    try {
      const [complex] = parser().astSync(selector).nodes;
      kept = complex ? selectorSpecificity(complex) : null;
    } catch {
      kept = null;
    }
    specificities.set(selector, kept);
  }
  return kept;
}

/** The specificity a rule has on an element by the complex selectors of its list that match it, the greatest; null for none, or one the parser can't read. */
export function specificityAmong(
  selectors: readonly string[]
): Specificity | null {
  const all = selectors.map(specificityOf);
  const told = all.filter((one) => one !== null);
  return told.length === all.length
    ? (told.toSorted(compare).at(-1) ?? null)
    : null;
}

const SELECTOR_BOUNDARY = /[\s,.:[>+~){#]/u;

/** `selector` split round each class token `.${name}` in it, at a token boundary (so `.text-tx` is none of `.text-tx-2`'s). */
function splitAtClass(selector: string, name: string): string[] {
  const token = `.${CSS.escape(name)}`;
  const out: string[] = [];
  let start = 0;
  for (let at = selector.indexOf(token); at !== -1;) {
    const end = at + token.length;
    const next = selector[end];
    if (next === undefined || SELECTOR_BOUNDARY.test(next)) {
      out.push(selector.slice(start, at));
      start = end;
    }
    at = selector.indexOf(token, end);
  }
  return [...out, selector.slice(start)];
}

/** Whether `selector` contains class `name`. */
export const selectorHasClass = (selector: string, name: string): boolean =>
  splitAtClass(selector, name).length > 1;

/** `selector` with class `name` as `:scope`, which `matches()` takes for the element asked: what the rule says of it but the class. */
export const withoutClass = (selector: string, name: string): string =>
  splitAtClass(selector, name).join(":scope");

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
