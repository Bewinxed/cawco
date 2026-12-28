/**
 * A float's place in the page: where it opens, in the top layer. Every kit
 * float (a popover, a menu and its submenus, a select's list, a tooltip, a
 * dialog, a sheet, a drawer) renders in place, beside the
 * control that opens it, and is shown as a manual popover (the HTML
 * `popover` attribute), so it escapes every clip and stacking context round
 * it while it keeps its DOM ancestry: it inherits the level, the grounds
 * and the scheme of the surface it opened in, and the ladder steps it from
 * there by its recipe (theme.css `surface`, tokens.css), with no script
 * deciding a level (the owner, 2026-12-09: "we do not need js for this!").
 * It stands on its anchor by CSS anchor positioning (anchored.svelte.ts),
 * which a top-layer box takes as any fixed box does, through a seat that
 * stands in the top layer just under it (`seatUnder`).
 *
 * A float shown before the float it opens in (both open as they mount) is
 * shown again over it, so a float always stands over the one it opened in.
 * A box that holds its floats itself (`data-layer-frame`: a states file's
 * frame, whose fixed layers stand in it by `contain`) keeps the floats that
 * open on it there, out of the top layer; a float opened inside one of
 * those (a menu in a held dialog) stands over it in the top layer, where
 * the held float's own clip cannot cut it.
 */
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

/** The attribute of a box that holds its floats inside it (a states file's frame). */
export const LAYER_FRAME = "data-layer-frame";
/** A float a node may open inside: a kit layer's box, a dialog's or a sheet's card. */
export const FLOAT = '[data-kit-layer], [role="dialog"], [role="alertdialog"]';

/** Whether a frame holds this float: one stands round it with no float between. */
export function held(node: HTMLElement): boolean {
  const frame = node.closest(`[${LAYER_FRAME}]`);
  const inside = node.parentElement?.closest(FLOAT);
  return frame !== null && !(inside && frame.contains(inside));
}

/**
 * A float mounted in a flush and not yet shown: `display: none`
 * (design.css) until its own show, as the platform's
 * `[popover]:not(:popover-open)` would be were a float's own `display` not
 * set by its recipe.
 */
const TO_SHOW = "data-to-show";

/** When each float was last shown, in order (`show`): what stands over what in the top layer. */
const shownAt = new WeakMap<Element, number>();
let shows = 0;

/** A kept float at rest (shut, its exit played) says so on its own box (motion/rest). */
const RESTS = "data-offscreen";

/** Each float's seat (anchored.svelte.ts `makeSeat`), by float ({@link seatUnder}). */
const seats = new WeakMap<HTMLElement, HTMLElement>();

/**
 * `seat` stands in the top layer just under `node` whenever `node` stands
 * there: shown again right before each show of `node`, and taken out with
 * it. A kit layer's seat is the box the layer stands on, itself standing on
 * the layer's anchor (anchored.svelte.ts `makeSeat`); an anchor is laid out
 * before what stands on it, and the top layer is laid out after the whole
 * page, in the order its floats were shown, so the seat sees an anchor in
 * the page or in any float shown before it (a sheet, a dialog, a popover),
 * and the layer sees the seat. Said as the float mounts, before its first
 * show (`placeOnceMounted` shows it once its mount is done). Returns its
 * undoing.
 */
export function seatUnder(node: HTMLElement, seat: HTMLElement): () => void {
  seat.popover = "manual";
  seats.set(node, seat);
  return () => {
    seats.delete(node);
  };
}

/** Its seat shown, then `node` over it. */
function showOver(node: HTMLElement): void {
  const seat = seats.get(node);
  if (seat?.isConnected) {
    if (seat.matches(":popover-open")) {
      seat.hidePopover();
    }
    seat.showPopover();
  }
  node.showPopover();
}

