/**
 * A finger's tap outside an open layer shuts it and does nothing else: the
 * platform's rule for a popover or a menu under a finger (UIKit's popovers
 * and menus, Android's focusable popup windows), where the first tap only
 * dismisses. A mouse's press outside one shuts it and lands on what it was
 * pressed on, as ever (floating-presence).
 *
 * bits-ui shuts a layer at a tap's click: its dismissible layer hears the
 * pointerdown on the document and listens for the click that follows, on
 * the document's capture among others. The click is stopped here, on the
 * document's capture after bits-ui's own listener has heard it (the
 * listener is added at the pointerdown, on the window, after bits-ui's on
 * the document), so the layer shuts and nothing under the finger takes the
 * click: a row of the page, another chip, Start. A field still takes the
 * focus, which a tap gives before its click: a tap in the prompt shuts the
 * layer and leaves the caret there. A tap that becomes a scroll has no
 * click, and shuts nothing.
 *
 * Only a layer whose site says what it is kept open by takes part
 * (`touchAway`): a press there (its trigger, the element it stands on, a
 * sibling chip its surface glides to) is no press outside, and goes on as
 * ever. A layer that bits-ui is told to keep open whatever is pressed
 * outside never takes part, or a tap would do nothing at all.
 */
import type { Attachment } from "svelte/attachments";
import { FLOAT, standsOver } from "./top-layer.js";

/** What keeps a layer open when pressed: its site's controls. */
export type Keeps = () => Iterable<Element | null | undefined>;

/** Each taking part, by its layer's box (`data-kit-layer`). */
const layers = new Map<HTMLElement, Keeps>();

/** The control that names a layer's surface: its trigger, while it is open. */
function triggerOf(layer: HTMLElement): Element | null {
  const surface = layer.querySelector<HTMLElement>(":scope > [data-state]");
  if (!(surface?.id && surface.dataset.state === "open")) {
    return null;
  }
  return document.querySelector(`[aria-controls~="${CSS.escape(surface.id)}"]`);
}

/** The open layers taking part. */
function opened(): HTMLElement[] {
  return [...layers.keys()].filter(
    (layer) =>
      layer.isConnected &&
      layer.querySelector(':scope > [data-state="open"]') !== null
  );
}

/** Whether a press on `target` is outside every open layer taking part, and keeps none of them. */
function outside(target: Element): boolean {
  const open = opened();
  if (open.length === 0 || target.closest("[data-kit-layer]")) {
    return false;
  }
  // A float opened over the layers (a sheet one of them opened) is its own.
  const float = target.closest(FLOAT);
  if (
    float &&
    open.every((layer) => !float.contains(layer) && standsOver(float, layer))
  ) {
    return false;
  }
  return open.every((layer) => {
    const keeps = [triggerOf(layer), ...(layers.get(layer)?.() ?? [])];
    return !keeps.some((kept) => kept?.contains(target));
  });
}

/** The tap's click, stopped once bits-ui has heard it. */
function swallow(event: MouseEvent): void {
  armed = false;
  event.stopPropagation();
  event.preventDefault();
}

let armed = false;

function disarm(): void {
  if (armed) {
    armed = false;
    document.removeEventListener("click", swallow, { capture: true });
  }
}

let heard = false;

/** The window's presses heard once, for every layer taking part. */
function hear(): void {
  if (heard) {
    return;
  }
  heard = true;
  addEventListener(
    "pointerdown",
    (event: PointerEvent) => {
      disarm();
      if (
        event.pointerType === "touch" &&
        event.target instanceof Element &&
        outside(event.target)
      ) {
        armed = true;
        document.addEventListener("click", swallow, {
          capture: true,
          once: true,
        });
      }
    },
    { passive: true }
  );
  // A tap that became a scroll has no click; a key's click is no tap's.
  addEventListener("pointercancel", disarm, { passive: true });
  addEventListener("keydown", disarm, { capture: true, passive: true });
}

/**
 * On a layer's box: a finger's tap outside it, while it is open, only shuts
 * it. `keeps` names what keeps it open besides its trigger: the same
 * controls its `onInteractOutside` keeps it open for.
 */
export function touchAway(keeps: Keeps): Attachment<HTMLElement> {
  return (layer) => {
    hear();
    layers.set(layer, keeps);
    return () => {
      layers.delete(layer);
    };
  };
}
