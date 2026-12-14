/**
 * Tune on the stage host: a trace answered with the project's own parsers
 * and resolver (host.ts hands them in), and the design system let go when
 * a stylesheet or the design manifest changes.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { TuneAsk, TuneTraced } from "@cawco/core/stage-tune";
import { type VueParse, vueRead } from "../vue-sfc";
import { type AstroParse, astroCode } from "./astro";
import { forgetCallers } from "./callers";
import {
  type CssParse,
  forgetCss,
  projectPostcss,
  sheetOrder,
  warmCssSheet,
} from "./css-source";
import { forgetScales, manifestTailwind } from "./scale";
import { forgetCode, type Parsers, type SvelteParse } from "./source";
import { forgetTailwind, preloadTailwindModule, tailwindAt } from "./tailwind";
import { traced } from "./trace";
import { vueCode } from "./vue";

/** What the host hands a trace: Vite's resolver, where the project's own packages are, and the custom elements its Vue plugin is told of. */
export interface HostParts {
  /** The project's Vue plugin's `isCustomElement` (../vue-sfc.ts); none where it sets none. */
  customElement?: () => ((tag: string) => boolean) | undefined;
  package: (name: string, subpath?: string) => { href: string };
  resolve: (source: string, importer: string) => Promise<string | null>;
}

let parsersKept: Promise<Parsers> | undefined;
let postcssKept: Promise<CssParse | null> | undefined;
const warmedCss = new Set<string>();

/** Export `name` of the project's package `pkg` (its `subpath`); null where it isn't installed or exports none. */
async function projectExport<T>(
  parts: HostParts,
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
async function astroParseOf(parts: HostParts): Promise<AstroParse | null> {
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

/** The project's own compilers for its component files, each loaded once; null for one it has none of. */
const parsersOf = (parts: HostParts): Promise<Parsers> => {
  parsersKept ??= (async () => {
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
  })();
  return parsersKept;
};

/** The project's own PostCSS `parse`; null where it has none. */
const postcssOf = (root: string): Promise<CssParse | null> => {
  postcssKept ??= projectPostcss(root);
  return postcssKept;
};

const CHANGED =
  /\.(?:css|pcss|postcss)$|[/\\]design[/\\]manifest\.json$|[/\\]tailwind\.config\.[cm]?[jt]s$/u;
const CSS_FILE = /\.(?:css|pcss|postcss)$/u;
const RAW_OR_URL_QUERY = /(?:^|&)(?:raw|url|inline)\b/u;
const SOURCE_CHANGED = /\.(?:svelte|vue|astro|[cm]?[jt]sx?)$/u;
/** A stylesheet that loads Tailwind: v4's import, theme or plugin, or v3's directives and config. */
const TAILWIND_MARK =
  /@import\s+(?:url\()?\s*["']tailwindcss["']|@theme\b|@plugin\b|@tailwind\b|@config\b/u;

/** A file the dev server saw change: drop cached ASTs, PostCSS indexes, scales, Tailwind, and callers as needed. */
export const tuneMoved = (file: string): void => {
  forgetCode(file);
  if (CHANGED.test(file)) {
    forgetTailwind();
    forgetCss(file);
    forgetScales();
    warmedCss.clear();
  }
  if (SOURCE_CHANGED.test(file)) {
    forgetCallers(file);
  }
};

/** Whether a stylesheet or any file it relatively imports appears to load Tailwind. */
function looksLikeTailwind(entry: string): boolean {
  for (const one of sheetOrder(entry)) {
    try {
      if (TAILWIND_MARK.test(readFileSync(one, "utf8"))) {
        return true;
      }
    } catch {
      // Unreadable import: keep checking the rest.
    }
  }
  return false;
}

async function warmSheetNow(root: string, file: string): Promise<void> {
  try {
    const parse = await postcssOf(root);
    if (parse) {
      warmCssSheet(parse, file);
    }
    if (looksLikeTailwind(file)) {
      await tailwindAt(root, file);
    }
  } catch {
    // Warmup failure is silent; the live trace reports real errors.
  }
}

/** Pre-warms Tailwind and PostCSS indexes for a project stylesheet once Vite serves it. */
export function tuneWarmCss(root: string, id: string): void {
  const q = id.indexOf("?");
  const file = q === -1 ? id : id.slice(0, q);
  const query = q === -1 ? "" : id.slice(q + 1);
  if (
    !CSS_FILE.test(file) ||
    RAW_OR_URL_QUERY.test(query) ||
    file.includes("/node_modules/") ||
    !file.startsWith(root) ||
    warmedCss.has(file)
  ) {
    return;
  }
  warmedCss.add(file);
  queueMicrotask(() => {
    warmSheetNow(root, file).catch(() => undefined);
  });
}

async function preloadNow(root: string, parts: HostParts): Promise<void> {
  try {
    const [, parse] = await Promise.all([
      parsersOf(parts),
      postcssOf(root),
      preloadTailwindModule(root),
    ]);
    const entry = manifestTailwind(root);
    if (entry) {
      if (parse) {
        warmCssSheet(parse, entry);
      }
      await tailwindAt(root, entry);
    }
  } catch {
    // Warmup failure is silent; the live trace reports real errors.
  }
}

/** Preloads parsers, manifest scales, and declared Tailwind entry in the background when the stage boots. */
export function preloadTune(root: string, parts: HostParts): void {
  preloadNow(root, parts).catch(() => undefined);
}

/** The host's trace of one clicked element (core stage-tune `TuneAsk`). */
export function tuneTraced(
  root: string,
  ask: TuneAsk,
  parts: HostParts
): Promise<TuneTraced> {
  return traced(
    {
      root,
      resolve: parts.resolve,
      parsers: () => parsersOf(parts),
      postcss: () => postcssOf(root),
    },
    ask
  );
}
