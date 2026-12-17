/**
 * The column tracks of a grid of equal option tiles (OptionGroup `tiles`,
 * its `--tiles-cols`) that holds `cols` tiles across while each keeps at
 * least `least`, and one tile a row once it can't: the clamp turns from 0
 * to the row's whole width there, so no tile stands alone under a row of
 * others, and the grid answers its own width, never the window's. `least`
 * is the choice tile's 168px unless a tile holds more (a picture over its
 * words wants room to compare).
 */
export const tileTracks = (
  cols: number,
  least = "calc(var(--spacing) * 42)"
): string =>
  `repeat(auto-fit, minmax(max(calc((100% - ${cols - 1} * var(--spacing-items)) / ${cols}), clamp(0px, calc((${cols} * ${least} + ${cols - 1} * var(--spacing-items) - 100%) * 999), 100%)), 1fr))`;
