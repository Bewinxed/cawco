/**
 * Writes the document's two edge colours (src/lib/tokens/screen-edges.css,
 * which app.css imports in the components layer): html's background, the
 * screen's top, and body's, its foot, for every state the root's words say
 * (ScreenEdges says which colour each edge is and why); and html's under no
 * word again for the first paint (src/lib/tokens/first-ground.ts, which
 * app.html sets ahead of every sheet). Each is a literal,
 * resolved from theme.css's tokens: `light-dark(<day>, <night>)` of the
 * colours the tokens name, a scrim's share mixed in as `color-mix()` of
 * literals.
 *
 * Literals, because in Chromium a word flipped on html restyled every
 * element in the document when html's own style read a `var()` (its
 * background, `var(--edge-top-background)` and then the tokens), and when a
 * registered custom property changed on html or body, whatever it held:
 * 2,010 elements a scrim flip on a page of 2,000 rows, against 6 with these
 * backgrounds (work item 01a3cc2e; root-flip-check.ts holds both). The
 * strips (`data-screen-edge`) keep their registered `--edge-*` (app.css):
 * nothing descends from them.
 *
 * The grounds are the surface ladder's (lib/ladder.ts), the ones the page
 * paints at each edge: the shell's (level 0) under the bar, the board and
 * every page outside a group; a conversation's pane (level 1); and the
 * shelf its tabs stand on, a step under the pane. By day the shell and the
 * pane are both paper and the shelf base-50; by night black, 950 and black.
 *
 * The states, in the cascade's order, each rule at the weight of the one
 * before so the later stands: the top is the bar, or the shelf where the
 * bar floats over a group's tab row or hosts its tabs, and the foot the
 * shell's ground, or the pane's there (a narrow or portrait screen
 * hosting keeps the shell's at both); a scrim lays the page's background
 * over each edge at its share (scrim-mix); a bottom sheet is the foot, in
 * its own ground; a side sheet is both edges (bg), the phone's sidebar both
 * (sidebar).
 *
 *   bun run screen-edges
 *   bun scripts/screen-edges.ts --check   (part of `bun run check`: writes
 *     nothing, and fails when the committed file, formatted alike on this
 *     machine's bun (fmt.ts `formattedAlike`), is not what theme.css makes)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { formatText } from "../../../scripts/fmt";
import { writeOrCheck } from "./lib/generated";
import { dayCss, groundAt, nightCss } from "./lib/ladder";

// Read at run time beyond its imports, the files it makes among them;
// check.ts keys the check on them.
export const checkReads = ["apps/dashboard/src/lib/tokens/"];

const DASHBOARD = join(import.meta.dir, "..");
const OUT = "src/lib/tokens/screen-edges.css";
const GROUND_OUT = "src/lib/tokens/first-ground.ts";
const THEME = "src/lib/tokens/theme.css";
const COMMENT = /\/\*[\s\S]*?\*\//gu;
const DECLARATION = /(--[\w-]+)\s*:\s*([^;]+);/gu;
const VAR = /var\(\s*(--[\w-]+)\s*\)/u;
const LIGHT_DARK = "light-dark(";
const WHITE_SPACE = /\s+/gu;
const LADDER_TOKEN = /\{([\w-]+)\}/gu;

/** Every token theme.css declares, by name, as written. */
const tokens = new Map<string, string>();
for (const [, name = "", value = ""] of readFileSync(
  join(DASHBOARD, THEME),
  "utf8"
)
  .replace(COMMENT, "")
  .matchAll(DECLARATION)) {
  if (!tokens.has(name)) {
    tokens.set(name, value.replace(WHITE_SPACE, " ").trim());
  }
}

/** A value with every `var()` replaced by its token's value, all the way down. */
function resolved(value: string, seen: string[] = []): string {
  const match = VAR.exec(value);
  if (!match) {
    return value;
  }
  const [whole, name = ""] = match;
  const token = tokens.get(name);
  if (token === undefined || seen.includes(name)) {
    throw new Error(`${THEME}: ${name} is not a token it declares`);
  }
  return resolved(value.replace(whole, resolved(token, [...seen, name])), seen);
}

