/**
 * The steps each property moves through (tsk-618, Decisions: "Each
 * property's scale"): the token family the project's design manifest
 * lists for it (`design/manifest.json`'s `tune`, by scale: `spacing`,
 * `radius`, `font-size`, `color`, each a list of tokens), else the Tailwind
 * theme namespace the element's own token stands in (a type role's
 * `--type-*`, a spacing step's `--spacing-*`), else the property's own
 * namespace; a project without Tailwind takes the custom properties its
 * sheets declare that name the family. Each step is a token; its value is
 * read where the element resolves it, by the page: the token's own, or,
 * for a theme whose tokens are no custom properties (Tailwind v3), the
 * value the step carries.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  type TuneScale,
  type TuneScales,
  tuneScalesOf,
} from "@cawco/core/stage-tune";
import { type Tailwind, writtenBy } from "./tailwind";

/** One step: its token, the name it is called by, and its value where the token is no custom property the page declares (core stage-tune `STEP_NAME`). */
export interface Step {
  name: string;
  token: string;
  value?: string;
}

const DASHES = /^--/u;

/** The CSS a step writes where a value is written whole (a rule's declaration, a style): its token's `var()`, or the value it carries where the token is no custom property (a Tailwind v3 theme's). */
export const stepCss = (step: Step): string =>
  step.value ?? `var(${step.token})`;

/** Each scale's Tailwind namespace, where an element's own token names none. */
const NAMESPACE: Record<TuneScale, string> = {
  spacing: "--spacing",
  radius: "--radius",
  "font-size": "--text",
  color: "--color",
  "border-width": "--border-width",
  shadow: "--shadow",
};

/** The theme namespaces a property's token can stand in, longest first: a type role is `--type-*`, a size `--text-*`. */
const NAMESPACES: Record<TuneScale, string[]> = {
  spacing: ["--spacing"],
  radius: ["--radius"],
  "font-size": ["--type", "--text", "--font-size"],
  color: ["--color"],
  "border-width": ["--border-width"],
  shadow: ["--shadow"],
};

/** The custom properties that name a scale's family in a project without Tailwind (the guides' rule for spacing, stage-host canvas guides.ts). */
const FAMILY: Record<TuneScale, RegExp> = {
  spacing: /^--(?:spacing-)?space-[\w-]+$|^--spacing-[\w-]+$/u,
  radius: /^--(?:radius|rounded)-[\w-]+$/u,
  "font-size": /^--(?:text|font-size|fs|type)-[\w-]+$/u,
  color: /^--colou?r-[\w-]+$/u,
  "border-width": /^--border-width-[\w-]+$/u,
  shadow: /^--shadow-[\w-]+$/u,
};

interface CachedManifest {
  file: string | null;
  mtime: number;
  scales: TuneScales | null;
  tailwind: string | null;
}

const manifests = new Map<string, CachedManifest>();
const themeStepsCache = new WeakMap<Tailwind["system"], Map<string, Step[]>>();

/** Drops cached design manifest reads (called when `design/manifest.json` changes). */
export const forgetScales = (): void => manifests.clear();

function parseManifestFile(dir: string, file: string): CachedManifest {
  try {
    const mtime = statSync(file).mtimeMs;
    const read: unknown = JSON.parse(readFileSync(file, "utf8"));
    const record =
      typeof read === "object" && read !== null
        ? (read as Record<string, unknown>)
        : null;
    const tune = record && "tune" in record ? tuneScalesOf(record.tune) : null;
    const scales = tune && "scales" in tune ? tune.scales : null;
    const raw =
      record && typeof record.tailwind === "string"
        ? record.tailwind.trim()
        : "";
    const resolved = raw ? resolve(dir, raw) : null;
    return {
      file,
      mtime,
      scales,
      tailwind: resolved && existsSync(resolved) ? resolved : null,
    };
  } catch {
    return { file, mtime: -1, scales: null, tailwind: null };
  }
}

function isFreshManifest(cached: CachedManifest): boolean {
  if (cached.file === null) {
    return true;
  }
  try {
    return statSync(cached.file).mtimeMs === cached.mtime;
  } catch {
    return false;
  }
}

/** The design manifest above the toolchain root, cached by file mtime. */
function manifestAt(root: string): CachedManifest {
  const cached = manifests.get(root);
  if (cached && isFreshManifest(cached)) {
    return cached;
  }
  for (let dir = root; ; dir = dirname(dir)) {
    const file = join(dir, "design", "manifest.json");
    if (existsSync(file)) {
      const entry = parseManifestFile(dir, file);
      manifests.set(root, entry);
      return entry;
    }
    if (existsSync(join(dir, ".git")) || dirname(dir) === dir) {
      const entry: CachedManifest = {
        file: null,
        mtime: 0,
        scales: null,
        tailwind: null,
      };
      manifests.set(root, entry);
      return entry;
    }
  }
}

