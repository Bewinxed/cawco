/**
 * A class as the page will serve it once it is written: compiled through
 * the project's own CSS pipeline, the dev server's plugins in the order it
 * runs them on the Tailwind entry (Tailwind's own, Vite's CSS plugin with
 * the project's PostCSS, and the project's rewrites after them: the
 * dashboard's surface ladder writes each read of a rung `var(--from-<name>,
 * var(--<name>))`). Tune draws, measures and keeps the class as this serves
 * it, so a step drawn is the step written: Tailwind's own print of a class
 * is what the pipeline starts from, never what the page shows. A value
 * written in a rule of the entry's sheet is served through the same
 * plugins: it is compiled as an arbitrary property's class ({@link
 * valueClass}).
 *
 * The entry is compiled as a stylesheet a page links (`?direct`, so Vite
 * hands back CSS and the module graph never holds it), under a query of its
 * own, with one more `@source`: a file in the dev server's cache folder
 * (its watcher ignores it) holding the classes to compile. Tailwind's Vite
 * plugin keeps one compiler for that id and builds it again only when a
 * stylesheet it read changes, scanning its sources again on every compile:
 * the file is how a compile meets classes no source of the page has yet,
 * where an `@source inline()` would be read once, by the first compile.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Semaphore } from "effect";
import type { CssParse } from "./css-source";
import { type Tailwind, type Written, writtenIn } from "./tailwind";

/** What the trace uses of the dev server's client environment: its plugin container and the folder Vite keeps its cache in. */
export interface CssPipeline {
  /** Vite's `cacheDir`, absolute: its watcher ignores what is in it. */
  dir: string;
  load: (id: string) => Promise<string | { code: string } | null | undefined>;
  transform: (code: string, id: string) => Promise<{ code: string } | null>;
}

/** A class as the page serves it: its rules with the property registrations they read, and the declarations the rules write ({@link writtenIn}). */
export interface ServedClass {
  css: string;
  written: Written[];
}

/** The query Tune's compile of an entry is asked under: a linked stylesheet's, and its own. */
const QUERY = "?direct&cawco-tune";
const FOLDER = "cawco-tune";

/** Each class compiled, by the design system loaded from its stylesheet: a stylesheet's change loads another (tailwind.ts `forgetTailwind`), and with it every class is compiled again. Null: the pipeline serves no rule of it. */
const compiled = new WeakMap<Tailwind, Map<string, ServedClass | null>>();

const keptOf = (tw: Tailwind): Map<string, ServedClass | null> => {
  let kept = compiled.get(tw);
  if (!kept) {
    kept = new Map();
    compiled.set(tw, kept);
  }
  return kept;
};

/** Class `candidate` as the page serves it: null where the pipeline serves no rule of it; undefined where it isn't compiled yet. */
export const servedClass = (
  tw: Tailwind,
  candidate: string
): ServedClass | null | undefined => compiled.get(tw)?.get(candidate);

/** What a value can't hold to be carried by a class a source names: what ends a class where the scanner reads it, an escape, and an underscore, which the class reads as a space. */
const UNCLASSABLE = /["'`;{}\\<>_]/u;
const SPACES = /\s+/gu;

/** A declaration as a class of an arbitrary property (`[border-color:var(--color-ui-3)]`), each run of white space an underscore, as Tailwind reads it; null for a value no class can carry. */
export const valueClass = (property: string, value: string): string | null => {
  const text = value.trim();
  return text === "" || UNCLASSABLE.test(text)
    ? null
    : `[${property}:${text.replace(SPACES, "_")}]`;
};

/** One compile at a time: each reads and writes the one file of classes its entry's compiler scans. */
const oneCompile = Semaphore.makeUnsafe(1);

/** The entry's code as Vite loads it for a request: a plugin's `load`, else the file. */
async function loadedOf(pipeline: CssPipeline, entry: string): Promise<string> {
  const loaded = await pipeline.load(`${entry}${QUERY}`);
  if (typeof loaded === "string") {
    return loaded;
  }
  return loaded?.code ?? readFileSync(entry, "utf8");
}

/** Stylesheet `entry` as the pipeline serves it with `candidates` among the classes its sources use. */
async function sheetWith(
  pipeline: CssPipeline,
  entry: string,
  candidates: readonly string[]
): Promise<string> {
  const folder = join(pipeline.dir, FOLDER);
  const file = join(
    folder,
    `${createHash("sha256").update(entry).digest("hex").slice(0, 16)}.txt`
  );
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, `${candidates.join("\n")}\n`);
  const code = `${await loadedOf(pipeline, entry)}\n@source ${JSON.stringify(file)};\n`;
  const out = await pipeline.transform(code, `${entry}${QUERY}`);
  if (typeof out?.code !== "string") {
    throw new Error(`the dev server served no CSS for ${entry}`);
  }
  return out.code;
}

