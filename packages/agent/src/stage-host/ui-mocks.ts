/**
 * The project's mock files where its git keeps none of them (core
 * ui-mocks.ts), as the stage and its builds draw them: the folder is served
 * and styled as the project's source is, by the project's own toolchain.
 */

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { otherStatesName, UI_MOCKS_DIR } from "@cawco/core/ui-mocks";

/** Where states file `file` (from the toolchain root `root`) stands, absolute: at the name given, else at its other one; at the name given where neither is written. */
export const statesFileAt = (root: string, file: string): string => {
  const named = resolve(root, file);
  if (existsSync(named)) {
    return named;
  }
  const other = resolve(root, otherStatesName(file));
  return existsSync(other) ? other : named;
};

/** The names (from `root`) a states file standing at `abs` is found by: its own, and its other one while no file of that name hides it. */
export const statesNamesOf = (root: string, abs: string): string[] => {
  const file = relative(root, abs);
  return [file, otherStatesName(file)].filter(
    (name) => statesFileAt(root, name) === abs
  );
};

/** What Vite hands a plugin's `config` hook, as {@link uiMocks} reads it. */
interface MergedConfig {
  server?: { fs?: { allow?: string[] } };
}

/** What the plugin's `transform` uses of its context: an import resolved as the project resolves it. */
interface SheetContext {
  resolve: (source: string, importer: string) => Promise<{ id: string } | null>;
}

export const STYLESHEET = /\.css$/u;
/** The same by its module's id, whatever its query. */
const STYLED = /\.css(?:\?|$)/u;
const PACKAGED = /[\\/]node_modules[\\/]/u;
/** A stylesheet asked for as text or an address, which no compiler reads. */
const AS_IS = /(?:^|&)(?:raw|url)\b/u;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//gu;
const IMPORT = /@import\s+(?:url\(\s*)?["']([^"']+)["']/gu;
/** Where Tailwind 4 writes its utilities: its whole sheet, or its utilities alone. */
const UTILITIES =
  /@import\s+(?:url\(\s*)?["']tailwindcss(?:\/(?:index|utilities)(?:\.css)?)?["']|@tailwind\s+utilities\b/u;

/** Whether the project's Tailwind is 3, which has no `@source`: it reads the files its config's `content` names. */
const tailwind3 = (root: string): boolean => {
  try {
    const manifest = createRequire(join(root, "package.json")).resolve(
      "tailwindcss/package.json"
    );
    return String(
      JSON.parse(readFileSync(manifest, "utf8")).version
    ).startsWith("3.");
  } catch {
    // None installed: no sheet of the project's writes its utilities.
    return false;
  }
};

/** The stylesheets stylesheet `file` (`text`) names in an `@import`, those on disk: a relative one beside it, any other by `find`. */
export async function sheetImports(
  file: string,
  text: string,
  find: (source: string, importer: string) => Promise<string | null | undefined>
): Promise<string[]> {
  const found: string[] = [];
  for (const [, source = ""] of text
    .replace(BLOCK_COMMENT, "")
    .matchAll(IMPORT)) {
    const at = source.startsWith(".")
      ? resolve(dirname(file), source)
      : await find(source, file);
    if (at && STYLESHEET.test(at) && existsSync(at)) {
      found.push(at);
    }
  }
  return found;
}

/** Whether stylesheet `file` (`text`), or one it imports, writes Tailwind's utilities. */
async function writesUtilities(
  context: SheetContext,
  file: string,
  text: string,
  seen = new Set<string>()
): Promise<boolean> {
  seen.add(file);
  if (UTILITIES.test(text.replace(BLOCK_COMMENT, ""))) {
    return true;
  }
  const imports = await sheetImports(
    file,
    text,
    async (source, importer) =>
      (await context.resolve(source, importer))?.id.split("?")[0]
  );
  for (const found of imports) {
    if (
      !seen.has(found) &&
      (await writesUtilities(context, found, readFileSync(found, "utf8"), seen))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * The plugin, for the stage's dev server, its builds, and the project's own
 * server the stage relays to (host.ts `appListening`), which answers a mock
 * file's picture on SvelteKit.
 *
 * Served: a project (or its framework: SvelteKit names `src/` and its own
 * folders) that lists what Vite serves (`server.fs.allow`) has the folder
 * added; one that lists nothing serves its whole workspace, the folder in
 * it, and a list of one here would narrow it to that.
 *
 * Styled: Tailwind 4 reads no class from a file git ignores unless a
 * stylesheet names it ("Use `@source` to explicitly register source paths",
 * tailwindcss.com/docs/detecting-classes-in-source-files), so the sheet that
 * writes the utilities names the folder, as the project would by hand, in
 * the text its compiler is handed. By a glob: where a project has no such
 * folder, Tailwind takes its bare name for a file's and walks all of
 * `.cawco` to find it, what git ignores there too, so each file of a build
 * the stage wrote was a source of the sheet. Ahead of every plugin's
 * transform, Tailwind's own `pre` one too. On Tailwind 3 a class only a mock
 * file uses is drawn once the project's `content` names the folder.
 */
export function uiMocks(root: string) {
  const dir = join(root, UI_MOCKS_DIR);
  const styled = !tailwind3(root);
  return {
    name: "cawco:stage-ui-mocks",
    enforce: "pre" as const,
    config: {
      order: "post" as const,
      handler: ({ server }: MergedConfig) =>
        server?.fs?.allow ? { server: { fs: { allow: [dir] } } } : {},
    },
    transform: {
      order: "pre" as const,
      // Not one of a package's: the bundler asks it of nothing else.
      filter: { id: { include: STYLED, exclude: PACKAGED } },
      async handler(this: SheetContext, code: string, id: string) {
        const [file = id, query = ""] = id.split("?");
        if (
          !(styled && STYLESHEET.test(file)) ||
          AS_IS.test(query) ||
          file.includes(`${sep}node_modules${sep}`) ||
          !(await writesUtilities(this, file, code))
        ) {
          return null;
        }
        const from = relative(dirname(file), dir).split(sep).join("/");
        return { code: `${code}\n@source "${from}/**/*";\n`, map: null };
      },
    },
  };
}
