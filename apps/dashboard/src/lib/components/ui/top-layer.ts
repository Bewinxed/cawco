/**
 * A float's place in the page: where it opens, in the top layer. Every kit
 * float (a popover, a menu and its submenus, a select's list, a tooltip, a
 * hanging card, a dialog, a sheet, a drawer) renders in place, beside the
 * control that opens it, and is shown as a manual popover (the HTML
 * `popover` attribute), so it escapes every clip and stacking context round
 * it while it keeps its DOM ancestry: it inherits the level, the grounds
 * and the scheme of the surface it opened in, and the ladder steps it from
 * there by its recipe (theme.css `surface`, tokens.css), with no script
 * deciding a level (the owner, 2026-12-09: "we do not need js for this!").
 * It stands on its anchor by CSS anchor positioning (anchored.svelte.ts),
 * which a top-layer box takes as any fixed box does.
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
const LAYER_FRAME = "data-layer-frame";
/** A float a node may open inside: a kit layer's box, a dialog's or a sheet's card. */
export const FLOAT = '[data-kit-layer], [role="dialog"], [role="alertdialog"]';

/** Whether a frame holds this float: one stands round it with no float between. */
export function held(node: HTMLElement): boolean {
  const frame = node.closest(`[${LAYER_FRAME}]`);
  const inside = node.parentElement?.closest(FLOAT);
  return frame !== null && !(inside && frame.contains(inside));
}

/** Shown in the top layer, over every float shown before it, and the floats open inside it over it in turn. */
function show(node: HTMLElement): void {
  node.showPopover();
  for (const inner of node.querySelectorAll<HTMLElement>(":popover-open")) {
    inner.hidePopover();
    inner.showPopover();
  }
}

export const topLayer: Attachment<HTMLElement> = (node) => {
  if (held(node)) {
    return;
  }
  node.popover = "manual";
  show(node);
  return () => {
    if (node.matches(":popover-open")) {
      node.hidePopover();
    }
    node.removeAttribute("popover");
  };
};

/**
 * Shows a float in the top layer again, over every float shown since it
 * was: a float kept in the page while shut (a kept sheet and its scrim, a
 * kit layer kept mounted) as it opens, and the toasts' layer as a toast
 * arrives.
 */
export function raise(node: HTMLElement): void {
  if (node.matches(":popover-open")) {
    node.hidePopover();
    show(node);
  }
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
    }
  };
  const offs = PRESSES.map((type) => on(host, type, keep));
  return () => {
    for (const off of offs) {
      off();
    }
  };
};
