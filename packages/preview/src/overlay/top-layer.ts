/**
 * The overlay's place over the page: one box per document, `cawco-top`,
 * that holds every layer the overlay draws there (its host, the ink, the
 * pins and their room, the changes' rings) and stands in that document's
 * top layer, shown there as a manual popover (the HTML `popover`
 * attribute) and shown again over each box the page puts there after it.
 *
 * A page's floats stand in the top layer too: a popover, a menu, a dialog,
 * a sheet (the dashboard kit shows every one of its floats there, kit
 * top-layer.ts), and an element in fullscreen. The top layer paints over
 * every z-index of the document, so an overlay layer outside it, however
 * high its z-index, drew under every open float: Comment's tint and label,
 * Tune's marks and every pin on an element inside the New Session popover
 * stood unseen under it. A box positioned by an anchor is laid out against
 * an anchor in the top layer only from a later place in it
 * (css-anchor-position-1, "acceptable anchor element"), so the anchored
 * ones stood at the viewport's corner as well. Over every float the page
 * opened before it, each layer anchors to what stands inside one and draws
 * over it.
 *
 * The platform has no way to move a box up the top layer but to take it out
 * and show it again, which puts it last, over everything there (the kit
 * raises a float over the one it opened in the same way, kit top-layer.ts
 * `stand`). Each box the page shows is heard as it is about to show
 * (`beforetoggle`, which a popover and a dialog fire alike, heard in capture
 * at the document since it bubbles from neither), and an element going
 * fullscreen by `fullscreenchange`; before the next frame paints, the
 * overlay's box is shown again over it. A `beforetoggle` is not
 * composed, so a float shown inside a shadow root of the page is not heard.
 *
 * Over the page's floats, a mark of the overlay's on an element a float
 * covers would draw over what the float shows: a pin's pill, a change's
 * ring. So the floats each document shows are kept in the order they
 * stand in its top layer, from the same `beforetoggle`, and each layer asks
 * whether one covers its mark's element ({@link coveredByFloat}), by the
 * floats' boxes and its own, no hit test, and hides the mark while one
 * does. It asks again as a float opens, closes, changes size, or its page
 * scrolls or resizes ({@link onFloats}).
 *
 * The box is laid out where the document's own origin is, with no size of
 * its own: absolutely positioned, which a box in the top layer keeps, so
 * its containing block is the initial one, as the layers' was when they
 * stood in the root. A layer positioned absolutely in it stands where it
 * stood and scrolls with the page; a fixed one stands on the viewport.
 *
 * Every layer stands in the box's shadow root ({@link overlayTop}), so no
 * rule of the page's reaches one (`* { border-color: … }` matches every
 * element of its own document) and nothing the page or Tune asks of the
 * document's elements finds one. The box itself starts from
 * `all: initial`, set on it as important, and its root's sheet gives it no
 * backdrop and no `::before` or `::after`, whatever the page's rules say.
 *
 * What a layer inherits stops at the box too, so the overlay looks the same
 * whatever the page's root says. `all` sets back every property but two,
 * which is why the box writes those itself: `direction` and `unicode-bidi`
 * (css-cascade-5 §3.2). One length crosses without being inherited: `rem`,
 * the page's root's font size, which a page is free to set (`html {
 * font-size: 62.5% }` makes 13px text 8px). So the overlay has a rem of its
 * own, {@link OWN_REM}, and no sheet of it writes the page's
 * (scripts/runtime-bundles-check.ts). Nor is `zoom` inherited, yet the
 * root's draws all that stands in it larger, the overlay with it, and each
 * mark placed at a box as the window has it would stand that much further
 * out again: the box undoes its root's ({@link undoZoom}).
 *
 * What only a rule of the document's can do for a layer (an anchor's name is
 * the document's) goes in the one sheet of the box's outside its root
 * ({@link documentRule}).
 */

import { observersOf, styleOf } from "@cawco/core/realm";
import { OWN_REM } from "./own-rem";

/** The box's tag: the overlay's own (own-nodes.ts `OVERLAY_OWN`). */
export const TOP_TAG = "cawco-top";

