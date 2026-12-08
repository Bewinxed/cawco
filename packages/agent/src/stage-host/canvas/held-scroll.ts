/**
 * The page's scroll belongs to the person while the stage mounts or plays a
 * story.
 *
 * A component scrolls the page as it mounts or as a play presses it: it
 * focuses a field, brings a row into view, or puts the window back at its
 * top (RoutineForm's Name label, the Long list's head stood above the
 * stage's top). The stage once put the page's scroll back on every scroll
 * event while a mount or a play ran, which put back his wheel as well: a
 * save that redrew the drawing fought his scrolling for up to three
 * seconds.
 *
 * So while {@link stillPage} runs a mount or a play, the component's own
 * attempts on the page's scroller are stopped where they are made:
 * `scroll`, `scrollTo` and `scrollBy` on the window or the page's scroller,
 * setting its `scrollTop` or `scrollLeft`, and `scrollIntoView` and
 * Chromium's `scrollIntoViewIfNeeded`, which scroll only the scrollers
 * inside the page that hold the element. A focus is taken with
 * `preventScroll` (held-focus.ts reads {@link pageStill}). The scrollers
 * inside the component keep working, and the person's wheel, keys and
 * scrollbar never pass through these calls. A call made inside the
 * person's own press or key ({@link personActing}) is theirs and goes
 * through: a drawing's own "back to top" pressed while a mount runs still
 * scrolls. The stage's own scrolls pass through {@link stageScroll}.
 */

/** The person's own presses and keys: what a page does inside one is theirs. */
const PERSON_ACTS: ReadonlySet<string> = new Set([
  "pointerdown",
  "pointerup",
  "mousedown",
  "mouseup",
  "click",
  "auxclick",
  "dblclick",
  "contextmenu",
  "touchstart",
  "touchend",
  "keydown",
  "keypress",
  "keyup",
]);

/** Whether the event being handled now is the person's own press or key on this page. */
export const personActing = (): boolean => {
  const now = window.event;
  return !!now?.isTrusted && PERSON_ACTS.has(now.type);
};

/** How many mounts and plays run now. */
let holds = 0;
/** The stage's own scroll runs now ({@link stageScroll}). */
let stageOwn = false;

/** Whether a component's attempt on the page's scroll is stopped now. */
export const pageStill = (): boolean =>
  holds > 0 && !stageOwn && !personActing();

/** `run` (a mount, a play) with the component's own attempts on the page's scroll stopped until it ends. */
export async function stillPage<T>(run: () => Promise<T>): Promise<T> {
  holds += 1;
  try {
    return await run();
  } finally {
    holds -= 1;
  }
}

/** One of the stage's own scrolls of the page (a drawing opened at its top, a mark brought into view): never stopped. */
export function stageScroll(scroll: () => void): void {
  const was = stageOwn;
  stageOwn = true;
  try {
    scroll();
  } finally {
    stageOwn = was;
  }
}

/** Whether `el` scrolls the page: its scrolling element, or the root or body standing for it. */
const isPage = (el: Element): boolean =>
  el === document.scrollingElement ||
  el === document.documentElement ||
  el === document.body;

const SCROLLS = /^(auto|scroll|hidden)$/u;

/** `el`'s parent box, crossing out of a shadow root; null past the root. */
const parentOf = (el: Element): Element | null => {
  const root: Node = el.getRootNode();
  return el.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
};

const CONTAINS = /\b(paint|layout|strict|content)\b/u;
const WILL_CONTAIN =
  /\b(transform|perspective|filter|translate|rotate|scale)\b/u;

/**
 * Whether `style`'s box is the containing block of a `fixed` box inside it
 * (CSS Positioned Layout, "containing block"; CSS Transforms; CSS
 * Containment): a transform, perspective, filter or backdrop filter, layout
 * or paint containment (`contain`, a size container, a skipped
 * `content-visibility`), or one of them promised by `will-change`. An
 * `absolute` box's is any of those, or a positioned box.
 */
const holdsPositioned = (style: CSSStyleDeclaration, fixed: boolean): boolean =>
  (!fixed && style.position !== "static") ||
  style.transform !== "none" ||
  style.translate !== "none" ||
  style.rotate !== "none" ||
  style.scale !== "none" ||
  style.perspective !== "none" ||
  style.filter !== "none" ||
  style.backdropFilter !== "none" ||
  CONTAINS.test(style.contain) ||
  style.containerType === "size" ||
  style.containerType === "inline-size" ||
  style.contentVisibility !== "visible" ||
  WILL_CONTAIN.test(style.willChange);

/**
 * The box `el`'s own box is laid out in, the next one its scroll into view
 * can move: its parent, or for a `fixed` or `absolute` box its containing
 * block, past every box between that does not contain it; the page's root
 * where nothing does (a `fixed` box stands on the viewport). A scroller a
 * positioned box is not inside by layout never moves for it, as no engine
 * moves it (Blink walks `LayoutBox::ContainingBlock`): walked by parents
 * alone, a kit layer's fixed box portalled into a frame inside the design
 * board scrolled the board's own column 11,000px to the select's
 * highlighted item as the board mounted.
 */
function containerOf(el: Element): Element | null {
  const { position } = getComputedStyle(el);
  const fixed = position === "fixed";
  const positioned = fixed || position === "absolute";
  for (let at = parentOf(el); at; at = parentOf(at)) {
    if (isPage(at)) {
      return at;
    }
    if (!positioned || holdsPositioned(getComputedStyle(at), fixed)) {
      return at;
    }
  }
  return null;
}

