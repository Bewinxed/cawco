/**
 * Tune on the stage host: a trace answered with the project's own parsers
 * and resolver (host.ts hands them in), and the design system let go when
 * a stylesheet or the design manifest changes.
 */

import type { TuneAsk, TuneTraced } from "@cawco/core/stage-tune";
import { STYLESHEET } from "@cawco/core/tune-files";
import { confirmedAsk } from "../place-confirm";
import { appliedMoved, appliedUnder } from "./applied";
import { forgetCallers } from "./callers";
import {
  type CssParse,
  forgetCss,
  projectPostcss,
  sheetOrder,
  warmCssSheet,
} from "./css-source";
import { movedIn } from "./moved-lines";
import { type HostParts, parsersFrom } from "./parsers";
import { warmServed } from "./pipeline";
import { forgetScales, manifestTailwind } from "./scale";
import { forgetComponentUses } from "./setter/component-uses";
import { forgetCode, type Parsers, readCodeCached } from "./source";
import {
  forgetTailwind,
  preloadTailwindModule,
  type Tailwind,
  tailwindAt,
} from "./tailwind";
import { isTailwind3 } from "./tailwind-v3";
import { sourceText } from "./text";
import { elementsOpened, type TuneHost, traced } from "./trace";
import { variantsPlaced } from "./variants";

let parsersKept: Promise<Parsers> | undefined;
/** The project's own compilers for its component files, loaded once from where the host finds them. */
const parsersOf = (parts: HostParts): Promise<Parsers> => {
  parsersKept ??= parsersFrom(parts);
  return parsersKept;
};
let postcssKept: Promise<CssParse> | undefined;
const warmedCss = new Set<string>();

/** The project's own PostCSS `parse`, else CawCo's. */
const postcssOf = (root: string): Promise<CssParse> => {
  postcssKept ??= projectPostcss(root);
  return postcssKept;
};

/** What else the project's scales and classes are read from: its design system's manifest, Tailwind 3's config. */
const DESIGNED =
  /[/\\]design[/\\]manifest\.json$|[/\\]tailwind\.config\.[cm]?[jt]s$/u;
const RAW_OR_URL_QUERY = /(?:^|&)(?:raw|url|inline)\b/u;
const SOURCE_CHANGED = /\.(?:svelte|vue|astro|[cm]?[jt]sx?)$/u;
/** A stylesheet that loads Tailwind: v4's import, theme or plugin, or v3's directives and config. */
const TAILWIND_MARK =
  /@import\s+(?:url\()?\s*["']tailwindcss["']|@theme\b|@plugin\b|@tailwind\b|@config\b/u;

/** A file the dev server saw change: drop cached ASTs, PostCSS indexes, scales, Tailwind, and callers as needed. */
export const tuneMoved = (file: string): void => {
  forgetCode(file);
  appliedMoved(file);
  if (STYLESHEET.test(file) || DESIGNED.test(file)) {
    forgetTailwind();
    forgetCss();
    forgetScales();
    warmedCss.clear();
  }
  if (SOURCE_CHANGED.test(file)) {
    forgetCallers(file);
    forgetComponentUses();
  }
};

/** Whether a stylesheet or any file it relatively imports appears to load Tailwind. */
function looksLikeTailwind(entry: string): boolean {
  for (const one of sheetOrder(entry)) {
    try {
      if (TAILWIND_MARK.test(sourceText(one))) {
        return true;
      }
    } catch {
      // Unreadable import: keep checking the rest.
    }
  }
  return false;
}

/** A stylesheet and what it imports read as a trace reads them, by the design system it declares, if any. */
const warmSheet = (parse: CssParse, file: string, tw: Tailwind | null): void =>
  warmCssSheet(tw ? variantsPlaced(parse, tw) : parse, file);

async function warmSheetNow(root: string, file: string): Promise<void> {
  try {
    const parse = await postcssOf(root);
    const tw = looksLikeTailwind(file) ? await tailwindAt(root, file) : null;
    warmSheet(parse, file, tw);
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
    !STYLESHEET.test(file) ||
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
      const tw = await tailwindAt(root, entry);
      warmSheet(parse, entry, tw);
      appliedUnder(root);
      const pipeline = parts.pipeline();
      if (tw && pipeline && !isTailwind3(root)) {
        await warmServed(pipeline, tw);
      }
    }
  } catch {
    // Warmup failure is silent; the live trace reports real errors.
  }
}

/** Preloads parsers, manifest scales, the declared Tailwind entry, the classes the project's styles apply and the CSS pipeline's compile of the entry, in the background when the stage boots. */
export function preloadTune(root: string, parts: HostParts): void {
  preloadNow(root, parts).catch(() => undefined);
}

/** An ask's answer where the lines its page draws from have moved since ({@link movedIn}), before any place it names is confirmed; null for one to trace as it is. */
export async function tuneLinesMoved(
  root: string,
  { drawn, stamp, winners }: TuneAsk,
  parts: HostParts
): Promise<TuneTraced | null> {
  if (!drawn) {
    return null;
  }
  const parsers = await parsersOf(parts);
  const moved = movedIn(root, stamp.file, drawn, {
    read: (file) => readCodeCached(file, parsers),
  });
  // One with no part to trace asks where its lines stand alone.
  return moved || winners.length === 0
    ? { root, scales: {}, winners: [], ...(moved ? { moved } : {}) }
    : null;
}

/** The project as a trace reads it. */
const hostOf = (root: string, parts: HostParts): TuneHost => ({
  root,
  resolve: parts.resolve,
  parsers: () => parsersOf(parts),
  pipeline: parts.pipeline,
  postcss: () => postcssOf(root),
});

/** The host's trace of one clicked element (core stage-tune `TuneAsk`), each place it names confirmed first ({@link confirmedAsk}). */
export const tuneTraced = async (
  root: string,
  ask: TuneAsk,
  parts: HostParts
): Promise<TuneTraced> => {
  const host = hostOf(root, parts);
  // Places of a text written since, a CSS Module's names, and elements of no line open no tag to confirm: what they are now is what is asked.
  return traced(
    host,
    ask.since || ask.modules || ask.unlined
      ? ask
      : await confirmedAsk(root, ask, (one) => elementsOpened(host, one))
  );
};
