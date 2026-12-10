/**
 * `bun scripts/codemods/hit-area.ts [--dry]`: every tap area the house drew
 * with its own utilities (house/hit-area) takes the hitbox package's, sized
 * by the house's rule (design.css, its import: "Package, sized by our
 * rule"). On one element:
 *
 *   touch-hit               hitbox pointer-coarse:hitbox:touch-area
 *   pointer-hit             hitbox pointer-fine:hitbox:pointer-area
 *   both                    hitbox pointer-coarse:hitbox:touch-area
 *                           pointer-fine:hitbox:pointer-area
 *   touch-hit-always        hitbox hitbox:touch-area
 *
 * `hitbox` is written once per element, where the first old class stood;
 * one the element already carries stays. Variants on an old class (none at
 * the time of writing) go to the dry run's leftovers. Safe to run twice.
 */
import {
  dashboardFiles,
  dry,
  Edits,
  hitAreas,
  lineAt,
  modelOf,
  read,
  sitesOf,
  split,
  Tally,
} from "./lib/lint-sites";

const AREA: Record<string, string> = {
  "touch-hit": "pointer-coarse:hitbox:touch-area",
  "pointer-hit": "pointer-fine:hitbox:pointer-area",
  "touch-hit-always": "hitbox:touch-area",
};

const tally = new Tally();
const edits = new Edits();

for (const file of dashboardFiles()) {
  const found = hitAreas(modelOf(file)) as { start: number }[];
  if (found.length === 0) {
    continue;
  }
  const text = read(file);
  const at = new Set(found.map((f) => f.start));
  for (const site of sitesOf(file)) {
    const old = site.entries.filter((e) => at.has(e.start));
    if (old.length === 0) {
      continue;
    }
    const plain = old.filter((e) => split(e.name).variants.length === 0);
    for (const e of old) {
      at.delete(e.start);
      if (split(e.name).variants.length > 0) {
        tally.leave(
          `${file}:${lineAt(text, e.start)} ${e.name}`,
          "a tap area under a variant: by hand"
        );
      }
    }
    if (plain.length === 0) {
      continue;
    }
    const has = site.entries.some((e) => e.name === "hitbox");
    const areas = [...new Set(plain.map((e) => AREA[e.name] as string))];
    const [first, ...rest] = plain;
    if (!first) {
      continue;
    }
    const to = [...(has ? [] : ["hitbox"]), ...areas].join(" ");
    tally.count(plain.map((e) => e.name).join(" + "), to);
    edits.add(file, { start: first.start, end: first.end, text: to });
    for (const e of rest) {
      // The class and the space before it.
      const start = text[e.start - 1] === " " ? e.start - 1 : e.start;
      edits.add(file, { start, end: e.end, text: "" });
    }
  }
  for (const start of at) {
    tally.leave(`${file}:${lineAt(text, start)}`, "not in a class list");
  }
}

tally.print("hit-area");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