/** Shown in the top layer, over every float shown before it, and the floats open inside it over it in turn. */
function show(node: HTMLElement): void {
  node.removeAttribute(TO_SHOW);
  showOver(node);
  shows += 1;
  shownAt.set(node, shows);
  for (const inner of node.querySelectorAll<HTMLElement>(":popover-open")) {
    inner.hidePopover();
    showOver(inner);
    shows += 1;
    shownAt.set(inner, shows);
  }
}

/** Whether `float` was shown in the top layer after `under`, so stands over it. */
export function standsOver(float: Element, under: Element): boolean {
  return (shownAt.get(float) ?? 0) > (shownAt.get(under) ?? 0);
}

/** What stands over every float, and whether it does now ({@link overFloats}). */
let topmost: { node: HTMLElement; stands: () => boolean } | null = null;

/**
 * `node` (the toasts' layer) stands over every float while it is in the top
 * layer and `stands` says so: shown again right after each float that opens,
 * as a later show stands over an earlier one. Raised only as a toast came, a
 * toast already up went behind whatever opened next. Returns its undoing.
 */
export function overFloats(
  node: HTMLElement,
  stands: () => boolean
): () => void {
  const over = { node, stands };
  topmost = over;
  return () => {
    if (topmost === over) {
      topmost = null;
    }
  };
}

/** A modal surface's scrim (dialog/scrim.svelte): it stands under its surface, the float rendered right after it. */
const SCRIM = "data-kit-scrim";

/** The surface a scrim stands under: the float rendered right after it. */
function surfaceOver(scrim: HTMLElement): HTMLElement | null {
  const next = scrim.nextElementSibling;
  return next instanceof HTMLElement && next.matches(FLOAT) ? next : null;
}

/** The scrim a surface stands over: the kit's scrim rendered right before it. */
function scrimUnder(surface: HTMLElement): HTMLElement | null {
  const before = surface.previousElementSibling;
  return before instanceof HTMLElement && before.hasAttribute(SCRIM)
    ? before
    : null;
}

/**
 * Shows `node` in the top layer over every float shown before it, its scrim
 * and its surface in that order whichever of the two is shown: a scrim, then
 * the surface over it; a surface, then its scrim first and itself over it.
 * Each opens on its own clock (bits-ui's presence mounts a scrim a flush
 * after its kept sheet opens), so two raises, one each, left whichever came
 * last on top: a kept phone sidebar opened under its own scrim, dimmed,
 * every tap landing on the scrim. Only what is already in the top layer is
 * shown again, besides `node` itself, and not the float shown last, which
 * stands over every other already.
 */
function stand(node: HTMLElement): void {
  const scrim = node.hasAttribute(SCRIM) ? node : scrimUnder(node);
  const surface = node.hasAttribute(SCRIM) ? surfaceOver(node) : node;
  for (const one of [scrim, surface]) {
    if (!one) {
      continue;
    }
    const shown = one.matches(":popover-open");
    if ((one !== node && !shown) || (shown && shownAt.get(one) === shows)) {
      continue;
    }
    if (shown) {
      one.hidePopover();
    }
    show(one);
  }
  if (topmost && !topmost.node.contains(node) && topmost.stands()) {
    raise(topmost.node);
  }
}

/**
 * Whether an open scrim shown after `node`, not its own, stands over it in
 * the top layer: every press on the place `node` covers lands on that scrim
 * (a New Session opened from the phone's sidebar, over the sidebar as it
 * leaves).
 */
export function underScrim(node: HTMLElement): boolean {
  const at = shownAt.get(node) ?? 0;
  const own = scrimUnder(node);
  for (const scrim of document.querySelectorAll<HTMLElement>(
    `[${SCRIM}][data-state="open"]`
  )) {
    if (
      scrim !== own &&
      (shownAt.get(scrim) ?? 0) > at &&
      scrim.matches(":popover-open")
    ) {
      return true;
    }
  }
  return false;
}

/** Out of the top layer and back where it renders, no longer a popover: the platform's `[popover]:not(:popover-open)` is `display: none`, which would take a kept float out of the layout. */
function leave(node: HTMLElement): void {
  if (node.matches(":popover-open")) {
    node.hidePopover();
  }
  node.removeAttribute("popover");
  const seat = seats.get(node);
  if (seat?.matches(":popover-open")) {
    seat.hidePopover();
  }
}

