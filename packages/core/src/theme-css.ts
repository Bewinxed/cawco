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
// A text import: the bundler embeds theme.css, so this works where the
// repository is not on disk (the compiled binary) and in a browser bundle.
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
  return `@layer theme {\n${steps}\n  :root {${variables}  }\n  :root {${rung}  }\n${after}}\n`;
}

/**
 * The house look as a page outside the dashboard takes it: the tokens
 * ({@link themeVariablesCss}) and the house look of the libraries CawCo
 * draws with on them (libraries.css: Highlights' code variables, Pele's
 * diagrams).
 */
export const houseCss = (): string => `${themeVariablesCss()}\n${libraries}`;
