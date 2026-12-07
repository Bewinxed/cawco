/**
 * A label's width before it is drawn: the house sans face's advances and
 * kerning at the label weight (`type-label`), read from the face's own file
 * by scripts/house-faces.ts into `label-advances.json`, which `bun run
 * check` keeps current. The page sets its first frame in that face
 * (app.html loads it before the body), so a width read here is the width it
 * draws, whether its glyphs stand at fractional or whole pixels
 * ({@link labelWidth}): what a server-written layout (the delegate tray's
 * fold, DelegateTray `foldRules`) needs to size a box to its words with
 * nothing measured in the page.
 */
import advances from "./label-advances.json" with { type: "json" };

/** The sans face at the label weight, in its own units (scripts/house-faces.ts). */
export interface LabelAdvances {
  /** Each printable ASCII character's advance, by its code point less {@link FIRST}. */
  advance: number[];
  /** Units to the em. */
  em: number;
  /** Each kerning amount, with the pairs it kerns run together (`"-20": "AVTo"` kerns `AV` and `To`). */
  kern: Record<string, string>;
  /** The weight they were read at. */
  weight: number;
}

const face: LabelAdvances = advances;

/** Each kerned pair's amount, by the pair. */
const KERN = new Map(
  Object.entries(face.kern).flatMap(([by, pairs]) =>
    Array.from({ length: pairs.length / 2 }, (_, at): [string, number] => [
      pairs.slice(at * 2, at * 2 + 2),
      Number(by),
    ])
  )
);

/** The first code point the table holds: the space. */
const FIRST = 0x20;

/** A character the table does not hold is given the widest it does, so a label never draws wider than it was given room for. */
const WIDEST = Math.max(...face.advance);

/**
 * `text`'s width in a label set `size` px, as the widest a browser draws
 * it: its advances and kerning laid out at fractional positions (a
 * browser with subpixel positioning), or each advance rounded to whole
 * pixels with no kern drawing it tighter (one that sets hinted glyphs at
 * whole pixels, as headless Chrome on Linux does: `golar#48` 60px there,
 * 58.61px laid out fractionally; `excalidraw#12561` 118px, 114.84px),
 * whichever is wider. A box this wide holds the text whole either way.
 */
export const labelWidth = (text: string, size: number): number => {
  const chars = [...text];
  const scale = size / face.em;
  let exact = 0;
  let whole = 0;
  for (const [at, char] of chars.entries()) {
    const advance =
      (face.advance[(char.codePointAt(0) ?? 0) - FIRST] ?? WIDEST) * scale;
    const kern =
      at > 0 ? (KERN.get(`${chars[at - 1]}${char}`) ?? 0) * scale : 0;
    exact += advance + kern;
    whole += Math.round(advance) + Math.max(0, Math.round(kern));
  }
  return Math.max(exact, whole);
};
