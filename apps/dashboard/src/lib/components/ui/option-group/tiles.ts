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

/**
 * Each of `count` options' share of its row (`--tiles-share`, theme.css
 * `picture-tiles`), its picture drawn small enough to stand beside the
 * others: of the splits into even rows (five: 5, 3 and 2, 2 2 and 1, one a
 * row), the most across whose share still holds a tile at the least its
 * drawing reads at (`--tile-least`, two across `--tile-pair`), else the
 * whole row. A split whose share is under its least is priced past every
 * other, so the least of them is the one that stands. The row is the
 * nearest container's (`100cqi`), never the window's.
 */
export const pictureShares = (count: number): string => {
  const most = Math.max(count, 1);
  const splits = [
    ...new Set(
      Array.from({ length: most }, (_, rows) => Math.ceil(most / (rows + 1)))
    ),
  ];
  const shares = splits.map((across) => {
    const share = `(100cqi - ${across - 1} * var(--spacing-items)) / ${across}`;
    if (across === 1) {
      return share;
    }
    const least = across === 2 ? "var(--tile-pair)" : "var(--tile-least)";
    return `${share} + max(0px, (${least} - ${share}) * 9999)`;
  });
  return `min(${shares.join(", ")})`;
};
