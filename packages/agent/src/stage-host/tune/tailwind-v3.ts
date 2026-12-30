/**
 * A Tailwind v3 project's design system, as Tune asks Tailwind
 * ({@link DesignSystem} in tailwind.ts), loaded the way Tailwind's own
 * tools load a v3 project: prettier-plugin-tailwindcss (`src/versions/v3.ts`
 * `loadV3`) and the language server (`tailwindcss-language-server`
 * `projects.ts`) each take the project's own `tailwindcss` and run its
 * `loadConfig`, `resolveConfig`, `lib/lib/setupContextUtils` `createContext`
 * and `lib/lib/generateRules` on the project's config. The config is found
 * as v3's PostCSS plugin finds it: the stylesheet's `@config`, else a
 * `tailwind.config.*` (`lib/util/resolveConfigPath`), here the nearest from
 * the stylesheet up to the toolchain root; a changed config is read again as
 * the plugin reads it (`lib/lib/setupTrackingContext` `getTailwindConfig`:
 * its module dependencies let go of, then loaded).
 *
 * A v3 theme declares no custom properties: `p-4` prints `padding: 1rem`.
 * Its steps are named in v4's shape (`--spacing-4`, `--color-brand-500`,
 * `--radius-md`, `--text-sm`, `--shadow-md`, `--breakpoint-md`), each the
 * theme key under its section, and a class reads one where the utility's
 * plugin takes the key's value from the theme as the namespace gives it.
 */

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { Predicate } from "effect";
import type {
  Candidate,
  DesignSystem,
  Tokens,
  Written,
} from "./tailwind-system";
import { sourceText } from "./text";

/** What Tune uses of a v3 context (`lib/lib/setupContextUtils` `createContext`). */
interface Context {
  candidateRuleMap: Map<
    string,
    [{ options?: { values?: unknown } }, unknown][]
  >;
  getClassList?: () => (string | [string, unknown])[];
  getClassOrder?: (classes: string[]) => [string, bigint | null][];
  tailwindConfig: {
    prefix?: unknown;
    separator?: unknown;
    theme: Record<string, unknown>;
  };
}

/** A rule `generateRules` gives: a PostCSS node, cloned before its `@defaults` placeholders are taken out. */
interface RuleNode {
  clone: () => RuleNode;
  toString: () => string;
  walkAtRules: (
    name: string,
    each: (rule: { remove: () => void }) => void
  ) => void;
}

type GenerateRules = (
  candidates: Set<string>,
  context: Context
) => [unknown, RuleNode][];

