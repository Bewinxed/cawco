/**
 * A drawing taller than its screen, laid out as in its screen.
 *
 * A story is shown whole in a window as tall as it, and one that sizes
 * itself by its window's height would then stretch with it: two sections
 * of `100dvh` each took the whole drawing's height. The page a person
 * scrolls is laid out against their screen, and what stands past it is drawn
 * on; a browser's own full-page picture does that (Playwright's and
 * Chrome's draw beyond the viewport and leave it as it is), and tools that
 * resize the window instead stretch such a section. A live frame has no
 * such drawing, so what reads its window's height is answered with its
 * screen's (core stage.ts `screenHeight`):
 * - `vh`, `svh`, `dvh`, `lvh`, `vmin`, `vmax`, and `vb` or `vi` where the
 *   root's writing makes it the height: each length in a sheet, a keyframe,
 *   a custom property, an inline style, inside `calc()` or not, is written
 *   as a multiple of a property ({@link SCREEN_UNITS}) that is the browser's
 *   own unit until the document is pinned. The method of the published
 *   polyfills of these units; none reads a page's own sheets.
 * - A media query's height, aspect ratio and orientation, in a sheet or asked
 *   by script: the browser's own answer in a frame of that screen's size.
 * - A box placed against the window (`fixed`, or in the top layer): its foot
 *   and its heights in `%` against the screen's ({@link standInScreen}). One
 *   placed by an anchor keeps the whole window: it stands by what opened it,
 *   however far down the page that is.
 * - The window's `resize`, said as it grows for the drawing alone: the
 *   story's code hears none, as nothing of its screen moved.
 *
 * What a component writes as it runs is read as it comes: a style element or
 * a sheet's link, an inline style, a rule inserted by script, a constructed
 * sheet. Not read: a sheet of another origin, whose rules no page can; a
 * container query's own condition, or its units where no container answers
 * them; a height a script reads off the window after it grew, or animates to
 * in these units; a style set inside a shadow tree once the document is
 * pinned; a shorthand of both such a length and `var()` that a later
 * longhand overrides, which the browser gives no text of. What still grows
 * with the window for one of those is taken off (layers.ts `added`).
 */

import { isA, styleOf } from "@cawco/core/realm";
import { screenHeight } from "@cawco/core/stage";
import { holdsPositioned } from "./held-scroll";
import { answerList, FAILS, HOLDS, ownText } from "./media-lists";
import { TOP_LAYER } from "./paint";

type Win = Window & typeof globalThis;

/** The properties a length in the window's height is written by, each the browser's own unit until a document is pinned: set at every document stories draw in (body.ts `DOCUMENT_CSS`). */
export const SCREEN_UNITS =
  ":root { --cawco-vh: 1vh; --cawco-vb: 1vb; --cawco-vi: 1vi; }";

/** A window told that it grew for its drawing alone, by what holds its drawing (layers.ts `watchLayers`): its own `resize` is kept from the story. */
export const WINDOW_GREW = "cawco:window-grew";

