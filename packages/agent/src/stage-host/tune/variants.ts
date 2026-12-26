/**
 * The project's stylesheets read with what each `@variant` block holds
 * where Tailwind puts it: `@variant md { … }` under its `@media`, `@variant
 * not-hover { … }` in its two rules. The page names a rule by what is
 * served, so a reader that meets the block as written finds none of its
 * declarations there, or takes the one of another width for it.
 *
 * Tailwind is asked: it puts what such a block holds where it puts a class
 * under that variant. The block's own nodes stand there, each with its
 * place in the file and its `parent` the block it is written in.
 */

import type { CssParse } from "./css-source";
import {
  classAs,
  classOf,
  cssOfMany,
  type Tailwind,
  topLevelList,
} from "./tailwind";

type CssNode = ReturnType<CssParse>;

/** What the class asked of declares, where a block's nodes go. */
const HELD = "--cawco-held";
const SPACE = /\s+/gu;

/** The class each variant an `@variant` block names is asked by, its white space as a class writes it: the block is printed once for each (`@variant hover, focus`), and one under another as a class's are (`md:hover`). */
const askedBy = (tw: Tailwind, { params = "" }: CssNode): string[] =>
  topLevelList(params).map((variant) =>
    classOf(tw, `${variant.replace(SPACE, "_")}:`, `[${HELD}:1]`)
  );

/** `printed`, a node of what Tailwind prints for class `name`, with `block`'s nodes where the class declares its own; nothing of a node that doesn't hold it (what a variant declares itself: `before:`'s `content`). */
function heldIn(printed: CssNode, block: CssNode, name: string): CssNode[] {
  if (printed.type === "decl") {
    return printed.prop === HELD ? (block.nodes ?? []) : [];
  }
  const nodes = (printed.nodes ?? []).flatMap((one) =>
    heldIn(one, block, name)
  );
  if (nodes.length === 0) {
    return [];
  }
  const selector =
    printed.selector === undefined
      ? undefined
      : (classAs(printed.selector, name, "&") ?? printed.selector);
  return selector === "&" || printed.type === "root"
    ? nodes
    : [
        {
          ...printed,
          nodes,
          parent: block.parent,
          selector,
          source: block.source,
        },
      ];
}

/** An `@variant` block as Tailwind prints it; itself where it names a variant the project hasn't, which its build refuses. */
function placed(tw: Tailwind, parse: CssParse, block: CssNode): CssNode[] {
  const names = askedBy(tw, block);
  const printed = cssOfMany(tw, names);
  return names.every((name) => printed.get(name))
    ? names.flatMap((name) =>
        heldIn(
          parse(printed.get(name) ?? "", { from: `${name}.css` }),
          block,
          name
        )
      )
    : [block];
}

/** Every `@variant` block under `node` put where Tailwind puts it, one inside another too. */
function placeIn(tw: Tailwind, parse: CssParse, node: CssNode): void {
  if (!node.nodes) {
    return;
  }
  for (const one of node.nodes) {
    placeIn(tw, parse, one);
  }
  node.nodes = node.nodes.flatMap((one) =>
    one.type === "atrule" && one.name === "variant"
      ? placed(tw, parse, one)
      : [one]
  );
}

const kept = new WeakMap<CssParse, WeakMap<Tailwind, CssParse>>();

/** The project's PostCSS `parse`, its `@variant` blocks where design system `tw` puts them; one per design system, so what was read by an earlier one is read again. */
export function variantsPlaced(parse: CssParse, tw: Tailwind): CssParse {
  const byTw = kept.get(parse) ?? new WeakMap<Tailwind, CssParse>();
  kept.set(parse, byTw);
  let read = byTw.get(tw);
  if (!read) {
    read = (text, options) => {
      const root = parse(text, options);
      placeIn(tw, parse, root);
      return root;
    };
    byTw.set(tw, read);
  }
  return read;
}
