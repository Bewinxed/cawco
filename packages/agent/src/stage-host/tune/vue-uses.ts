/**
 * Where a Vue component is used (Tune plan v3 §4.1's Vue row). The page
 * reads each use off the component's instance: the file whose template
 * wrote it, the component's own file, and what its tag gives it, with no
 * line, since the stamp leaves a component's tag unstamped and Vue keeps no
 * place for it. Here it is found in that file: of the tags the compiler
 * resolves to the component's file, through the script's import of it, else
 * by the name Vue or Nuxt registers it under (an auto-import:
 * `components/base/Card.vue` is `<BaseCard>` or `<Card>`), the one that
 * gives those props, and as text those texts. A library component
 * (RouterLink, NuxtLink) is named by its name, and found as a tag written
 * as that name. Where several give them, each is said with the element it
 * stands in, by which the page tells which it is (preview overlay
 * tune-choose.ts `vuePlaceOf`); where that can't, nothing is written at a
 * place it can't tell apart.
 */

import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import type { TuneMayBe, TuneStamp, TuneUnlined } from "@cawco/core/stage-tune";
import {
  type Code,
  childrenOf,
  type Node,
  nameOf,
  nodeAt,
  nodesAt,
  type Reader,
  type TagGives,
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

/** Where a tag of a Vue template stands (core `TuneMayBe`): in no other (`isRoot`), what its own component's use gives falls through to it. */
interface Standing {
  isRoot: boolean;
  moves: boolean;
  repeats: boolean;
  within: Node | null;
}

/** A component's tag in a Vue template (vue.ts `Component`), and where it stands. */
interface Tag extends Standing {
  node: Node;
}

/** Vue's own tags that mount what they hold with no component of theirs: one that may put it elsewhere, and one that leaves it where it stands. */
const TELEPORT = /^teleport$/iu;
const SUSPENSE = /^suspense$/iu;

/** Every component tag of a Vue template. */
function componentTags(
  node: Node,
  at: Standing = { isRoot: true, moves: false, repeats: false, within: null },
  out: Tag[] = []
): Tag[] {
  const isPlain = node.type === "RegularElement";
  const isComponent = node.type === "Component";
  if (isComponent) {
    out.push({ ...at, node });
  }
  let inside = at;
  if (isPlain) {
    inside = { isRoot: false, moves: false, repeats: false, within: node };
  } else if (isComponent && !SUSPENSE.test(nameOf(node) ?? "")) {
    const moves = TELEPORT.test(nameOf(node) ?? "");
    inside = { isRoot: false, moves, repeats: false, within: null };
  } else if (node.type === "EachBlock") {
    // What a block, a `<template>` or a slot's own content holds stands where that does.
    inside = { ...at, repeats: true };
  }
  for (const child of childrenOf(node)) {
    componentTags(child, inside, out);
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

/** A tag that draws whatever component it is bound to (`<component :is="…">`). */
const DYNAMIC = /^component$/iu;

/** What Vue keeps among a use's props that its tag doesn't give the component by name: a model's modifiers, a handler, and what a build puts on every tag (`data-v-…`: a scoped style's, vite-plugin-vue-inspector's). */
const NO_PROP = /^(?:on[A-Z].*|\w*Modifiers|dataV[A-Z\d].*)$/u;

const SPACES = /\s+/u;
/** Two texts given for prop `name`, compared as Vue hands them on: a class by its names. */
const sameText = (name: string, a: string, b: string): boolean =>
  name === "class"
    ? a.split(SPACES).filter(Boolean).join(" ") ===
      b.split(SPACES).filter(Boolean).join(" ")
    : a === b;

/** Whether tag `one` gives what the use asked of is given: each prop it names, no other but where it may (one it spreads, or, at its component's root, one that falls through), and as text the same. */
function gives({ isRoot, node }: Tag, { fixed, props }: VueUse): boolean {
  const { fixed: texts, names, open } = node.gives as TagGives;
  const given = new Set(props.filter((one) => !NO_PROP.test(one)));
  const named = new Set(names.filter((one) => !NO_PROP.test(one)));
  return (
    [...named].every((name) => given.has(name)) &&
    (open || isRoot || [...given].every((name) => named.has(name))) &&
    (fixed === undefined ||
      Object.entries(texts).every(
        ([name, text]) =>
          fixed[name] !== undefined && sameText(name, text, fixed[name])
      ))
  );
}

/** A Vue component's use as the page reads it (core stage-tune `TuneUnlined`). */
type VueUse = NonNullable<TuneUnlined["use"]>;

/** The tag of a Vue component's use, from the root; each where several give what it is given, or the one may draw any component; null where its file has none. */
export async function vueUsePlaced(
  root: string,
  use: VueUse,
  reader: Reader
): Promise<TuneStamp | TuneMayBe[] | null> {
  const file = absolute(root, use.file);
  const isNamed = byName(use.component);
  const component = isNamed ? use.component : absolute(root, use.component);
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
  const tags: Tag[] = [];
  for (const tag of componentTags(code.fragment)) {
    const { node } = tag;
    const isUse =
      DYNAMIC.test(nameOf(node) ?? "") ||
      (isNamed
        ? usesLibrary(node, component, imports)
        : await usesFile(code, node, component, imports, reader));
    if (isUse && gives(tag, use)) {
      tags.push(tag);
    }
  }
  const placeOf = ({ start }: Node): TuneStamp => {
    const before = code.text.slice(0, start).split("\n");
    return {
      file: relative(root, file).split(sep).join("/"),
      line: before.length,
      column: (before.at(-1)?.length ?? 0) + 1,
    };
  };
  const [only, ...others] = tags;
  if (!only) {
    return null;
  }
  return others.length === 0 && !DYNAMIC.test(nameOf(only.node) ?? "")
    ? placeOf(only.node)
    : tags.map(({ moves, node, repeats, within }) => ({
        moves,
        place: placeOf(node),
        repeats,
        within: within && placeOf(within),
      }));
}
