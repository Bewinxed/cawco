/**
 * The dashboard's address of artifact `id`'s own tab: the pane alone, its
 * head and its tools, filling a tab (routes/preview/[id]), which the
 * panel's Open in new tab opens.
 */
export const previewTabHref = (id: string): string =>
  `/preview/${encodeURIComponent(id)}`;
