/**
 * The steps each property moves through (tsk-618, Decisions: "Each
 * property's scale"): the token family the project's design manifest
 * lists for it (`design/manifest.json`'s `tune`, by scale: `spacing`,
 * `radius`, `font-size`, `color`, each a list of tokens), else the Tailwind
 * theme namespace the element's own token stands in (a type role's
 * `--type-*`, a spacing step's `--spacing-*`), else the property's own
 * namespace; a project without Tailwind takes the custom properties its
 * sheets declare that name the family. Each step is a token; its value is
 * read where the element resolves it, by the page.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  type TuneScale,
  type TuneScales,
  tuneScalesOf,
} from "@cawco/core/stage-tune";
import type { Tailwind } from "./tailwind";

/** One step: its token and the name it is called by. */
export interface Step {
  name: string;
  token: string;
}

const DASHES = /^--/u;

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

/** The scales the design manifest above the toolchain root lists (the repository's `design/manifest.json`, its `tune`); null where it lists none. */
function manifestScales(root: string): TuneScales | null {
  for (let dir = root; ; dir = dirname(dir)) {
    const file = join(dir, "design", "manifest.json");
    if (existsSync(file)) {
      try {
        const read: unknown = JSON.parse(readFileSync(file, "utf8"));
        const tune =
          typeof read === "object" && read !== null && "tune" in read
            ? tuneScalesOf(read.tune)
            : null;
        return tune && "scales" in tune ? tune.scales : null;
      } catch {
        return null;
      }
    }
    if (existsSync(join(dir, ".git")) || dirname(dir) === dir) {
      return null;
    }
  }
}

/** A token's name under its namespace (`--spacing-space-3` → `space-3`), else the token without its dashes. */
const nameOf = (token: string, namespace: string | null): string =>
  namespace && token.startsWith(`${namespace}-`)
    ? token.slice(namespace.length + 1)
    : token.replace(DASHES, "");

/** A theme namespace's tokens, as Tailwind lists them, the namespace's own default and nested keys (`--text-body--line-height`) left out. */
const themeSteps = (tw: Tailwind, namespace: string): Step[] =>
  [...tw.system.theme.namespace(namespace).keys()]
    .filter((key): key is string => key !== null && !key.includes("--"))
    .map((key) => ({ token: `${namespace}-${key}`, name: key }));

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
