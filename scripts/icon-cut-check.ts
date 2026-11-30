/**
 * `bun scripts/icon-cut-check.ts` (part of `bun run check`): no small piece
 * of the kit draws a Solar duotone. An icon in a badge, a small button or a
 * bar's item is Solar's linear cut, a separate icon (the owner, pin 106 on
 * the design system: "use bare solar icons not the duotone ones in small
 * buttons/badges"), picked by where it stands (packages/icons cut.ts and
 * compiler.ts). It fails, naming each `file:line`, when:
 *
 * 1. a build of the house's icons sets unplugin-icons up with a compiler
 *    other than the house's (`placedIcons`, `placedIconComponent`), whose
 *    icons draw their duotone everywhere;
 * 2. a Solar duotone named in packages/icons has no `-linear` twin in
 *    @iconify-json/solar (the build fails on it too, later);
 * 3. a component draws icons at a small piece's size (the kit's small icon
 *    on its `svg`s or mark, a bar item's recipe, a badge's recipe) and sets
 *    no cut (`placeIconCut`, or `iconCutContext` for one it mounts by hand);
 * 4. a local glyph draws a half-ink layer (`opacity=`) and reads no cut
 *    (CutGlyph, or `iconCut`), so it would stand as a duotone in a small
 *    piece;
 * 5. a rule turns an icon's layers to full ink (`svg [opacity]`), the
 *    duotone drawn as a fake of the linear cut.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { linearTwin, solarBody } from "../packages/icons/src/compiler";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["./"];

const ROOT = resolve(import.meta.dir, "..");

/** The tracked and untracked files git lists under `paths`, by the patterns given. */
async function grep(pattern: string, ...paths: string[]): Promise<string[]> {
  const out = await Bun.$`git grep --untracked -nE -e ${pattern} -- ${paths}`
    .cwd(ROOT)
    .nothrow()
    .quiet();
  if (out.exitCode > 1) {
    console.error(`git grep failed: ${out.stderr.toString().trim()}`);
    process.exit(2);
  }
  const text = out.stdout.toString().trim();
  return text ? text.split("\n") : [];
}

const fileOf = (hit: string) => hit.slice(0, hit.indexOf(":"));
const read = (file: string) => readFileSync(resolve(ROOT, file), "utf8");

const faults: string[] = [];

// 1. Every build of the house's icons uses the house's compiler.
const PLUGIN = `unplugin-icons(/vite|/rolldown|/rollup|/esbuild)?["']`;
for (const file of new Set(
  (await grep(PLUGIN, "*.ts", "*.mjs", "*.js")).map(fileOf)
)) {
  const source = read(file);
  const builds = /\bIcons(?:Bundled)?\(|\bicons\.(?:bun|vite|rolldown)\(/u.test(
    source
  );
  if (builds && !/\bplaced(?:Icons|IconComponent)\b/u.test(source)) {
    faults.push(
      `${file}: sets unplugin-icons up without the house's compiler: pass \`placedIcons\` (@cawco/icons/compiler) as its \`compiler\``
    );
  }
}
for (const hit of await grep(String.raw`compiler:\s*["']svelte["']`, "*.ts")) {
  faults.push(
    `${hit}\n    unplugin-icons' own Svelte compiler draws each Solar duotone in small pieces too: pass \`placedIcons\` (@cawco/icons/compiler)`
  );
}

// 2. Each Solar duotone the product names has its linear twin.
const ICON_ID = /"~icons\/(?<collection>[\w-]+)\/(?<icon>[\w-]+)"/gu;
for (const match of read("packages/icons/src/index.ts").matchAll(ICON_ID)) {
  const { collection = "", icon = "" } = match.groups ?? {};
  const twin = linearTwin(collection, icon);
  if (twin !== undefined) {
    try {
      solarBody(twin);
    } catch (error) {
      faults.push(
        `packages/icons/src/index.ts: ${collection}/${icon}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
}

// 3. A component that draws icons at a small piece's size sets their cut.
const SMALL = String.raw`\[&(_|>)svg[^]]*\]:size-icon-sm|\[--mark-size:var\(--spacing-icon-sm\)\]|barItemVariants\(|badgeVariants\(|data-slot=bar-symbol\]`;
for (const file of new Set(
  (await grep(SMALL, "apps/dashboard/src/**/*.svelte")).map(fileOf)
)) {
  if (!/\b(?:placeIconCut|iconCutContext)\(/u.test(read(file))) {
    faults.push(
      `${file}: draws icons at a small piece's size and sets no cut: call \`placeIconCut\` (@cawco/icons/cut) so they draw Solar's linear cut`
    );
  }
}

// 4. A local glyph with a half-ink layer draws its linear face in a small piece.
for (const file of new Set(
  (
    await grep(
      String.raw`\bopacity=`,
      "apps/dashboard/src/lib/components/icons/*.svelte"
    )
  ).map(fileOf)
)) {
  if (!/\biconCut\(|<CutGlyph\b/u.test(read(file))) {
    faults.push(
      `${file}: draws a half-ink layer and reads no cut: draw it in CutGlyph, its linear face beside its duotone one`
    );
  }
}

// 5. No rule fakes the linear cut by inking a duotone's layers.
for (const hit of await grep(
  String.raw`svg_\[opacity\]|svg \[opacity\]|\[opacity\]\]:opacity`,
  "apps/dashboard/src",
  "packages"
)) {
  faults.push(
    `${hit}\n    turns a duotone's half-ink layer to full ink: a small piece draws Solar's linear cut (placeIconCut), never its duotone inked`
  );
}

if (faults.length > 0) {
  console.log(
    `A small piece of the kit draws a Solar duotone:\n${faults.map((fault) => `  ${fault}`).join("\n")}`
  );
  process.exit(1);
}
console.log(
  "icon cuts: every small piece sets Solar's linear cut, and every Solar duotone has its twin"
);
