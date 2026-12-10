// biome-ignore-all lint/performance/useTopLevelRegex: a codemod run by hand, never on a hot path.
/**
 * `bun scripts/codemods/text-to-role.ts [--dry]`: text takes its role from
 * what it does, with the role's own size and line (house/type-role;
 * DESIGN.md, Colour, focus and type). Per class list, under each variant on
 * its own:
 *
 *   text-sm (font-normal)            type-meta
 *   text-base font-medium            type-label
 *   text-base (font-normal)          type-body
 *   text-lg                          type-title
 *   text-xl                          type-kpi
 *   type-code text-base              type-code (the code role, its size)
 *   type-code text-lg                type-title font-mono (an address shown
 *                                    large, the object of its screen)
 *   type-code text-xl                type-kpi font-mono (a code read across)
 *   type-title text-xl               type-title
 *   <role> leading-<step>            <role> (the role's own line: the picked
 *                                    type scale gives code 13/20, tsk-707)
 *
 * A `font-sans` or `font-normal` the role already sets goes with it. A line
 * or a size with no role beside it and no size to take one from goes to the
 * dry run's leftovers. Safe to run twice.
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

const ROLE = /^type-(?:meta|code|body|label|title|kpi)$/u;
const SIZE = /^text-(?:sm|base|lg|xl)$/u;

/** The role a bare size takes, by the weight beside it. */
const OF_SIZE: Record<string, string> = {
  "text-sm": "type-meta",
  "text-lg": "type-title",
  "text-xl": "type-kpi",
};
const roleOfSize = (size: string, medium: boolean): string => {
  if (size === "text-base") {
    return medium ? "type-label" : "type-body";
  }
  return OF_SIZE[size] ?? "";
};

/** What a role with a size beside it becomes, or null for a person. */
const WITH_SIZE: Record<string, string> = {
  "type-code text-base": "type-code",
  "type-code text-lg": "type-title font-mono",
  "type-code text-xl": "type-kpi font-mono",
  "type-title text-xl": "type-title",
  "type-title text-lg": "type-title",
};
const roleWithSize = (role: string, size: string): string | null =>
  WITH_SIZE[`${role} ${size}`] ?? null;

const tally = new Tally();
const edits = new Edits();

interface Entry {
  end: number;
  name: string;
  start: number;
}

for (const file of dashboardFiles()) {
  const found = house.typeOffRole(modelOf(file), { file }) as {
    start: number;
  }[];
  if (found.length === 0) {
    continue;
  }
  const text = read(file);
  const at = new Set(found.map((f) => f.start));
  for (const site of sitesOf(file)) {
    if (!site.entries.some((e) => at.has(e.start))) {
      continue;
    }
    // Each variant's classes on their own: a role under `data-mono:` is
    // that state's, and its line is that state's.
    const byVariant = new Map<string, Entry[]>();
    for (const e of site.entries) {
      const key = split(e.name).variants.join(":");
      byVariant.set(key, [...(byVariant.get(key) ?? []), e]);
    }
    for (const [variant, group] of byVariant) {
      const flagged = group.filter((e) => at.has(e.start));
      if (flagged.length === 0) {
        continue;
      }
      const prefix = variant ? `${variant}:` : "";
      const base = (e: Entry) => split(e.name).base;
      const role = group.find((e) => ROLE.test(base(e)));
      const size = flagged.find((e) => SIZE.test(base(e)));
      const lines = flagged.filter((e) => !SIZE.test(base(e)));
      const weight = group.filter((e) =>
        /^font-(?:normal|medium)$/u.test(base(e))
      );
      const sans = group.filter((e) => base(e) === "font-sans");
      const place = `${file}:${lineAt(text, flagged[0]?.start ?? 0)}`;
      const names = flagged.map((e) => e.name).join(" ");

      let to: string;
      let into: Entry;
      if (size && !role) {
        const medium = weight.some((e) => base(e) === "font-medium");
        to = roleOfSize(base(size), medium);
        into = size;
        // The role sets the weight a label or a body says, and a title's
        // and a KPI's medium; a medium meta keeps its weight.
        for (const w of weight) {
          if (base(w) === "font-normal" || to !== "type-meta") {
            edits.add(file, dropOf(text, w));
          }
        }
      } else if (size && role) {
        const mapped = roleWithSize(base(role), base(size));
        if (!mapped) {
          tally.leave(place, `${base(role)} ${names}: no role stands for it`);
          continue;
        }
        to = mapped;
        into = role;
        edits.add(file, dropOf(text, size));
      } else if (role) {
        to = base(role);
        into = role;
      } else {
        tally.leave(place, `${names}: a line with no role beside it`);
        continue;
      }
      for (const s of sans) {
        edits.add(file, dropOf(text, s));
      }
      for (const l of lines) {
        edits.add(file, dropOf(text, l));
      }
      const written = to
        .split(" ")
        .map((c) => prefix + c)
        .join(" ");
      if (written !== into.name) {
        edits.add(file, { start: into.start, end: into.end, text: written });
      }
      tally.count(
        [role?.name, ...flagged.map((e) => e.name)].filter(Boolean).join(" "),
        written
      );
    }
  }
}

tally.print("text-to-role");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