/** A string or an address, passed over; else a number in a unit that reads the window's height. */
const LENGTHS =
  /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\([^)"']*\)|(?<![\w-])(?<count>[+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)[sld]?v(?<unit>h|b|i|min|max)(?![\w-])/giu;
/** Text that may hold such a number. */
const MAY_HOLD = /\d[sld]?v(?:h|b|i|min|max)(?![\w-])/iu;

/** `css` with each length in the window's height written by {@link SCREEN_UNITS}. */
const byScreen = (css: string): string =>
  css.replace(LENGTHS, (all, ...rest) => {
    const { count, unit } = rest.at(-1) as { count?: string; unit?: string };
    if (count === undefined || unit === undefined) {
      return all;
    }
    const of = unit.toLowerCase();
    return of === "min" || of === "max"
      ? `calc(${count} * ${of}(1vw, var(--cawco-vh)))`
      : `calc(${count} * var(--cawco-v${of}))`;
  });

/** Each declaration of `css`, a style as the browser writes it: cut at the semicolons outside its strings and brackets. */
function* declarationsOf(css: string): Generator<string> {
  let depth = 0;
  let quote = "";
  let from = 0;
  for (let at = 0; at < css.length; at += 1) {
    const one = css[at] ?? "";
    if (one === "\\") {
      at += 1;
    } else if (quote) {
      quote = one === quote ? "" : quote;
    } else if (one === '"' || one === "'") {
      quote = one;
    } else if (one === "(") {
      depth += 1;
    } else if (one === ")") {
      depth -= 1;
    } else if (one === ";" && depth === 0) {
      yield css.slice(from, at);
      from = at + 1;
    }
  }
  yield css.slice(from);
}

const IMPORTANT = /\s*!important\s*$/u;

/**
 * Each declaration of `style`, whose text is `text`, that holds a length in
 * the window's height written by {@link byScreen}. One at a time, never the
 * whole text again: a longhand a shorthand of `var()` set is written there
 * as nothing (`margin: var(--gap); margin-top: 10vh`), and the text put back
 * lost it.
 */
function writeByScreen(style: CSSStyleDeclaration, text: string): void {
  for (const one of declarationsOf(text)) {
    const next = MAY_HOLD.test(one) ? byScreen(one) : one;
    if (next !== one) {
      const colon = next.indexOf(":");
      const value = next.slice(colon + 1);
      style.setProperty(
        next.slice(0, colon).trim(),
        value.replace(IMPORTANT, "").trim(),
        IMPORTANT.test(value) ? "important" : ""
      );
    }
  }
}

/** A media feature that reads the window's height; a device's own height is not the window's. */
const READS_HEIGHT =
  /(?<!device-)(?:height|aspect-ratio)\b|\borientation\b|\d[sld]?v(?:h|b|i|min|max)\b/iu;
/** What a group holds where it joins conditions, and is no feature itself. */
const JOINS = /^\s*(?:\(|not\b)|\)\s*(?:and|or)\b/iu;

/** `media` with each feature that reads the window's height as `answer` says it. */
function heightsAnswered(
  media: string,
  answer: (feature: string) => string
): string {
  let out = "";
  for (let at = 0; at < media.length; at += 1) {
    if (media[at] !== "(") {
      out += media[at];
      continue;
    }
    let depth = 0;
    let end = at;
    do {
      depth += Number(media[end] === "(") - Number(media[end] === ")");
      end += 1;
    } while (depth > 0 && end < media.length);
    const group = media.slice(at, end);
    const inside = group.slice(1, -1);
    if (JOINS.test(inside)) {
      out += `(${heightsAnswered(inside, answer)})`;
    } else {
      out += READS_HEIGHT.test(inside) ? answer(group) : group;
    }
    at = end - 1;
  }
  return out;
}

/** What an anchored box says of its place: laid by an anchor's own box. */
const BY_ANCHOR = /\banchor\(/u;
/** Whether box `el` is placed by an anchor: a `position-area`, an anchor named, or an inset read off one. */
function anchored(el: Element, rules: ReadonlySet<string>): boolean {
  const style = styleOf(el);
  const area = style.getPropertyValue("position-area");
  const anchor = style.getPropertyValue("position-anchor");
  return (
    !["", "none"].includes(area) ||
    anchor.startsWith("--") ||
    BY_ANCHOR.test(el.getAttribute("style") ?? "") ||
    [...rules].some((selector) => {
      try {
        return el.matches(selector);
      } catch {
        return false;
      }
    })
  );
}

/** Whether box `el` is placed against its document's window: in the top layer, or `fixed` in no box that holds it. */
function onWindow(el: Element): boolean {
  const { position } = styleOf(el);
  const { body } = el.ownerDocument;
  if (
    el.matches(TOP_LAYER) ||
    // A layer portalled to the page's body, placed against the page's first screen.
    (position === "absolute" &&
      el.parentElement === body &&
      !holdsPositioned(styleOf(body), false))
  ) {
    return true;
  }
  if (position !== "fixed") {
    return false;
  }
  for (let up = el.parentElement; up; up = up.parentElement) {
    if (holdsPositioned(styleOf(up), true)) {
      return false;
    }
  }
  return true;
}

/** The heights a box on the window may take a share of it by. */
const SHARES = ["top", "height", "min-height", "max-height"] as const;
const PERCENT = /(?<share>[\d.]+)%/gu;
/** The properties {@link standInScreen} sets, which move at once: a transition would carry the box from the window's foot to the screen's. */
const MOVED =
  /^(?:top|bottom|inset|inset-block.*|(?:min-|max-)?(?:height|block-size))$/u;
/** `transition-property: all` with none of them. */
const ALL_ELSE =
  "opacity, transform, translate, scale, rotate, filter, backdrop-filter, clip-path, color, background-color, border-color, outline-color, box-shadow, left, right, width, padding, margin, border-radius, visibility, display, overlay";

/** A rule that places its box against the screen, past sizing it. */
const PLACED = /(?:^|; )(?:top|bottom):/u;

/** The attribute a box stands in its screen by ({@link standInScreen}). */
const STANDS = "data-cawco-in-screen";

/** One document held to its screen. */
class ScreenHeld {
  readonly #win: Win;
  readonly #doc: Document;
  /** The frame whose window is the screen: height queries are its answers. Made when one is first asked. */
  #probe: HTMLIFrameElement | null = null;
  /** The width it is pinned at, px; 0 while it isn't. */
  #width = 0;
  /** Sheets a script writes, which may stand in no list of the document's as it is pinned. */
  readonly #written = new Set<CSSStyleSheet>();
  /** The media lists answered by the screen while it is pinned. */
  readonly #lists = new Set<MediaList>();
  /** Selectors of the rules that place a box by an anchor. */
  readonly #anchors = new Set<string>();
  /** Where each box on the window stands ({@link standInScreen}): its rule, and what its style was read from. */
  readonly #boxes = new Map<Element, { rule: string; says: string }>();
  #named = 0;
  #rules: HTMLStyleElement | null = null;
  readonly #changes: MutationObserver;

  constructor(win: Win) {
    this.#win = win;
    this.#doc = win.document;
    this.#changes = new win.MutationObserver((records) => this.#came(records));
    this.#answerScript();
    this.#readWrites();
  }

  /** The screen's height, px; null while the document stands in its own window. */
  get tall(): number | null {
    return this.#width > 0 ? screenHeight(this.#width) : null;
  }

  /** Stands in the screen `width` names from now on, however tall its window grows. */
  pin(width: number): void {
    if (width === this.#width) {
      return;
    }
    const first = this.#width === 0;
    this.#width = width;
    const root = this.#doc.documentElement;
    const upright = styleOf(root).writingMode === "horizontal-tb";
    const unit = `${screenHeight(width) / 100}px`;
    root.style.setProperty("--cawco-vh", unit);
    root.style.setProperty(upright ? "--cawco-vb" : "--cawco-vi", unit);
    root.style.setProperty("--cawco-screen", `${screenHeight(width)}px`);
    const known = new Map<string, string>();
    if (first) {
      this.#sweep(known);
      this.#changes.observe(root, {
        attributeFilter: ["media", "style"],
        characterData: true,
        childList: true,
        subtree: true,
      });
      this.#doc.addEventListener("load", this.#loaded, true);
    } else {
      this.#answer([...this.#lists], known);
    }
    this.#boxes.clear();
  }

  /** Stands in its own window again. */
  release(): void {
    if (this.#width === 0) {
      return;
    }
    this.#width = 0;
    this.#changes.disconnect();
    this.#doc.removeEventListener("load", this.#loaded, true);
    const { style } = this.#doc.documentElement;
    for (const name of ["vh", "vb", "vi", "screen"]) {
      style.removeProperty(`--cawco-${name}`);
    }
    for (const list of this.#lists) {
      answerList(list, "screen", null);
    }
    this.#lists.clear();
    this.#boxes.clear();
    this.#rules?.remove();
    this.#rules = null;
  }

  /** Whether `feature` holds in the screen. */
  #media(query: string): MediaQueryList {
    if (!this.#probe) {
      const probe = this.#doc.createElement("iframe");
      probe.setAttribute(
        "style",
        "position:fixed;inset:0 auto auto 0;border:0;visibility:hidden;inline-size:100vw;block-size:var(--cawco-screen,100%)"
      );
      probe.inert = true;
      probe.dataset.cawcoProbe = "";
      this.#doc.documentElement.append(probe);
      this.#probe = probe;
    }
    return (this.#probe.contentWindow as Win).matchMedia(query);
  }

  /** A script's own ask of the window's height answered by the screen, whenever it asks: a query it holds from before the document is pinned says no change as the window grows. */
  #answerScript(): void {
    const win = this.#win;
    const own = win.matchMedia.bind(win);
    win.matchMedia = (query: string) =>
      READS_HEIGHT.test(query) ? this.#media(query) : own(query);
    for (const target of [win, win.visualViewport]) {
      target?.addEventListener(
        "resize",
        (event) => {
          if (this.#width > 0 && win.innerWidth === this.#width) {
            event.stopImmediatePropagation();
            win.dispatchEvent(new win.Event(WINDOW_GREW));
          }
        },
        true
      );
    }
  }

  /** What a script writes to a sheet, read as it writes it: no observer hears of it. */
  #readWrites(): void {
    const read = (sheet: CSSStyleSheet, rules: Iterable<CSSRule>) => {
      const before = new Set(this.#lists);
      this.#written.add(sheet);
      this.#read(rules);
      this.#answerNew(before);
    };
    const win = this.#win;
    for (const { prototype } of [win.CSSStyleSheet, win.CSSGroupingRule]) {
      const insert = prototype.insertRule;
      prototype.insertRule = function insertRule(
        this: CSSGroupingRule & CSSStyleSheet,
        text: string,
        index?: number
      ) {
        const at = insert.call(this, text, index);
        const rule = this.cssRules[at];
        const sheet = this.parentStyleSheet ?? this;
        if (rule && (MAY_HOLD.test(text) || READS_HEIGHT.test(text))) {
          read(sheet, [rule]);
        }
        return at;
      };
    }
    const { prototype } = win.CSSStyleSheet;
    const { replace, replaceSync } = prototype;
    prototype.replaceSync = function written(text: string) {
      replaceSync.call(this, text);
      read(this, this.cssRules);
    };
    prototype.replace = async function written(text: string) {
      const sheet = await replace.call(this, text);
      read(sheet, sheet.cssRules);
      return sheet;
    };
  }

  /** Every sheet and inline style of the document, its open shadow trees' too, read. */
  #sweep(known: Map<string, string>): void {
    const sheets = new Set(this.#written);
    const trees: (Document | ShadowRoot)[] = [this.#doc];
    for (let tree = trees.pop(); tree; tree = trees.pop()) {
      for (const sheet of [...tree.styleSheets, ...tree.adoptedStyleSheets]) {
        sheets.add(sheet);
      }
      for (const el of tree.querySelectorAll("*")) {
        this.#inline(el);
        if (el.shadowRoot) {
          trees.push(el.shadowRoot);
        }
      }
    }
    for (const sheet of sheets) {
      this.#sheet(sheet);
    }
    this.#answer([...this.#lists], known);
  }

  #sheet(sheet: CSSStyleSheet): void {
    const node = sheet.ownerNode;
    // The canvas's own rules name no window's height but the units themselves.
    if (isA(node, "HTMLElement") && node.dataset.cawcoCanvas !== undefined) {
      return;
    }
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      return;
    }
    this.#list(sheet.media);
    this.#read(rules);
  }

  /** `rules` and every rule inside them: their lengths written by the screen's, the media lists that read a height gathered, and the selectors placed by an anchor. */
  #read(rules: Iterable<CSSRule>): void {
    for (const rule of rules) {
      const { cssRules, media, style, styleSheet } = rule as CSSRule & {
        cssRules?: CSSRuleList;
        media?: MediaList;
        style?: CSSStyleDeclaration;
        styleSheet?: CSSStyleSheet | null;
      };
      if (media) {
        this.#list(media);
      }
      const text = style?.cssText;
      if (style && text && MAY_HOLD.test(text)) {
        writeByScreen(style, text);
      }
      if (text && BY_ANCHOR.test(text) && isA(rule, "CSSStyleRule")) {
        this.#anchors.add(selectorOf(rule));
      }
      if (styleSheet) {
        this.#sheet(styleSheet);
      }
      if (cssRules?.length) {
        this.#read(cssRules);
      }
    }
  }

  #list(list: MediaList): void {
    if (READS_HEIGHT.test(list.mediaText)) {
      this.#lists.add(list);
    }
  }

  /** `lists` answered by the screen while the document is pinned: every feature asked before any is written, for each write restyles the document the next answer waits on. */
  #answer(lists: readonly MediaList[], known: Map<string, string>): void {
    if (this.#width === 0) {
      return;
    }
    const answer = (feature: string): string => {
      const said =
        known.get(feature) ?? (this.#media(feature).matches ? HOLDS : FAILS);
      known.set(feature, said);
      return said;
    };
    for (const list of lists) {
      heightsAnswered(ownText(list), answer);
    }
    const read = (text: string) => heightsAnswered(text, answer);
    for (const list of lists) {
      answerList(list, "screen", read);
    }
  }

  #inline(el: Element): void {
    const text = el.getAttribute("style");
    if (text && MAY_HOLD.test(text) && el !== this.#probe) {
      const next = byScreen(text);
      if (next !== text) {
        el.setAttribute("style", next);
      }
    }
  }

  /** What came to the document since it was pinned, read. */
  #came(records: readonly MutationRecord[]): void {
    const before = new Set(this.#lists);
    for (const { addedNodes, target, type } of records) {
      if (type === "attributes") {
        this.#inline(target as Element);
      }
      // A style element's own words, or its media, changed.
      const written = isA(target, "Element") ? target : target.parentElement;
      this.#styled(written);
      for (const node of addedNodes) {
        if (isA(node, "Element")) {
          this.#added(node);
        }
      }
    }
    this.#answerNew(before);
  }

  #styled(el: Element | null): void {
    if (isA(el, "HTMLStyleElement") && el.sheet) {
      this.#sheet(el.sheet);
    }
  }

  #added(node: Element): void {
    for (const el of [node, ...node.querySelectorAll("[style], style")]) {
      this.#inline(el);
      this.#styled(el);
    }
  }

  /** A sheet's link has loaded. */
  readonly #loaded = ({ target }: Event): void => {
    if (isA(target, "HTMLLinkElement") && target.sheet) {
      const before = new Set(this.#lists);
      this.#sheet(target.sheet);
      this.#answerNew(before);
    }
  };

  #answerNew(before: ReadonlySet<MediaList>): void {
    const lists = [...this.#lists].filter((one) => !before.has(one));
    if (lists.length > 0) {
      this.#answer(lists, new Map());
    }
  }

  /**
   * Each of `boxes` placed against the window stood against the screen in its
   * place: its foot measured from the screen's foot, a height in `%` a share
   * of the screen's. One that rests wholly past the screen's foot (a sheet
   * put away) is off the screen in the app, and shows nothing here. Read
   * again where an attribute of it or of what holds it changed.
   */
  stand(boxes: readonly HTMLElement[]): void {
    const { tall } = this;
    if (tall === null) {
      return;
    }
    let moved = false;
    for (const el of this.#boxes.keys()) {
      if (!el.isConnected) {
        moved = this.#boxes.delete(el) || moved;
      }
    }
    for (const el of boxes) {
      const says = saysOf(el);
      const had = this.#boxes.get(el);
      if (had?.says === says) {
        continue;
      }
      if (had) {
        this.#boxes.delete(el);
        this.#write();
      }
      const rule = this.#ruleOf(el, tall);
      this.#boxes.set(el, { rule, says });
      moved = true;
    }
    if (moved) {
      this.#write();
    }
    this.#putAway(boxes, tall);
  }

  /** The declarations that stand `el` in a screen `tall` px tall; none for one no window places. */
  #ruleOf(el: HTMLElement, tall: number): string {
    if (
      !("computedStyleMap" in el && onWindow(el)) ||
      anchored(el, this.#anchors)
    ) {
      return "";
    }
    const style = el.computedStyleMap();
    const inScreen = (name: string): string =>
      String(style.get(name) ?? "auto").replace(
        PERCENT,
        (_, share: string) => `${(Number(share) * tall) / 100}px`
      );
    const out = SHARES.filter((name) =>
      String(style.get(name)).includes("%")
    ).map((name) => `${name}: ${inScreen(name)} !important`);
    const foot = inScreen("bottom");
    if (foot !== "auto") {
      out.push(`bottom: calc(${foot} + 100% - ${tall}px) !important`);
    }
    if (out.length === 0) {
      return "";
    }
    const { transitionProperty } = styleOf(el);
    const still = transitionProperty
      .split(", ")
      .map((name) => (MOVED.test(name) ? "--cawco-still" : name))
      .map((name) => (name === "all" ? ALL_ELSE : name))
      .join(", ");
    if (still !== transitionProperty) {
      out.push(`transition-property: ${still} !important`);
    }
    return out.join("; ");
  }

  /** The boxes resting past the screen's foot shown as the app shows them: not at all. */
  #putAway(boxes: readonly HTMLElement[], tall: number): void {
    for (const el of boxes) {
      const away =
        PLACED.test(this.#boxes.get(el)?.rule ?? "") &&
        el.getAnimations().length === 0 &&
        el.getBoundingClientRect().top >= tall - 0.5;
      if (el.hasAttribute(AWAY) !== away) {
        el.toggleAttribute(AWAY, away);
      }
    }
  }

  /** The boxes' rules written, in a sheet of the canvas's own. */
  #write(): void {
    if (!this.#rules) {
      this.#rules = this.#doc.createElement("style");
      this.#rules.dataset.cawcoCanvas = "";
      this.#doc.head.append(this.#rules);
    }
    const lines = [`[${AWAY}] { clip-path: inset(100%) !important; }`];
    for (const [el, { rule }] of this.#boxes) {
      if (rule) {
        if (!el.hasAttribute(STANDS)) {
          this.#named += 1;
          el.setAttribute(STANDS, String(this.#named));
        }
        lines.push(`[${STANDS}="${el.getAttribute(STANDS)}"] { ${rule}; }`);
      }
    }
    this.#rules.textContent = lines.join("\n");
  }
}

