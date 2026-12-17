/**
 * The components a source file renders, read from its text alone: no
 * install, no dev server, nothing written (design-map.ts). Its imports are
 * read by pattern from its scripts, resolved by Bun's own resolver (a
 * package.json's `imports`, a tsconfig's `paths`, `.js` written for `.ts`)
 * with SvelteKit's `$lib` and Nuxt's `~`/`@` where the generated config that
 * declares them isn't there, and followed through barrels (`index.ts`
 * re-exporting `default as Button`) to the component file behind each name.
 * A namespace import (`* as Dialog`) counts each member its markup names
 * (`<Dialog.Content>`).
 */

import { dirname, join, relative, sep } from "node:path";
import { PACKAGE_TREES } from "../package-trees";

/** A component file: Svelte, Vue, JSX or TSX. */
export const COMPONENT_FILE = /\.(?:svelte|vue|[jt]sx)$/u;
/** A file a single-file component's scripts sit in. */
const SINGLE_FILE = /\.(?:svelte|vue)$/u;
const SCRIPT = /<script\b[^>]*>([\s\S]*?)<\/script>/gu;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//gu;
const LINE_COMMENT = /^\s*\/\/.*$/gmu;
const IMPORT =
  /\bimport\s+(type\s+)?([\w$*{}\s,]+?)\s+from\s*(["'])([^"']+)\3/gu;
const DYNAMIC_IMPORT = /\bimport\(\s*(["'])([^"']+)\1\s*\)/gu;
const EXPORT_FROM =
  /\bexport\s+(type\s+)?(\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s*(["'])([^"']+)\3/gu;
const EXPORT_LOCAL = /\bexport\s*\{([^}]*)\}(?!\s*from)/gu;
const EXPORT_DEFAULT = /\bexport\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/gmu;
const NAMESPACE = /^\*\s+as\s+([\w$]+)$/u;
const SPECIFIER = /^(type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?$/u;
const IDENTIFIER = /^[\w$]+$/u;
const BRACES = /[{}]/gu;

/** An import of a file: its source as written, and the names it binds. */
interface Import {
  /** Local name by the name imported (`default` for a default import). */
  named: Map<string, string>;
  namespace: string | null;
  source: string;
}

/** A file's text as its scripts hold it: a single-file component's script blocks, any other file whole; comments out. */
export const scriptOf = (file: string, text: string): string =>
  (SINGLE_FILE.test(file)
    ? [...text.matchAll(SCRIPT)].map((one) => one[1] ?? "").join("\n")
    : text
  )
    .replace(BLOCK_COMMENT, "")
    .replace(LINE_COMMENT, "");

/** `{ a, b as c, type D }` read as each value name and the local it binds; types left out. */
const specifiers = (braced: string): [imported: string, local: string][] =>
  braced
    .replace(BRACES, "")
    .split(",")
    .map((one) => SPECIFIER.exec(one.trim()))
    .flatMap((match) =>
      match && !match[1] && match[2]
        ? [[match[2], match[3] ?? match[2]] as [string, string]]
        : []
    );

/** An import clause (`Card, { Row as Line }`, `* as Dialog`) read as the names it binds. */
function clauseOf(clause: string): Omit<Import, "source"> {
  const named = new Map<string, string>();
  let namespace: string | null = null;
  const brace = clause.indexOf("{");
  const head = brace === -1 ? clause : clause.slice(0, brace);
  for (const part of head.split(",").map((one) => one.trim())) {
    const space = NAMESPACE.exec(part)?.[1];
    if (space) {
      namespace = space;
    } else if (IDENTIFIER.test(part)) {
      named.set("default", part);
    }
  }
  if (brace !== -1) {
    for (const [imported, local] of specifiers(clause.slice(brace))) {
      named.set(imported, local);
    }
  }
  return { named, namespace };
}

/** Each value import of `script` (type-only imports left out), dynamic ones as a default with no local. */
export const importsOf = (script: string): Import[] => [
  ...[...script.matchAll(IMPORT)].flatMap(
    ([, type, clause = "", , source = ""]) =>
      type ? [] : [{ source, ...clauseOf(clause.trim()) }]
  ),
  ...[...script.matchAll(DYNAMIC_IMPORT)].map(([, , source = ""]) => ({
    source,
    named: new Map<string, string>(),
    namespace: null,
  })),
];

/** Where an exported name comes from: the source written and the name it has there. */
interface From {
  imported: string;
  source: string;
}

/** What a script module exports: each name by where it comes from, and the modules it re-exports whole. */
interface Exports {
  named: Map<string, From>;
  stars: string[];
}

/** The exports of script module `script` that come from another file. */
export function exportsOf(script: string): Exports {
  const named = new Map<string, From>();
  const stars: string[] = [];
  const locals = new Map<string, From>(
    importsOf(script).flatMap((one) =>
      [...one.named].map(
        ([imported, local]) =>
          [local, { imported, source: one.source }] as [string, From]
      )
    )
  );
  for (const [, type, what = "", , source = ""] of script.matchAll(
    EXPORT_FROM
  )) {
    if (type) {
      continue;
    }
    if (what === "*") {
      stars.push(source);
    }
    for (const [imported, exported] of what.startsWith("{")
      ? specifiers(what)
      : []) {
      named.set(exported, { imported, source });
    }
  }
  const exportedLocals = [...script.matchAll(EXPORT_LOCAL)].flatMap(
    ([, braced = ""]) => specifiers(braced)
  );
  const defaults = [...script.matchAll(EXPORT_DEFAULT)].map(
    ([, local = ""]): [string, string] => [local, "default"]
  );
  for (const [local, exported] of [...exportedLocals, ...defaults]) {
    const from = locals.get(local);
    if (from) {
      named.set(exported, from);
    }
  }
  return { named, stars };
}

/** The framework conventions an alias comes from where its generated config isn't written (a SvelteKit project before `svelte-kit sync`). */
export interface Aliases {
  /** Alias prefix (`$lib`) by the folder it stands for, absolute. */
  readonly prefixes: [string, string][];
}

/** A toolchain root's framework aliases: SvelteKit's `$lib`, Nuxt's `~`, `@`, `~~` and `@@`. */
export function aliasesOf(
  root: string,
  framework: { nuxt: boolean; sveltekit: boolean },
  source: string
): Aliases {
  const prefixes: [string, string][] = [];
  if (framework.sveltekit) {
    prefixes.push(["$lib", join(root, "src", "lib")]);
  }
  if (framework.nuxt) {
    prefixes.push(["~~", root], ["@@", root], ["~", source], ["@", source]);
  }
  return { prefixes };
}

const inPackageTree = (file: string): boolean =>
  file.split(sep).some((part) => PACKAGE_TREES.has(part));

/**
 * Resolves imports inside one toolchain root, each asked once: Bun's
 * resolver first, then the root's framework aliases. Null for what resolves
 * outside the root, into a package tree, or to nothing.
 */
export function resolverOf(root: string, aliases: Aliases) {
  const kept = new Map<string, string | null>();
  const inRoot = (file: string | null): string | null =>
    file &&
    !relative(root, file).startsWith("..") &&
    !inPackageTree(relative(root, file))
      ? file
      : null;
  // Bun resolves a relative import from a folder: a file as the parent fails it.
  const bun = (source: string, from: string): string | null => {
    try {
      return Bun.resolveSync(source, from);
    } catch {
      return null;
    }
  };
  return (source: string, importer: string): string | null => {
    const from = dirname(importer);
    const key = `${from}\0${source}`;
    const had = kept.get(key);
    if (had !== undefined) {
      return had;
    }
    let found = bun(source, from);
    if (!found) {
      const alias = aliases.prefixes.find(
        ([prefix]) => source === prefix || source.startsWith(`${prefix}/`)
      );
      if (alias) {
        found = bun(join(alias[1], source.slice(alias[0].length)), from);
      }
    }
    const file = inRoot(found);
    kept.set(key, file);
    return file;
  };
}

/** A file's first line that names `tag` as an element (`<Button`, `<Dialog.Content`), 1-based; null when its markup never does. */
export function lineOfTag(text: string, tag: string): number | null {
  const escaped = tag.replace(/[.$]/gu, (char) => `\\${char}`);
  const at = new RegExp(`<${escaped}(?=[\\s/>])`, "u").exec(text)?.index;
  return at === undefined ? null : text.slice(0, at).split("\n").length;
}

/** `MyButton` as a Vue template may write it: `my-button`. */
export const kebab = (name: string): string =>
  name.replace(/([a-z0-9])([A-Z])/gu, "$1-$2").toLowerCase();
