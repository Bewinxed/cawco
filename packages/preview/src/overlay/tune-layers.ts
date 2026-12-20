/**
 * The order of a root's cascade layers, asked of the browser. The probe
 * sheet holds no `@layer` (WebKit restyles the whole document for any
 * added non-style rule, and Chromium for a removed sheet that holds layer
 * rules), so a page rule's layer becomes a rank in its probe rule's
 * specificity (tune-cascade.ts): the cascade sorts by layer before
 * specificity, and a rank in specificity's most significant part sorts the
 * same. The ranks follow the order the browser itself gives the page's
 * declarations: they are replayed in a sheet of Tune's closed shadow root,
 * each in its own `@media` and `@supports`, with one test rule per layer,
 * and the winner on a node there read and left out, layer by layer, once
 * for normal declarations and once for important ones (which reverse it).
 * In WebKit a layered sheet added to a shadow root restyles that tree
 * alone. Experiment E3: equal to Chromium's own order in 1,000 generated
 * sheets of 1,000; a rank built from it agreed with real `@layer` in
 * 10,000 cases in each engine.
 *
 * A sheet Tune can't read (another origin's) may declare a layer first and
 * so order the readable ones: its `<link>` is cloned into the same root and
 * each group of sibling layers declared in one order, then the other. Where
 * every group flips, it declares none of them and the order stands.
 */

/** One `@layer` declaration of a root's sheets: its full name, and the `@media` and `@supports` preludes round it, outermost first. */
export interface LayerDeclaration {
  conditions: string[];
  name: string;
}

const ASK_TAG = "cawco-layer-ask";
const ORDER = "--cawco-layer-order";

/** A dotted layer name written as `@layer` blocks round `inner`, each part escaped. */
const nested = (name: string, inner: string): string =>
  name
    .split(".")
    .reverse()
    .reduce((text, part) => `@layer ${CSS.escape(part)} { ${text} }`, inner);

/** The layers' names in `outside`'s view of `text`, weakest first: the winner on a node there read and left out, one at a time. */
function winners(
  outside: ShadowRoot,
  text: string,
  names: readonly string[]
): string[] {
  const view = (outside.ownerDocument.defaultView ?? window) as Window &
    typeof globalThis;
  const sheet = new view.CSSStyleSheet();
  sheet.replaceSync(text);
  const node = outside.ownerDocument.createElement(ASK_TAG);
  outside.append(node);
  outside.adoptedStyleSheets.push(sheet);
  const order: string[] = [];
  try {
    const style = view.getComputedStyle(node);
    for (let round = 0; round <= names.length; round += 1) {
      const raw = style.getPropertyValue(ORDER).trim();
      const index = raw === "" ? Number.NaN : Number(raw);
      const name = names[index];
      if (name === undefined) {
        break;
      }
      order.unshift(name);
      node.classList.add(`o${index}`);
    }
  } finally {
    node.remove();
    const list = outside.adoptedStyleSheets;
    const at = list.indexOf(sheet);
    if (at >= 0) {
      list.splice(at, 1);
    }
  }
  return order;
}

/**
 * The order of the layers `declarations` declare, weakest first, as the
 * browser gives it: for normal declarations, or for `important` ones. A
 * layer declared only under a condition that doesn't hold now is not in it.
 */
export function askOrder(
  outside: ShadowRoot,
  declarations: readonly LayerDeclaration[],
  important: boolean
): string[] {
  const names = [...new Set(declarations.map((one) => one.name))];
  if (names.length === 0) {
    return [];
  }
  const index = new Map(names.map((name, at) => [name, at]));
  const text = declarations
    .map(({ conditions, name }) => {
      const at = index.get(name) ?? 0;
      const rule = `${ASK_TAG}:not(.o${at}) { ${ORDER}: ${at}${important ? " !important" : ""}; }`;
      return conditions.reduceRight(
        (inner, condition) => `${condition} { ${inner} }`,
        nested(name, rule)
      );
    })
    .join("\n");
  return winners(outside, text, names);
}

/** How long a cloned sheet is waited for, ms. Ours: a sheet the page has loaded already comes from the cache. */
const LOAD_MS = 3000;

/** `link` loaded, or failed, or {@link LOAD_MS} gone by. */
const loaded = (link: HTMLLinkElement): Promise<void> =>
  new Promise((done) => {
    const timer = setTimeout(done, LOAD_MS);
    const end = () => {
      clearTimeout(timer);
      done();
    };
    link.addEventListener("load", end, { once: true });
    link.addEventListener("error", end, { once: true });
  });

/**
 * Whether the sheets of `links`, which Tune can't read, declare none of
 * `names` ahead of the readable sheets: each group of sibling layers (the
 * layers under one parent, the top level's included) declared in its order
 * and then in the reverse, behind clones of the links in `outside`, flips
 * both times.
 */
export async function declareNone(
  outside: ShadowRoot,
  links: readonly HTMLLinkElement[],
  names: readonly string[]
): Promise<boolean> {
  const groups = new Map<string, string[]>();
  for (const name of names) {
    const cut = name.lastIndexOf(".");
    const parent = cut < 0 ? "" : name.slice(0, cut);
    const list = groups.get(parent) ?? [];
    if (!list.includes(name)) {
      list.push(name);
    }
    groups.set(parent, list);
  }
  const clones = links.map((link) => {
    const clone = link.cloneNode() as HTMLLinkElement;
    clone.removeAttribute("id");
    return clone;
  });
  outside.prepend(...clones);
  try {
    await Promise.all(clones.map(loaded));
    for (const [parent, members] of groups) {
      if (members.length < 2) {
        continue;
      }
      const ask = (order: readonly string[]): string[] => {
        const parts = order.map((name) =>
          CSS.escape(name.slice(parent ? parent.length + 1 : 0))
        );
        const statement = `@layer ${parts.join(", ")};`;
        const tests = order
          .map((name) =>
            nested(
              name,
              `${ASK_TAG}:not(.o${members.indexOf(name)}) { ${ORDER}: ${members.indexOf(name)}; }`
            )
          )
          .join("\n");
        return winners(
          outside,
          `${parent ? nested(parent, statement) : statement}\n${tests}`,
          members
        );
      };
      const reversed = [...members].reverse();
      const same = (a: readonly string[], b: readonly string[]) =>
        a.length === b.length && a.every((one, at) => one === b[at]);
      if (!(same(ask(members), members) && same(ask(reversed), reversed))) {
        return false;
      }
    }
    return true;
  } finally {
    for (const clone of clones) {
      clone.remove();
    }
  }
}
