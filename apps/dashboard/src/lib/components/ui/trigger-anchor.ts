/**
 * The anchor name a kit trigger renders on its own element, for the layers
 * that open from it to stand on (anchored.svelte.ts): `--kit-trigger` in its
 * style, which design.css makes its `anchor-name`.
 *
 * The name is the element's, one for each trigger, and never a layer's: one
 * control is often the trigger of two layers (a bar item's tooltip and its
 * menu), whose props are merged or spread one after the other, and of two
 * names in a merged `style` the later stands alone. Whichever trigger's name
 * an element ends with, every layer on it reads that one.
 */

import { mergeProps, type Popover } from "bits-ui";
import type { ComponentProps } from "svelte";

type TriggerStyle = ComponentProps<typeof Popover.Trigger>["style"];

/**
 * What a trigger spreads on its element for its anchor name: `uid` is its
 * component's `$props.id()`, the same on the server and in the browser.
 * `style` is its site's, whose own trigger name, where it brings one, stands.
 */
export const triggerAnchor = (uid: string, style?: TriggerStyle) => ({
  "data-kit-trigger": "",
  style: mergeProps(
    { style: { "--kit-trigger": `--kit-trigger-${uid}` } },
    { style }
  ).style,
});

/** The anchor name a kit trigger rendered on `el`, read off its inline style, which lays nothing out; empty on any other element. */
export const triggerName = (el: ElementCSSInlineStyle): string =>
  el.style.getPropertyValue("--kit-trigger").trim();
