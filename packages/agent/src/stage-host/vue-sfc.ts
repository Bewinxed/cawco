/**
 * A Vue single-file component as the project's own compiler reads it
 * (`vue/compiler-sfc`'s `parse`, its template parsed with the project's
 * `isCustomElement` as its Vite plugin passes it): the stamp (./stamp.ts)
 * leaves a component's tag unstamped by it, and Tune (tune/vue.ts) reads
 * the template, its scripts and its style blocks from it.
 *
 * A tag is a component's when the compiler resolves it to one (its
 * `tagType`), never by its name's shape: `<my-button>` and `<router-link>`
 * are components, `<x-widget>` is a native custom element where the
 * project says so (Tune plan v3 §3.3, Phase 0 check C3).
 *
 * Only what CawCo reads is typed here: the project brings its own Vue.
 */

/** A position in the file: its offset, 1-based line and column. */
interface VuePosition {
  column: number;
  line: number;
  offset: number;
}

/** A node's span in the file. */
interface VueLoc {
  end: VuePosition;
  source: string;
  start: VuePosition;
}

/**
 * The name (`Symbol.for`) under which `globalThis` holds the file URL of
 * the project's own `@vue/compiler-dom`, which code-inspector's Vue
 * transform imports in place of its bare `import("@vue/compiler-dom")`
 * (stage-host build.ts `codeInspectorAsUsed`). A bare import resolves from
 * the bundle's own file: a preview's host is outside the project, and a
 * pnpm project's root has no `@vue/compiler-dom` of its own to resolve,
 * while Vue's own package depends on it (stamp-plugin.ts sets it so).
 */
export const VUE_COMPILER_DOM_KEY = "cawco.vueCompilerDom";

/** A static attribute (`class="a b"`): type 6. */
export interface VueAttribute {
  loc: VueLoc;
  name: string;
  nameLoc: VueLoc;
  type: 6;
  value?: { content: string; loc: VueLoc };
}

/** A directive (`:class`, `v-bind`, `v-for`): type 7. */
export interface VueDirective {
  arg?: { content: string; isStatic?: boolean; loc: VueLoc } | null;
  exp?: { content: string; loc: VueLoc } | null;
  loc: VueLoc;
  modifiers: unknown[];
  name: string;
  rawName?: string;
  type: 7;
}

/** A template node: an element is type 1 (`tagType` 1 a component's, 2 a slot, 3 a `<template>`). */
export interface VueNode {
  children?: VueNode[];
  loc: VueLoc;
  props?: (VueAttribute | VueDirective)[];
  tag?: string;
  tagType?: number;
  type: number;
}

/** A block of the file: a script's, a style's or the template's. */
export interface VueBlock {
  attrs: Record<string, string | true>;
  content: string;
  lang?: string;
  loc: VueLoc;
  scoped?: boolean;
  setup?: boolean | string;
}

/** What the project's compiler-sfc `parse` gives. */
export interface VueParsed {
  descriptor: {
    script: VueBlock | null;
    scriptSetup: VueBlock | null;
    styles: VueBlock[];
    template: (VueBlock & { ast?: VueNode }) | null;
  };
  errors: unknown[];
}

/** The project's compiler-sfc `parse`, with its template options. */
export type VueParse = (
  source: string,
  options: {
    filename: string;
    templateParseOptions?: { isCustomElement?: (tag: string) => boolean };
  }
) => VueParsed;

/** A file read by the project's compiler, as CawCo reads one. */
export type VueRead = (source: string, file: string) => VueParsed;

/** Node types of Vue's template AST (compiler-core `NodeTypes`). */
export const VUE_ELEMENT = 1;
export const VUE_ATTRIBUTE = 6;
export const VUE_DIRECTIVE = 7;
/** An element's kinds (compiler-core `ElementTypes`): a plain element, a component. */
export const VUE_PLAIN = 0;
export const VUE_COMPONENT = 1;

/**
 * `parse` as the project's Vite plugin reads a template: with its
 * `isCustomElement` (plugin-vue's `template.compilerOptions`, which Nuxt's
 * `vue.compilerOptions` fills).
 */
export const vueRead =
  (parse: VueParse, isCustomElement?: (tag: string) => boolean): VueRead =>
  (source, file) =>
    parse(source, {
      filename: file,
      ...(isCustomElement ? { templateParseOptions: { isCustomElement } } : {}),
    });

/** Every element of a template, depth first. */
function* vueElements(node: VueNode): Generator<VueNode> {
  if (node.type === VUE_ELEMENT) {
    yield node;
  }
  for (const child of node.children ?? []) {
    yield* vueElements(child);
  }
}

/** The tags of `parsed`'s template the compiler resolves to components, as written. */
export function vueComponentTags(parsed: VueParsed): Set<string> {
  const tags = new Set<string>();
  const ast = parsed.descriptor.template?.ast;
  if (ast) {
    for (const element of vueElements(ast)) {
      if (element.tagType === VUE_COMPONENT && element.tag) {
        tags.add(element.tag);
      }
    }
  }
  return tags;
}

const SPECIAL = /[.*+?^${}()|[\]\\]/gu;

/**
 * Each component tag of a file as a pattern of its exact name for
 * code-inspector's `escapeTags`, which compares a string to a tag with case
 * ignored (`Button` would leave `<button>` unstamped too); a pattern is
 * tested on the tag as written.
 */
export const exactTags = (tags: Iterable<string>): RegExp[] =>
  [...tags].map((tag) => new RegExp(`^${tag.replace(SPECIAL, "\\$&")}$`, "u"));