/** What Tune reads of a PostCSS node here. */
interface Node {
  important?: boolean;
  name?: string;
  nodes?: Node[];
  params?: string;
  parent?: Node;
  prop?: string;
  selector?: string;
  type: string;
  value?: string;
}

/** A class name in a selector, as CSS escapes it: a code point by its hex digits (`\32 xl`), else the character after the backslash. */
const CLASS_NAME =
  /\.((?:\\[\da-f]{1,6}[ \t\n]?|\\[^\n\da-f]|[\w-]|[\u0080-\u{10ffff}])+)/giu;
const ESCAPED = /\\(?:([\da-f]{1,6})[ \t\n]?|([^\n]))/giu;
const READ = /var\(\s*(--[\w-]+)/gu;
const UTILITIES = "utilities";

const unescaped = (name: string): string =>
  name.replace(ESCAPED, (_, hex: string | undefined, char: string) =>
    hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : char
  );

/** A node as CSS text: a rule or a group rule with all it holds, a declaration with its `!important`. */
function textOf(node: Node): string {
  switch (node.type) {
    case "decl":
      return `${node.prop}: ${node.value}${node.important ? " !important" : ""};`;
    case "rule":
      return `${node.selector} { ${(node.nodes ?? []).map(textOf).join(" ")} }`;
    case "atrule":
      return node.nodes
        ? `@${node.name} ${node.params} { ${node.nodes.map(textOf).join(" ")} }`
        : `@${node.name} ${node.params};`;
    default:
      return "";
  }
}

/** Where a rule stands: each rule round it (nesting) and each group rule but a layer, opened and closed, and its own selector. A layer orders, and Tailwind prints a class with none. */
function placeOf(rule: Node): {
  close: string;
  open: string;
  selector: string;
} {
  let open = "";
  let close = "";
  for (let up = rule.parent; up && up.type !== "root"; up = up.parent) {
    if (up.type === "rule") {
      open = `${up.selector} { ${open}`;
      close += " }";
    } else if (up.type === "atrule" && up.name !== "layer") {
      open = `@${up.name} ${up.params} { ${open}`;
      close += " }";
    }
  }
  return { close, open, selector: rule.selector ?? "" };
}

/** The classes a rule's selector names, unescaped. */
const classesOf = (rule: Node): Set<string> =>
  new Set(
    [...(rule.selector ?? "").matchAll(CLASS_NAME)].map(([, name]) =>
      unescaped(name ?? "")
    )
  );

/** Whether a rule `rule` is nested in names class `name` too. */
function namedAbove(rule: Node, name: string): boolean {
  for (let up = rule.parent; up; up = up.parent) {
    if (up.type === "rule" && classesOf(up).has(name)) {
      return true;
    }
  }
  return false;
}

/** Whether `node` stands in the utilities layer. */
function inUtilities(node: Node): boolean {
  for (let up = node.parent; up; up = up.parent) {
    if (
      up.type === "atrule" &&
      up.name === "layer" &&
      up.params === UTILITIES
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Each of `wanted`'s rules in sheet `css`, as CSS text: the rules whose
 * selector names its class (a rule nested in one with all it holds), in the
 * utilities layer where the sheet has one (a stylesheet's own rule that
 * names a utility's class is no rule of the class); and those with each
 * property registration (`@property`) they read, whose descriptors no
 * element declares.
 */
function rulesOf(
  sheet: string,
  from: string,
  parse: CssParse,
  wanted: ReadonlySet<string>
): Map<string, { css: string; rules: string }> {
  const root = parse(sheet, { from }) as Node;
  const rules: Node[] = [];
  const registered = new Map<string, string>();
  let layered = false;
  const walk = (node: Node) => {
    for (const child of node.nodes ?? []) {
      if (child.type === "rule") {
        rules.push(child);
      } else if (child.type === "atrule") {
        if (child.name === "property" && child.params) {
          registered.set(child.params.trim(), textOf(child));
        }
        layered ||= child.name === "layer" && child.params === UTILITIES;
      }
      walk(child);
    }
  };
  walk(root);
  // By class, its rules by where each stands: a class's rules at one place are one rule, as Tailwind prints it, where the sheet sorts them apart (a plugin's utility before core's: `.border-ui-3` twice).
  const found = new Map<
    string,
    Map<string, { bodies: string[]; close: string }>
  >();
  for (const rule of rules) {
    if (layered && !inUtilities(rule)) {
      continue;
    }
    for (const name of classesOf(rule)) {
      // A rule nested in one that names the class is in that one's text.
      if (wanted.has(name) && !namedAbove(rule, name)) {
        const { close, open, selector } = placeOf(rule);
        const at = `${open}${selector}`;
        const places = found.get(name) ?? new Map();
        const place = places.get(at) ?? { bodies: [], close };
        place.bodies.push((rule.nodes ?? []).map(textOf).join(" "));
        places.set(at, place);
        found.set(name, places);
      }
    }
  }
  const out = new Map<string, { css: string; rules: string }>();
  for (const [name, places] of found) {
    const css = [...places]
      .map(([at, { bodies, close }]) => `${at} { ${bodies.join(" ")} }${close}`)
      .join("\n");
    const reads = new Set([...css.matchAll(READ)].map(([, read]) => read));
    const registrations = [...reads].flatMap((read) => {
      const one = read ? registered.get(read) : undefined;
      return one ? [one] : [];
    });
    out.set(name, {
      css: [css, ...registrations].join("\n"),
      rules: css,
    });
  }
  return out;
}

/** What a compile that failed is said with, once for each failure in a row. */
let lastFailure = "";

/**
 * Compiles each of `candidates` not compiled yet for `tw` through the
 * pipeline, from stylesheet `tw.entry`. A compile that fails (the
 * stylesheet itself broken, or a plugin that refuses the query) leaves its
 * classes as Tailwind prints them: the page shows the same failure.
 */
export const compileServed = (
  pipeline: CssPipeline,
  tw: Tailwind,
  parse: CssParse,
  candidates: readonly string[]
): Promise<void> =>
  Effect.runPromise(
    oneCompile.withPermits(1)(
      Effect.promise(async () => {
        const kept = keptOf(tw);
        const missing = [...new Set(candidates)].filter(
          (one) => !kept.has(one)
        );
        if (missing.length === 0) {
          return;
        }
        try {
          const sheet = await sheetWith(pipeline, tw.entry, missing);
          const rules = rulesOf(sheet, tw.entry, parse, new Set(missing));
          for (const one of missing) {
            const served = rules.get(one);
            kept.set(
              one,
              served
                ? { css: served.css, written: writtenIn(served.rules) }
                : null
            );
          }
          lastFailure = "";
        } catch (error) {
          for (const one of missing) {
            kept.set(one, null);
          }
          const said = error instanceof Error ? error.message : String(error);
          if (said !== lastFailure) {
            lastFailure = said;
            console.error(
              `Tune compiled no class through the dev server's CSS pipeline from ${tw.entry}: ${said}`
            );
          }
        }
      })
    )
  );

/** Readies the pipeline's compiler for `tw.entry` (Tailwind's first compile of it scans every source), so a pick's first compile doesn't. */
export const warmServed = (
  pipeline: CssPipeline,
  tw: Tailwind
): Promise<void> =>
  Effect.runPromise(
    oneCompile.withPermits(1)(
      Effect.promise(async () => {
        try {
          await sheetWith(pipeline, tw.entry, []);
        } catch {
          // A pick's own compile says what failed.
        }
      })
    )
  );