/** The attribute of a box that rests past its screen's foot ({@link ScreenHeld.stand}). */
const AWAY = "data-cawco-off-screen";

/** What `el`'s style is read from, as far as the tree says it: its attributes and those of what holds it, ours left out. */
function saysOf(el: Element): string {
  const said: string[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) {
    for (const { name, value } of at.attributes) {
      if (name !== STANDS && name !== AWAY) {
        said.push(`${name}=${value}`);
      }
    }
    said.push("/");
  }
  return said.join(" ");
}

/** Rule `rule`'s selector, a nested one's with its parents' in place of `&`. */
function selectorOf(rule: CSSStyleRule): string {
  let up = rule.parentRule;
  while (up && !isA(up, "CSSStyleRule")) {
    up = up.parentRule;
  }
  if (!isA(up, "CSSStyleRule")) {
    return rule.selectorText;
  }
  const outer = `:is(${selectorOf(up)})`;
  return rule.selectorText.includes("&")
    ? rule.selectorText.replaceAll("&", outer)
    : `${outer} ${rule.selectorText}`;
}

/** Each document held to its screen, by its window. */
const held = new WeakMap<Window, ScreenHeld>();

/** Window `win`'s document made ready to stand in its screen however tall its window grows, before any story's code runs in it. Once per window. */
export function holdScreen(win: Win): void {
  if (!held.has(win)) {
    held.set(win, new ScreenHeld(win));
  }
}

/** Window `win`, about to stand taller than the screen `width` px names, laid out in that screen from now on. */
export const pinScreen = (win: Window, width: number): void =>
  held.get(win)?.pin(width);

/** Window `win`'s document laid out in its own window again. */
export const letScreen = (win: Window): void => held.get(win)?.release();

/** The height window `win`'s document is laid out in, px, where it is pinned to its screen; null where it is its window's own. */
export const pinnedTall = (win: Window): number | null =>
  held.get(win)?.tall ?? null;

/** Each of `boxes` that is placed against window `win` stood against its screen, where it is pinned to one ({@link ScreenHeld.stand}). */
export const standInScreen = (
  win: Window,
  boxes: readonly HTMLElement[]
): void => held.get(win)?.stand(boxes);
