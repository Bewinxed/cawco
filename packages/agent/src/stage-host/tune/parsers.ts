/**
 * The project's own compilers for its component files, as Tune reads and
 * checks them: Svelte's, Vue's and Astro's, each from where the project has
 * it installed.
 */

import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type VueParse, vueRead } from "../vue-sfc";
import { type AstroParse, astroCode } from "./astro";
import type { CssPipeline } from "./pipeline";
import type { Parsers, SvelteParse } from "./source";
import { vueCode } from "./vue";

/** What the host hands a trace: Vite's resolver and CSS pipeline, where the project's own packages are, and the custom elements its Vue plugin is told of. */
export interface HostParts {
  /** The project's Vue plugin's `isCustomElement` (../vue-sfc.ts); none where it sets none. */
  customElement?: () => ((tag: string) => boolean) | undefined;
  package: (name: string, subpath?: string) => { href: string };
  /** The dev server's CSS pipeline (pipeline.ts), once it stands; null on a stage that runs none. */
  pipeline: () => CssPipeline | null;
  resolve: (source: string, importer: string) => Promise<string | null>;
}

/** Export `name` of the project's package `pkg` (its `subpath`); null where it isn't installed or exports none. */
async function projectExport<T>(
  parts: Pick<HostParts, "package">,
  pkg: string,
  subpath: string,
  name: string
): Promise<T | null> {
  try {
    const module = (await import(parts.package(pkg, subpath).href)) as Record<
      string,
      unknown
    >;
    return (module[name] as T | undefined) ?? null;
  } catch {
    return null;
  }
}

/**
 * The project's Astro's own compiler (`@astrojs/compiler-rs`, Astro 7's),
 * found from the project's `astro`, which depends on it: its `parse`; null
 * where it has no Astro.
 */
async function astroParseOf(
  parts: Pick<HostParts, "package">
): Promise<AstroParse | null> {
  try {
    const astro = fileURLToPath(parts.package("astro").href);
    const compiler = createRequire(astro).resolve("@astrojs/compiler-rs");
    const module = (await import(pathToFileURL(compiler).href)) as {
      parse?: AstroParse;
    };
    return module.parse ?? null;
  } catch {
    return null;
  }
}

/** The project's own compilers for its component files; null for one it has none of. */
export async function parsersFrom(
  parts: Pick<HostParts, "customElement" | "package">
): Promise<Parsers> {
  const [svelte, vue, astro] = await Promise.all([
    projectExport<SvelteParse>(parts, "svelte", "./compiler", "parse"),
    projectExport<VueParse>(parts, "vue", "./compiler-sfc", "parse"),
    astroParseOf(parts),
  ]);
  return {
    svelte,
    vue: vue
      ? (file: string, text: string) =>
          vueCode(file, text, vueRead(vue, parts.customElement?.()))
      : null,
    astro: astro
      ? (file: string, text: string) => astroCode(file, text, astro)
      : null,
  };
}
