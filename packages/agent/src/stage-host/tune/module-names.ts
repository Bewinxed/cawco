/**
 * The names a CSS Module's classes are served under, and which class of the
 * file each is: the one place a served class (`._box_1ck5y_1`) is led back to
 * the rule that writes it (`.box`), whichever bundler named it.
 *
 * The bundler is asked wherever it can answer, never its names' look:
 *
 * - Vite, and what is built on it (Astro, Nuxt, SvelteKit), gives a script
 *   that imports the module its classes by name, each with what it is served
 *   as: the dev server's own answer for the module, whatever names it (the
 *   default, a project's `css.modules.generateScopedName`, Lightning CSS's
 *   pattern). `css.modules.localsConvention` may give a class under a name of
 *   its own (`my-box` as `myBox`), told by its letters.
 * - Next on webpack names a class by a function of its own, which is called.
 * - Turbopack names one in its own binary, by Lightning CSS's pattern
 *   `[name]__[hash]__[local]`, the file's stem with a dash for each dot: its
 *   class is what stands at the name's end, and is one the file writes.
 *
 * A module's names may change with its text (Vite's default hashes it), so
 * they are asked each time, and the page asks again where its sheet changed
 * ({@link servedNames}).
 */

import { createRequire } from "node:module";
import { basename, join } from "node:path";
import type { CssNode, CssParse } from "./css-source";
import { type Node, nameOf, nodeAt, nodesAt, scriptProgram } from "./source";

/** A sheet of a CSS Module, a file's own (`a.module.css`) or a Vue `<style module>`'s (`…&lang.module.css`), by what the page or the dev server calls it. */
const MODULE_SHEET = /\.module\.(?:css|pcss|postcss)(?:$|\?)/u;
export const isModuleSheet = (sheet: string): boolean =>
  MODULE_SHEET.test(sheet);

/** A class name in a selector, escaped as CSS writes it. */
const CLASS = /\.((?:\\.|[\w-])+)/gu;
const ESCAPE = /\\/gu;
const SHEET_SUFFIX = /\.(?:css|pcss|postcss)$/u;
const NOT_LETTER = /[^a-z0-9]/gu;
const HASH = /^[\w-]+$/u;

/** One module's classes by what they are served as. */
export interface ModuleNames {
  /** The class of the file served as `served`; null for a class of no name it gives. */
  local: (served: string) => string | null;
  /** Every class it gives, by what it is served as; empty for a bundler that says none ahead. */
  served: Record<string, string>;
}

/** Next's own name for a class on webpack (its `getCssModuleLocalIdent`): of the loader's place, the class and what its interpolation takes. */
type NextNames = (
  loader: { resourcePath: string; rootContext: string },
  ident: unknown,
  name: string,
  options: object
) => string;

/** Next's naming function, from the project's own install; null for a project with none. */
function nextNames(root: string): NextNames | null {
  try {
    const loaded = createRequire(join(root, "package.json"))(
      "next/dist/build/webpack/config/blocks/css/loaders/getCssModuleLocalIdent"
    ) as { getCssModuleLocalIdent?: NextNames };
    return loaded.getCssModuleLocalIdent ?? null;
  } catch {
    return null;
  }
}

/** Every class `text`'s selectors name, longest first: one that ends another's name is told from it. */
function classesOf(parse: CssParse, file: string, text: string): string[] {
  const found = new Set<string>();
  const visit = (node: CssNode): void => {
    for (const [, name = ""] of (node.selector ?? "").matchAll(CLASS)) {
      found.add(name.replace(ESCAPE, ""));
    }
    node.nodes?.forEach(visit);
  };
  visit(parse(text, { from: file }));
  return [...found].sort((a, b) => b.length - a.length);
}

/** A name's letters, by which `my-box` and `myBox` are one. */
const letters = (name: string): string =>
  name.toLowerCase().replace(NOT_LETTER, "");

/** A string literal's value. */
const stringOf = (node: Node | null): string | null =>
  typeof node?.value === "string" ? node.value : null;

