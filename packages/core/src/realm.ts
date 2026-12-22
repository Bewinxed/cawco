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

/** A window's own observer classes. */
export interface Observers {
  IntersectionObserver: typeof IntersectionObserver;
  MutationObserver: typeof MutationObserver;
  ResizeObserver: typeof ResizeObserver;
}

/** Where a window's own observer classes are kept on it ({@link keepObservers}). */
const KEPT_OBSERVERS = Symbol.for("cawco.observers");

/**
 * `view`'s observer classes as they stand now, kept on it for good, by the
 * first script of ours to run there: the overlay's entry, which every
 * document the preview serves runs before any script of the page's (core
 * `injectOverlay`). A page may put a class of its own in their place, and
 * an observer of ours made from it is the page's: the dashboard makes
 * `window.ResizeObserver` a site of its one shared observer (its
 * frame-observer.ts `ForeignResizeObserver`), whose notices come inside the
 * page's own delivery, a frame late where it defers them, and that shared
 * observer, made in our call where ours was the page's first, put every
 * notice of the page's in a callback of ours (a resize notice of 54 to 200
 * ms counted Tune's in WebKit, the page's own restyles in it); zone.js runs
 * the callbacks of the observers it patches in the page's zone. A later
 * call keeps what the first took.
 */
export function keepObservers(view: Window): void {
  if (Object.hasOwn(view, KEPT_OBSERVERS)) {
    return;
  }
  const classes = view as Window & Classes;
  const kept: Observers = Object.freeze({
    IntersectionObserver: classes.IntersectionObserver,
    MutationObserver: classes.MutationObserver,
    ResizeObserver: classes.ResizeObserver,
  });
  Object.defineProperty(view, KEPT_OBSERVERS, { value: kept });
}

/** `view`'s own observer classes: those {@link keepObservers} kept on it, else as they stand now (a window no script of ours ran first in). */
export function observersOf(view: Window): Observers {
  const kept: Observers | undefined = Reflect.get(view, KEPT_OBSERVERS);
  return kept ?? (view as Window & Classes);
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
      one = new (observersOf(view).ResizeObserver)(this.#heard);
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

/** Whether two boxes stand at the same place at the same size. */
export const sameBox = (a: DOMRectReadOnly, b: DOMRectReadOnly): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** How long an element wholly out of view waits before it is watched for coming back (floating-ui's `observeMove`). */
const OUT_OF_VIEW_MS = 1000;
/** A threshold any part of an element in view crosses (floating-ui's). */
const ANY_OF_IT = 1e-7;

/**
 * Hears one element move in its own window's viewport, whether or not its
 * size changes: a sibling above it grows, its list reorders, its root
 * zooms. An IntersectionObserver of its window, the viewport cut down by
 * a negative `rootMargin` to the element's own box, so any move changes how
 * much of it stands inside, and the frame it moves in says so with the box
 * it laid out; armed again at each notice (floating-ui's `autoUpdate`
 * hears a layout shift so). It reads no layout of its own: the first box
 * is its first notice's.
 */
export class MoveWatch {
  readonly #moved: (box: DOMRectReadOnly) => void;
  #el: Element | null = null;
  #io: IntersectionObserver | null = null;
  #timer = 0;

  constructor(moved: (box: DOMRectReadOnly) => void) {
    this.#moved = moved;
  }

  /** Watches `el` alone from now; none for null. */
  watch(el: Element | null): void {
    if (el === this.#el) {
      return;
    }
    this.#stop();
    this.#el = el;
    if (el) {
      this.#arm(el, null, 1);
    }
  }

  disconnect(): void {
    this.watch(null);
  }

  #stop(): void {
    viewOf(this.#el).clearTimeout(this.#timer);
    this.#io?.disconnect();
    this.#io = null;
  }

  /** Watches `el` at `box` (none yet: its first notice gives it), noticed as the part of it in view leaves `threshold`. */
  #arm(el: Element, box: DOMRectReadOnly | null, threshold: number): void {
    this.#stop();
    const view = viewOf(el);
    const root = el.ownerDocument.documentElement;
    const options: IntersectionObserverInit = { root: el.ownerDocument };
    if (box) {
      if (!(box.width && box.height)) {
        return;
      }
      const inset = [
        box.top,
        root.clientWidth - box.right,
        root.clientHeight - box.bottom,
        box.left,
      ].map((side) => `${-Math.floor(side)}px`);
      options.rootMargin = inset.join(" ");
      options.threshold = Math.max(0, Math.min(1, threshold)) || 1;
    }
    let first = true;
    const io = new (observersOf(view).IntersectionObserver)(([entry]) => {
      if (!entry || this.#io !== io || this.#el !== el) {
        return;
      }
      const now = entry.boundingClientRect;
      const ratio = entry.intersectionRatio;
      const was = first;
      first = false;
      if (!box) {
        this.#arm(el, now, 1);
        return;
      }
      const moved = !sameBox(box, now);
      if (moved || (!was && ratio !== threshold)) {
        this.#moved(now);
        this.#arm(el, now, 1);
      } else if (ratio !== threshold) {
        // Not all of it in view: watched at the part that is, or, wholly out of view, for any of it coming back.
        if (ratio > 0) {
          this.#arm(el, now, ratio);
        } else {
          this.#timer = view.setTimeout(
            () => this.#arm(el, now, ANY_OF_IT),
            OUT_OF_VIEW_MS
          );
        }
      }
    }, options);
    this.#io = io;
    io.observe(el);
  }
}
