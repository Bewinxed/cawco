/**
 * A `cawco:` reference as a page's script asks for it (reference-faces.ts
 * draws and lists them): apart from the Markdown reader there, so a page
 * that only follows one loads none of it.
 */

/** The page's ask to open one. */
export const OPEN_REFERENCE_ASK = "cawco/open-reference";

/** Whether `href` is a destination a page may ask a face of, or to open. */
export const isReferenceHref = (href: unknown): href is string =>
  typeof href === "string" && href.startsWith("cawco:");
