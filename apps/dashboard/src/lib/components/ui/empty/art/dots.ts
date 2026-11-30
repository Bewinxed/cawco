/**
 * A picture in the kit's dot-matrix language (scripts/lib/dot-matrix/
 * language.ts: square LEDs on a grid, lit at its levels, the rest unlit at
 * the ink's `--dot-off`), written as a bitmap, for an empty state's `art`
 * (dot-tile, dot-slab).
 */

/**
 * A bitmap's cell: '#' lit full, '+' and '-' lit at the language's two
 * lower levels, '@' lit in coral, '.' unlit.
 */
const LEVEL: Record<string, number> = { "#": 1, "+": 0.75, "-": 0.45 };

/** A bitmap's dot, one per cell, an unlit one with level 0. */
export interface Dot {
  /** Its column, from the left. */
  col: number;
  coral: boolean;
  /** Lit level, 0 for an unlit dot. */
  level: number;
  /** Its row, from the top. */
  row: number;
}

/** A bitmap's dots, its rows one string each. */
export function dotsOf(rows: readonly string[]): Dot[] {
  return rows.flatMap((line, row) =>
    [...line].map((cell, col) => ({
      col,
      row,
      coral: cell === "@",
      level: cell === "@" ? 1 : (LEVEL[cell] ?? 0),
    }))
  );
}
