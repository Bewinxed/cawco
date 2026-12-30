/**
 * Every use of a variants function across the project (Tune's "Every use"
 * reach, click-to-tune-mechanics.md §5): the files that import it from the
 * file that declares it, and in each the tags whose attributes call it,
 * directly or through a binding of that call (`const chip =
 * $derived(chipVariants(…))`). Read from the files, not the dev server's
 * module graph, which holds only what a page has loaded.
 */

import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { TuneStamp } from "@cawco/core/stage-tune";
import { UI_MOCKS_DIR } from "@cawco/core/ui-mocks";
import { HTML_FILE } from "@cawco/preview/html-places";
import {
  attributesOf,
  type Code,
  childrenOf,
  type Node,
  nameOf,
  nodeAt,
  nodesAt,
  type Reader,
  resolveExport,
  textOf,
} from "./source";
import { sourceText } from "./text";

/** The folders no source is read from: installs, builds, tools' own; in CawCo's, the project's mock files are read ({@link walkFiles}). */
export const SKIPPED: ReadonlySet<string> = new Set([
  "node_modules",
  ".git",
  ".svelte-kit",
  ".cawco",
  ".vite",
  "dist",
  "build",
  ".output",
  ".nuxt",
  ".next",
  "coverage",
]);
const SOURCE = /\.(?:svelte|vue|astro|[cm]?[jt]sx?)$/u;

/** Each source file under `dir`, with its modified time, read once per change. */
const kept = new Map<string, { mtime: number; text: string }>();
/** Cached lists of the files under a project root, by what names them; cleared on file add/change/unlink. */
const filesByRoot = new Map<RegExp, Map<string, string[]>>();
/** Cached (and in-flight) callersOf lookups keyed by root, file, and variants name. */
const callersByKey = new Map<
  string,
  Promise<{ files: string[]; stamps: TuneStamp[] }>
>();

/** Invalidates cached source file lists and callers lookups when a source file moves or changes. */
export function forgetCallers(file?: string): void {
  callersByKey.clear();
  filesByRoot.clear();
  if (file) {
    kept.delete(file);
  } else {
    kept.clear();
  }
}

/** Every file under `dir` whose name `named` matches, outside {@link SKIPPED}. */
export function walkFiles(
  dir: string,
  named: RegExp,
  into: string[] = []
): string[] {
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const { name } = entry;
      if (name === ".cawco") {
        walkFiles(join(dir, UI_MOCKS_DIR), named, into);
      }
      if (SKIPPED.has(name)) {
        continue;
      }
      const path = join(dir, name);
      if (entry.isDirectory()) {
        walkFiles(path, named, into);
      } else if (entry.isFile() && named.test(name)) {
        into.push(path);
      }
    }
  } catch {
    return into;
  }
  return into;
}

/** Every file under `root` whose name `named` matches, listed once until one comes, goes or changes. */
function filesNamed(root: string, named: RegExp): string[] {
  const lists = filesByRoot.get(named) ?? new Map<string, string[]>();
  filesByRoot.set(named, lists);
  const list = lists.get(root) ?? walkFiles(root, named);
  lists.set(root, list);
  return list;
}

/** Every source file under `root`. */
export const sourceFiles = (root: string): string[] => filesNamed(root, SOURCE);

/** Every page and template under `root` whose markup is HTML. */
export const templateFiles = (root: string): string[] =>
  filesNamed(root, HTML_FILE);

/** A source file's text, read once per change. */
export const textOfFile = (file: string): string => {
  const mtime = statSync(file).mtimeMs;
  const had = kept.get(file);
  if (had?.mtime === mtime) {
    return had.text;
  }
  const text = sourceText(file);
  kept.set(file, { mtime, text });
  return text;
};

/** The name `specifier` imports and the one it is read by here, where that is one of `names`; null otherwise. */
function matchingImport(
  specifier: Node,
  names: ReadonlySet<string>
): { imported: string; local: string } | null {
  if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") {
    return null;
  }
  const imported = nodeAt(specifier, "imported");
  const importedName =
    nameOf(imported) ??
    (typeof imported?.value === "string" ? imported.value : null);
  const local = nameOf(nodeAt(specifier, "local"));
  return importedName && local && names.has(importedName)
    ? { imported: importedName, local }
    : null;
}

