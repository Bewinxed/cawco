/**
 * `bun scripts/codemods/rhythm-steps.ts [--dry]`: every padding, margin, gap
 * and space on Tailwind's number scale (house/rhythm-steps) takes the
 * house's step (DESIGN.md, System: "rhythm p/m/gap/space stays on
 * space-*"). A number N is N × 4px; a step is `space-1` (4px), `-2` (8),
 * `-3` (12), `-4` (16), `-6` (24) or `-8` (32). N that is a step takes it
 * (`px-3` → `px-space-3`); any other snaps to the nearest step, a tie to the
 * larger (`py-2.5`, 10px → `py-space-3`), each snap printed. Past 32px a
 * value is no rhythm (a sheet's width kept clear, a gutter for a scrollbar)
 * and goes to the dry run's leftovers, as does a control's own geometry
 * (the switch's 2px thumb inset). Variants stay. Safe to run twice.
 */
import {
  dashboardFiles,
  dry,
  Edits,
  lineAt,
  modelOf,
  read,
  rhythmOffSteps,
  sitesOf,
  split,
  Tally,
} from "./lib/lint-sites";

const STEPS = [1, 2, 3, 4, 6, 8];
/** A control's own geometry, no rhythm: the switch's track holds its thumb 2px clear (ui/switch). */
const GEOMETRY = new Set(["src/lib/components/ui/switch/switch.svelte p-0.5"]);
const NUMBER_STEP =
  /^(-?)(p[xytrblse]?|ps|pe|pbs|pbe|m[xytrblse]?|ms|me|mbs|mbe|gap(?:-[xy])?|space-[xy])-(\d+(?:\.\d+)?)$/u;

/** The step a number of the scale lands on: itself, else the nearest, a tie to the larger. */
const stepOf = (n: number): number | null => {
  if (n > 8) {
    return null;
  }
  let best = STEPS[0] as number;
  for (const step of STEPS) {
    if (Math.abs(step - n) <= Math.abs(best - n)) {
      best = step;
    }
  }
  return best;
};

const tally = new Tally();
const edits = new Edits();
const snaps: string[] = [];

for (const file of dashboardFiles()) {
  const found = rhythmOffSteps(modelOf(file)) as { start: number }[];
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
      const m = NUMBER_STEP.exec(base);
      const place = `${file}:${lineAt(text, entry.start)} ${entry.name}`;
      if (GEOMETRY.has(`${file} ${entry.name}`)) {
        tally.leave(place, "a control's geometry, named by hand");
        continue;
      }
      if (!m) {
        tally.leave(place, "not a number on the scale");
        continue;
      }
      const [, minus, utility, value] = m;
      const n = Number(value);
      const step = stepOf(n);
      if (step === null) {
        tally.leave(place, `${n * 4}px: past the steps, no rhythm`);
        continue;
      }
      const to = `${minus}${utility}-space-${step}`;
      if (step !== n) {
        snaps.push(`${place}: ${n * 4}px → space-${step} (${step * 4}px)`);
      }
      tally.count(base, to);
      edits.add(file, {
        start: entry.start,
        end: entry.end,
        text: [...variants, to].join(":"),
      });
    }
  }
  for (const start of at) {
    tally.leave(`${file}:${lineAt(text, start)}`, "not in a class list");
  }
}

tally.print("rhythm-steps");
console.log(`\n## Snaps (${snaps.length})\n`);
for (const snap of snaps) {
  console.log(snap);
}
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