/** The strings a module's top-level names are declared as. */
function stringsIn(body: readonly Node[]): Map<string, string> {
  const held = new Map<string, string>();
  for (const statement of body) {
    const declared =
      statement.type === "ExportNamedDeclaration"
        ? nodeAt(statement, "declaration")
        : statement;
    for (const one of declared ? nodesAt(declared, "declarations") : []) {
      const name = nameOf(nodeAt(one, "id"));
      const value = stringOf(nodeAt(one, "init"));
      if (name !== null && value !== null) {
        held.set(name, value);
      }
    }
  }
  return held;
}

/** The classes module code `code` gives a script by its default export: each by the name it is asked under, with what the element is given. */
function exportsOf(code: string): Map<string, string> {
  const body = nodesAt(scriptProgram(code, "module.js"), "body");
  const held = stringsIn(body);
  const given = body.find((one) => one.type === "ExportDefaultDeclaration");
  const out = new Map<string, string>();
  for (const one of nodesAt(
    nodeAt(given ?? null, "declaration") ?? { end: 0, start: 0, type: "" },
    "properties"
  )) {
    const key = nodeAt(one, "key");
    const value = nodeAt(one, "value");
    const name = nameOf(key) ?? stringOf(key);
    const served = stringOf(value) ?? held.get(nameOf(value) ?? "");
    if (name !== null && served !== undefined) {
      out.set(name, served);
    }
  }
  return out;
}

/** The classes of `locals` by what `given` serves each as: the first of its names, those it `composes` after it. One given under a name of its own is the class of the same letters, where one alone has them. */
function byServed(
  locals: readonly string[],
  given: ReadonlyMap<string, string>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, classes] of given) {
    const [served = ""] = classes.split(" ");
    const alike = locals.filter((one) => letters(one) === letters(name));
    const [only, more] = alike;
    const local =
      locals.includes(name) || more !== undefined
        ? locals.find((one) => one === name)
        : only;
    if (served && local !== undefined) {
      out[served] = local;
    }
  }
  return out;
}

/** What Turbopack serves as `served` of a file named `file`, among its classes `locals`. */
const turbopackLocal = (
  file: string,
  locals: readonly string[],
  served: string
): string | null => {
  const name = `${basename(file).replace(SHEET_SUFFIX, "").replaceAll(".", "-")}__`;
  return (
    locals.find((local) => {
      const end = `__${local}`;
      return (
        served.startsWith(name) &&
        served.endsWith(end) &&
        HASH.test(served.slice(name.length, served.length - end.length))
      );
    }) ?? null
  );
};

/** A module's text and the file it stands in. */
export interface ModuleText {
  file: string;
  text: string;
}

/** Each module's names as they were last told, of its text and what Vite served of it then. */
const told = new Map<
  string,
  { code: string | null; names: ModuleNames; text: string }
>();

/**
 * The names of the module `text` writes. `code` is what the project's Vite
 * serves of it; null on a stage with none, whose page another bundler builds.
 */
export function moduleNames(
  root: string,
  parse: CssParse,
  { file, text }: ModuleText,
  code: string | null
): ModuleNames {
  const had = told.get(file);
  if (had?.text === text && had.code === code) {
    return had.names;
  }
  const names = namesOf(root, parse, { file, text }, code);
  told.set(file, { code, names, text });
  return names;
}

function namesOf(
  root: string,
  parse: CssParse,
  { file, text }: ModuleText,
  code: string | null
): ModuleNames {
  const locals = classesOf(parse, file, text);
  if (code !== null) {
    const served = byServed(locals, exportsOf(code));
    return { served, local: (name) => served[name] ?? null };
  }
  const next = nextNames(root);
  const served = Object.fromEntries(
    next
      ? locals.map((local) => [
          next({ resourcePath: file, rootContext: root }, null, local, {}),
          local,
        ])
      : []
  );
  return {
    served,
    local: (name) => served[name] ?? turbopackLocal(file, locals, name),
  };
}

/** `selector` with each class `names` serves written as the module writes it; null where it names none of the module's. */
export function asLocal(selector: string, names: ModuleNames): string | null {
  let isNamed = false;
  const own = selector.replace(CLASS, (whole, name: string) => {
    const local = names.local(name.replace(ESCAPE, ""));
    isNamed ||= local !== null;
    return local === null ? whole : `.${local}`;
  });
  return isNamed ? own : null;
}
