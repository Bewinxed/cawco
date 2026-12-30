/**
 * Selector work for the probe sheet (tune-cascade.ts), each complex
 * selector on its own, as the browser writes it out (`selectorText`):
 *
 * - `scanned`: what one says of its subject and its context, read by one
 *   scan of its tokens. `postcss-selector-parser`, the house's parser (core
 *   `ladder-steps.ts`), makes a node of each and is asked only where a
 *   selector is rewritten: the dashboard's 6,790 took it 100 ms, and take
 *   the scan a fifth of that, saying the same of every one;
 * - `subjectsSteps`: a rule's selector list as complex selectors, each with
 *   the key its subject is filed under (tune-cascade-names.ts) and its text
 *   to append a suffix to; a complex selector whose subject is a
 *   pseudo-element is left out (it never styles the element itself);
 * - `atRest`: a selector as it matches with the pointer away;
 * - `wholeOf`: a nested rule's selector made whole through its parent's,
 *   per complex selector.
 *
 * A list is read a complex selector at a time ({@link complexSelectors}),
 * each kept for the page's life, and the stepped forms yield between them.
 */

import parser from "postcss-selector-parser";
import { ANY_KEY, classKey, idKey, tagKey } from "./tune-cascade-names";
import { finished, type Steps } from "./tune-slices";

/** Among a subject's carriers ({@link Subject}), those of the rule it nests in, which it is (`&:hover`). */
const OUTER_KEY = "&";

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

/** Pseudo-elements CSS still accepts with one colon. */
const LEGACY_ELEMENTS = new Set([
  ":before",
  ":after",
  ":first-line",
  ":first-letter",
]);

/** The pseudo-classes an element matches by matching one selector of their list. */
const TAKES_ONE = new Set([":is", ":where"]);

/** What a compound has of its own, never what stands inside a function of it: its classes, its ids and its tag (`*` for any), whether it is `:root` or a pseudo-element's, the list of each `:is()` and `:where()`, and how often it names the rule round it or an `@scope`'s root (`&`, `:scope`). */
interface Own {
  classes: string[];
  element: boolean;
  ids: string[];
  lists: string[];
  /** Whether it is the rule round it (`&`). */
  nests: boolean;
  root: boolean;
  roots: number;
  tag: string | null;
}

const ownNone = (): Own => ({
  classes: [],
  element: false,
  ids: [],
  lists: [],
  nests: false,
  root: false,
  roots: 0,
  tag: null,
});

/**
 * The key a subject compound is filed under: its id, else its last class,
 * else its tag, else none. Only the compound's own nodes count (never one
 * inside `:is()` or `:not()`), so every element the compound matches
 * carries the key. A document in quirks mode matches classes and ids
 * without case: there they are not keys.
 */
function keyOf({ classes, ids, tag }: Own, quirks: boolean): string {
  const [id] = ids;
  const cls = classes.at(-1);
  if (id !== undefined && !quirks) {
    return idKey(id);
  }
  if (cls !== undefined && !quirks) {
    return classKey(cls);
  }
  return tag === null || tag === "*" ? ANY_KEY : tagKey(tag);
}

/**
 * The keys one of which every element a subject compound matches carries:
 * its own ({@link keyOf}); else those of the rule round it, for `&`; else
 * those of a list it takes one selector of (`:is(:where(.group):hover
 * .tx)`); else none ({@link ANY_KEY}).
 */
function carriersIn(own: Own, quirks: boolean): string[] {
  const key = keyOf(own, quirks);
  if (key !== ANY_KEY) {
    return [key];
  }
  if (own.nests) {
    return [OUTER_KEY];
  }
  for (const list of own.lists) {
    const keys = complexSelectors(list).flatMap((one) =>
      carriersIn(scanned(one).own ?? ownNone(), quirks)
    );
    if (!keys.includes(ANY_KEY)) {
      return keys;
    }
  }
  return [ANY_KEY];
}

/** One complex selector of a rule's list: its key, and its text, which a suffix appended to adds to its subject. */
export interface Subject {
  /** The keys one of which every element it styles carries ({@link carriersIn}). */
  carriers: readonly string[];
  key: string;
  text: string;
}

export type Subjects =
  | { kind: "subjects"; list: Subject[] }
  /** Every complex selector's subject is a pseudo-element: the rule never styles an element itself. */
  | { kind: "none" }
  /** The rule can't be copied faithfully: it carries a namespace prefix, or can't take a mark. */
  | { kind: "uncopyable"; reason: string };