/** Whether `name` of `source`, imported from `importer`, is `(targetFile, targetName)`, directly or through a barrel's re-export. */
async function resolvesToExport(
  reader: Reader,
  {
    importer,
    name,
    source,
  }: { importer: string; name: string; source: string },
  targetFile: string,
  targetName: string
): Promise<boolean> {
  const resolved = await reader.resolve(source, importer).catch(() => null);
  if (!resolved) {
    return false;
  }
  if (resolved === targetFile) {
    return true;
  }
  if (resolved.includes("/node_modules/")) {
    return false;
  }
  return await exportsAs(reader, resolved, name, targetFile, targetName);
}

/** The local identifier `code` imports `targetName` from `targetFile` under, by one of the names it is exported by (directly or through a barrel re-export); null if it does not import it. */
async function importedAs(
  reader: Reader,
  code: Code,
  targetFile: string,
  targetName: string,
  names: ReadonlySet<string>
): Promise<string | null> {
  const imports = code.programs
    .flatMap((program) => nodesAt(program, "body"))
    .filter(
      (stmt) => stmt.type === "ImportDeclaration" && stmt.importKind !== "type"
    );
  for (const statement of imports) {
    const source = nodeAt(statement, "source");
    if (typeof source?.value !== "string") {
      continue;
    }
    const found = nodesAt(statement, "specifiers")
      .map((spec) => matchingImport(spec, names))
      .find((one) => one !== null);
    if (
      found &&
      (await resolvesToExport(
        reader,
        { importer: code.file, name: found.imported, source: source.value },
        targetFile,
        targetName
      ))
    ) {
      return found.local;
    }
  }
  return null;
}

/** Any of `names`, as a word of a file's text. */
const wordOf = (names: Iterable<string>): RegExp =>
  new RegExp(
    `\\b(?:${[...names].map((one) => one.replace(/[$]/gu, "\\$")).join("|")})\\b`,
    "u"
  );

/** Every name the project exports `name` of `file` by: its own, and each a module renames it to (`export { buttonVariants as look } from …`). */
async function exportedNames(
  root: string,
  reader: Reader,
  file: string,
  name: string
): Promise<Set<string>> {
  const names = new Set([name]);
  for (let had = 0; had < names.size;) {
    had = names.size;
    const said = [...names].map((one) => one.replace(/[$]/gu, "\\$")).join("|");
    const renames = new RegExp(
      `(?<![\\w$])(?:${said})\\s+as\\s+([\\w$]+)`,
      "gu"
    );
    for (const one of sourceFiles(root)) {
      for (const [, renamed] of textOr(one).matchAll(renames)) {
        if (!renamed || names.has(renamed)) {
          continue;
        }
        if (await exportsAs(reader, one, renamed, file, name)) {
          names.add(renamed);
        }
      }
    }
  }
  return names;
}

/** Whether module `module`'s export `as` is binding `name` of `file`. */
async function exportsAs(
  reader: Reader,
  module: string,
  as: string,
  file: string,
  name: string
): Promise<boolean> {
  try {
    const hit = await resolveExport(reader, reader.read(module), as);
    return hit?.code.file === file && hit.name === name;
  } catch {
    return false;
  }
}

/** A source file's text; none for one that can't be read. */
const textOr = (file: string): string => {
  try {
    return textOfFile(file);
  } catch {
    return "";
  }
};

async function computeCallers(
  root: string,
  reader: Reader,
  file: string,
  name: string
): Promise<{ files: string[]; stamps: TuneStamp[] }> {
  const names = await exportedNames(root, reader, file, name);
  const word = wordOf(names);
  const candidates: string[] = [];
  for (const one of sourceFiles(root)) {
    if (one === file) {
      continue;
    }
    if (word.test(textOr(one))) {
      candidates.push(one);
    }
  }
  const external = await Promise.all(
    candidates.map(async (one) => {
      let code: Code;
      try {
        code = reader.read(one);
      } catch {
        return null;
      }
      const local = await importedAs(reader, code, file, name, names);
      return local ? { code, local, one, self: false } : null;
    })
  );
  const callers: { code: Code; local: string; one: string; self: boolean }[] =
    [];
  try {
    callers.push({
      code: reader.read(file),
      local: name,
      one: file,
      self: true,
    });
  } catch {
    // Unreadable defining file: external callers only.
  }
  for (const entry of external) {
    if (entry) {
      callers.push(entry);
    }
  }
  const stamps: TuneStamp[] = [];
  const files = new Set<string>();
  for (const { code, local, one, self } of callers) {
    const offsets = tagsCalling(code, local);
    if (!self || offsets.length > 0) {
      files.add(relative(root, one));
    }
    for (const offset of offsets) {
      const before = code.text.slice(0, offset).split("\n");
      stamps.push({
        file: relative(root, one),
        line: before.length,
        column: (before.at(-1)?.length ?? 0) + 1,
      });
    }
  }
  return { files: [...files], stamps };
}