/** The project's own Tailwind package, resolved from its toolchain root. */
const TAILWIND = "tailwindcss";
/** The stylesheet text that makes a v3 entry: its directives, its `@config`, or an import of Tailwind's own sheets. */
const V3_ENTRY = /@tailwind\b|@config\b|@import\s+["']tailwindcss\//u;
/** Each place a v3 entry prints a group of classes at, in the order it writes them. */
const V3_PLACE = /@tailwind\s+(\w+)|@import\s+["']tailwindcss\/(\w+)/gu;
/** The groups v3 sorts its classes by, first printed first (`lib/lib/offsets`); its variants go to the sheet's end where no place names them. */
const V3_GROUPS = ["base", "components", "utilities", "variants"];
const AT_CONFIG = /@config\s+(["'])(.*?)\1/u;
/** The config files v3's plugin looks for (`lib/util/resolveConfigPath`), in its order. */
const CONFIG_NAMES = [
  "tailwind.config.js",
  "tailwind.config.cjs",
  "tailwind.config.mjs",
  "tailwind.config.ts",
  "tailwind.config.cts",
  "tailwind.config.mts",
];
const ARBITRARY_PROPERTY = /^\[([a-zA-Z-]+):(.+)\]$/u;
const RADIUS = /radius$/u;
const SPACE = /^(?:padding|margin|gap|row-gap|column-gap)(?:-|$)/u;
const COLOUR = /color$/u;
/** A theme key a v3 theme has for a class with no value (`rounded`, `shadow`): v4's namespace keeps it as the null key. */
const DEFAULT_KEY = "DEFAULT";
/** The colours of v3's palette that are keywords, not colours: v4 makes them static utilities and its `--color` namespace has none. */
const NOT_COLOURS = new Set(["inherit", "current", "transparent"]);

/** Each v4 namespace Tune reads, from the v3 theme section that holds it. */
const SECTION_OF: Record<string, string> = {
  "--spacing": "spacing",
  "--color": "colors",
  "--radius": "borderRadius",
  "--text": "fontSize",
  "--shadow": "boxShadow",
  "--breakpoint": "screens",
};

/** The namespace a declaration's value is drawn from, by the property it sets; null for one Tune keeps no scale of in v3 (a width, as v4's theme declares none). */
const namespaceFor = (property: string): string | null => {
  if (RADIUS.test(property)) {
    return "--radius";
  }
  if (property === "font-size") {
    return "--text";
  }
  if (property === "box-shadow" || property === "--tw-shadow") {
    return "--shadow";
  }
  if (SPACE.test(property)) {
    return "--spacing";
  }
  return COLOUR.test(property) ? "--color" : null;
};

/** A theme value as a namespace gives it: a string, a font size's size (`['0.875rem', {…}]`), a screen's `min`; null for a value of another shape (a function, a `raw` screen). */
const textOf = (value: unknown): string | null => {
  if (Predicate.isString(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    const [first] = value;
    return Predicate.isString(first) ? first : null;
  }
  if (Predicate.isObject(value) && "min" in value) {
    return Predicate.isString(value.min) ? value.min : null;
  }
  return null;
};

/** How one v3 class reads: its parse, and its theme key with what the utility's plugins draw it from. */
interface V3Parsed {
  candidate: Candidate;
  /** It is written negative or with a modifier: its value is the key's, changed. */
  changed: boolean;
  /** The theme key its value names (`4` of `-m-4`, `brand-500` of `bg-brand-500/50`); null for an arbitrary value or none. */
  key: string | null;
  /** The theme values each plugin of its utility draws from (`options.values`). */
  values: Record<string, unknown>[];
}

/** The `[prefix, modifier]` splits of a class v3 tries, longest prefix first (`lib/lib/generateRules` `candidatePermutations`). */
function* permutations(candidate: string): Generator<[string, string]> {
  let last = Number.POSITIVE_INFINITY;
  while (last >= 0) {
    let dash: number;
    let slash = false;
    if (last === Number.POSITIVE_INFINITY && candidate.endsWith("]")) {
      const bracket = candidate.indexOf("[");
      const before = candidate[bracket - 1];
      dash = before === "-" || before === "/" ? bracket - 1 : -1;
      slash = before === "/";
    } else if (last === Number.POSITIVE_INFINITY && candidate.includes("/")) {
      dash = candidate.lastIndexOf("/");
      slash = true;
    } else {
      dash = candidate.lastIndexOf("-", last);
    }
    if (dash < 0) {
      return;
    }
    const prefix = candidate.slice(0, dash);
    const modifier = candidate.slice(slash ? dash : dash + 1);
    last = dash - 1;
    if (prefix !== "" && modifier !== "/") {
      yield [prefix, modifier];
    }
  }
}

/** The theme values each function plugin of a utility draws from. */
const valuesOf = (
  entries: [{ options?: { values?: unknown } }, unknown][]
): Record<string, unknown>[] =>
  entries.flatMap(([meta, plugin]) => {
    const values = meta.options?.values;
    return typeof plugin === "function" && Predicate.isObject(values)
      ? [values as Record<string, unknown>]
      : [];
  });

/**
 * A class's place in the sheet where the context has no `getClassOrder`
 * (before v3.1): its rules' greatest sort, as prettier-plugin-tailwindcss
 * polyfills it (`src/versions/v3.ts` `getClassOrderPolyfill`).
 */
const rankOf = (
  generateRules: GenerateRules,
  context: Context,
  candidate: string
): bigint | null =>
  generateRules(new Set([candidate]), context)
    .map(([sort]) => sort)
    .filter((sort): sort is bigint => typeof sort === "bigint")
    .reduce<bigint | null>(
      (most, sort) => (most === null || sort > most ? sort : most),
      null
    );

/** What every parse of a class shares: its importance, text and variants. */
type Common = Pick<Candidate, "important" | "raw" | "variants">;

type RuleMap = Context["candidateRuleMap"];

/** A variant as v4's parse names it: its name as the root, an arbitrary one by its selector (`[&>*]`), which no breakpoint is named. */
const variantOf = (one: string): Candidate["variants"][number] =>
  one.startsWith("[")
    ? { kind: "arbitrary", root: one }
    : { kind: "static", root: one };

/** A class's utility (`base`, its variants and `!` taken off) as v3 resolves it (`lib/lib/generateRules` `resolveMatchedPlugins`): an arbitrary property, the utility it names whole, or the longest prefix whose plugin takes the rest. */
function utilityOf(
  map: RuleMap,
  prefix: string,
  base: string,
  common: Common
): V3Parsed | null {
  const property = base.match(ARBITRARY_PROPERTY);
  if (property?.[1] && property[2]) {
    return {
      candidate: {
        ...common,
        kind: "arbitrary",
        property: property[1],
        value: property[2],
      },
      key: null,
      changed: false,
      values: [],
    };
  }
  const exact = map.get(base);
  if (exact) {
    const values = valuesOf(exact);
    return {
      candidate: {
        ...common,
        kind: values.length > 0 ? "functional" : "static",
        root: base,
        value: null,
      },
      key: values.length > 0 ? DEFAULT_KEY : null,
      changed: false,
      values,
    };
  }
  const negative =
    base[prefix.length] === "-" &&
    (base.startsWith(prefix) || base.startsWith(`-${prefix}`));
  const stem = negative ? `${prefix}${base.slice(prefix.length + 1)}` : base;
  for (const [root, rest] of permutations(stem)) {
    const entries = map.get(root);
    const made = entries
      ? utilityValue(`${negative ? "-" : ""}${root}`, rest, valuesOf(entries), {
          common,
          negative,
        })
      : null;
    if (made) {
      return made;
    }
  }
  return null;
}

/** A functional utility `root` with the rest of the class as its value: an arbitrary value, or a theme key one of its plugins holds, its modifier split off where the key holds none; null where none of its plugins takes it. */
function utilityValue(
  root: string,
  rest: string,
  values: Record<string, unknown>[],
  at: { common: Common; negative: boolean }
): V3Parsed | null {
  if (rest.startsWith("[")) {
    return {
      candidate: {
        ...at.common,
        kind: "functional",
        root,
        value: { kind: "arbitrary", value: rest.slice(1, -1) },
      },
      key: null,
      changed: at.negative,
      values,
    };
  }
  const cut = rest.lastIndexOf("/");
  const own = values.some((one) => rest in one);
  const key = own || cut <= 0 ? rest : rest.slice(0, cut);
  if (!values.some((one) => key in one)) {
    return null;
  }
  const modifier = key === rest ? null : rest.slice(cut + 1);
  return {
    candidate: {
      ...at.common,
      kind: "functional",
      root,
      value: { kind: "named", value: key },
      modifier: modifier ? { kind: "named", value: modifier } : null,
    },
    key,
    changed: at.negative || modifier !== null,
    values,
  };
}

/** Whether a v3 entry prints its groups in the order v3 sorts classes by: a class's place in that order is then its place in the sheet. */
const printsInOrder = (text: string): boolean => {
  const places = [...text.matchAll(V3_PLACE)].flatMap(([, own, imported]) => {
    const name = own ?? imported ?? "";
    // Its older name.
    const at = V3_GROUPS.indexOf(name === "screens" ? "variants" : name);
    return at < 0 ? [] : [at];
  });
  return places.every((at, index) => at >= (places[index - 1] ?? 0));
};

/** How a v3 project's files are read for classes, by extension: its config's own (`content.extract`, `content.transform`), `DEFAULT` for the rest. */
interface Reads {
  extract: Partial<Record<string, (text: string) => string[]>>;
  transform: Partial<Record<string, (text: string) => string>>;
}

/** What v3 makes of a Svelte file before it reads it (`lib/lib/expandTailwindAtRules` `builtInTransformers`). */
const CLASS_DIRECTIVE = /(?:^|\s)class:/gu;

/** v3's reading of a file for classes, as its build does it (`expandTailwindAtRules` `getClassCandidates`): the file changed as its config or its framework asks, then each line by the extractor. */
const classesReadBy =
  (
    { extract, transform }: Reads,
    byDefault: (text: string) => string[]
  ): NonNullable<DesignSystem["classesRead"]> =>
  (text, extension) => {
    const change =
      transform[extension] ??
      transform.DEFAULT ??
      ((all: string) =>
        extension === "svelte" ? all.replace(CLASS_DIRECTIVE, " ") : all);
    const read = extract[extension] ?? extract.DEFAULT ?? byDefault;
    return new Set(
      change(text)
        .split("\n")
        .flatMap((line) => read(line.trim()))
    );
  };

/** The design system of a v3 project's context, its classes `sorted` in its sheet as v3 sorts them. */
function designSystem(
  context: Context,
  classesRead: DesignSystem["classesRead"],
  sorted: boolean,
  generateRules: GenerateRules,
  flatten: (colors: unknown) => Record<string, unknown>,
  split: (input: string, separator: string) => string[]
): DesignSystem {
  const { tailwindConfig: config } = context;
  const prefix = Predicate.isString(config.prefix) ? config.prefix : "";
  const separator = Predicate.isString(config.separator)
    ? config.separator
    : ":";
  const css = new Map<string, string | null>();
  const parsed = new Map<string, V3Parsed | null>();
  const namespaces = new Map<string, Map<string | null, string>>();

  /** One class's rules as the page's sheet serves them: `generateRules`' print, its `@defaults` placeholders (which v3 resolves into the base layer) taken out. */
  const cssOf = (candidate: string): string | null => {
    if (css.has(candidate)) {
      return css.get(candidate) ?? null;
    }
    let out: string | null = null;
    try {
      const rules = generateRules(new Set([candidate]), context);
      out =
        rules.length === 0
          ? null
          : rules
              .map(([, rule]) => {
                const copy = rule.clone();
                copy.walkAtRules("defaults", (one) => one.remove());
                return copy.toString();
              })
              .join("\n");
    } catch {
      // A class v3 throws on (an ambiguous arbitrary value): it makes none.
      out = null;
    }
    css.set(candidate, out);
    return out;
  };

  const namespace = (name: string): Map<string | null, string> => {
    let had = namespaces.get(name);
    if (had) {
      return had;
    }
    had = new Map();
    const sectionName = SECTION_OF[name];
    const section = sectionName ? config.theme[sectionName] : undefined;
    const entries = Predicate.isObject(section)
      ? Object.entries(name === "--color" ? flatten(section) : section)
      : [];
    for (const [key, value] of entries) {
      const text = textOf(value);
      if (text !== null && !(name === "--color" && NOT_COLOURS.has(key))) {
        had.set(key === DEFAULT_KEY ? null : key, text);
      }
    }
    namespaces.set(name, had);
    return had;
  };

  /** A class's utility read as v3 resolves it (`lib/lib/generateRules` `resolveMatchedPlugins`): its plugins by the longest prefix whose plugin takes the rest. */
  const parse = (whole: string): V3Parsed | null => {
    if (parsed.has(whole)) {
      return parsed.get(whole) ?? null;
    }
    const made = cssOf(whole) === null ? null : parseMade(whole);
    parsed.set(whole, made);
    return made;
  };

  const parseMade = (whole: string): V3Parsed | null => {
    const parts = split(whole, separator);
    const last = parts.at(-1) ?? whole;
    const important = last.startsWith("!");
    const common: Common = {
      important,
      raw: whole,
      variants: parts.slice(0, -1).map(variantOf),
    };
    return utilityOf(
      context.candidateRuleMap,
      prefix,
      important ? last.slice(1) : last,
      common
    );
  };

  const tokensOf = (candidate: string, written: Written): Tokens => {
    const one = parse(candidate);
    const name = namespaceFor(written.property);
    if (!(one && one.key !== null && name)) {
      return { whole: null, within: [] };
    }
    const key = one.key === DEFAULT_KEY ? null : one.key;
    const theme = namespace(name).get(key);
    if (
      key === null ||
      theme === undefined ||
      !one.values.some((values) => textOf(values[key]) === theme)
    ) {
      return { whole: null, within: [] };
    }
    const token = `${name}-${key}`;
    return { whole: one.changed ? null : token, within: [token] };
  };

  return {
    candidatesToCss: (classes) => classes.map(cssOf),
    classesRead,
    getClassList: () =>
      (context.getClassList?.() ?? []).map((one) =>
        Array.isArray(one) ? one[0] : one
      ),
    getClassOrder: (classes) => {
      if (!sorted) {
        return classes.map((one) => [one, null]);
      }
      return (
        context.getClassOrder?.(classes) ??
        classes.map((one) => [one, rankOf(generateRules, context, one)])
      );
    },
    parseCandidate: (candidate) => {
      const one = parse(candidate);
      return one ? [one.candidate] : [];
    },
    prefix: { utility: prefix, whole: "" },
    theme: {
      declared: false,
      keyOf: (token) => token,
      namespace,
      tokenOf: (key) => key,
    },
    tokensOf,
  };
}

/** Where a v3 entry's config is: its `@config`, else the nearest `tailwind.config.*` from the stylesheet up to the toolchain root; null where there is none (v3 then runs on its default config). */
function configOf(root: string, entry: string, text: string): string | null {
  const at = text.match(AT_CONFIG)?.[2];
  if (at) {
    return resolve(dirname(entry), at);
  }
  for (let dir = dirname(entry); ; dir = dirname(dir)) {
    const file = CONFIG_NAMES.map((name) => join(dir, name)).find((one) =>
      existsSync(one)
    );
    if (file) {
      return file;
    }
    if (relative(root, dir) === "" || dirname(dir) === dir) {
      return null;
    }
  }
}

/** Whether the project's own `tailwindcss` is v3. */
export function isTailwind3(root: string): boolean {
  try {
    const manifest: unknown = JSON.parse(
      sourceText(
        createRequire(join(root, "package.json")).resolve(
          `${TAILWIND}/package.json`
        )
      )
    );
    return (
      Predicate.isObject(manifest) &&
      "version" in manifest &&
      Predicate.isString(manifest.version) &&
      manifest.version.startsWith("3.")
    );
  } catch {
    return false;
  }
}

/** The reset v3's `@tailwind base` prints into the project's sheet, in no layer, as its package keeps it. */
export const preflightOf = (root: string): string =>
  createRequire(join(root, "package.json")).resolve(
    `${TAILWIND}/lib/css/preflight.css`
  );

/** A module the project's `tailwindcss` keeps, CommonJS, its default export unwrapped. */
const defaultOf = <T>(module: unknown): T =>
  (Predicate.isObject(module) && "default" in module
    ? module.default
    : module) as T;

/**
 * The design system stylesheet `entry` (absolute) loads in a v3 project,
 * with the project's own `tailwindcss`; null for a stylesheet that is no v3
 * entry.
 */
export function loadTailwind3(
  root: string,
  entry: string
): { system: DesignSystem } | null {
  const text = sourceText(entry);
  if (!V3_ENTRY.test(text)) {
    return null;
  }
  const require = createRequire(join(root, "package.json"));
  /** A module of the project's own `tailwindcss`: the project's dependency, never CawCo's. */
  const tailwind = (path: string): unknown => require(`${TAILWIND}/${path}`);
  const config = configOf(root, entry, text);
  let loaded: unknown = {};
  if (config) {
    try {
      const dependencies = defaultOf<(file: string) => Iterable<string>>(
        tailwind("lib/lib/getModuleDependencies")
      );
      for (const file of dependencies(config)) {
        delete require.cache[file];
      }
    } catch {
      delete require.cache[config];
    }
    let loadConfig: (file: string) => unknown = (file) =>
      defaultOf(require(file));
    try {
      loadConfig = defaultOf(tailwind("loadConfig"));
    } catch {
      // Before v3.3, no `loadConfig`: the config required as the language server requires it.
    }
    loaded = loadConfig(config);
  }
  const resolveConfig = defaultOf<(config: unknown) => unknown>(
    tailwind("resolveConfig")
  );
  const { createContext } = tailwind("lib/lib/setupContextUtils") as {
    createContext: (config: unknown) => Context;
  };
  const { generateRules } = tailwind("lib/lib/generateRules") as {
    generateRules: GenerateRules;
  };
  const flatten = defaultOf<(colors: unknown) => Record<string, unknown>>(
    tailwind("lib/util/flattenColorPalette")
  );
  const { defaultExtractor } = tailwind("lib/lib/defaultExtractor") as {
    defaultExtractor: (context: Context) => (text: string) => string[];
  };
  const { splitAtTopLevelOnly } = tailwind("lib/util/splitAtTopLevelOnly") as {
    splitAtTopLevelOnly: (input: string, separator: string) => string[];
  };
  // Content left as prettier-plugin-tailwindcss leaves it: no file is scanned, and v3 warns of none.
  const { content } = resolveConfig(loaded) as { content: Reads };
  const context = createContext(
    resolveConfig({
      ...(Predicate.isObject(loaded) ? loaded : {}),
      content: ["no-op"],
    })
  );
  return {
    system: designSystem(
      context,
      classesReadBy(content, defaultExtractor(context)),
      printsInOrder(text),
      generateRules,
      flatten,
      splitAtTopLevelOnly
    ),
  };
}
