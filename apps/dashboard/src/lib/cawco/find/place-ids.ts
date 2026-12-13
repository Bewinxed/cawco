/**
 * The ids a conversation's find names its list and rows by: the find field
 * controls the list and names the row stepped to (FindLine), the list draws
 * them (FindPlaces). Kept apart from the find's state, which reads the
 * fleet store, so a composer with no find loads none of it.
 */

/** The places list of the find in `viewId`, by id: what the find field controls. */
export const placesId = (viewId: string): string => `places-${viewId}`;

/** The row of the place at `index` in the find in `viewId`, by id: what the find field names as the one stepped to. */
export const placeId = (viewId: string, index: number): string =>
  `place-${viewId}-${index}`;