/** No backdrop, `::before` or `::after` of the box's own, whatever a rule of the page's draws for its elements: an important rule of a shadow root's outranks every one of the document's on its host (css-cascade-5 §6.1). */
const TOP_SHEET = `:host::backdrop { all: initial !important; }
:host::before, :host::after { content: none !important; }`;

/**
 * The overlay's own rem: the size text is where nothing sets one, which is
 * the one the person chose in their browser (16px unless they did). A
 * registered length, so `1em` is read once, on the box, whose font size is
 * the initial `medium`, and every layer inherits the px it came to; a plain
 * custom property would be `1em` of whatever reads it ({@link OWN_REM}).
 */
const TOP_STYLE = `all:initial!important;direction:ltr!important;unicode-bidi:normal!important;${OWN_REM}:1em!important;display:block!important;position:absolute!important;inset:0 auto auto 0!important;width:0!important;height:0!important;overflow:visible!important;color-scheme:light dark!important`;

/** Each document's box, by its root and its sheet in the document's scope, made the first time a layer of the overlay stands there. */
const tops = new WeakMap<
  Document,
  { root: ShadowRoot; rules: HTMLStyleElement }
>();

/**
 * The page's floats each document has shown in its top layer, in the order
 * shown (the last stands over the rest), the overlay's own box apart: kept
 * from each `beforetoggle` that opens or closes one ({@link hearTopLayer}),
 * read as still open where read ({@link floatsIn}).
 */
const shown = new WeakMap<Document, Element[]>();

/**
 * What each document's open floats are watched by: their size (one
 * resized, or taken off the page) and their own attributes (one a script
 * moved by its style or its class).
 */
const watched = new WeakMap<
  Document,
  { moved: MutationObserver; sized: ResizeObserver }
>();

/** Who hears that a float opened, closed, moved or changed size ({@link onFloats}). */
const floatsHeard = new Set<() => void>();
let floatsDue = false;

/** Every listener of {@link onFloats} told, once, in the next frame: by then a float opened has its place and one closed is gone. */
function floatsChanged(view: Window): void {
  if (floatsDue) {
    return;
  }
  floatsDue = true;
  view.requestAnimationFrame(() => {
    floatsDue = false;
    for (const heard of floatsHeard) {
      heard();
    }
  });
}

/**
 * `heard` called in the frame after a page's float in any document the
 * overlay stands in opens, closes, changes size or an attribute of its own
 * (a script moving it), or its page scrolls or resizes while one is open:
 * what it covers may have changed.
 */
export function onFloats(heard: () => void): void {
  floatsHeard.add(heard);
}

/** The page's floats open in `doc`'s top layer now, in the order they stand there, the last over the rest; its fullscreen element last. */
function floatsIn(doc: Document): Element[] {
  const open = (shown.get(doc) ?? []).filter(
    (float) =>
      float.isConnected &&
      (float.matches(":popover-open") || float.matches(":modal"))
  );
  const full = doc.fullscreenElement;
  return full && !open.includes(full) ? [...open, full] : open;
}

/** Whether `holder` holds `node`, through the shadow roots between them. */
function holds(holder: Element, node: Node): boolean {
  for (let at: Node | null = node; at;) {
    if (at === holder) {
      return true;
    }
    at = at instanceof ShadowRoot ? at.host : at.parentNode;
  }
  return false;
}

/**
 * Whether a float of the page covers `el` where `hits` says: a float
 * standing over the one `el` stands in, or over the page where it stands in
 * none, whose box on screen `hits` (in the viewport px of `el`'s document).
 * A float `el` stands inside, or one under that, covers nothing of it.
 * Rects only: no hit test.
 */
export function coveredByFloat(
  el: Element,
  hits: (float: DOMRect) => boolean
): boolean {
  const floats = floatsIn(el.ownerDocument);
  let own = -1;
  for (const [at, float] of floats.entries()) {
    if (holds(float, el)) {
      own = at;
    }
  }
  return floats.slice(own + 1).some((float) => coversBy(float, hits));
}

/**
 * Whether `float`'s box on screen `hits`: its own box, or, for a layer that
 * lets every press through (`pointer-events: none`, a full-window host of
 * toasts), the boxes of its children that take presses, which are what it
 * shows over the page.
 */