/** The scales the design manifest above the toolchain root lists (the repository's `design/manifest.json`, its `tune`); null where it lists none. */
const manifestScales = (root: string): TuneScales | null =>
  manifestAt(root).scales;

/** The Tailwind stylesheet path declared in `design/manifest.json`, absolute; null where none is declared. */
export const manifestTailwind = (root: string): string | null =>
  manifestAt(root).tailwind;

/** A token's name under its namespace (`--spacing-space-3` → `space-3`), else the token without its dashes. */
const nameOf = (token: string, namespace: string | null): string =>
  namespace && token.startsWith(`${namespace}-`)
    ? token.slice(namespace.length + 1)
    : token.replace(DASHES, "");

/** A theme namespace's tokens, as Tailwind lists them, the namespace's own default and nested keys (`--text-body--line-height`) left out; each with its value where the theme's tokens are no custom properties (v3). */
/**
 * The utility a theme namespace that is one multiplier draws its classes
 * from: Tailwind v4's default spacing is `--spacing` alone, and `p-4` is
 * `calc(var(--spacing) * 4)`.
 */
const MULTIPLIED: Partial<Record<string, string>> = { "--spacing": "p" };

/**
 * A multiplier namespace's steps (v4's default `--spacing`): the classes
 * its utility's own class list names with a number (`p-0.5`, `p-1` …), each
 * a step named by its number, its token named in the namespace's shape
 * (`--spacing-4`, which the page has no variable for) and carrying the
 * value its class serves (`calc(var(--spacing) * 4)`).
 */
function multiplierSteps(tw: Tailwind, namespace: string): Step[] {
  const utility = MULTIPLIED[namespace];
  if (!(utility && tw.system.theme.namespace(namespace).has(null))) {
    return [];
  }
  const numbered = new RegExp(`^${utility}-(\\d+(?:\\.\\d+)?)$`, "u");
  return tw.system.getClassList().flatMap((name): Step[] => {
    const key = name.match(numbered)?.[1];
    const value =
      key === undefined ? undefined : writtenBy(tw, name)?.[0]?.value;
    return key === undefined || value === undefined
      ? []
      : [{ token: `${namespace}-${key}`, name: key, value }];
  });
}

function themeSteps(tw: Tailwind, namespace: string): Step[] {
  let byNs = themeStepsCache.get(tw.system);
  if (!byNs) {
    byNs = new Map();
    themeStepsCache.set(tw.system, byNs);
  }
  let steps = byNs.get(namespace);
  if (!steps) {
    const { declared } = tw.system.theme;
    steps = [...tw.system.theme.namespace(namespace)].flatMap(
      ([key, value]): Step[] =>
        key === null || key.includes("--")
          ? []
          : [
              declared
                ? { token: `${namespace}-${key}`, name: key }
                : { token: `${namespace}-${key}`, name: key, value },
            ]
    );
    if (steps.length === 0) {
      steps = multiplierSteps(tw, namespace);
    }
    byNs.set(namespace, steps);
  }
  return steps;
}

/**
 * Scale `scale`'s steps for an element whose value reads `token` (null
 * for a value of its own): the manifest's list, else the theme namespace
 * the token stands in, else the scale's own namespace, else the custom
 * properties the page's sheets declare (`declared`) that name the family.
 */
export function stepsOf(
  root: string,
  scale: TuneScale,
  token: string | null,
  tw: Tailwind | null,
  declared: readonly string[]
): Step[] {
  const listed = manifestScales(root)?.[scale];
  if (listed) {
    const namespace =
      NAMESPACES[scale].find((one) =>
        listed.every((step) => step.startsWith(`${one}-`))
      ) ?? null;
    return listed.map((one) => ({ token: one, name: nameOf(one, namespace) }));
  }
  if (tw) {
    const own = token
      ? NAMESPACES[scale].find(
          (one) =>
            token.startsWith(`${one}-`) &&
            themeSteps(tw, one).some((step) => step.token === token)
        )
      : undefined;
    const steps = themeSteps(tw, own ?? NAMESPACE[scale]);
    if (steps.length > 0) {
      return steps;
    }
  }
  return [...new Set(declared)]
    .filter((one) => FAMILY[scale].test(one))
    .map((one) => ({ token: one, name: nameOf(one, null) }));
}
