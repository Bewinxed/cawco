import type { Attachment } from "svelte/attachments";

/**
 * A property of an element written only when its value changes: an
 * attachment (`{@attach written("inert", () => gone)}`), whose effect reads
 * `value` alone. A property given in the template (`inert={…}`) is assigned
 * again each time the component's template effect runs for any other
 * attribute of its markup (Svelte groups them in one), and a changed `inert`
 * restyles the element's whole subtree, so what writes it says exactly when
 * it changes.
 *
 * It is the property's one writer. Given in the template as well, the
 * template's next run puts its own value back over this one, and nothing
 * here runs until `value` changes: the composer's Send, drawn off for its
 * empty field, went off again over a typed message as a phone's keyboard
 * closed. A cheap property (`disabled`: the same value again restyles
 * nothing) belongs in the template alone.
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
