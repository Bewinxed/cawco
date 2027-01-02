/**
 * The name a conversation's page goes by in its split (Split `pageAnchor`),
 * which the composer's box takes its width from by CSS anchor positioning
 * (DockBox): the composer stands outside the page, one for the whole group,
 * and is laid out with it, so it is as wide as the page on every frame
 * of a drag, the server's paint included. It is named only where the side
 * pane stands beside the page (SideSplit `phone === false`): on a phone the
 * page is the pane's width, as the composer is with no name, and an anchor
 * in the page held every move of the group (a tab's settle, the deck) on
 * WebKit's main thread (KeyframeEffect
 * `computeAnimationIsAcceleratedAndAffectsAnchorGeometry`).
 */
export const pageAnchorOf = (viewId: string): string =>
  `--page-${viewId.replaceAll(/[^\w-]/gu, "-")}`;
