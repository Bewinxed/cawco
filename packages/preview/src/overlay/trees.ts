/**
 * The page as it is drawn, the one way the overlay walks it: its document,
 * and, on a decision page, the shadow root its cards stand in (core
 * house-root.ts), the project's components slotted into them from the
 * document. What asks the page for an element, what stands at a point, what
 * holds an element or what changed asks here, so a card and a component in
 * it are pointed at, marked and found again alike.
 */
import type { Tree } from "@cawco/core/anchor-names";
import { CARDS_HOST, HOUSE_ROOT } from "@cawco/core/house-root";
import { drawnBy, type MutationWatch } from "@cawco/core/realm";

/** The element whose shadow root holds `doc`'s cards; null on any page but a decision page. */
const cardsHost = (doc: Document): HTMLElement | null => {
  const host = doc.getElementById(CARDS_HOST);
  return host?.shadowRoot ? host : null;
};

/** The shadow root `doc`'s cards stand in; null on any page but a decision page. */
export const cardsOf = (doc: Document): ShadowRoot | null =>
  cardsHost(doc)?.shadowRoot ?? null;

/** Where `doc` asks the person's picks: its cards alone where it has them, else anywhere in it. */
export const asksIn = (doc: Document): Tree => cardsOf(doc) ?? doc;

/** The tree `el` stands in. */
export const treeOf = (el: Element): Tree => el.getRootNode() as Tree;

/** `doc`'s trees. */
export const treesOf = (doc: Document): Tree[] => {
  const cards = cardsOf(doc);
  return cards ? [doc, cards] : [doc];
};

/** Every element of `doc` that `selector` names. */
export const allIn = <E extends Element = Element>(
  doc: Document,
  selector: string
): E[] =>
  treesOf(doc).flatMap((tree) => [...tree.querySelectorAll<E>(selector)]);

/** The first element of `doc` that `selector` names; null for none. */
export const oneIn = (doc: Document, selector: string): Element | null => {
  for (const tree of treesOf(doc)) {
    const found = tree.querySelector(selector);
    if (found) {
      return found;
    }
  }
  return null;
};

/** The elements at `doc`'s viewport's `x`, `y`, topmost first. */
export const hitsAt = (doc: Document, x: number, y: number): Element[] => {
  const host = cardsHost(doc);
  const cards = host?.shadowRoot;
  return doc
    .elementsFromPoint(x, y)
    .flatMap((hit) =>
      cards && hit === host
        ? cards.elementsFromPoint(x, y).filter((one) => cards.contains(one))
        : [hit]
    );
};

/**
 * The topmost element at `doc`'s viewport's `x`, `y`, {@link hitsAt}'s first:
 * by the browser's one hit test, which stops at the first box it meets.
 */
export const hitAt = (doc: Document, x: number, y: number): Element | null => {
  const hit = doc.elementFromPoint(x, y);
  const cards = hit && hit === cardsHost(doc) ? cardsOf(doc) : null;
  if (!cards) {
    return hit;
  }
  const inside = cards.elementFromPoint(x, y);
  return inside && cards.contains(inside)
    ? inside
    : (hitsAt(doc, x, y)[0] ?? null);
};

/** What holds the whole page `doc` draws: its cards' host, else its body. */
export const wholeOf = (doc: Document): HTMLElement =>
  cardsHost(doc) ?? doc.body;

/** Whether `el` is the page itself, not something on it: its document's root or body, or what holds its cards. */
export const isWhole = (el: Element): boolean => {
  const doc = el.ownerDocument;
  return (
    el === doc.documentElement ||
    el === doc.body ||
    el === cardsHost(doc) ||
    (el.hasAttribute(HOUSE_ROOT) && el.parentNode === cardsOf(doc))
  );
};

/** What `el` draws inside it, as the browser composes it (css-scoping-1, "flattened element tree"): its shadow tree in place of its children, and what a slot is given in the slot's place. */
export const insides = (el: Element): Iterable<Node> => {
  if (el.shadowRoot) {
    return el.shadowRoot.childNodes;
  }
  if (el.localName === "slot") {
    const given = (el as HTMLSlotElement).assignedNodes();
    return given.length > 0 ? given : el.childNodes;
  }
  return el.childNodes;
};

/** The elements of {@link insides}. */
export const drawnIn = (el: Element): Element[] => {
  const found: Element[] = [];
  for (const node of insides(el)) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      found.push(node as Element);
    }
  }
  return found;
};

