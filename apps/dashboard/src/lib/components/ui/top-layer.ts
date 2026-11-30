/**
 * Every layer the person opens (a kit popover, menu, select, tooltip or
 * hanging card, a dialog, a sheet, a drawer and their scrims) stands in the
 * browser's top layer, entered at each open as a manual popover (the
 * Popover API). The top layer paints in the order its layers entered it, so
 * the layer just opened stands over every layer already open, whatever
 * their z-index or their place in the page, and over every fixed pane of
 * the page (the side card, a page's bar).
 *
 * Only a portalled layer enters it: one portalled to the page's body, or
 * into a hang layer (hang-card/hang-layer.ts: the Shell's, where the glass's
 * card and the session card hang, which keep its `shell` container for
 * their form). One drawn in place (a design frame's, its portal disabled)
 * stays in the page's stacking, inside its frame.
 *
 * The UA's popover look (its border, padding, fill, centring) is undone in
 * design.css (`[popover]`), so the layer keeps the look its classes give it.
 */

import type { Attachment } from "svelte/attachments";

/** A surface's `data-state` while it is open (a tooltip's says how it opened). */
const OPEN_STATES = new Set(["open", "delayed-open", "instant-open"]);

/**
 * `node` stands over every layer open now: it enters the top layer, or
 * enters it again at its top where it already stands there (opened again
 * while it was still closing). Both calls run before the next style pass,
 * so nothing it draws is hidden for a frame or starts its animations over.
 */
export function raise(node: HTMLElement): void {
  const host = node.parentElement;
  if (!(
    host === node.ownerDocument.body || host?.hasAttribute("data-hang-layer")
  )) {
    return;
  }
  if (node.getAttribute("popover") !== "manual") {
    node.setAttribute("popover", "manual");
  }
  if (node.matches(":popover-open")) {
    node.hidePopover();
  }
  node.showPopover();
}

/**
 * A layer drawn whole by its site (a dialog's content, a scrim): it is
 * raised as it is drawn open, and again at each open after (a sheet its
 * site keeps mounted while it is closed). Leaving the page takes it out of
 * the top layer.
 */
export const topLayer: Attachment<HTMLElement> = (node) => {
  const isOpen = () => OPEN_STATES.has(node.dataset.state ?? "");
  let wasOpen = isOpen();
  if (wasOpen) {
    raise(node);
  }
  const states = new MutationObserver(() => {
    const open = isOpen();
    if (open && !wasOpen) {
      raise(node);
    }
    wasOpen = open;
  });
  states.observe(node, { attributes: true, attributeFilter: ["data-state"] });
  return () => states.disconnect();
};
