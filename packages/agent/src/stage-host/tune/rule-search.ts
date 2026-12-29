/**
 * A rule the page serves from a sheet that names no file of the project (a
 * bundler's chunk: Next's `/_next/static/chunks/…css` on Turbopack and
 * webpack alike), found by what it is (Tune plan v3 §4.3, check C9): its
 * selector, the rules it nests in, its group rules and the declaration's
 * name, in the project's own stylesheets and CSS Modules. A CSS Module's
 * class is served under its bundler's name for it, and led back to that
 * module's own (module-names.ts). Every match is returned: one is the rule;
 * several are places the person picks among; none, no rule of the project's.
 */

import { type Dirent, readdirSync } from "node:fs";
import { join } from "node:path";
import { STYLE_MODULE, STYLESHEET } from "@cawco/core/tune-files";
import {
  type Asked,
  type CssParse,
  declarationIn,
  type Found,
} from "./css-source";
import { asLocal, moduleNames } from "./module-names";
import { sourceText } from "./text";

/** Folders a project's own stylesheets are never in: its packages, builds and tools' own. */
export const SKIPPED = new Set([
  "node_modules",
  ".git",
  ".next",
  ".cawco",
  ".turbo",
  ".svelte-kit",
  "dist",
  "build",
  "out",
  "coverage",
]);

/** Every stylesheet under `dir` (a CSS Module among them), outside {@link SKIPPED}. */
export function stylesheetsIn(dir: string, out: string[] = []): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) {
        stylesheetsIn(join(dir, entry.name), out);
      }
    } else if (STYLESHEET.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

/** The declarations of the project under `root` that `asked` names, each a rule of its own: a plain stylesheet's by its selector as served, a CSS Module's by its own class names. */
export function rulesMatching(
  parse: CssParse,
  root: string,
  asked: Asked
): Found[] {
  const found: Found[] = [];
  for (const file of stylesheetsIn(root)) {
    let text: string;
    try {
      text = sourceText(file);
    } catch {
      continue;
    }
    const names = STYLE_MODULE.test(file)
      ? moduleNames(root, parse, { file, text }, null)
      : null;
    const selector = names ? asLocal(asked.selector, names) : asked.selector;
    const nested = asked.nested.map((rule) =>
      names ? (asLocal(rule, names) ?? rule) : rule
    );
    if (selector === null) {
      continue;
    }
    const one = declarationIn(parse, file, text, text, 0, {
      ...asked,
      selector,
      nested,
    });
    if (one) {
      found.push(one);
    }
  }
  return found;
}
