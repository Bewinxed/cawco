/**
 * The dashboard's design tokens as plain CSS, in the `theme` layer: the
 * palette (the raw steps theme.css declares in its `@layer theme` block
 * before `@theme`, which the roles point at), the variables declared in
 * `apps/dashboard/src/lib/tokens/theme.css`'s `@theme static` block on
 * `:root`, the surface ladder's page rung (tokens.css), and every
 * `@layer theme` block after them (a surface's inset, the edges, the body
 * size the type scale is worked from, the scheme and pointer overrides). Tailwind's `@theme` is no CSS a browser reads, so a build
 * or a check that wants the values as a stylesheet takes them from here.
 */
// A text import: the bundler embeds theme.css and design.css, so this works where the
// repository is not on disk (the compiled binary) and in a browser bundle.
import design from "../../../apps/dashboard/src/design.css" with { type: "text" };
import libraries from "../../../apps/dashboard/src/lib/tokens/libraries.css" with { type: "text" };
import theme from "../../../apps/dashboard/src/lib/tokens/theme.css" with { type: "text" };
import ladder from "../../../apps/dashboard/src/lib/tokens/tokens.css" with { type: "text" };

const STATIC = "@theme static {";
const OVERRIDES = "@layer theme {";
const RESET = /^\s*--\*:\s*initial;\s*$/gmu;

/** The text between the brace that opens at `open` and its match. */
function bodyAt(css: string, open: number): string {
  let depth = 0;
  for (let at = open; at < css.length; at += 1) {
    if (css[at] === "{") {
      depth += 1;
    } else if (css[at] === "}") {
      depth -= 1;
      if (depth === 0) {
        return css.slice(open + 1, at);
      }
    }
  }
  throw new Error("theme.css: a block is never closed");
}

/** Every `@layer theme` block of `css` from `from` on, in order. */
function overridesFrom(css: string, from: number): string[] {
  const blocks: string[] = [];
  for (
    let at = css.indexOf(OVERRIDES, from);
    at >= 0;
    at = css.indexOf(OVERRIDES, at + 1)
  ) {
    blocks.push(bodyAt(css, at + OVERRIDES.length - 1));
  }
  return blocks;
}

/** A token's own value in Tailwind's words, `--theme(--text-sm inline)`: a function no browser knows. */
const INLINE = /--theme\((--[\w-]+) inline\)/gu;

/** `css` with each {@link INLINE} written out as the value `variables` declares for it. */
function inlined(css: string, variables: string): string {
  return css.replace(INLINE, (_, name: string) => {
    const value = variables.match(new RegExp(`^\\s*${name}:([^;]*);`, "mu"));
    if (!value?.[1]) {
      throw new Error(`theme.css: ${name} is read and never declared`);
    }
    return inlined(value[1].trim(), variables);
  });
}

export function themeVariablesCss(): string {
  const css = theme;
  const tokens = css.indexOf(STATIC);
  const palette = css.lastIndexOf(OVERRIDES, tokens);
  const overrides = overridesFrom(css, tokens);
  if (tokens < 0 || palette < 0 || overrides.length === 0) {
    throw new Error(
      "theme.css: no palette, @theme static block or override block"
    );
  }
  const steps = bodyAt(css, palette + OVERRIDES.length - 1);
  const variables = bodyAt(css, tokens + STATIC.length - 1).replace(RESET, "");
  const after = inlined(overrides.join("\n"), variables);
  // The surface ladder's page rung (tokens.css, generated from theme.css):
  // a page outside the dashboard stands at the page's level, so its grounds
  // and the ladder's shadows (`--lift-shadow`, `--float-shadow`) are the
  // page's. Its first `:root` in its theme layer.
  const layer = ladder.indexOf(OVERRIDES);
  const root = layer < 0 ? -1 : ladder.indexOf(":root {", layer);
  if (root < 0) {
    throw new Error("tokens.css: no page rung in its theme layer");
  }
  const rung = bodyAt(ladder, root + ":root ".length);
  const own = `${steps}\n  :root {${variables}  }\n  :root {${rung}  }\n${after}`;
  return `@layer theme {\n${own}${carried(own, declaredOutside(css))}}\n`;
}

/** A custom property's declaration on the root in theme.css's theme layers, under the media conditions it stands in (outermost first; none for a plain one). */
interface RootDeclaration {
  media: string[];
  text: string;
}

const COMMENT = /\/\*[\s\S]*?\*\//gu;
const LAYER_THEME = /^@layer\s+theme$/u;
/** design.css's root rules: its base layer's. */
const LAYER_BASE = /^@layer\s+base$/u;
/** A registered property with its value on an element nothing sets it on. */
const REGISTERED =
  /@property\s+(--[\w-]+)\s*\{[^}]*?initial-value:\s*([^;}]+?)\s*;?\s*\}/gu;
