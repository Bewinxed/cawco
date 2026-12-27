/** `count` tiles in even rows where `fit` stand side by side. */
const evenCols = (count: number, fit: number): number =>
  count <= fit ? fit : Math.ceil(count / Math.ceil(count / fit));

/**
 * How many columns `count` of the Limits card's tiles stand in where `fit`
 * do side by side (design.css `grid-cols-usage-tiles` picks the `fit` its
 * width holds): as many as fit while they fill one row, else the fewest rows
 * that hold them with the tiles shared out evenly, so none is left alone
 * under a full row (six where five fit: three and three). Every provider's
 * tiles stand on the columns of the one with the most (`most`), so their
 * edges are one set down the card.
 */
export const tileCols = (count: number, most: number, fit: number): number =>
  evenCols(count, evenCols(most, fit));