/** Where the parenthesis opened at `open` closes. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    if (text[at] === "(") {
      depth += 1;
    } else if (text[at] === ")") {
      depth -= 1;
      if (depth === 0) {
        return at;
      }
    }
  }
  throw new Error(`unbalanced parentheses in ${text}`);
}

/** The arguments of a call's parenthesised list, split at its own commas. */
function argumentsOf(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of list) {
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
    }
    if (ch === "," && depth === 0) {
      out.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

/** A value as one scheme draws it: each `light-dark(a, b)` as its day's or night's colour. */
function inScheme(value: string, night: boolean): string {
  const at = value.indexOf(LIGHT_DARK);
  if (at === -1) {
    return value;
  }
  const open = at + LIGHT_DARK.length - 1;
  const end = closing(value, open);
  const [day = "", dark = ""] = argumentsOf(value.slice(open + 1, end));
  const drawn = night ? dark : day;
  return inScheme(value.slice(0, at) + drawn + value.slice(end + 1), night);
}

/** A colour as a literal both schemes read: `light-dark(<day>, <night>)`. */
function literal(value: string): string {
  const full = resolved(value);
  const day = inScheme(full, false);
  const night = inScheme(full, true);
  return day === night ? day : `light-dark(${day}, ${night})`;
}

/**
 * An edge under a scrim: the page's background over it at the scrim's
 * share, each colour a literal of its own as the tokens' `color-mix()`
 * reads them. The share stands in a `calc()`: of literals alone, the
 * build's minifier (Lightning CSS) mixed the two at build time into 8-bit
 * hex, where the browser, mixing the tokens, keeps full precision.
 */
const scrimmed = (under: string): string =>
  `color-mix(in srgb, ${literal(GROUND)} calc(${literal("72%")}), ${literal(under)})`;

/** A ladder colour (ladder.ts, `{token}`) as theme.css's own `var()` reads it. */
const onTheme = (ladder: string): string =>
  ladder.replaceAll(LADDER_TOKEN, "var(--$1)");

/** The shell's ground (level 0, the page's): the bar, the board and every page outside a group. */
const GROUND = onTheme(groundAt(0));
/** A conversation's group (PaneLeaf, `level-pane`): the pane's ground. */
const PANE = onTheme(groundAt(1));
/** The shelf a group's tabs stand on: a step down from the pane's ground. */
const SHELF = onTheme(`light-dark(${dayCss(1)}, ${nightCss(0)})`);
/** A kit bottom sheet's: a float over the shell (drawer-content `before:surface`). */
const SHEET = onTheme(groundAt(2));
/** A phone's conversation's own sheet: a float in the kit's hosted one (SideSheet `pane-sheet`). */
const PANE_SHEET = onTheme(groundAt(4));
/** The phone's sidebar. */
const SIDEBAR = "var(--color-bg)";
const BAR_UNDER = ':where([data-bar~="floating"], [data-bar~="hosting"])';
const BAR = ['[data-bar~="floating"]', '[data-bar~="hosting"]'];
const SCRIM = ['[data-scrim~="open"]', '[data-scrim~="lightbox"]'];
const NARROW =
  "@media (width < --theme(--breakpoint-desk)), (pointer: coarse) and (orientation: portrait)";

/** A rule: its selectors and the background they take. */
const rule = (selectors: string[], value: string): string =>
  `${selectors.join(",\n")} {\n  background: ${value};\n}`;

const top = (words: string[]): string[] => words.map((word) => `:root${word}`);
const foot = (words: string[]): string[] =>
  words.map((word) => `:root${word} body`);

/**
 * Each edge's rules, in the cascade's order: `under` what stands on it with
 * no word on the root, `grouped` where a group stands on it (the bar
 * floating over a group's tab row or hosting its tabs). While the server's
 * paint stands the bar can say it hosts on a narrow screen, where no group
 * stands on either edge: there each edge keeps `under`.
 */
const edge = (
  at: (words: string[]) => string[],
  under: string,
  grouped: string
): string[] => [
  rule(at(BAR), literal(grouped)),
  `${NARROW} {\n${rule(at(['[data-bar~="hosting"]']), literal(under))}\n}`,
  rule(at(SCRIM), scrimmed(under)),
  rule(at(SCRIM.map((word) => `${BAR_UNDER}${word}`)), scrimmed(grouped)),
  `${NARROW} {\n${rule(
    at(SCRIM.map((word) => `:where([data-bar~="hosting"])${word}`)),
    scrimmed(under)
  )}\n}`,
];

const rules = [
  // The edge strips' colours (app.css `[data-screen-edge]`, theme.css
  // `edge-under-scrim`), the same literals as html's and body's, declared
  // under no word, so the strips paint what the document paints and nothing
  // reads the page's ground roles by hand (no-hand-ground.grit).
  `:root {\n  --screen-raised: ${literal(GROUND)};\n  --screen-pane: ${literal(PANE)};\n  --screen-shelf: ${literal(SHELF)};\n  background: ${literal(GROUND)};\n}`,
  // The top: the bar, or the shelf a group's tabs stand on.
  ...edge(top, GROUND, SHELF),
  rule(top(['[data-kit-sheet~="side"]']), literal(GROUND)),
  rule(top(['[data-kit-sheet~="rail"]']), literal(SIDEBAR)),
  // The foot: the shell's ground, or a group's pane where one stands on it.
  rule(["body"], literal(GROUND)),
  ...edge(foot, GROUND, PANE),
  rule(foot(['[data-kit-sheet~="pane"]']), literal(PANE_SHEET)),
  rule(foot(['[data-kit-sheet~="bottom"]']), literal(SHEET)),
  rule(foot(['[data-kit-sheet~="side"]']), literal(GROUND)),
  rule(foot(['[data-kit-sheet~="rail"]']), literal(SIDEBAR)),
];

const made = await formatText(
  OUT,
  [
    "/* Generated by `bun run screen-edges` (scripts/screen-edges.ts) from",
    "   theme.css. Do not edit: change the script, or the tokens, and rebuild. */",
    "",
    "@layer components {",
    ...rules,
    "}",
    "",
  ].join("\n")
);

await writeOrCheck({
  made,
  name: "screen-edges",
  out: OUT,
  standing: `html's and body's backgrounds in ${rules.length} rules, as theme.css makes them`,
  stale: "is unlike what theme.css makes",
});

// html's background under no word, for the page's first paint: app.html
// sets it ahead of every sheet it links (hooks.server.ts fills it in), so
// a load in either scheme paints its ground before a sheet has arrived.
const ground = await formatText(
  GROUND_OUT,
  [
    "/* Generated by `bun run screen-edges` (scripts/screen-edges.ts) from",
    "   theme.css. Do not edit: change the script, or the tokens, and rebuild. */",
    "",
    "/** html's background under no word (screen-edges.css), both schemes: app.html's first paint. */",
    `export const FIRST_GROUND = ${JSON.stringify(literal(GROUND))};`,
    "",
  ].join("\n")
);

await writeOrCheck({
  made: ground,
  name: "screen-edges",
  out: GROUND_OUT,
  standing: "the first paint's ground, as theme.css makes it",
  stale: "is unlike what theme.css makes",
});