function coversBy(float: Element, hits: (box: DOMRect) => boolean): boolean {
  const box = float.getBoundingClientRect();
  if (!(box.width > 0 && box.height > 0 && hits(box))) {
    return false;
  }
  if (styleOf(float).pointerEvents !== "none") {
    return true;
  }
  return [...float.children].some((child) => {
    const inner = child.getBoundingClientRect();
    return (
      styleOf(child).pointerEvents !== "none" &&
      inner.width > 0 &&
      inner.height > 0 &&
      hits(inner)
    );
  });
}

/** `doc`'s float `float` opening (`open`) or closing, kept in its order, watched for its size while open. */
function keepFloat(doc: Document, float: Element, open: boolean): void {
  const order = (shown.get(doc) ?? []).filter(
    (one) => one !== float && one.isConnected
  );
  if (open) {
    order.push(float);
  }
  shown.set(doc, order);
  const watch = watched.get(doc);
  if (!watch) {
    return;
  }
  if (open) {
    watch.sized.observe(float);
  } else {
    watch.sized.unobserve(float);
  }
  // A mutation observer lets go of no one target: watched again, the open ones alone.
  watch.moved.disconnect();
  for (const one of order) {
    watch.moved.observe(one, { attributes: true });
  }
}

/** The element focus stands on now in `doc`, through every open shadow root. */
function focusedIn(doc: Document): Element | null {
  let at: Element | null = doc.activeElement;
  while (at?.shadowRoot?.activeElement) {
    at = at.shadowRoot.activeElement;
  }
  return at;
}

/**
 * `top` shown over every box in its document's top layer: taken out and
 * shown again, last. Focus inside it stays where it stood: a popover taken
 * out may hand focus back to where it was before it showed.
 */
function raise(top: HTMLElement): void {
  if (!top.isConnected) {
    return;
  }
  const doc = top.ownerDocument;
  const focused = focusedIn(doc);
  const kept =
    focused && top.contains(doc.activeElement)
      ? (focused as HTMLElement)
      : null;
  if (top.matches(":popover-open")) {
    top.hidePopover();
  }
  top.showPopover();
  if (kept && focusedIn(doc) !== kept) {
    kept.focus?.({ preventScroll: true });
  }
}

/**
 * `top` in its document's root, after the body (a fixed box anchors only to
 * what comes before it in the tree, css-anchor-position-1 §3.2), and shown
 * in the top layer: moved, a popover leaves the top layer, so it is shown
 * again. Where it stands so already, nothing is done.
 */
function place(top: HTMLElement): void {
  const doc = top.ownerDocument;
  const root = doc.documentElement;
  const { body } = doc;
  if (
    top.parentNode !== root ||
    (body?.parentNode === root &&
      // biome-ignore lint/suspicious/noBitwiseOperators: compareDocumentPosition answers a bitmask
      top.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING)
  ) {
    root.append(top);
  }
  if (!top.matches(":popover-open")) {
    raise(top);
  }
}

/**
 * The page's boxes heard as each comes into `top`'s document's top layer,
 * and `top` raised over them before the next frame paints: by then the
 * page has shown the box, whether its script called for it or a button's
 * `popovertarget` did with no script of the page's running (a microtask
 * would run before that box's own show, as the event's listener returns).
 */
function hearTopLayer(top: HTMLElement): void {
  const doc = top.ownerDocument;
  const view = doc.defaultView ?? window;
  watched.set(doc, {
    moved: new (observersOf(view).MutationObserver)(() => floatsChanged(view)),
    sized: new (observersOf(view).ResizeObserver)(() => floatsChanged(view)),
  });
  shown.set(doc, []);
  // The floats open before the overlay heard: their order is the tree's.
  for (const float of doc.querySelectorAll(":popover-open, dialog:modal")) {
    if (float !== top) {
      keepFloat(doc, float, true);
    }
  }
  let due = false;
  const later = () => {
    if (due) {
      return;
    }
    due = true;
    view.requestAnimationFrame(() => {
      due = false;
      raise(top);
    });
  };
  doc.addEventListener(
    "beforetoggle",
    (event) => {
      const target = event.target as Element | null;
      if (target === top || target?.nodeType !== Node.ELEMENT_NODE) {
        return;
      }
      const opens = (event as ToggleEvent).newState === "open";
      keepFloat(doc, target, opens);
      floatsChanged(view);
      if (opens) {
        later();
      }
    },
    { capture: true }
  );
  doc.addEventListener("fullscreenchange", () => {
    later();
    floatsChanged(view);
  });
  // A float anchored to the page moves as it scrolls or resizes.
  const moved = () => {
    if (floatsIn(doc).length > 0) {
      floatsChanged(view);
    }
  };
  view.addEventListener("scroll", moved, { capture: true, passive: true });
  view.addEventListener("resize", moved, { passive: true });
}

