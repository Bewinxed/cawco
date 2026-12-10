/**
 * A label's width before it is drawn, in the font set in use: each set's
 * sans face's advances, kerning and cap height at the label weight
 * (`type-label`), read from the face's own file by scripts/house-faces.ts
 * into `label-advances.json`, which `bun run check` keeps current. The page
 * sets its first frame in the set's face (app.html loads it before the
 * body), so a width read here is the width it draws, whether its glyphs
 * stand at fractional or whole pixels ({@link labelWidth}): what a
 * server-written layout (the delegate tray's fold, DelegateTray
 * `foldRules`) needs to size a box to its words with nothing measured in
 * the page.
 */
import type { FontSet } from "./font-sets";
import faces from "./label-advances.json" with { type: "json" };

/** A set's sans face at the label weight, in its own units (scripts/house-faces.ts). */
export interface LabelAdvances {
  /** Each printable ASCII character's advance, by its code point less {@link FIRST}. */
  advance: number[];
  /** Its capitals' height (OS/2 `sCapHeight`), what CSS's `cap` unit reads. */
  cap: number;
  /** Units to the em. */
  em: number;
  /** Each kerning amount, with the pairs it kerns run together (`"-20": "AVTo"` kerns `AV` and `To`). */
  kern: Record<string, string>;
  /** The weight they were read at. */
  weight: number;
}

/** Every font set's sans face at the label weight. */
export type LabelFaces = Record<FontSet, LabelAdvances>;

/** The first code point the tables hold: the space. */
const FIRST = 0x20;

/** A face as {@link labelWidth} reads it. */
interface Face {
  advance: readonly number[];
  em: number;
  kern: ReadonlyMap<string, number>;
  /** The table's widest advance: a character it does not hold is given it, so a label never draws wider than it was given room for. */
  widest: number;
}

const read = (face: LabelAdvances): Face => ({
  advance: face.advance,
  em: face.em,
  kern: new Map(
    Object.entries(face.kern).flatMap(([by, pairs]) =>
      Array.from({ length: pairs.length / 2 }, (_, at): [string, number] => [
        pairs.slice(at * 2, at * 2 + 2),
        Number(by),
      ])
    )
  ),
  widest: Math.max(...face.advance),
});

const table: LabelFaces = faces;
const FACES = Object.fromEntries(
  Object.entries(table).map(([set, face]) => [set, read(face)])
) as Record<FontSet, Face>;

/**
 * An advance of `units` as a browser that sets glyphs at whole pixels draws
 * it at `size` px: FreeType's hinted advance, as Chrome on Linux takes it
 * at every device scale. A variable face's advance is rounded to whole
 * units (its HVAR delta rounded), scaled to 26.6 fixed point, and that
 * rounded half up to a pixel. Rounding the exact advance once, as this
 * did, set Source Sans 3's `x` (463.93 units, 6.495px at 14px) at 6px
 * where FreeType draws 7px (464 units, 6.5px), and `excalidraw#12561` came
 * a pixel short; read in headless Chrome, this matches every printable
 * ASCII glyph of each set's sans at 12 to 16px.
 */
const wholeAdvance = (units: number, size: number, em: number): number =>
  Math.floor((Math.round((Math.round(units) * size * 64) / em) + 32) / 64);

/**
 * `text`'s width in a label set `size` px in `set`'s sans, as the widest a
 * browser draws it: its advances and kerning laid out at fractional
 * positions (a browser with subpixel positioning: Chrome on a desk, macOS
 * and Windows), or each advance hinted to whole pixels ({@link
 * wholeAdvance}) and each kern rounded to a pixel (one that sets hinted
 * glyphs at whole pixels, as headless Chrome on Linux does), whichever is
 * wider. A box this wide holds the text whole either way.
 */
export const labelWidth = (
  text: string,
  size: number,
  set: FontSet
): number => {
  const face = FACES[set];
  const chars = [...text];
  const scale = size / face.em;
  let exact = 0;
  let whole = 0;
  for (const [at, char] of chars.entries()) {
    const units =
      face.advance[(char.codePointAt(0) ?? 0) - FIRST] ?? face.widest;
    const kern =
      at > 0 ? (face.kern.get(`${chars[at - 1]}${char}`) ?? 0) * scale : 0;
    exact += units * scale + kern;
    whole += wholeAdvance(units, size, face.em) + Math.round(kern);
  }
  return Math.max(exact, whole);
};

/** `set`'s sans's cap height, of the em: what `1cap` is in its words. */
export const capHeight = (set: FontSet): number =>
  table[set].cap / table[set].em;
