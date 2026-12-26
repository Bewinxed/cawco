/**
 * Serves `<sheet>.css?names`: the names the sheet declares (core
 * theme-names.ts), what the class merging reads of theme.css (lib/utils.ts).
 *
 * A page took theme.css's whole text as `?raw` before, for its names alone,
 * and that made the sheet a dependency of a script: an edit to any token's
 * value hot-updated `theme.css?raw`, which accepts nothing, so the update
 * climbed through utils.ts to the hundreds of components that import `cn`
 * and `+layout.svelte`. Each re-ran, and whatever was open was mounted
 * again: the New Session popover lost its anchor and fell behind the rail
 * on a token kept with Tune.
 *
 * The names module stands apart from the sheet's file in Vite's module
 * graph: its id is virtual, so an edit to theme.css never reaches it by
 * itself, and the sheet's own update (app.css's) is CSS alone. `hotUpdate`
 * adds it to the update only when the names it served are no longer the
 * sheet's (a token added, renamed or taken out), so the merger is rebuilt
 * exactly when what it knows changed. The id ends in `.js`, so neither
 * Vite's CSS plugins nor Tailwind's, which take every id whose path ends in
 * `.css`, read it as a stylesheet.
 */
import { readFile } from "node:fs/promises";
import { themeNames, themeNamesModule } from "@cawco/core/theme-names";
import type { Plugin } from "vite";

const NAMES = /\?names$/u;
const PREFIX = "\0cawco-theme-names:";
const SUFFIX = ".js";
/** A names module's id ({@link idOf}). */
const NAMES_ID = /^\0cawco-theme-names:.*\.js$/u;

const idOf = (file: string): string => `${PREFIX}${file}${SUFFIX}`;

export function themeNamesImports(): Plugin {
  /** Each names module's names as last served, by environment and sheet. */
  const served = new Map<string, string>();
  return {
    name: "cawco:theme-names",
    enforce: "pre",
    resolveId: {
      filter: { id: NAMES },
      async handler(source, importer) {
        const sheet = await this.resolve(source.replace(NAMES, ""), importer, {
          skipSelf: true,
        });
        return sheet ? idOf(sheet.id) : null;
      },
    },
    load: {
      filter: { id: NAMES_ID },
      async handler(id) {
        const file = id.slice(PREFIX.length, -SUFFIX.length);
        // In a build, the sheet is the module's input. In `vite dev` it is
        // left out of the graph: watched as a file of the module, it would
        // carry every edit of the sheet to the module again.
        if (this.environment.mode === "build") {
          this.addWatchFile(file);
        }
        const css = await readFile(file, "utf8");
        served.set(
          `${this.environment.name}\0${file}`,
          JSON.stringify(themeNames(css))
        );
        return themeNamesModule(css);
      },
    },
    async hotUpdate({ file, modules, read }) {
      const was = served.get(`${this.environment.name}\0${file}`);
      const names = this.environment.moduleGraph.getModuleById(idOf(file));
      if (
        was === undefined ||
        !names ||
        JSON.stringify(themeNames(await read())) === was
      ) {
        return;
      }
      return [...modules, names];
    },
  };
}
