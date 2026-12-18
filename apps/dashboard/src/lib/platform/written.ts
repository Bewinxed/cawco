import type { Attachment } from "svelte/attachments";

/**
 * A property of an element written only when its value changes: an
 * attachment (`{@attach written("disabled", () => off)}`), whose effect
 * reads `value` alone. A property given in the template (`disabled={…}`,
 * `inert={…}`) is assigned again each time the component's template effect
 * runs for any other attribute of its markup (Svelte groups them in one):
 * the composer's Send had its `disabled` assigned again as find's line
 * unfolded. Chromium restyles nothing for the same value
 * (measured, 0 elements), but a changed `inert` restyles the element's
 * whole subtree, so what writes it says exactly when it changes.
 */
export function written<E extends HTMLElement, K extends keyof E>(
  name: K,
  value: () => E[K]
): Attachment<E> {
  return (node) => {
    const next = value();
    if (node[name] !== next) {
      node[name] = next;
    }
  };
}