/** The nearest box round `el` that scrolls, by its containing blocks ({@link containerOf}), crossing out of a shadow root; null past the root. */
function scrollerOf(el: Element): Element | null {
  for (let at = containerOf(el); at; at = containerOf(at)) {
    if (isPage(at)) {
      return at;
    }
    const style = getComputedStyle(at);
    const scrolls =
      (SCROLLS.test(style.overflowY) && at.scrollHeight > at.clientHeight) ||
      (SCROLLS.test(style.overflowX) && at.scrollWidth > at.clientWidth);
    if (scrolls) {
      return at;
    }
  }
  return null;
}

/**
 * Where an element is brought to along one axis: CSSOM View's
 * `ScrollLogicalPosition`, or `center-if-needed`, Chromium's
 * `scrollIntoViewIfNeeded(true)` (Blink's `ScrollAlignment::CenterIfNeeded`:
 * none when wholly in view, centred when wholly out, the nearest edge when
 * partly in).
 */
type Align = ScrollLogicalPosition | "center-if-needed";

/** How far to scroll a box `size` long so `start`–`end` (from its start) stands as `align` asks (CSSOM View's scroll-into-view steps). */
function alignBy(
  start: number,
  end: number,
  size: number,
  align: Align
): number {
  const length = end - start;
  switch (align) {
    case "center-if-needed":
      if (start >= 0 && end <= size) {
        return 0;
      }
      return end <= 0 || start >= size
        ? alignBy(start, end, size, "center")
        : alignBy(start, end, size, "nearest");
    case "start":
      return start;
    case "end":
      return end - size;
    case "center":
      return (start + end - size) / 2;
    case "nearest":
      if ((start >= 0 && end <= size) || (start < 0 && end > size)) {
        return 0;
      }
      return (start < 0 && length <= size) || (end > size && length > size)
        ? start
        : end - size;
  }
}

/** Patches the page's scroll calls so {@link stillPage} stops a component's attempts on the page's scroll. Once per page. */
export function holdPageScroll(): void {
  const page = { scroll, scrollTo, scrollBy };
  const proto = Element.prototype;
  const nativeBy = proto.scrollBy;
  for (const name of ["scroll", "scrollTo", "scrollBy"] as const) {
    const ownOfWindow = page[name];
    Object.defineProperty(window, name, {
      configurable: true,
      enumerable: true,
      writable: true,
      value: (...args: unknown[]) => {
        if (!pageStill()) {
          Reflect.apply(ownOfWindow, window, args);
        }
      },
    });
    const ownOfElement = proto[name];
    Object.defineProperty(proto, name, {
      configurable: true,
      enumerable: true,
      writable: true,
      value(this: Element, ...args: unknown[]) {
        if (!(pageStill() && isPage(this))) {
          Reflect.apply(ownOfElement, this, args);
        }
      },
    });
  }
  for (const name of ["scrollTop", "scrollLeft"] as const) {
    const own = Object.getOwnPropertyDescriptor(proto, name);
    const set = own?.set;
    if (!(own && set)) {
      continue;
    }
    Object.defineProperty(proto, name, {
      ...own,
      set(this: Element, value: number) {
        if (!(pageStill() && isPage(this))) {
          set.call(this, value);
        }
      },
    });
  }
  const intoView = proto.scrollIntoView;
  proto.scrollIntoView = function (
    this: Element,
    arg?: boolean | ScrollIntoViewOptions
  ) {
    if (!pageStill()) {
      intoView.call(this, arg);
      return;
    }
    const options: ScrollIntoViewOptions =
      typeof arg === "object" && arg !== null
        ? arg
        : { block: arg === false ? "end" : "start", inline: "nearest" };
    intoViewWithin(
      this,
      options.block ?? "start",
      options.inline ?? "nearest",
      options.behavior ?? "auto"
    );
  };
  // Chromium's and WebKit's own: no engine without it gains one.
  const ifNeeded = Reflect.get(proto, "scrollIntoViewIfNeeded");
  if (typeof ifNeeded === "function") {
    Object.defineProperty(proto, "scrollIntoViewIfNeeded", {
      configurable: true,
      enumerable: true,
      writable: true,
      value(this: Element, centerIfNeeded?: boolean) {
        if (!pageStill()) {
          Reflect.apply(ifNeeded, this, [centerIfNeeded]);
          return;
        }
        // Its argument defaults to true; false brings it to the nearest edge (Blink's `ToEdgeIfNeeded`).
        const align = centerIfNeeded === false ? "nearest" : "center-if-needed";
        intoViewWithin(this, align, align, "auto");
      },
    });
  }

  /** `el` brought into view by each scroller holding it inside the page, the innermost first; the page's own stays. */
  function intoViewWithin(
    el: Element,
    block: Align,
    inline: Align,
    behavior: ScrollBehavior
  ): void {
    for (let box = scrollerOf(el); box && !isPage(box); box = scrollerOf(box)) {
      const at = el.getBoundingClientRect();
      const port = box.getBoundingClientRect();
      const top = port.top + box.clientTop;
      const left = port.left + box.clientLeft;
      const by = {
        top: alignBy(at.top - top, at.bottom - top, box.clientHeight, block),
        left: alignBy(at.left - left, at.right - left, box.clientWidth, inline),
      };
      if (by.top !== 0 || by.left !== 0) {
        Reflect.apply(nativeBy, box, [{ ...by, behavior }]);
      }
    }
  }
}
