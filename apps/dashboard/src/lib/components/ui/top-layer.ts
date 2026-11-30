/**
 * Every layer the person opens (a kit popover, menu, select, tooltip or
 * hanging card, a dialog, a sheet, a drawer and their scrims, a hover peek,
 * a chip's tip, a flight's copy) stands in the browser's top layer, entered
 * at each open as a manual popover (the Popover API). The top layer paints
 * in the order its layers entered it, so the layer just opened stands over
 * every layer already open, whatever their z-index or their place in the
 * page, and over every fixed pane of the page (the side card, a page's bar).
 *
 * Only a portalled layer enters it: one portalled to the page's body, or
 * into a hang layer (hang-card/hang-layer.ts: the Shell's, where the glass's
 * card and the session card hang, which keep its `shell` container for
 * their form). One drawn in place (a design frame's, its portal disabled)
 * stays in the page's stacking, inside its frame.
 *
 * The notices (the toaster, `staysOver`) stand over every layer: each raise
 * enters them again after the layer it raised, and each close too, so a
 * layer opened while they were held under one stands under them once that
 * one has gone.
 *
 * The UA's popover look (its border, padding, fill, centring) is undone in
 * design.css (`[popover]`), so the layer keeps the look its classes give it.
 */

import type { Attachment } from "svelte/attachments";

/** A surface's `data-state` while it is open (a tooltip's says how it opened). */
const OPEN_STATES = new Set(["open", "delayed-open", "instant-open"]);

/** The layers that stand over every other, each with what holds it under them. */
const over = new Map<HTMLElement, () => boolean>();

/**
 * `node` enters the top layer at its top, again where it already stands
 * there. Both calls run before the next style pass, so nothing it draws is
 * hidden for a frame or starts a transition or an animation over (each
 * keeps its own `currentTime`, and no `transitionrun` or `animationstart`
 * fires again: measured in Chromium 155).
 */
function enter(node: HTMLElement): void {
  if (node.getAttribute("popover") !== "manual") {
    node.setAttribute("popover", "manual");
  }
  if (node.matches(":popover-open")) {
    node.hidePopover();
  }
  node.showPopover();
}

/** The notices enter the top layer again, over every layer in it, unless held. */
function restack(): void {
  for (const [layer, held] of over) {
    if (!held()) {
      enter(layer);
    }
  }
}

/**
 * `node` stands over every layer open now, under the notices: it enters the
 * top layer (or enters it again at its top, opened again while it was still
 * closing), and the notices enter it again over it.
 */
export function raise(node: HTMLElement): void {
  const host = node.parentElement;
  if (!(
    host === node.ownerDocument.body || host?.hasAttribute("data-hang-layer")
  )) {
    return;
  }
  enter(node);
  restack();
}

/**
 * A layer drawn whole by its site (a dialog's content, a scrim, a hover
 * peek): it is raised as it is drawn open, and again at each open after (a
 * sheet its site keeps mounted while it is closed). One that says no
 * `data-state` is open for as long as it is drawn. Leaving the page takes it
 * out of the top layer.
 */
export const topLayer: Attachment<HTMLElement> = (node) => {
  const isOpen = () =>
    !node.hasAttribute("data-state") ||
    OPEN_STATES.has(node.dataset.state ?? "");
  let wasOpen = isOpen();
  if (wasOpen) {
    raise(node);
  }
  const states = new MutationObserver(() => {
    const open = isOpen();
    if (open && !wasOpen) {
      raise(node);
    } else if (!open && wasOpen) {
      restack();
    }
    wasOpen = open;
  });
  states.observe(node, { attributes: true, attributeFilter: ["data-state"] });
  return () => states.disconnect();
};

/**
 * The notices' layer (the toaster): it stands over every layer, entered
 * again over each one raised after it, except while `held` says a layer
 * stands over it (the navigation sheet). Wherever it is drawn: it is never
 * a layer in place.
 */
export function staysOver(held: () => boolean): Attachment<HTMLElement> {
  return (node) => {
    over.set(node, held);
    if (!held()) {
      enter(node);
    }
    return () => {
      over.delete(node);
    };
  };
}
