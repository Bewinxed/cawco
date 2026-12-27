/**
 * A rule the page serves from a sheet that names no file of the project (a
 * bundler's chunk: Next's `/_next/static/chunks/…css` on Turbopack and
 * webpack alike), found by what it is (Tune plan v3 §4.3, check C9): its
 * selector, the rules it nests in, its group rules and the declaration's
 * name, in the project's own stylesheets and CSS Modules. A CSS Module's
 * class is served under its bundler's name for it: Turbopack's
 * `<stem>-module__<hash>__<class>`, Next's webpack `<stem>_<class>__<hash>`,
 * each matched against that module's own file and class alone. Every match
 * is returned: one is the rule; several are places the person picks among;
 * none, no rule of the project's.
 */

import { type Dirent, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { STYLE_MODULE, STYLESHEET } from "@cawco/core/tune-files";
import {
  type Asked,
  type CssParse,
  declarationIn,
  type Found,
} from "./css-source";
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
/** A class name in a selector, escaped as CSS writes it. */
const CLASS = /\.((?:\\.|[\w-])+)/gu;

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

/** A served class's own name in module file `file`, by its bundler's naming of it; null where the class is none of that module's. */
function localOf(file: string, served: string): string | null {
  const stem = basename(file).replace(STYLE_MODULE, "");
  const turbopack = served.match(
    new RegExp(`^${escaped(stem)}-module__[\\w-]+?__([\\w-]+)$`, "u")
  );
  const webpack = served.match(
    new RegExp(`^${escaped(stem)}_([\\w-]+)__[\\w-]{5}$`, "u")
  );
  return turbopack?.[1] ?? webpack?.[1] ?? null;
}

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/gu;
const escaped = (text: string): string => text.replace(REGEX_SPECIAL, "\\$&");

/** `selector` with each class module `file` serves under its bundler's name written by its own; null where it names none of the module's. */
function inModule(file: string, selector: string): string | null {
  let named = false;
  const own = selector.replace(CLASS, (whole, name: string) => {
    const local = localOf(file, name.replaceAll("\\", ""));
    named ||= local !== null;
    return local === null ? whole : `.${local}`;
  });
  return named ? own : null;
}

/** The declarations of the project under `root` that `asked` names, each a rule of its own: a plain stylesheet's by its selector as served, a CSS Module's by its own class names. */
export function rulesMatching(
  parse: CssParse,
  root: string,
  asked: Asked
): Found[] {
  const found: Found[] = [];
  for (const file of stylesheetsIn(root)) {
    const module = STYLE_MODULE.test(file);
    const selector = module ? inModule(file, asked.selector) : asked.selector;
    const nested = asked.nested.map((rule) =>
      module ? (inModule(file, rule) ?? rule) : rule
    );
    if (selector === null) {
      continue;
    }
    let text: string;
    try {
      text = sourceText(file);
    } catch {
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