/** One complex selector read: its subject; none where it styles no element of this tree; why it can't be copied. */
type Read = Subject | "none" | "unmarkable" | "namespace";

/** The combinators past which a compound stands on an ancestor: a child's (`>`) and a descendant's (white space). */
const ANCESTOR_COMBINATORS = new Set([">", " "]);

/** An escape in a name: up to six hex digits with the space that ends them, or a character read as itself. */
const ESCAPE = /\\(?:([\da-f]{1,6})\s?|(.))/giu;
/** What a complex selector is written in, a token each: a bracket opened or closed, what stands between two compounds, a class, an id or a pseudo by its sign and its name, a tag or `*`, `&`, a namespace's bar, and whatever says nothing of any of them (a string, an operator). */
const TOKENS =
  /([([])|([)\]])|([\s>+~]+)|(::?|[.#])((?:\\(?:[\da-f]{1,6}\s?|.)|[\w-]|[^\0-\x7F])+)|((?:\\(?:[\da-f]{1,6}\s?|.)|[\w-]|[^\0-\x7F])+|\*)|(&)|(\|)(?!=)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|./giu;
const unescaped = (name: string): string =>
  name.replace(ESCAPE, (_all, hex: string | undefined, one: string) =>
    hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : one
  );

/** A token of a complex selector outside any bracket: what stands between two compounds, or a part of one; all a bracket holds is one, `group`, both its ends with it. */
interface Token {
  between?: string;
  group?: string;
  name?: string;
  nests?: string;
  sign?: string;
  tag?: string;
}

/** What a complex selector holds at any depth: whether it carries a namespace prefix (`svg|a`, `[xlink|href]`), whether it styles another tree's element (`:host`, `::slotted()`), and how often it names the rule round it or an `@scope`'s root. */
interface Within {
  crosses: boolean;
  namespace: boolean;
  roots: number;
}

/** The pseudos that style another tree's element: a shadow root's host, or a slotted one. */
const CROSSING = new Set([":host", ":host-context", "::slotted"]);
/** What names the rule round a nested one, or an `@scope`'s root. */
const ROOT_NAMES = new Set(["&", ":scope"]);

/** `text`'s tokens, each bracket's as one, and what it holds at any depth. */
function tokensIn(text: string): { tokens: Token[]; within: Within } {
  const tokens: Token[] = [];
  const within: Within = { crosses: false, namespace: false, roots: 0 };
  let depth = 0;
  let from = 0;
  for (const token of text.matchAll(TOKENS)) {
    const [all, open, close, between, sign, name, tag, nests, bar] = token;
    const said = all.toLowerCase();
    within.namespace ||= bar !== undefined;
    within.crosses ||= CROSSING.has(said);
    within.roots += ROOT_NAMES.has(said) ? 1 : 0;
    if (open) {
      from = depth === 0 ? token.index : from;
      depth += 1;
    } else if (close) {
      depth -= 1;
      if (depth === 0) {
        tokens.push({ group: text.slice(from, token.index + 1) });
      }
    } else if (depth === 0) {
      tokens.push({ between, name, nests, sign, tag });
    }
  }
  return { tokens, within };
}

/** A token of a compound added to what it has; `before` is the one before it, whose list a group may be. */
function withToken(own: Own, token: Token, before: Token | undefined): Own {
  const { group, name = "", nests, sign, tag } = token;
  if (sign === ".") {
    own.classes.push(unescaped(name));
  } else if (sign === "#") {
    own.ids.push(unescaped(name));
  } else if (sign) {
    const pseudo = `:${name.toLowerCase()}`;
    own.element ||= sign === "::" || LEGACY_ELEMENTS.has(pseudo);
    own.root ||= pseudo === ":root";
    own.roots += ROOT_NAMES.has(pseudo) ? 1 : 0;
  } else if (group) {
    const of = `${before?.sign}${before?.name?.toLowerCase()}`;
    if (group.startsWith("(") && TAKES_ONE.has(of)) {
      own.lists.push(group.slice(1, -1));
    }
  } else if (nests) {
    own.nests = true;
    own.roots += 1;
  } else if (tag) {
    own.tag = unescaped(tag).toLowerCase();
  }
  return own;
}

/** A complex selector read by one scan: how many of its combinators step to an ancestor and to a sibling, what its subject has of its own (null for none, where it ends on a combinator), and what it holds at any depth. */
interface Scan extends Within {
  ancestors: number;
  own: Own | null;
  siblings: number;
}

function scanned(piece: string): Scan {
  const { tokens, within } = tokensIn(piece.trim());
  const scan: Scan = { ...within, ancestors: 0, own: null, siblings: 0 };
  for (const [at, token] of tokens.entries()) {
    if (token.between) {
      const ancestor = ANCESTOR_COMBINATORS.has(token.between.trim() || " ");
      scan.ancestors += ancestor ? 1 : 0;
      scan.siblings += ancestor ? 0 : 1;
      scan.own = null;
    } else {
      scan.own = withToken(scan.own ?? ownNone(), token, tokens[at - 1]);
    }
  }
  return scan;
}

/** A complex selector's subject: its keys and its text; none where it styles no element of this tree; why it can't be copied where it can't. */
function subjectIn(piece: string, quirks: boolean, shadow: boolean): Read {
  const { crosses, namespace, own } = scanned(piece);
  if (namespace) {
    return "namespace";
  }
  if (crosses) {
    return shadow ? "unmarkable" : "none";
  }
  if (!own) {
    return "unmarkable";
  }
  return own.element
    ? "none"
    : {
        carriers: carriersIn(own, quirks),
        key: keyOf(own, quirks),
        text: piece.trim(),
      };
}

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
  const out = subjectIn(piece, quirks, shadow);
  kept?.set(piece, out);
  return out;
}

/** A list's subjects from its complex selectors' reads: not copied where one carries a namespace or can't take a mark, in that order. */
function subjectsIn(read: readonly Read[]): Subjects {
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
 * The keys one of which every element a subject styles carries, in a rule
 * nested in `nested`'s, outermost first: {@link ANY_KEY} among them where it
 * may style one that carries none.
 */
export function* carriersOf(
  { carriers }: Pick<Subject, "carriers">,
  nested: readonly string[],
  quirks: boolean,
  shadow: boolean
): Steps<string[]> {
  const round = nested.at(-1);
  const keys: string[] = [];
  for (const key of carriers) {
    if (key !== OUTER_KEY) {
      keys.push(key);
    } else if (round === undefined) {
      keys.push(ANY_KEY);
    } else {
      keys.push(
        ...(yield* carriersSteps(round, nested.slice(0, -1), quirks, shadow))
      );
    }
  }
  return keys;
}

/** The keys one of which every element a rule of `selectorText`, nested in `nested`'s, styles carries ({@link carriersOf}); none for one that styles no element of its tree, {@link ANY_KEY} for one that can't be read. */
export function* carriersSteps(
  selectorText: string,
  nested: readonly string[],
  quirks: boolean,
  shadow: boolean
): Steps<string[]> {
  const subjects = yield* subjectsSteps(selectorText, quirks, shadow);
  if (subjects.kind !== "subjects") {
    return subjects.kind === "none" ? [] : [ANY_KEY];
  }
  const keys: string[] = [];
  for (const one of subjects.list) {
    keys.push(...(yield* carriersOf(one, nested, quirks, shadow)));
  }
  return keys;
}

/** `&`, among what may hold one that is none: an escape, a string. */
const NESTING = /\\.|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|&/gsu;

/**
 * A nested rule's selector made whole: in each complex selector, `&` stands
 * for `:is(parent)`; one without `&` is a descendant of it (or of the
 * relative combinator it starts with). A top-level rule's is its own.
 */
export function wholeOf(selectorText: string, parent: string | null): string {
  if (parent === null) {
    return selectorText;
  }
  const round = `:is(${parent})`;
  return complexSelectors(selectorText)
    .map((piece) => {
      let nests = false;
      const text = piece.trim().replace(NESTING, (one) => {
        nests ||= one === "&";
        return one === "&" ? round : one;
      });
      return nests ? text : `${round} ${text}`;
    })
    .join(", ");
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

const shapes = new Map<string, Shape>();

/** A complex selector's {@link Shape}. */
export function shapeOf(selector: string): Shape {
  let out = shapes.get(selector);
  if (!out) {
    const { ancestors, own, roots, siblings } = scanned(selector);
    const { classes, ids, root, roots: atTop, tag } = own ?? ownNone();
    const alone = roots === atTop && ancestors + siblings === 0;
    const named = alone ? "subject" : "inner";
    out = {
      ancestors,
      classes,
      ids,
      root,
      scope: roots > 0 ? named : "none",
      siblings,
      tag,
    };
    shapes.set(selector, out);
  }
  return out;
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
