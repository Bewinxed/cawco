/**
 * The name a conversation's page goes by in its split (Split `pageAnchor`),
 * which the composer's box takes its width from by CSS anchor positioning
 * (DockBox): the composer stands outside the page, one for the whole group,
 * and is laid out with it, so it is as wide as the page is drawn on every
 * frame of a slide or a drag, the server's paint included.
 */
export const pageAnchorOf = (viewId: string): string =>
  `--page-${viewId.replaceAll(/[^\w-]/gu, "-")}`;
