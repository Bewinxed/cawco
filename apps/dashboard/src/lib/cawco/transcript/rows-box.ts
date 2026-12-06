/**
 * The box virtua lays the rows out in: the listing's one `div`. The
 * listing's first child is its highlight's template (highlight-root.svelte)
 * until the parser or the highlight takes it, so the box is asked for by
 * what it is, never by its place.
 */
export const rowsBox = (listing: HTMLElement | undefined): HTMLElement | null =>
  listing?.querySelector<HTMLElement>(":scope > div") ?? null;