const MEDIA = /^@media\s/u;
const DECLARED = /(--[\w-]+)\s*:/gu;
const READ = /var\(\s*(--[\w-]+)/gu;

/**
 * Each custom property `css` declares on `:root` in a layer `layer` names:
 * theme.css's theme layers outside `@theme` (`--body-size`, `--ring-w` and
 * its resolution steps), design.css's base layer (`--composer-panel`). By
 * name, each declaration with the media conditions round it.
 */
function rootDeclarations(
  css: string,
  layer: RegExp
): Map<string, RootDeclaration[]> {
  const text = css.replace(COMMENT, "");
  const found = new Map<string, RootDeclaration[]>();
  const preludes: string[] = [];
  let from = 0;
  const onRoot = (): boolean => {
    const [named = "", ...rest] = preludes;
    const rule = rest.at(-1) ?? "";
    return (
      layer.test(named) &&
      rule
        .split(",")
        .map((one) => one.trim())
        .includes(":root") &&
      rest.slice(0, -1).every((one) => MEDIA.test(one))
    );
  };
  for (let at = 0; at < text.length; at += 1) {
    const c = text[at];
    if (c === "{") {
      preludes.push(text.slice(from, at).trim());
      from = at + 1;
    } else if (c === "}" || c === ";") {
      const declaration = text.slice(from, at).trim();
      const colon = declaration.indexOf(":");
      if (declaration.startsWith("--") && colon > 0 && onRoot()) {
        const name = declaration.slice(0, colon).trim();
        found.set(name, [
          ...(found.get(name) ?? []),
          { media: preludes.slice(1, -1), text: declaration },
        ]);
      }
      if (c === "}") {
        preludes.pop();
      }
      from = at + 1;
    }
  }
  return found;
}

/**
 * What the tokens may read that they don't declare, where the dashboard
 * declares it: theme.css's root declarations first, then design.css's
 * (`--composer-panel`), then the value a property design.css registers takes
 * where nothing sets it (`--safe-bottom`, 0px off a box on the screen's
 * foot): theme.css's foot and composer tokens (`--spacing-safe-bottom`,
 * `--composer-top`) read them.
 */
function declaredOutside(css: string): Map<string, RootDeclaration[]> {
  const found = new Map(rootDeclarations(css, LAYER_THEME));
  for (const [name, list] of rootDeclarations(design, LAYER_BASE)) {
    if (!found.has(name)) {
      found.set(name, list);
    }
  }
  for (const [, name = "", value = ""] of design
    .replace(COMMENT, "")
    .matchAll(REGISTERED)) {
    if (!found.has(name)) {
      found.set(name, [{ media: [], text: `${name}: ${value}` }]);
    }
  }
  return found;
}

/**
 * The root declarations `css` reads and doesn't declare, carried in from
 * theme.css (`--body-size`, which `--text-base` reads): what it reads of
 * them too, until every property it reads it declares. A page that takes
 * the tokens has its own values for none of them, so nothing it sets on
 * its root reaches what the tokens work out.
 */
function carried(
  css: string,
  declarations: Map<string, RootDeclaration[]>
): string {
  const taken: RootDeclaration[] = [];
  let all = css;
  for (;;) {
    const declared = new Set(
      [...all.matchAll(DECLARED)].map((one) => one[1] as string)
    );
    const missing = [
      ...new Set([...all.matchAll(READ)].map((one) => one[1] as string)),
    ].filter((name) => !declared.has(name) && declarations.has(name));
    if (missing.length === 0) {
      break;
    }
    const more = missing.flatMap((name) => declarations.get(name) ?? []);
    taken.push(...more);
    all += more.map((one) => `${one.text};`).join("");
  }
  const block = (list: RootDeclaration[]): string =>
    `  :root {${list.map((one) => ` ${one.text};`).join("")} }\n`;
  const plain = taken.filter((one) => one.media.length === 0);
  const conditioned = new Map<string, RootDeclaration[]>();
  for (const one of taken.filter((each) => each.media.length > 0)) {
    const key = one.media.join("\0");
    conditioned.set(key, [...(conditioned.get(key) ?? []), one]);
  }
  return [
    plain.length > 0 ? block(plain) : "",
    ...[...conditioned.values()].map((list) => {
      const [{ media }] = list as [RootDeclaration, ...RootDeclaration[]];
      return `${media.map((one) => `  ${one} {\n`).join("")}${block(list)}${media.map(() => "  }\n").join("")}`;
    }),
  ].join("");
}

/**
 * The house look as a page outside the dashboard takes it: the tokens
 * ({@link themeVariablesCss}) and the house look of the libraries CawCo
 * draws with on them (libraries.css: Highlights' code variables, Pele's
 * diagrams).
 */
export const houseCss = (): string => `${themeVariablesCss()}\n${libraries}`;
