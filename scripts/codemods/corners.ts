// biome-ignore-all lint/performance/useTopLevelRegex: a codemod run by hand, never on a hot path.
/**
 * `bun scripts/codemods/corners.ts [--dry]`: every nested radius is
 * tailwind-super-corners' (house/one-corner-system; the owner's pick
 * 2026-11-24, "use this for all"):
 *
 *   rounded-full                        rounded-pill (the house's fifth radius)
 *   rounded-[inherit]                   rounded-inherit
 *   concentric-<r> (a row's corner)     sc-concentric-<r>
 *   concentric-in r-outer-<r>           dropped where the container already
 *   r-inset-<s>                         says `rounded-<r>` and `p-<s>`, which
 *                                       tell the library its corner and pad
 *
 * A container whose helpers say another corner or pad than its classes go
 * to the dry run's leftovers. Safe to run twice.
 */
import {
  dashboardFiles,
  dropOf,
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

const tally = new Tally();
const edits = new Edits();

for (const file of dashboardFiles()) {
  const found = house.cornersOffSystem(modelOf(file), { file }) as {
    start: number;
  }[];
  if (found.length === 0) {
    continue;
  }
  const text = read(file);
  const at = new Set(found.map((f) => f.start));
  for (const site of sitesOf(file)) {
    const hand = site.entries.filter((e) => at.has(e.start));
    if (hand.length === 0) {
      continue;
    }
    const bases = new Set(site.entries.map((e) => split(e.name).base));
    const place = `${file}:${lineAt(text, hand[0]?.start ?? 0)}`;
    const helpers = hand.filter((e) =>
      /^(?:concentric-in|r-outer-.+|r-inset-.+)$/u.test(split(e.name).base)
    );
    if (helpers.length > 0) {
      const outer = helpers
        .map((e) => /^r-outer-(.+)$/u.exec(split(e.name).base)?.[1])
        .find(Boolean);
      const inset = helpers
        .map((e) => /^r-inset-(.+)$/u.exec(split(e.name).base)?.[1])
        .find(Boolean);
      if (bases.has(`rounded-${outer}`) && bases.has(`p-${inset}`)) {
        for (const e of helpers) {
          edits.add(file, dropOf(text, e));
        }
        tally.count(
          helpers.map((e) => e.name).join(" "),
          `dropped: rounded-${outer} p-${inset} tell the library`
        );
      } else {
        tally.leave(
          place,
          `${helpers.map((e) => e.name).join(" ")}: the container says no rounded-${outer} p-${inset}`
        );
      }
    }
    for (const e of hand) {
      if (helpers.includes(e)) {
        continue;
      }
      const { base, variants } = split(e.name);
      let to: string | null = null;
      const full = /^rounded(-[a-z]{1,2})?-full$/u.exec(base);
      if (full) {
        to = `rounded${full[1] ?? ""}-pill`;
      } else if (base === "rounded-[inherit]") {
        to = "rounded-inherit";
      } else if (/^concentric-[a-z]+$/u.test(base)) {
        to = `sc-${base}`;
      }
      if (!to) {
        tally.leave(place, `${e.name}: no corner of the library stands for it`);
        continue;
      }
      tally.count(base, to);
      edits.add(file, {
        start: e.start,
        end: e.end,
        text: [...variants, to].join(":"),
      });
    }
  }
}

tally.print("corners");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
