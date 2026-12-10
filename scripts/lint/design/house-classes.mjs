// The house's class rules: a class the system has a single way to write,
// refused where it is written another way, each with the way it is written
// (the decisions ledger, design/ledger/lint-rules.md). Each finds its class
// on a class site as the other design rules read them (classes.mjs
// `sitesOf`: a tag's class list, a `cn`/`tv` call), whatever its variants.
//
// - house/hit-area: a control's tap area is @regular-ppl/hitbox, sized by
//   the house's rule (design.css, its import: "owner's pick 2026-11-24, kept
//   on his answer of the same day, 'Package, sized by our rule'"): `hitbox`
//   with `pointer-coarse:hitbox:touch-area` under a finger and
//   `pointer-fine:hitbox:pointer-area` under a mouse. The house's own
//   `touch-hit`, `touch-hit-always` and `pointer-hit`, a second `::after`
//   of their own, are gone (scripts/codemods/hit-area.ts).
import { sitesOf } from "./classes.mjs";
import { splitVariants } from "./tailwind.mjs";

/** Each class on a class site whose base `refuse` names, with its message. */
const classesWhere = (refuse) => (model) => {
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      const message = refuse(splitVariants(entry.name).base, entry, site);
      if (message) {
        findings.push({ start: entry.start, end: entry.end, message });
      }
    }
  }
  return findings;
};

const OLD_HIT = new Set(["touch-hit", "touch-hit-always", "pointer-hit"]);

/** house/hit-area: the house's own tap-area utilities, where the package draws the area. */
export const hitAreas = classesWhere((base) =>
  OLD_HIT.has(base)
    ? `"${base}" draws a tap area of its own. A control's area is the hitbox package's, sized by the house's rule: \`hitbox pointer-coarse:hitbox:touch-area\` under a finger, \`pointer-fine:hitbox:pointer-area\` under a mouse (\`hitbox hitbox:touch-area\` at every pointer).`
    : null
);
