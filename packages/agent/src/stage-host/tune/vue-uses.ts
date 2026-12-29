/**
 * A Vue element's use sites (Tune plan v3 §4.1's Vue row). The page reads
 * each from the component instances it stands in (`__vueParentComponent`):
 * the file that uses the component and the component's own file, with no
 * line, since the stamp leaves a component's tag unstamped and Vue keeps
 * no place for it. Here each is found in that file: the one tag the
 * compiler resolves to a component that is the component's file, through
 * the script's import of it, else by the name Vue or Nuxt registers it
 * under (an auto-import: `components/base/Card.vue` is `<BaseCard>` or
 * `<Card>`). A library component (RouterLink, NuxtLink) is named by its
 * name, and found as a tag written as that name. A file with no such tag,
 * or with several, gives no use site: nothing is written at a place the
 * page can't tell apart.
 */

import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import type { TuneCall } from "@cawco/core/stage-tune";
import { vueUnplaced } from "../place-confirm";
import {
  type Code,
  childrenOf,
  type Node,
  nameOf,
  nodeAt,
  nodesAt,
  type Reader,
} from "./source";

const HYPHEN_LETTER = /-(\w)/gu;
const VUE_FILE = /\.vue$/u;
/** Nuxt's prefix for a component loaded when it first renders. */
const LAZY = /^Lazy/u;

/** A tag's or a file's name as Vue registers it: PascalCase (`my-button`, `MyButton` and `myButton` alike). */
const pascal = (name: string): string => {
  const camel = name.replace(HYPHEN_LETTER, (_, letter: string) =>
    letter.toUpperCase()
  );
  return camel.charAt(0).toUpperCase() + camel.slice(1);
};

/** Every component tag of a Vue template (vue.ts `Component`). */
function componentTags(node: Node, out: Node[] = []): Node[] {
  if (node.type === "Component") {
    out.push(node);
  }
  for (const child of childrenOf(node)) {
    componentTags(child, out);
  }
  return out;
}

/** The import source of each name a file's scripts import as a default (`import Card from "./Card.vue"`). */
function defaultImports(code: Code): Map<string, string> {
  const out = new Map<string, string>();
  for (const statement of code.programs.flatMap((one) =>
    nodesAt(one, "body")
  )) {
    if (statement.type !== "ImportDeclaration") {
      continue;
    }
    const source = nodeAt(statement, "source")?.value;
    for (const specifier of nodesAt(statement, "specifiers")) {
      const local = nameOf(nodeAt(specifier, "local"));
      if (
        typeof source === "string" &&
        local &&
        specifier.type === "ImportDefaultSpecifier"
      ) {
        out.set(local, source);
      }
    }
  }
  return out;
}

/** Whether a template tag with no binding in its file's scripts (`<BaseCard>`, `<base-card>`, `<LazyBaseCard>`) is the auto-import of the component written in `file`. */
export const autoImports = (file: string, tag: string): boolean =>
  registeredNames(file).has(pascal(tag).replace(LAZY, ""));

/** The names an auto-import registers a component file under: its own, and with the folders below `components/` before it (Nuxt's). */
export function registeredNames(file: string): Set<string> {
  const own = pascal(basename(file).replace(VUE_FILE, ""));
  const names = new Set([own]);
  const parts = dirname(file).split(sep);
  const at = parts.lastIndexOf("components");
  if (at !== -1) {
    const prefix = parts
      .slice(at + 1)
      .map(pascal)
      .join("");
    names.add(`${prefix}${own}`);
  }
  return names;
}

/** Whether `tag` in `code` uses the component written in `component` (absolute). */
async function usesFile(
  code: Code,
  tag: Node,
  component: string,
  imports: Map<string, string>,
  reader: Reader
): Promise<boolean> {
  const name =
    typeof tag.resolves === "string" ? tag.resolves : (nameOf(tag) ?? "");
  const source = imports.get(name);
  if (source !== undefined) {
    return (await reader.resolve(source, code.file)) === component;
  }
  return autoImports(component, nameOf(tag) ?? "");
}

/** Whether a use site names its component by name, a library's (`RouterLink`), not by a project file. */
const byName = (component: string): boolean =>
  !(component.includes("/") || VUE_FILE.test(component));

/** Whether `tag` uses the library component registered as `name`: a tag no default import of the file binds, written as that name (`<RouterLink>`, `<router-link>`). */
function usesLibrary(
  tag: Node,
  name: string,
  imports: Map<string, string>
): boolean {
  const written = nameOf(tag) ?? "";
  const bound = typeof tag.resolves === "string" ? tag.resolves : written;
  return !imports.has(bound) && pascal(written) === pascal(name);
}

/** `file` absolute under `root`. */
const absolute = (root: string, file: string): string =>
  isAbsolute(file) ? file : resolve(root, file);

/** `call`'s one tag in its file, placed; null where the file has none or several. */
async function placed(
  root: string,
  call: TuneCall,
  reader: Reader
): Promise<TuneCall | null> {
  const file = absolute(root, call.file);
  const named = byName(call.component);
  const component = named ? call.component : absolute(root, call.component);
  let code: Code;
  try {
    code = reader.read(file);
  } catch {
    return null;
  }
  if (!code.fragment) {
    return null;
  }
  const imports = defaultImports(code);
  const tags: Node[] = [];
  for (const tag of componentTags(code.fragment)) {
    if (
      named
        ? usesLibrary(tag, component, imports)
        : await usesFile(code, tag, component, imports, reader)
    ) {
      tags.push(tag);
    }
  }
  const [only] = tags;
  if (!only || tags.length > 1) {
    return null;
  }
  const before = code.text.slice(0, only.start).split("\n");
  return {
    file: relative(root, file).split(sep).join("/"),
    line: before.length,
    column: (before.at(-1)?.length ?? 0) + 1,
    component: nameOf(only) ?? call.component,
  };
}

/** `calls` with each Vue use site the page named by its file alone placed at its one tag, or left out. */
export async function placedVueCalls(
  root: string,
  calls: TuneCall[],
  reader: Reader
): Promise<TuneCall[]> {
  const out: TuneCall[] = [];
  for (const call of calls) {
    if (!vueUnplaced(call)) {
      out.push(call);
      continue;
    }
    const one = await placed(root, call, reader);
    if (one) {
      out.push(one);
    }
  }
  return out;
}