/**
 * In the top layer while it is drawn. A float kept in the page while shut
 * (the phone's sidebar, New Session's popovers)
 * stands there from the open that ends its rest until its exit has played
 * and it rests again (`data-offscreen` on its own box), and at rest is
 * back where it renders, unseen: shown as it mounted shut, it stood in the
 * top layer unseen for the page's life, and its show laid out the page
 * being hydrated (71ms of a conversation's load at a phone's width,
 * Chromium at 4x CPU). Kept in the top layer at rest instead, its box tree
 * left standing from one open to the next, the phone's sidebar drew no text
 * at all once opened and closed on the owner's iPhone (Safari, nightly
 * 9374).
 *
 * The open that ends its rest places it with every float placed in the same
 * flush (`placeOnceMounted`): its scrim, which mounts as it opens, first,
 * then the sheet over it, each shown once. Shown at once as its rest ended,
 * the sheet was shown, then its scrim over it, then the sheet again over
 * that: its whole box tree built twice in the tap (160 to 230ms, then 40 to
 * 120ms more, at 4x CPU in Chromium, 1,189 elements).
 */
export const topLayer: Attachment<HTMLElement> = (node) => {
  if (held(node)) {
    return;
  }
  const place = () => {
    if (node.hasAttribute(RESTS)) {
      leave(node);
    } else if (!node.matches(":popover-open")) {
      node.popover = "manual";
      stand(node);
    }
  };
  const placed: Placing = {
    node,
    shut: () => {
      if (!(node.hasAttribute(RESTS) || node.matches(":popover-open"))) {
        node.setAttribute(TO_SHOW, "");
      }
    },
    place,
  };
  placeOnceMounted(placed);
  // Its rest ending (an open) is placed with every float of the same flush
  // (its scrim, mounting as it opens), the scrim first; its rest beginning
  // takes it out of the top layer.
  const rests = new MutationObserver(() => placeOnceMounted(placed));
  rests.observe(node, { attributes: true, attributeFilter: [RESTS] });
  return () => {
    placing.delete(place);
    rests.disconnect();
    node.removeAttribute(TO_SHOW);
    leave(node);
  };
};

/** A float mounted, or leaving its rest, in the task now running: held unshown, then placed. */
interface Placing {
  node: HTMLElement;
  place: () => void;
  /** Held out of the page's style until its own show (`data-to-show`). */
  shut: () => void;
}

/** Floats mounted in the task now running, by their `place`, placed once their mount is done. */
const placing = new Map<() => void, Placing>();

/**
 * A float is placed once the flush that mounts it is done, with every
 * float mounted in that flush, in the order they mounted, each scrim before
 * the rest, so a surface is shown once, over its scrim. `showPopover`
 * brings the document's style and layout up to date: called as each float
 * mounted, between the writes that built the rest, it styled New Session's
 * sheet three times over as it was built (its surface, then its scrim, which
 * showed the surface again, then the rest of its form: 443, 25 and 275
 * elements, 127ms of its open at 4x CPU in Chromium, besides the frame's
 * own). Placed after the flush, they are styled once, on the page whole, in
 * the same task, before any frame draws them.
 *
 * Every float of the flush stands `display: none` (`data-to-show`) from
 * before the first show until its own: a scrim shown first, then its
 * surface over it, styled the surface's whole subtree in the scrim's show,
 * out of the top layer, and again in its own (650 and 407 elements of New
 * Session's sheet, 144ms of its open at 4x CPU in Chromium).
 */
function placeOnceMounted(one: Placing): void {
  if (placing.size === 0) {
    queueMicrotask(() => {
      const now = [...placing.values()];
      placing.clear();
      for (const each of now) {
        each.shut();
      }
      for (const each of now) {
        if (each.node.hasAttribute(SCRIM)) {
          each.place();
        }
      }
      for (const each of now) {
        if (!each.node.hasAttribute(SCRIM)) {
          each.place();
        }
      }
    });
  }
  placing.set(one.place, one);
}

