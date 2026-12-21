/**
 * The box virtua lays the rows out in: the listing's one `div`, asked for by
 * what it is, never by its place.
 */
export const rowsBox = (listing: HTMLElement | undefined): HTMLElement | null =>
  listing?.querySelector<HTMLElement>(":scope > div") ?? null;
