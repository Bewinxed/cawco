/**
 * Holds the stylesheet `design/manifest.json` names as one that loads by
 * itself. The hub reads the project's design system off that sheet alone
 * (packages/hub/src/design-system.ts `themeOf`), as the design board does
 * (src/lib/design-board/foundations.ts), so a `@variant` or `@apply` whose
 * definition is in another sheet stops both, while the dashboard, which
 * loads every sheet, builds. `bun run check` runs it.
 */
import { join } from "node:path";
import { readTailwindTheme } from "@cawco/design-tokens/tailwind-theme";
import manifest from "../../../design/manifest.json" with { type: "json" };

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = [
  "design/manifest.json",
  "apps/dashboard/src/lib/tokens/",
];

const ROOT = join(import.meta.dir, "../../..");

try {
  const { tokens } = await readTailwindTheme(manifest.tailwind, (path) =>
    // The sheet and nothing beside it: an import of another is refused as missing.
    Promise.resolve(
      path === manifest.tailwind ? Bun.file(join(ROOT, path)).text() : undefined
    )
  );
  if (tokens.length === 0) {
    throw new Error("it declares no theme variables");
  }
  console.log(
    `theme-alone: ${manifest.tailwind} loads by itself, ${tokens.length} theme variables`
  );
} catch (error) {
  console.error(
    `theme-alone: ${manifest.tailwind} does not load by itself: ${error instanceof Error ? error.message : String(error)}`
  );
  process.exit(1);
}