/**
 * Shows a float in the top layer again, over every float shown since it
 * was, a surface over its scrim (`stand`): a float kept in the page while
 * shut (a kept sheet and its scrim, a kit layer kept mounted) as it opens,
 * and the toasts' layer as a toast arrives.
 */
export function raise(node: HTMLElement): void {
  if (node.matches(":popover-open")) {
    stand(node);
  }
}

/** How the app follows a link in its own window: its router's ({@link followLinksWith}). */
let follow: ((url: URL, replace: boolean) => void) | null = null;

/** The router a link pressed in a float is handed to (the app's root layout says SvelteKit's `goto`). */
export function followLinksWith(
  router: (url: URL, replace: boolean) => void
): void {
  follow = router;
}

/** The nearest `data-sveltekit-reload` round the link asks for a whole load (any value but `off`). */
const asksReload = (link: Element): boolean => {
  const said = link
    .closest("[data-sveltekit-reload]")
    ?.getAttribute("data-sveltekit-reload");
  return said !== undefined && said !== "off";
};

/**
 * A link pressed in a float, followed by the app's router. SvelteKit hears
 * a link's click on the document (client.js, `container.addEventListener(
 * 'click', …)` on `document.documentElement`), past the float's edge where
 * {@link ownPresses} stops it, so a link in a float was left to the
 * browser: a whole page load for a session tapped in the phone's sidebar
 * (Simulator report ca7f0ed1, iOS 27.2). The router is handed the link here
 * where it would have taken it: a plain press (the main button, no
 * modifier, not already handled) on a link of this origin that opens in
 * this window, takes no download, asks for no reload
 * (`data-sveltekit-reload`) and is no jump within the page shown. Any
 * other press is the browser's, as SvelteKit leaves it, and every press
 * where no router follows (the decision host, whose build holds no
 * SvelteKit).
 */
function followInApp(event: Event): void {
  if (
    follow === null ||
    !(event instanceof MouseEvent) ||
    event.type !== "click" ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.defaultPrevented
  ) {
    return;
  }
  const link =
    event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (
    !(link instanceof HTMLAnchorElement) ||
    link.hasAttribute("download") ||
    (link.target !== "" && link.target !== "_self") ||
    asksReload(link)
  ) {
    return;
  }
  const url = new URL(link.href);
  const here = new URL(location.href);
  if (
    url.origin !== here.origin ||
    (url.hash !== "" &&
      url.pathname === here.pathname &&
      url.search === here.search)
  ) {
    return;
  }
  event.preventDefault();
  follow(url, url.href === here.href);
}

/**
 * What a press inside a float asks for: the float's own. A float renders
 * where it opens, so the presses on it bubble through the page it opened
 * in, and a card or row there that answers a click, a double click, a
 * context menu or a mouse press would answer one made in a menu standing
 * over it, as a body-level portal never let it. Those stop at the float's
 * edge, once every handler inside it has run (svelte/events `on` keeps the
 * delegated handlers' order). A pointer press and a key still bubble on to
 * the document, where bits-ui hears a press outside a nested float (a menu
 * opened in a popover shuts on a press elsewhere in the popover) and Escape,
 * and the app its shortcuts; a page handler of those reads the target.
 */
const PRESSES = [
  "mousedown",
  "click",
  "dblclick",
  "auxclick",
  "contextmenu",
] as const;

export const ownPresses: Attachment<HTMLElement> = (node) => {
  const host = node.parentElement;
  if (!host) {
    return;
  }
  const keep = (event: Event) => {
    if (event.composedPath().includes(node)) {
      event.stopPropagation();
      followInApp(event);
    }
  };
  const offs = PRESSES.map((type) => on(host, type, keep));
  return () => {
    for (const off of offs) {
      off();
    }
  };
};