/** The uses of variants function `name`, declared in `file`: their tags' stamps (from `root`) and their files. */
export function callersOf(
  root: string,
  reader: Reader,
  file: string,
  name: string
): Promise<{ files: string[]; stamps: TuneStamp[] }> {
  const key = `${root}\0${file}\0${name}`;
  let pending = callersByKey.get(key);
  if (!pending) {
    pending = computeCallers(root, reader, file, name).catch((err) => {
      callersByKey.delete(key);
      throw err;
    });
    callersByKey.set(key, pending);
  }
  return pending;
}

/** The names a declarator's target binds: an identifier's, or each of a destructuring's (`const { root, item: itemLook } = railVariants()`). */
function boundNames(id: Node | null): string[] {
  if (id?.type === "Identifier") {
    const name = nameOf(id);
    return name ? [name] : [];
  }
  if (id?.type === "ObjectPattern") {
    return nodesAt(id, "properties").flatMap((property) =>
      boundNames(
        property.type === "RestElement"
          ? nodeAt(property, "argument")
          : nodeAt(property, "value")
      )
    );
  }
  if (id?.type === "ArrayPattern") {
    return nodesAt(id, "elements").flatMap((one) => boundNames(one));
  }
  if (id?.type === "AssignmentPattern") {
    return boundNames(nodeAt(id, "left"));
  }
  return [];
}

/** Top-level variable bindings derived directly or transitively from `name`. */
function derivedBindings(code: Code, name: string): Set<string> {
  const names = new Set([name]);
  const declarators = code.programs.flatMap((program) =>
    nodesAt(program, "body").flatMap((statement) => {
      const decl =
        statement.type === "ExportNamedDeclaration"
          ? nodeAt(statement, "declaration")
          : statement;
      return decl?.type === "VariableDeclaration"
        ? nodesAt(decl, "declarations")
        : [];
    })
  );
  let grew = true;
  while (grew) {
    grew = false;
    for (const declarator of declarators) {
      const init = nodeAt(declarator, "init");
      const fresh = boundNames(nodeAt(declarator, "id")).filter(
        (local) => !names.has(local)
      );
      if (
        fresh.length > 0 &&
        init &&
        [...names].some((each) => mentions(code, init, each))
      ) {
        for (const local of fresh) {
          names.add(local);
        }
        grew = true;
      }
    }
  }
  return names;
}

/**
 * The offsets of the tags in `code` whose attributes name `name`, or any
 * top-level binding derived from it; and of each `{@render}` handing one
 * of those to a snippet (`{@render child({ props: buttonProps })}`): every
 * element a use site's snippet draws with what it is handed takes the
 * class from there, and the page names that render as each one's place
 * (Svelte's dev frames, preview overlay tune.ts `lineKeysAt`). A Vue
 * `<slot>` hands its attributes on so too.
 */
function tagsCalling(code: Code, name: string): number[] {
  const names = [...derivedBindings(code, name)];
  const roots = code.fragment ? [code.fragment] : code.programs;
  const offsets: number[] = [];
  const visit = (node: Node) => {
    const tag =
      node.type === "RegularElement" ||
      node.type === "SvelteElement" ||
      node.type === "Component" ||
      node.type === "JSXOpeningElement";
    if (
      tag &&
      attributesOf(node).some((one) =>
        names.some((each) => mentions(code, one, each))
      )
    ) {
      offsets.push(node.start);
    }
    const hands = node.type === "RenderTag" ? [node] : [];
    if (
      [...hands, ...(node.type === "SlotTag" ? attributesOf(node) : [])].some(
        (one) => names.some((each) => mentions(code, one, each))
      )
    ) {
      offsets.push(node.start);
    }
    for (const child of childrenOf(node)) {
      visit(child);
    }
  };
  for (const root of roots) {
    visit(root);
  }
  return offsets;
}

/** Whether `node`'s text names identifier `name`. */
const mentions = (code: Code, node: Node, name: string): boolean =>
  new RegExp(
    `(?<![\\w$-])${name.replace(/[$]/gu, "\\$")}(?![\\w$-])`,
    "u"
  ).test(textOf(code, node));
