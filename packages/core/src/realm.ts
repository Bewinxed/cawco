/**
 * A node's own window, and type checks that hold across windows.
 *
 * The design graph's canvas page draws each story in a document of its own
 * (an iframe as wide as the story's screen, stage-host canvas
 * frame-doc.ts), while its code runs in the page. A node there is an
 * instance of the classes of the window that first handed it to a script,
 * for as long as that script's object of it lives: its own window's, which
 * the story's code tests it against (`node instanceof Text`), and which the
 * page's `el instanceof HTMLElement` answers false for. Each check here
 * holds whichever window that was.
 *
 * So page code never is the first to be handed a story's node as its own.
 * Two things did that (measured in Chromium 159, Firefox 162 and WebKit
 * 27.2), and the story's code then failed its own tests: a mutation record
 * handed to the page's callback ({@link MutationWatch}), in Chromium, and an
 * element the page made and moved into the document, in all three, its
 * children too in Chromium (stage-host canvas body.ts `storyBody`).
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

/**
 * Runs `run` once window `win` is gone for good: its frame taken out of its
 * page, or gone on to another. Whatever page code keeps by a frame's window,
 * its document or a node of it keeps that whole document, every module it
 * ran with it, for as long as it is kept: each story opened on a phone held
 * the app of the one before, until Safari ended the tab (2026-12-26). A page
 * the browser puts away to come back to (`persisted`) isn't gone. The window
 * keeps `run`, and all `run` reaches, until then: whoever is done with the
 * window sooner stops listening by the function answered.
 */
export function whenGone(win: Window, run: () => void): () => void {
  const stop = () => win.removeEventListener("pagehide", left);
  const left = (event: PageTransitionEvent) => {
    if (!event.persisted) {
      stop();
      run();
    }
  };
  win.addEventListener("pagehide", left);
  return stop;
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

/** An observer made for one window, and what stops the wait for that window to go ({@link whenGone}). */
interface MadeFor<Observer> {
  observer: Observer;
  stop: () => void;
}

/** Each of `made` disconnected and its window let go of, so nothing a watch heard with is kept once it is done. */
function letGoOf<Key>(
  made: Map<Key, MadeFor<MutationObserver | ResizeObserver>>
): void {
  for (const { observer, stop } of made.values()) {
    observer.disconnect();
    stop();
  }
  made.clear();
}

/**
 * A MutationObserver over nodes of any window, each document's watched by
 * an observer of its own window's, that calls a function of that window's.
 * A record hands out its nodes as the classes of the window its callback
 * belongs to, whichever window made the observer: the page's own callback
 * was handed the text a person had just typed in a story's field, and the
 * story read it as no `Text`, its field as empty. A bound function belongs
 * to the window of the function it binds, so what is bound is that window's
 * own `call`, to the page's callback. `takeRecords` answers by the
 * observer's window.
 */
export class MutationWatch {
  readonly #heard: (records: MutationRecord[]) => void;
  /** By document, never window: a frame that loads another page keeps its window's name and not its classes. */
  readonly #made = new Map<Document, MadeFor<MutationObserver>>();

  constructor(heard: (records: MutationRecord[]) => void) {
    this.#heard = heard;
  }

  #of(node: Node): MutationObserver {
    const doc = documentOf(node) ?? document;
    const had = this.#made.get(doc);
    if (had) {
      return had.observer;
    }
    const view = viewOf(doc);
    const { call } = view.Function.prototype;
    const observer = new view.MutationObserver(
      call.bind(this.#heard, undefined)
    );
    const stop = whenGone(view, () => {
      observer.disconnect();
      this.#made.delete(doc);
    });
    this.#made.set(doc, { observer, stop });
    return observer;
  }

  disconnect(): void {
    letGoOf(this.#made);
  }

  observe(node: Node, init: MutationObserverInit): void {
    this.#of(node).observe(node, init);
  }

  takeRecords(): MutationRecord[] {
    return [...this.#made.values()].flatMap(({ observer }) =>
      observer.takeRecords()
    );
  }
}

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
  readonly #made = new Map<Window, MadeFor<ResizeObserver>>();
  /** The observer each element is watched by: an element moved to another window's document is watched again by that window's. */
  readonly #by = new WeakMap<Element, ResizeObserver>();

  constructor(heard: ResizeObserverCallback) {
    this.#heard = heard;
  }

  #of(el: Element): ResizeObserver {
    const view = viewOf(el);
    const had = this.#made.get(view);
    if (had) {
      return had.observer;
    }
    const observer = new view.ResizeObserver(this.#heard);
    const stop = whenGone(view, () => {
      observer.disconnect();
      this.#made.delete(view);
    });
    this.#made.set(view, { observer, stop });
    return observer;
  }

  disconnect(): void {
    letGoOf(this.#made);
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
