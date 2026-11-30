// house/mark-colour: an identity hue paints through mark.ts alone
// (src/lib/cawco/mark.ts `markColour`, `markTint`).
//
// When colour moved onto Flexoki (1997b9294d), the numbered marks
// (`--color-mark-1..7`) gave way to the eight label roles
// (`--color-label-{red…magenta}`). The codemod rewrote each literal name,
// but some nineteen files built the name at run time
// (`var(--color-mark-${n})`), and every mark, face, ring and tile they drew
// painted nothing. So a file names no `color-mark-` at all, and builds no
// `--color-label-` name from parts (a template's `${…}` or a Svelte
// attribute's `{…}` right after the prefix): it names a label in full, or
// calls mark.ts.
const RETIRED = /color-mark-/gu;
const BUILT = /--color-label-(?=[$({])/gu;

/** The findings of house/mark-colour in a file. */
export function markColours(model) {
  const findings = [];
  for (const m of model.text.matchAll(RETIRED)) {
    findings.push({
      start: m.index,
      end: m.index + m[0].length,
      message:
        "The numbered marks are gone; an identity hue is a label. Paint it with mark.ts `markColour(hue)` (or `markTint`).",
    });
  }
  for (const m of model.text.matchAll(BUILT)) {
    findings.push({
      start: m.index,
      end: m.index + m[0].length,
      message:
        "A label's token name is built only in mark.ts. Call `markColour(hue)` (or `markTint`) with a `MarkHue`.",
    });
  }
  return findings;
}
