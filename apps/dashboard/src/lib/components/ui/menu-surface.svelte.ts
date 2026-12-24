/**
 * A menu's surface (the dropdown menu's, the context menu's) and its
 * submenus': its end rows marked (menu-item/ends.ts). A menu takes no lock on the page (`preventScroll`
 * false, floating-presence), so a press outside closes it and lands on what
 * it was pressed on, the focus left there (`pressedAway`). A submenu keeps
 * the pages' gutter from the screen's edge, as the popover does. Each
 * stands in its layer's box on its anchor (anchored.svelte.ts), where it
 * opens, in the top layer, two steps above the surface it opens in
 * (theme.css `surface`). Each is set
 * up with its content.
 */

import { layerProps, type Placement } from "./anchored.svelte.js";
import { pressedAway } from "./floating-presence.js";
import { shutsOnFramePress } from "./frame-press.svelte.js";
import { markMenuEnds } from "./menu-item/ends.js";

function ends(content: () => HTMLElement | null): void {
  $effect(() => {
    const el = content();
    if (el) {
      return markMenuEnds(el);
    }
  });
}

export function menuSurface(
  site: Parameters<typeof pressedAway>[0],
  placement: () => Placement
) {
  const { pressed, ...away } = pressedAway(site);
  shutsOnFramePress(pressed);
  ends(site.content);
  return {
    ...away,
    layer: layerProps(placement),
  };
}

export function submenuSurface(content: () => HTMLElement | null) {
  ends(content);
  return {
    /**
     * Beside the row that opens it, on whichever side holds it whole, or
     * hung from the row's foot where neither does (a phone's width), slid
     * along it to stay inside the screen.
     */
    layer: layerProps(() => ({
      side: "right",
      align: "start",
      below: true,
    })),
  };
}
