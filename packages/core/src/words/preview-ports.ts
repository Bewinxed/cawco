/**
 * What the hub says when every preview port is in use (hub
 * preview-ports.ts `preview-ports-taken`): the refusal an agent's artifact_create and the
 * dashboard's preview read. The app draws none of it, so it is not written
 * into it (scripts/words-swift.ts).
 */

/**
 * What keeps each port of the range (hub preview-ports.ts `portHolders`). Any
 * port no page stands on is taken back from the preview used least
 * recently, so this is said only when an open preview or another program
 * holds each.
 */
export interface PortHolders {
  /** Ports another program on the hub's machine holds. */
  others: number;
  /** A preview, a page or a canvas open on a screen, or in a panel a screen follows. */
  previews: number;
}

export const previewPortWords = {
  /** Every port of `range` (like 3457–3556) is in use: by what, and what opens this one. Where a screen waits on it, it opens by itself once a port is free (dashboard page-source.ts `untilOpen`). */
  everyPortTaken: (range: string, held: PortHolders): string => {
    if (held.previews === 0) {
      return `Every preview port (${range}) is in use by other programs on the hub's machine. Stop one to open this one.`;
    }
    const by = held.others
      ? `: ${held.previews} by open previews, ${held.others} by other programs on the hub's machine`
      : " by open previews";
    return `Every preview port (${range}) is in use${by}. Close a preview you aren't using to open this one.`;
  },
};