/**
 * The root of the overlay's box in `doc`'s top layer, that its layers there
 * are put in, the box after the body and shown: made and heard the first
 * time it is asked for, and placed again each time (a morph may have made
 * the body again).
 */
export function overlayTop(doc: Document): ShadowRoot {
  return topIn(doc).root;
}

/**
 * `top` drawn at the window's own scale, whatever `zoom` its document's
 * root has: at one over it, set as soon as the page is laid out, and again
 * as the root's changes, which a box as wide as the window (`span`) hears:
 * the window is fewer of its px across under a zoom.
 */
function undoZoom(top: HTMLElement, span: HTMLElement, view: Window): void {
  const { documentElement } = top.ownerDocument;
  const { ResizeObserver: Observer } = observersOf(view);
  new Observer(() => {
    const zoom = Number.parseFloat(styleOf(documentElement).zoom) || 1;
    const undone = String(1 / zoom);
    if (top.style.zoom !== undone) {
      top.style.setProperty("zoom", undone, "important");
    }
  }).observe(span);
}

/** {@link OWN_REM} made a length in `view`, which its documents share. */
function registerRem(view: Window & typeof globalThis): void {
  try {
    view.CSS.registerProperty({
      name: OWN_REM,
      syntax: "<length>",
      inherits: true,
      initialValue: "16px",
    });
  } catch {
    // Registered in this window already (the overlay loaded again into one page).
  }
}

/** `doc`'s box, made and placed as {@link overlayTop} says. */
function topIn(doc: Document): { root: ShadowRoot; rules: HTMLStyleElement } {
  const held = tops.get(doc);
  if (held) {
    place(held.root.host as HTMLElement);
    return held;
  }
  const view = doc.defaultView ?? window;
  registerRem(view);
  const top = doc.createElement(TOP_TAG);
  top.style.cssText = TOP_STYLE;
  top.popover = "manual";
  const root = top.attachShadow({ mode: "open" });
  const sheet = doc.createElement("style");
  sheet.textContent = TOP_SHEET;
  const span = doc.createElement("div");
  span.style.cssText =
    "position:fixed;inset:0;visibility:hidden;pointer-events:none";
  root.append(sheet, span);
  undoZoom(top, span, view);
  // In no slot, it draws nothing where it stands.
  const rules = doc.createElement("style");
  top.append(rules);
  const made = { root, rules };
  tops.set(doc, made);
  place(top);
  hearTopLayer(top);
  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", () => place(top), {
      once: true,
    });
  }
  return made;
}

/** `css` made a rule of `doc`'s own scope, in the overlay's one sheet there; returned, what takes it out. */
export function documentRule(doc: Document, css: string): () => void {
  const rule = doc.createTextNode(`${css}\n`);
  topIn(doc).rules.append(rule);
  return () => rule.remove();
}

/**
 * `box`, a layer's in the overlay's box, given anchor `name` to stand on:
 * the name is the document's, so a rule of the document's gives it, on the
 * box's part of that name (core anchor-names.ts). The box's own sheet says
 * where on the anchor it stands (`anchor()`). Returned, what lets go of it.
 */
export function standOn(box: Element, name: string): () => void {
  box.part.add(name);
  return documentRule(
    box.ownerDocument,
    `${TOP_TAG}::part(${name}) { position-anchor: ${name}; }`
  );
}

/** The element at `x`, `y` of `doc`'s viewport: a layer's own (a pin's disc) where the overlay's box is what is hit there. */
export function hitIn(doc: Document, x: number, y: number): Element | null {
  const hit = doc.elementFromPoint(x, y);
  return hit?.localName === TOP_TAG
    ? (hit.shadowRoot?.elementFromPoint(x, y) ?? hit)
    : hit;
}
