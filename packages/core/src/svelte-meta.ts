/**
 * Svelte's dev stack on an element (`__svelte_meta`, set by a dev compile):
 * read in this one module, and only its `loc` and `parent` (Tune plan v3
 * §3.3). Its other fields are Svelte's internals and change between
 * releases (sveltejs/svelte#19315), so the rest of the code reads the
 * element's own place and its call sites from here alone; the lint rule
 * `scripts/lint/svelte-meta-reads.grit` holds both.
 */

/** Where an element's opening tag is written: Svelte's line is 1-based, its column 0-based. */
export interface SvelteLoc {
  column: number;
  file: string;
  line: number;
}

/** One entry of the dev stack above an element: a block or a component's call site, its column 0-based. */
export interface SvelteFrame {
  column: number;
  componentTag?: string;
  file: string;
  line: number;
  parent?: SvelteFrame | null;
  type: string;
}

type Meta = Element & {
  __svelte_meta?: { loc?: SvelteLoc; parent?: SvelteFrame | null };
};

/** Where `el` is written, by Svelte's dev compile; null for an element it didn't write. */
export const svelteLoc = (el: Element): SvelteLoc | null =>
  (el as Meta).__svelte_meta?.loc ?? null;

/** Each of `els` `file` writes put where it stands in the file's text now, by `to` (`line:column`, as Svelte says them): for a file whose lines moved with no update sent. */
export function moveSvelte(
  els: Iterable<Element>,
  file: string,
  to: ReadonlyMap<string, Pick<SvelteLoc, "column" | "line">>
): void {
  const locs = new Set([...els].flatMap((el) => svelteLoc(el) ?? []));
  for (const loc of locs) {
    const now =
      loc.file === file ? to.get(`${loc.line}:${loc.column}`) : undefined;
    if (now) {
      loc.line = now.line;
      loc.column = now.column;
    }
  }
}

/** The innermost entry of the dev stack above `el`; null for none. */
export const svelteParent = (el: Element): SvelteFrame | null =>
  (el as Meta).__svelte_meta?.parent ?? null;

/** What the script a SvelteKit dev server starts its page with sets on the window, ahead of any of the page's modules. */
const SVELTEKIT_DEV = "__sveltekit_dev";

/** Whether `doc` is a SvelteKit dev page still as its server sent it: no component has taken an element over yet, which is when each is given its place. */
export const svelteDue = (doc: Document): boolean =>
  doc.defaultView !== null &&
  SVELTEKIT_DEV in doc.defaultView &&
  ![...doc.getElementsByTagName("*")].some((el) => svelteLoc(el));

const SPACES = /\s+/u;

/**
 * The classes `el`'s class attribute itself gave, as Svelte last set it
 * (the value its `set_class` keeps under its own `class` symbol, before the
 * scoping hash and `class:` directives join it); null where Svelte set no
 * class attribute on it. Never the class list, which an attachment or a
 * library adds to (plan v3 C6 D1).
 */
export const svelteClasses = (el: Element): string[] | null => {
  const key = Object.getOwnPropertySymbols(el).find(
    (one) => one.description === "class"
  );
  const value: unknown = key
    ? (el as unknown as Record<symbol, unknown>)[key]
    : undefined;
  if (value === undefined) {
    return null;
  }
  return typeof value === "string" ? value.split(SPACES).filter(Boolean) : [];
};
