// biome-ignore-all lint/performance/useTopLevelRegex: a one-shot script, run by hand, never on a hot path.
/**
 * `bun scripts/codemods/concentric-radii.ts [--dry]`: a nested corner is
 * tailwind-super-corners', never a radius theme.css works out by hand
 * (house/one-corner-system and scripts/lint/concentric-by-library.grit; the
 * owner's pick 2026-11-24, "use this for all"). The container already says
 * its corner and pad (`rounded-pill p-space-1`), so what it holds reads the
 * corner left at its level:
 *
 *   --radius-segmented-shape: max(0px, calc(var(--radius-pill) - var(--pad)));
 *   rounded-segmented-shape                    sc-concentric
 *   rounded-t-<hand>                           sc-t-concentric
 *
 * Each hand token's declaration goes from theme.css with the comment that
 * names its file. A slot only those tokens read (`[--shape:…]`,
 * `[--radius:…]` set on a part for its corners) then has no reader: its
 * setters go from the class lists, and a theme token only those setters
 * read goes with them, until nothing is left unread. A class on a side the
 * library has no concentric form of goes to the dry run's leftovers. Safe to
 * run twice.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  DASHBOARD,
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

const THEME_FILE = "src/lib/tokens/theme.css";
/** The value theme.css gives `--radius-<name>`. */
const RADIUS_TOKEN_OF = (text: string, name: string): string =>
  new RegExp(`^[ \\t]*--radius-${name}\\s*:\\s*([^;]+);`, "mu").exec(
    text
  )?.[1] ?? "";
const TOKEN_RADIUS = /^rounded(?:-([a-z]{1,2}))?-([\w-]+)$/u;
const SIDES = new Set(["t", "r", "b", "l", "tl", "tr", "bl", "br"]);
const SLOT_READ = /var\(\s*--([a-z]+)\s*\)/gu;

const tally = new Tally();
const edits = new Edits();
const themePath = join(DASHBOARD, THEME_FILE);
let theme = readFileSync(themePath, "utf8");

/** The declaration of `name` in theme.css, with its one-line comment above. */
const declarationOf = (text: string, name: string) => {
  const at = text.search(new RegExp(`^[ \\t]*${name}\\s*:`, "mu"));
  if (at < 0) {
    return null;
  }
  const end = text.indexOf(";", at) + 1;
  const lineEnd = text.indexOf("\n", end) + 1;
  const before = text.lastIndexOf("\n", at - 2) + 1;
  const above = text.slice(before, at);
  const start = /^[ \t]*\/\*[^\n]*\*\/\n$/u.test(above) ? before : at;
  return { start, end: lineEnd, value: text.slice(at, end) };
};

// 1. The classes house/one-corner-system finds reading a radius theme.css
//    works out by hand, and the tokens they read.
const READS_HAND =
  /reads --radius-([\w-]+), a radius theme\.css works out by hand/u;
const hand = new Map<string, string>();
for (const file of dashboardFiles()) {
  const text = read(file);
  const found = house.cornersOffSystem(modelOf(file), { file }) as {
    start: number;
    end: number;
    message: string;
  }[];
  for (const f of found) {
    const token = READS_HAND.exec(f.message)?.[1];
    if (!token) {
      continue;
    }
    const name = text.slice(f.start, f.end);
    const { base, variants } = split(name);
    const side = TOKEN_RADIUS.exec(base)?.[1];
    hand.set(token, RADIUS_TOKEN_OF(theme, token));
    if (side && !SIDES.has(side)) {
      tally.leave(
        `${file}:${lineAt(text, f.start)}`,
        `${name}: no concentric form of side ${side}`
      );
      continue;
    }
    // 2. Each takes the corner the library leaves at its level.
    const to = [
      ...variants,
      side ? `sc-${side}-concentric` : "sc-concentric",
    ].join(":");
    edits.add(file, { start: f.start, end: f.end, text: to });
    tally.count(name, to);
  }
}
const slots = new Set<string>();
for (const value of hand.values()) {
  for (const [, slot = ""] of value.matchAll(SLOT_READ)) {
    slots.add(slot);
  }
}

// 3. The hand tokens go from theme.css.
const themeCuts: { start: number; end: number }[] = [];
for (const name of hand.keys()) {
  const d = declarationOf(theme, `--radius-${name}`);
  if (d) {
    themeCuts.push(d);
    tally.count(`theme.css --radius-${name}`, "(deleted)");
  }
}

// 4. Slots no one reads any more lose their setters, and a token only a
//    dropped setter read goes too, until nothing is left unread.
const cutText = (text: string, cuts: { start: number; end: number }[]) =>
  [...cuts]
    .sort((a, b) => b.start - a.start)
    .reduce((t, c) => t.slice(0, c.start) + t.slice(c.end), text);
const setterOf = (base: string) => /^\[--([a-z]+):(.*)\]$/u.exec(base);
const pending = [...slots];
const dropped = new Set<string>();
while (pending.length > 0) {
  const slot = pending.pop() as string;
  if (dropped.has(slot)) {
    continue;
  }
  const reader = new RegExp(`var\\(\\s*--${slot}\\s*\\)|-\\(--${slot}\\)`, "u");
  const themeLeft = cutText(theme, themeCuts);
  const files = dashboardFiles();
  // A component that sets a slot of the same name on itself
  // (`style:--shape=…`) reads its own, no part's corner.
  const own = new RegExp(`style:--${slot}\\b`, "u");
  const readers = files.filter((f) => {
    const text = edits.preview(f, read(f));
    return reader.test(text) && !own.test(text);
  });
  if (reader.test(themeLeft) || readers.length > 0) {
    continue;
  }
  dropped.add(slot);
  for (const file of files) {
    const text = read(file);
    for (const site of sitesOf(file)) {
      for (const e of site.entries) {
        const m = setterOf(split(e.name).base);
        if (m?.[1] !== slot) {
          continue;
        }
        edits.add(file, dropOf(text, e));
        tally.count(e.name, "(dropped: nothing reads it)");
        const value = (m[2] ?? "").replaceAll("_", " ");
        for (const [, read2 = ""] of value.matchAll(SLOT_READ)) {
          pending.push(read2);
        }
        for (const [, token = ""] of value.matchAll(/var\((--[\w-]+)\)/gu)) {
          const used = new RegExp(`${token}(?![\\w-])`, "u");
          const stillRead =
            used.test(
              cutText(theme, themeCuts).replace(
                new RegExp(`^[ \\t]*${token}\\s*:`, "mu"),
                ""
              )
            ) || files.some((f) => used.test(edits.preview(f, read(f))));
          const d = declarationOf(theme, token);
          if (!stillRead && d && !themeCuts.some((c) => c.start === d.start)) {
            themeCuts.push(d);
            tally.count(`theme.css ${token}`, "(deleted: nothing reads it)");
          }
        }
      }
    }
  }
}

tally.print("concentric-radii");
if (!dry) {
  theme = cutText(theme, themeCuts);
  writeFileSync(themePath, theme);
  console.log(`\nwrote ${edits.write()} file(s) and theme.css`);
}
