/**
 * `bun scripts/codemods/icon-cut.ts [--dry]`: Solar's linear cut is a bar
 * part's items' alone (house/icon-cut; the decisions ledger, I3: "actually
 * duotone looks better when small", the owner, 4a24ce82fb). An icon named
 * by its linear cut outside a bar takes the product icon of the same glyph,
 * which draws the bold duotone there and its linear twin inside a bar's
 * item by itself (packages/icons cut.ts):
 *
 *   <IconMonitorLinear />          <IconMonitor />
 *   icon: IconExternalLinear       icon: IconExternal
 *   IconAddLinear as Add           IconAdd as Add
 *
 * The twin is the barrel's export of the same Solar glyph in its duotone
 * cut (`-bold-duotone`, `-line-duotone`), the name less `Linear` first; a
 * local glyph's is the barrel's name less `Linear` (a glyph drawn in two
 * cuts, CutGlyph). The import follows: renamed where every use of it moved,
 * dropped where the twin is already imported, and kept beside the twin
 * where a use in a bar still names it. A name with no twin goes to the dry
 * run's leftovers. Safe to run twice.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/repo-files";
import {
  dashboardFiles,
  dry,
  Edits,
  iconCut,
  lineAt,
  modelOf,
  read,
  Tally,
} from "./lib/lint-sites";

const LINEAR = /Linear$/u;
const LINEAR_MODULE = /-linear$/u;
const COMMENTS = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu;
const EXPORTS = /export\s*\{([^}]*)\}\s*from\s*"([^"]+)"/gu;

/** Every icon name the barrel gives, with the module it comes from. */
const exported = new Map<string, string>();
for (const file of [
  "packages/icons/src/index.ts",
  "apps/dashboard/src/lib/icons.ts",
]) {
  const text = readFileSync(join(ROOT, file), "utf8").replace(COMMENTS, "");
  for (const [, names = "", from = ""] of text.matchAll(EXPORTS)) {
    for (const part of names.split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/u)
        .at(-1)
        ?.trim();
      if (name) {
        exported.set(name, from);
      }
    }
  }
}

/** The product icon of a `…Linear` name's glyph, or null. */
const twinOf = (linear: string): string | null => {
  const from = exported.get(linear);
  if (!from) {
    return null;
  }
  const bare = linear.replace(LINEAR, "");
  if (from.startsWith("#lib/components/icons/")) {
    return exported.get(bare) === from ? bare : null;
  }
  const duotones = new Set(
    ["-bold-duotone", "-line-duotone"].map((cut) =>
      from.replace(LINEAR_MODULE, cut)
    )
  );
  if (duotones.has(exported.get(bare) ?? "")) {
    return bare;
  }
  for (const [name, module] of exported) {
    if (duotones.has(module)) {
      return name;
    }
  }
  return null;
};

/** A use of a linear name outside a bar, as house/icon-cut finds it. */
interface Finding {
  end: number;
  imported: string;
  inBarUses: number;
  local: string;
  start: number;
}
interface Specifier {
  end: number;
  imported: { name: string; start: number; end: number };
  local: { name: string };
  start: number;
  type: string;
}

const ICON_MODULE = /^(?:#lib\/icons(?:\.js)?|@cawco\/icons)$/u;

const tally = new Tally();
const edits = new Edits();

for (const file of dashboardFiles()) {
  const model = modelOf(file);
  const found = iconCut.iconCuts(model) as Finding[];
  if (found.length === 0) {
    continue;
  }
  const text = read(file);
  const specifiers: Specifier[] = [];
  for (const program of [
    model.ast.module?.content,
    model.ast.instance?.content,
    model.ast,
  ]) {
    for (const statement of program?.body ?? []) {
      if (
        statement.type === "ImportDeclaration" &&
        ICON_MODULE.test(statement.source.value)
      ) {
        specifiers.push(...statement.specifiers);
      }
    }
  }
  const imported = new Set(
    specifiers.map((s) => s.imported?.name).filter(Boolean)
  );
  const locals = new Set(found.map((r) => r.local));
  for (const local of locals) {
    const moved = found.filter((r) => r.local === local);
    const linear = moved[0]?.imported ?? "";
    const twin = twinOf(linear);
    if (!twin) {
      for (const r of moved) {
        tally.leave(
          `${file}:${lineAt(text, r.start)}`,
          `${linear} has no duotone twin`
        );
      }
      continue;
    }
    const specifier = specifiers.find((s) => s.local.name === local);
    if (!specifier) {
      tally.leave(file, `no import of ${local}`);
      continue;
    }
    const aliased = specifier.local.name !== specifier.imported.name;
    const allMoved = moved[0]?.inBarUses === 0;
    if (aliased) {
      // `IconAddLinear as Add`: the import names the twin, the uses stay.
      if (!allMoved) {
        tally.leave(file, `${local} is used in a bar and outside it`);
        continue;
      }
      edits.add(file, {
        start: specifier.imported.start,
        end: specifier.imported.end,
        text: twin,
      });
      tally.count(`${linear} as ${local}`, `${twin} as ${local}`);
      continue;
    }
    for (const r of moved) {
      edits.add(file, { start: r.start, end: r.end, text: twin });
      tally.count(linear, twin);
    }
    // A component's closing tag names it too, where every use moved.
    for (const m of allMoved
      ? text.matchAll(new RegExp(`</${local}>`, "gu"))
      : []) {
      const at = (m.index ?? 0) + 2;
      edits.add(file, { start: at, end: at + local.length, text: twin });
    }
    if (allMoved && imported.has(twin)) {
      // The twin is imported already: the linear name's import goes.
      const after = text.slice(specifier.end).match(/^\s*,/u);
      edits.add(file, {
        start: specifier.start,
        end: specifier.end + (after ? after[0].length : 0),
        text: "",
      });
    } else if (allMoved) {
      edits.add(file, {
        start: specifier.start,
        end: specifier.end,
        text: twin,
      });
    } else if (!imported.has(twin)) {
      edits.add(file, {
        start: specifier.end,
        end: specifier.end,
        text: `, ${twin}`,
      });
    }
    imported.add(twin);
  }
}

tally.print("icon-cut");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
