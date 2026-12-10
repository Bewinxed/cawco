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
// - house/focus-by-recipe: in feature code, a focus drawn by hand (an
//   outline, ring, border, shadow or fill under `focus:`, `focus-visible:`
//   or `focus-within:`). Focus is the recipe's (the owner's picks,
//   2026-11-24): the coral edge and its halo (`focus-halo`, and
//   `focus-halo-within` on a card a covering link opens), a row's fill
//   (`focus-fill`, `focus-fill-within`), a text field's caret
//   (scripts/codemods/focus-to-recipe.ts).
// - house/rhythm-steps: a padding, margin, gap or space on Tailwind's
//   number scale (`gap-2`, `py-2.5`). Rhythm stays on the house's steps
//   (DESIGN.md, System: "rhythm p/m/gap/space stays on space-*"); a
//   length that is no rhythm is a token named for what it is
//   (scripts/codemods/rhythm-steps.ts).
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

/** The kit, the token sheets and the board's foundations, which draw the system itself. */
const SYSTEM = /^src\/lib\/(?:components\/ui|tokens|design-board)\//u;
/** Whether a file is feature code: under src/, outside what draws the system. */
const isFeature = (file) => !SYSTEM.test(file);

const FOCUS_VARIANT = /^(?:focus|focus-visible|focus-within)$/u;
const FOCUS_DRAWS = /^-?(?:outline|ring|border|shadow|bg)(?:-|$)/u;

const drawsFocus = (base, entry) => {
  const { variants } = splitVariants(entry.name);
  return variants.some((v) => FOCUS_VARIANT.test(v)) && FOCUS_DRAWS.test(base)
    ? `"${entry.name}" draws a focus by hand. Focus is the recipe's: the coral edge and its halo (\`focus-halo\`, \`focus-halo-within\` on a card a covering link opens), or a row's fill (\`focus-fill\`); a text field shows its caret (the owner's picks, 2026-11-24).`
    : null;
};

/** house/focus-by-recipe: a focus drawn by hand in feature code. */
export const focusByHand = (model, { file = "" } = {}) =>
  isFeature(file) ? classesWhere(drawsFocus)(model) : [];

const NUMBER_STEP =
  /^-?(?:p[xytrblse]?|ps|pe|pbs|pbe|m[xytrblse]?|ms|me|mbs|mbe|gap(?:-[xy])?|space-[xy])-(\d+(?:\.\d+)?)$/u;

/** house/rhythm-steps: a padding, margin, gap or space on Tailwind's number scale. */
export const rhythmOffSteps = classesWhere((base) => {
  const m = NUMBER_STEP.exec(base);
  return m && m[1] !== "0"
    ? `"${base}" sets a rhythm on Tailwind's number scale. Rhythm stays on the house's steps (DESIGN.md, System: "rhythm p/m/gap/space stays on space-*"): \`space-1\` … \`space-8\`.`
    : null;
});
