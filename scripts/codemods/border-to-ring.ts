// biome-ignore-all lint/performance/useTopLevelRegex: a codemod run by hand, never on a hot path.
/**
 * `bun scripts/codemods/border-to-ring.ts [--dry]`: an edge is a ring over
 * a contact shadow, never a border over a shadow (house/no-border-over-lift;
 * the decisions ledger, L6). In a class string that draws a border beside a
 * shadow, under the same variant:
 *
 *   border-<ink>     inset-ring-<ink>
 *   border           inset-ring        (its 1px, drawn inside the box as the
 *                                      border stood, so nothing moves)
 *
 * A border on one side, or of another width, goes to the dry run's
 * leftovers. Safe to run twice.
 */
import {
  dashboardFiles,
  dry,
  Edits,
  house,
  lineAt,
  modelOf,
  read,
  sitesOf,
  split,
  Tally,
} from "./lib/lint-sites";

const INK = /^border-([a-z][\w-]*(?:\/\d+)?)$/u;

const tally = new Tally();
const edits = new Edits();

for (const file of dashboardFiles()) {
  const found = house.bordersOverLift(modelOf(file)) as { start: number }[];
  if (found.length === 0) {
    continue;
  }
  const text = read(file);
  const at = new Set(found.map((f) => f.start));
  for (const site of sitesOf(file)) {
    for (const e of site.entries) {
      if (!at.has(e.start)) {
        continue;
      }
      const { base, variants } = split(e.name);
      const ink = INK.exec(base);
      const width = site.entries.find((w) => {
        const s = split(w.name);
        return (
          s.base === "border" && s.variants.join(":") === variants.join(":")
        );
      });
      if (!(ink && width)) {
        tally.leave(
          `${file}:${lineAt(text, e.start)} ${e.name}`,
          "a border of another side or width"
        );
        continue;
      }
      const prefix = variants.length > 0 ? `${variants.join(":")}:` : "";
      tally.count(`border ${base}`, `inset-ring inset-ring-${ink[1]}`);
      edits.add(file, {
        start: width.start,
        end: width.end,
        text: `${prefix}inset-ring`,
      });
      edits.add(file, {
        start: e.start,
        end: e.end,
        text: `${prefix}inset-ring-${ink[1]}`,
      });
    }
  }
}

tally.print("border-to-ring");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
