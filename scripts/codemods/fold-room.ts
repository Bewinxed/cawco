/**
 * `bun scripts/codemods/fold-room.ts [--dry]`: every block scroller keeps
 * room at its foot for the lift of what stands in it (house/fold-room,
 * design.css `fold-room-*`, tokens.css `--lift-reach`). On each element
 * that scrolls down the page (`overflow-auto`, `overflow-y-auto`,
 * `overflow-scroll`, `overflow-y-scroll`, under any variant) a padding
 * that sets its foot becomes `fold-room-<step>` beside the sides it set
 * besides (`p-X` → `px-X pt-X fold-room-X`, `py-X` → `pt-X
 * fold-room-X`, `pb-X` and `pbe-X` → `fold-room-X`), variants kept;
 * where two feet stand under one variant, the more particular one's step
 * is kept, as Tailwind's order kept it. A scroller with no foot said takes
 * `fold-room-0` under its overflow's variants: the lift's room alone. A
 * scroller that can never hold a lifted piece (house-classes.mjs
 * FOLD_ROOM_ALLOWED, a `<pre>`) is left. Safe to run twice.
 */
import {
  BLOCK_SCROLL,
  elementGroups,
  foldRoomAllowed,
} from "../lint/design/house-classes.mjs";
import {
  dashboardFiles,
  dry,
  Edits,
  lineAt,
  modelOf,
  read,
  split,
  Tally,
} from "./lib/lint-sites";

/** A padding that sets the foot, and the sides it sets besides. */
const FOOT = /^(p|py|pb|pbe)-(.+)$/u;
const SIDES_BESIDE: Record<string, string[]> = {
  p: ["px", "pt"],
  py: ["pt"],
  pb: [],
  pbe: [],
};
/** A house padding that sets the foot, said as the sides it sets besides and the foot's step. */
const HOUSE_FEET: Record<string, { beside: string[]; step: string }> = {
  "p-rows": { beside: ["px-0", "pt-rows"], step: "inside" },
};
/** The foot a padding sets: how it is written, its step, and the sides it sets besides; null for one that sets none. */
const footOf = (
  base: string
): { beside: string[]; step: string; utility: string } | null => {
  const named = HOUSE_FEET[base];
  if (named) {
    return { ...named, utility: "p" };
  }
  const m = FOOT.exec(base);
  if (!m) {
    return null;
  }
  const [, utility = "", step = ""] = m;
  return {
    beside: (SIDES_BESIDE[utility] ?? []).map((side) => `${side}-${step}`),
    step,
    utility,
  };
};
/** How particular each padding is: Tailwind orders `pb` after `py` after `p`, so the later one's foot stood. */
const RANK: Record<string, number> = { p: 0, py: 1, pb: 2, pbe: 2 };

const tally = new Tally();
const edits = new Edits();

for (const file of dashboardFiles()) {
  const text = read(file);
  for (const group of elementGroups(modelOf(file))) {
    const scrolls = group.entries.filter((e) =>
      BLOCK_SCROLL.test(split(e.name).base)
    );
    const kit = group.entries.some(
      (e) => split(e.name).base === "kit-edge-fade-block"
    );
    if (scrolls.length === 0 && !kit) {
      continue;
    }
    const place = `${file}:${lineAt(text, (scrolls[0] ?? group.entries[0])?.start ?? 0)}`;
    const allowed = foldRoomAllowed(file, group, scrolls);
    if (allowed) {
      tally.leave(place, allowed);
      continue;
    }
    /** The foot each variant says, the most particular padding's. */
    const feet = new Map<string, { rank: number; step: string }>();
    for (const e of group.entries) {
      const { base, variants } = split(e.name);
      const scrollFoot = /^fold-room-(.+)$/u.exec(base);
      const key = variants.join(":");
      if (scrollFoot) {
        feet.set(key, { rank: 3, step: scrollFoot[1] as string });
        continue;
      }
      const said = footOf(base);
      if (!said) {
        continue;
      }
      const { step, utility } = said;
      const known = feet.get(key);
      const rank = RANK[utility] ?? 0;
      if (!known || rank >= known.rank) {
        feet.set(key, { rank, step });
      }
    }
    for (const e of group.entries) {
      const { base, variants } = split(e.name);
      const said = footOf(base);
      if (!said) {
        continue;
      }
      const { beside, step } = said;
      const key = variants.join(":");
      const at = (name: string) => [...variants, name].join(":");
      const out = beside.map(at);
      const foot = feet.get(key);
      if (foot?.step === step) {
        out.push(at(`fold-room-${step}`));
      }
      tally.count(e.name, out.join(" ") || "(dropped: a later foot stands)");
      if (!out.some((one) => one.includes("fold-room-"))) {
        tally.leave(place, `${e.name}: a later foot under its variant stands`);
      }
      edits.add(file, { start: e.start, end: e.end, text: out.join(" ") });
    }
    if (feet.size === 0 && !kit) {
      for (const e of scrolls) {
        const { variants } = split(e.name);
        const add = [...variants, "fold-room-0"].join(":");
        tally.count(e.name, `${e.name} ${add}`);
        edits.add(file, {
          start: e.start,
          end: e.end,
          text: `${e.name} ${add}`,
        });
      }
    }
  }
}

tally.print("fold-room");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
