/**
 * A node's own window, and type checks that hold across windows.
 *
 * The design graph's canvas page draws each story in a document of its own
 * (an iframe as wide as the story's screen, stage-host canvas
 * frame-doc.ts), while its code runs in the page. A node of that document
 * is an instance of its own window's classes, never the page's: `el
 * instanceof HTMLElement` answers false for every element of a story. Each
 * check here holds whichever window made the object.
 */

type Classes = typeof globalThis;
/** A class a window holds, by its name: `HTMLInputElement`, `CSSStyleRule`. */
type ClassName = {
  [Name in keyof Classes]: Classes[Name] extends abstract new (
    ...args: never[]
  ) => unknown
    ? Name
    : never;
}[keyof Classes];
type InstanceOf<Name extends ClassName> = Classes[Name] extends abstract new (
  ...args: never[]
) => infer Made
  ? Made
  : never;

/** The document `value` belongs to: a node's own, a sheet's or a rule's owner's; null where it names none. */
function documentOf(value: object): Document | null {
  if ("nodeType" in value && typeof value.nodeType === "number") {
    const node = value as Node;
    return node.nodeType === Node.DOCUMENT_NODE
      ? (node as Document)
      : node.ownerDocument;
  }
  if ("parentStyleSheet" in value && "cssText" in value) {
    const sheet = (value as CSSRule).parentStyleSheet;
    return sheet ? documentOf(sheet) : null;
  }
  if ("ownerNode" in value) {
    const owner = (value as CSSStyleSheet).ownerNode;
    return owner ? owner.ownerDocument : null;
  }
  return null;
}

/** The window `value` stands in (a node's, a sheet's, a rule's); this one where it names none. */
export function viewOf(value: object | null | undefined): Window & Classes {
  const doc = value ? documentOf(value) : null;
  return (doc?.defaultView ?? window) as Window & Classes;
}

/**
 * Whether `value` is an instance of the platform's class `name`, whichever
 * window made it: its prototype chain names that class. A platform class
 * keeps its name in every window and every build.
 */
export function isA<Name extends ClassName>(
  value: unknown,
  name: Name
): value is InstanceOf<Name> {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  for (
    let proto: object | null = Object.getPrototypeOf(value);
    proto;
    proto = Object.getPrototypeOf(proto)
  ) {
    if (
      Object.hasOwn(proto, "constructor") &&
      (proto as { constructor: { name?: unknown } }).constructor.name === name
    ) {
      return true;
    }
  }
  return false;
}

/**
 * `parent`'s child elements in order, read off `firstElementChild` and
 * `nextElementSibling`. Reading `.children` makes a live HTMLCollection
 * for each element it is read on, which holds that element (WebKit
 * `HTMLCollection::m_ownerNode`) until its wrapper is collected: a walk
 * over a drawing made one per element it passed, about 1,100 a story flip
 * on a Changes pane graph. Reading siblings makes none.
 */
export function* childElements(parent: ParentNode): Generator<Element> {
  for (let child = parent.firstElementChild; child;) {
    // Read ahead, so a walk that moves the child it is handed still reaches the rest.
    const next: Element | null = child.nextElementSibling;
    yield child;
    child = next;
  }
}

/** What `node` is drawn inside, as the browser composes it (css-scoping-1, "flattened element tree"): the slot it is given to, its parent, or its shadow root's host; null at its document's root. */
export const drawnBy = (node: Node): Element | null =>
  (node as Partial<Element>).assignedSlot ??
  node.parentElement ??
  (node.parentNode as Partial<ShadowRoot> | null)?.host ??
  null;

/** `el`'s computed style, read by its own window. */
export const styleOf = (el: Element, pseudo?: string): CSSStyleDeclaration =>
  viewOf(el).getComputedStyle(el, pseudo);

/**
 * A ResizeObserver over elements of any window, each element observed by
 * an observer of its own window's. An observer of one window watching an
 * element of another (a frame's) has its notices gathered in its own
 * window's rendering steps while the element lays out in its frame's: a
 * notice that came after the gathering was said as a loop ("ResizeObserver
 * loop completed with undelivered notifications") where none was.
 */
export class SizeWatch {
  readonly #heard: ResizeObserverCallback;
  readonly #made = new Map<Window, ResizeObserver>();
  /** The observer each element is watched by: an element moved to another window's document is watched again by that window's. */
  readonly #by = new WeakMap<Element, ResizeObserver>();

  constructor(heard: ResizeObserverCallback) {
    this.#heard = heard;
  }

  #of(el: Element): ResizeObserver {
    const view = viewOf(el);
    let one = this.#made.get(view);
    if (!one) {
      one = new view.ResizeObserver(this.#heard);
      this.#made.set(view, one);
    }
    return one;
  }

  disconnect(): void {
    for (const one of this.#made.values()) {
      one.disconnect();
    }
  }

  observe(el: Element, options?: ResizeObserverOptions): void {
    const one = this.#of(el);
    const was = this.#by.get(el);
    if (was && was !== one) {
      was.unobserve(el);
    }
    this.#by.set(el, one);
    one.observe(el, options);
  }

  unobserve(el: Element): void {
    this.#by.get(el)?.unobserve(el);
    this.#by.delete(el);
  }
}
