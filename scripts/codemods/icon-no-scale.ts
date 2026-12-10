/**
 * `bun scripts/codemods/icon-no-scale.ts [--dry]`: an icon never scales,
 * not even through a swap (house/icon-no-scale; the owner, 2026-12-10,
 * ask_f205b1e4: "icons never scale, not even during a swap"). A chevron
 * that flipped with its fold by scaling through a flat line turns in place
 * at full size:
 *
 *   transition-[scale]             transition-[rotate]
 *   <state>:-scale-y-100           <state>:rotate-180
 *
 * Any other scale on an icon goes to the dry run's leftovers. Safe to run
 * twice.
 */
import {
  dashboardFiles,
  dry,
  Edits,
  iconScales,
  lineAt,
  modelOf,
  read,
  sitesOf,
  split,
  Tally,
} from "./lib/lint-sites";

const MAP: Record<string, string> = {
  "transition-[scale]": "transition-[rotate]",
  "-scale-y-100": "rotate-180",
};

const tally = new Tally();
const edits = new Edits();

for (const file of dashboardFiles()) {
  const found = iconScales(modelOf(file)) as { start: number }[];
  if (found.length === 0) {
    continue;
  }
  const text = read(file);
  const at = new Set(found.map((f) => f.start));
  for (const site of sitesOf(file)) {
    for (const entry of site.entries) {
      if (!at.has(entry.start)) {
        continue;
      }
      at.delete(entry.start);
      const { base, variants } = split(entry.name);
      const to = MAP[base];
      if (!to) {
        tally.leave(
          `${file}:${lineAt(text, entry.start)} ${entry.name}`,
          "no turn or fade stands for this scale"
        );
        continue;
      }
      tally.count(base, to);
      edits.add(file, {
        start: entry.start,
        end: entry.end,
        text: [...variants, to].join(":"),
      });
    }
  }
}

tally.print("icon-no-scale");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
