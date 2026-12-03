/**
 * Every use of a variants function across the project (Tune's "Every use"
 * reach, click-to-tune-mechanics.md §5): the files that import it from the
 * file that declares it, and in each the tags whose attributes call it,
 * directly or through a binding of that call (`const chip =
 * $derived(chipVariants(…))`). Read from the files, not the dev server's
 * module graph, which holds only what a page has loaded.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { TuneStamp } from "@cawco/core/stage-tune";
import {
  attributesOf,
  type Code,
  childrenOf,
  type Node,
  nodesAt,
  type Reader,
  textOf,
} from "./source";

/** The folders no source is read from: installs, builds, tools' own. */
const SKIPPED = new Set([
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
const SOURCE = /\.(?:svelte|[cm]?[jt]sx?)$/u;
const IMPORT_FROM =
  /\bimport\s+(?:type\s+)?[\s\S]*?\bfrom\s*["']([^"']+)["']/gu;

/** Each source file under `dir`, with its modified time, read once per change. */
const kept = new Map<string, { mtime: number; text: string }>();
/** Cached list of source files under a project root; cleared on file add/change/unlink. */
const filesByRoot = new Map<string, string[]>();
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

function walkSources(dir: string, into: string[] = []): string[] {
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const { name } = entry;
      if (SKIPPED.has(name)) {
        continue;
      }
      const path = join(dir, name);
      if (entry.isDirectory()) {
        walkSources(path, into);
      } else if (entry.isFile() && SOURCE.test(name)) {
        into.push(path);
      }
    }
  } catch {
    return into;
  }
  return into;
}

function sourceFiles(root: string): string[] {
  let list = filesByRoot.get(root);
  if (!list) {
    list = walkSources(root);
    filesByRoot.set(root, list);
  }
  return list;
}

const textOfFile = (file: string): string => {
  const mtime = statSync(file).mtimeMs;
  const had = kept.get(file);
  if (had?.mtime === mtime) {
    return had.text;
  }
  const text = readFileSync(file, "utf8");
  kept.set(file, { mtime, text });
  return text;
};

async function fileImports(
  reader: Reader,
  one: string,
  text: string,
  target: string
): Promise<boolean> {
  const sources = [
    ...new Set([...text.matchAll(IMPORT_FROM)].map((match) => match[1] ?? "")),
  ];
  if (sources.length === 0) {
    return false;
  }
  const resolved = await Promise.all(
    sources.map((source) => reader.resolve(source, one))
  );
  return resolved.includes(target);
}

async function computeCallers(
  root: string,
  reader: Reader,
  file: string,
  name: string
): Promise<{ files: string[]; stamps: TuneStamp[] }> {
  const word = new RegExp(`\\b${name.replace(/[$]/gu, "\\$")}\\b`, "u");
  const candidates: { one: string; text: string }[] = [];
  for (const one of sourceFiles(root)) {
    if (one === file) {
      continue;
    }
    let text: string;
    try {
      text = textOfFile(one);
    } catch {
      continue;
    }
    if (word.test(text)) {
      candidates.push({ one, text });
    }
  }
  const matched = await Promise.all(
    candidates.map(async ({ one, text }) =>
      (await fileImports(reader, one, text, file)) ? one : null
    )
  );
  const stamps: TuneStamp[] = [];
  const files = new Set<string>();
  for (const one of matched) {
    if (!one) {
      continue;
    }
    files.add(relative(root, one));
    let code: Code;
    try {
      code = reader.read(one);
    } catch {
      continue;
    }
    for (const offset of tagsCalling(code, name)) {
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

/** The offsets of the tags in `code` whose attributes name `name`, or a top-level binding whose value does. */
function tagsCalling(code: Code, name: string): number[] {
  const names = new Set([name]);
  for (const program of code.programs) {
    for (const statement of nodesAt(program, "body")) {
      if (statement.type !== "VariableDeclaration") {
        continue;
      }
      for (const declarator of nodesAt(statement, "declarations")) {
        const id = declarator.id as Node;
        const init = declarator.init as Node | null;
        if (id.type === "Identifier" && init && mentions(code, init, name)) {
          names.add(id.name as string);
        }
      }
    }
  }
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
        [...names].some((each) => mentions(code, one, each))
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
  new RegExp(`(?<![\\w$])${name.replace(/[$]/gu, "\\$")}(?![\\w$])`, "u").test(
    textOf(code, node)
  );