/** Whether `holder` holds `node`, or is it, as the page is drawn. */
export const holds = (holder: Node, node: Node): boolean => {
  for (let at: Node | null = node; at; at = drawnBy(at)) {
    if (at === holder || holder.contains(at)) {
      return true;
    }
  }
  return false;
};

/** The trees from this page's document down to `el`, outermost first: each frame, shadow host or slot that holds the next, then `el`. */
const treesTo = (el: Element): Element[] => {
  const path = [el];
  for (let at: Element | null = el; at;) {
    const slotted: Element | null = at.closest("[slot]");
    const root = at.getRootNode();
    at =
      slotted?.assignedSlot ??
      // Read by name, not `instanceof`: a frame's document has its own ShadowRoot.
      ("host" in root
        ? (root as ShadowRoot).host
        : (at.ownerDocument.defaultView?.frameElement ?? null));
    if (at) {
      path.unshift(at);
    }
  }
  return path;
};

/**
 * `a` before `b` in the order the page is drawn, through the frames and
 * shadow roots that hold either: the order a reader and the keyboard meet
 * them in. Read off the tree, it lays nothing out: ordered by their boxes,
 * each draw laid out every section `content-visibility: auto` skipped off
 * screen to read a box there, on every release of a split's drag.
 */
export function pageOrder(a: Element, b: Element): number {
  const from = treesTo(a);
  const to = treesTo(b);
  for (let at = 0; at < Math.min(from.length, to.length); at += 1) {
    const one = from[at] as Element;
    const other = to[at] as Element;
    if (one !== other) {
      // An element inside `one` follows it; one holding it precedes it.
      // biome-ignore lint/suspicious/noBitwiseOperators: compareDocumentPosition answers a bitmask
      return one.compareDocumentPosition(other) &
        Node.DOCUMENT_POSITION_FOLLOWING
        ? -1
        : 1;
    }
  }
  return from.length - to.length;
}

/** Each text node `doc` draws in its body. */
export function* textsIn(doc: Document): Generator<Text> {
  for (const tree of treesOf(doc)) {
    const from = tree === doc ? doc.body : tree;
    const walker = from && doc.createTreeWalker(from, NodeFilter.SHOW_TEXT);
    while (walker?.nextNode()) {
      yield walker.currentNode as Text;
    }
  }
}

/** The element focus stands on now in `doc`, through every open shadow root. */
export const focusedIn = (doc: Document): Element | null => {
  let at: Element | null = doc.activeElement;
  while (at?.shadowRoot?.activeElement) {
    at = at.shadowRoot.activeElement;
  }
  return at;
};

/** The node an event began on, inside whichever tree. */
export const beganOn = (event: Event): EventTarget | null =>
  event.composedPath()[0] ?? null;

/** Who hears the cards' shadow root come: {@link onCards}. */
const hearing = new Set<() => void>();
/** `heard` called once this page's cards have a shadow root: now where they do, and as they are first drawn (decisions host Host.svelte `cawco:hmr`). */
export const onCards = (heard: (cards: ShadowRoot) => void): void => {
  const tell = () => {
    const cards = cardsOf(document);
    if (cards) {
      hearing.delete(tell);
      heard(cards);
    }
  };
  hearing.add(tell);
  tell();
};
addEventListener("cawco:hmr", () => {
  for (const tell of hearing) {
    tell();
  }
});

/** What each observer of this page watches ({@link watchTrees}): the cards too, once they come. */
const watching = new Map<MutationWatch, MutationObserverInit>();
onCards((cards) => {
  for (const [observer, init] of watching) {
    observer.observe(cards, init);
  }
});
/** `observer` watching all of `doc`'s trees, one that comes later too. */
export const watchTrees = (
  observer: MutationWatch,
  doc: Document,
  init: MutationObserverInit
): void => {
  for (const tree of treesOf(doc)) {
    observer.observe(tree, init);
  }
  if (doc === document) {
    watching.set(observer, init);
  }
};

/** `heard` told each event of `type` in the page's trees, in capture: one the browser keeps to its tree (a scroll, a load, a transition's end) never leaves the cards' for the window. */
export const hearTrees = (
  type: string,
  heard: (event: Event) => void
): void => {
  const how = { capture: true, passive: true };
  addEventListener(type, heard, how);
  onCards((cards) => cards.addEventListener(type, heard, how));
};
