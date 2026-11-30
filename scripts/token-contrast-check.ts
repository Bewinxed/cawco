/**
 * `bun run token-contrast:check` (part of `bun run check`): every colour pair
 * the design system promises holds its contrast floor in both themes, read
 * from the token source alone, with no browser. Text on its surfaces needs
 * 4.5:1; large or UI text and non-text marks (status glyphs, the focus ring,
 * nest lines, rims, edges) 3:1; a pair whose own words state a lower ratio on
 * purpose is held to that ratio. Contrast is WCAG 2.2's (relative luminance,
 * (L1 + 0.05) / (L2 + 0.05)), unrounded.
 *
 * The values are the declarations of the dashboard's theme.css (its
 * `@theme static` block, and the dark scheme's block where a value differs),
 * plus the component-local paints in design.css and libraries.css,
 * read by the evaluator (packages/design-tokens/src/design-css.ts, on colorjs.io),
 * which resolves `light-dark()`, `color-mix()` and relative `oklch(from …)` as
 * the cascade does. Over that this check only paints: a colour with alpha (a
 * wash, a glyph at its breath floor) is laid over what stands under it,
 * source-over in sRGB as the browser composites, each layer clipped into sRGB
 * as the browser clips it (WCAG's luminance is defined there).
 *
 *   bun scripts/token-contrast-check.ts           failing pairs only
 *   bun scripts/token-contrast-check.ts --table   every pair, both themes
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Color from "colorjs.io";
import postcss from "postcss";
import {
  ACCOUNT_HUES,
  type AccountHue,
} from "../packages/core/src/accounts/kinds";
import {
  CssEvaluator,
  type CssToken,
} from "../packages/design-tokens/src/design-css";

const THEME = join(
  import.meta.dir,
  "../apps/dashboard/src/lib/tokens/theme.css"
);
const DESIGN = join(import.meta.dir, "../apps/dashboard/src/design.css");
const LIBRARIES = join(
  import.meta.dir,
  "../apps/dashboard/src/lib/tokens/libraries.css"
);

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = [
  "apps/dashboard/src/lib/tokens/theme.css",
  "apps/dashboard/src/design.css",
  "apps/dashboard/src/lib/tokens/libraries.css",
];
const TEXT = 4.5;
const UI = 3;

type Theme = "light" | "dark";
type Floor = number | Record<Theme, number>;

interface Pair {
  /**
   * What the mark is measured against, when it is not what it is painted
   * over: a stroke on an edge is painted over its own sheet and read against
   * the fill beyond it. Painted as `bg` is.
   */
  against?: string[];
  /** Painted bottom first: token paths, `color.` taken as read, or raw CSS. */
  bg: string[];
  /** A token path (`color.` taken as read) or raw CSS over the token CSS. */
  fg: string;
  /** The fg's opacity: a number token's path, a number, or per-theme numbers. */
  fgOpacity?: string | Floor;
  floor: Floor;
  /** Measured today under its floor; the token change that fixes it is in the report. */
  known?: Partial<Record<Theme, number>>;
  label: string;
  source: string;
}

const IDENTITY_HUES = [55, 85, 115, 145, 175, 205, 235, 265, 295, 330];
const ACCOUNT_LABEL: Record<AccountHue, string> = {
  orange: "label-orange",
  amber: "label-yellow",
  green: "label-green",
  cyan: "label-cyan",
  blue: "label-blue",
  violet: "label-purple",
  rose: "label-magenta",
};
const CODE_INKS = [
  "code-syntax-foreground",
  "code-syntax-token-keyword",
  "code-syntax-token-function",
  "code-syntax-token-string",
  "code-syntax-token-constant",
  "code-syntax-token-comment",
];
const CODE_GROUNDS: [string, string[]][] = [
  ["bg-2", ["bg-2"]],
  ["diff-add", ["bg-2", "diffs-bg-addition-override"]],
  ["diff-del", ["bg-2", "diffs-bg-deletion-override"]],
  [
    "diff-add-emphasis",
    [
      "bg-2",
      "diffs-bg-addition-override",
      "diffs-bg-addition-emphasis-override",
    ],
  ],
  [
    "diff-del-emphasis",
    [
      "bg-2",
      "diffs-bg-deletion-override",
      "diffs-bg-deletion-emphasis-override",
    ],
  ],
];
const weekRim = (mark: string) =>
  `light-dark(color-mix(in oklch, {color.${mark}}, oklch(0% 0 0) 40%), color-mix(in oklch, {color.${mark}}, oklch(100% 0 0) 70%))`;

const S = {
  action: "DESIGN.md, Colour: coral is the act",
  brandInk: "DESIGN.md, Colour: coral ink and wash",
  selected: "DESIGN.md, Colour: coral marks what is selected",
  inkSolid: "the tx fill (theme.css)",
  chips: "DESIGN.md, Colour: status hues (each chip 4.5:1)",
  badges:
    "the kit's Badge: one step above its surface, a status's ink on the clean lifted ground (badge.svelte, theme.css lift)",
  syntax: "syntax colours (libraries.css + design.css diff washes)",
  strongEdge: "token tx-2 (theme.css, non-text 3:1 WCAG 2.2 SC 1.4.11)",
  inks: "the text inks (theme.css)",
  subtle: "token tx-2 (theme.css)",
  identity: "DESIGN.md, Colour: identity hues; utility identity-ink",
  rim: "session tabs' status rim (design.css pane-tab-rims)",
  recall: "the recall wheel's rows (Composer), text 4.5:1 (WCAG 2.2 SC 1.4.3)",
  hairline:
    "Caw's panel section rule; token accent (non-text 3:1, WCAG 2.2 SC 1.4.11)",
  stale: "usage relay bar (UsageMeter); stale opacity 0.82",
  dial: "usage dial (UsageMeter); week rim mix",
  week: "usage week mark (UsageMeter)",
  ring: "DESIGN.md, Colour: the focus ring (non-text 3:1, WCAG 2.2 SC 1.4.11)",
  glyphs: "status roles (theme.css)",
  breath: "DESIGN.md, Motion: live marks breathe; token breath-floor",
  nest: "token nest ('about 2.3:1 to 2.5:1')",
  tip: "a tooltip's words: tx on its ground, a level above the page (theme.css tip)",
  toast:
    "a toast's words: a float two steps up the ladder, its title tx and its line tx-2 in both schemes (app.css, sonner's toasts)",
  statusTile:
    "a status's icon tile: its white glyph on the status's solid fill (icon-tile.svelte, theme.css lift-solid; a glyph is non-text 3:1, WCAG 2.2 SC 1.4.11)",
};

/** A ground: an interface grey is translucent, so it is measured over the page. */
const groundOf = (name: string): string[] =>
  name.startsWith("ui") ? ["bg", name] : [name];

/** The inks that carry a status: fail, needs you, done, live. */
const STATUS_INKS = ["danger", "caution", "needs", "success", "live"];

/** The surface ladder's ground at each level a badge takes (theme.css `surface-ground`). */
const LIFT_GROUNDS: [number, string][] = [
  // A recessed well (`recess`): on the page level -1, in a panel level 0.
  [-1, "light-dark({neutral-92}, {base-black})"],
  [0, "light-dark({neutral-95}, {base-black})"],
  [1, "light-dark({neutral-98}, {base-950})"],
  [2, "light-dark({neutral-100}, {base-900})"],
  [3, "light-dark({neutral-100}, {base-850})"],
  [4, "light-dark({neutral-100}, {base-800})"],
  [5, "light-dark({neutral-100}, {base-750})"],
];
/** A badge's ink at `level`, as `lift-ink` draws it: by night 0.05 lighter and 12% less chroma for each level above the first. */
const liftInk = (ink: string, level: number) =>
  `light-dark({color.${ink}}, oklch(from {color.${ink}} calc(l + ${(Math.max(0, level - 1) * 0.05).toFixed(2)}) calc(c * ${(1 - Math.max(0, level - 1) * 0.12).toFixed(2)}) h))`;

const PAIRS: Pair[] = [
  // A badge: one step above the surface it stands in (badge.svelte, theme.css
  // `lift`), at each level a badge can take, 1 on the page to 5 in a
  // popover in a dialog. Neutral and status badges both sit on that level's
  // clean lifted ground; status badges carry their hue in ink and ring (`lift-tint`).
  ...LIFT_GROUNDS.flatMap(([level, under]) => [
    ...["tx", "tx-2"].map((ink) => ({
      label: `${ink} on a badge at level ${level}`,
      fg: ink === "tx" ? ink : liftInk(ink, level),
      bg: [under],
      floor: TEXT,
      source: S.badges,
    })),
    ...[...STATUS_INKS, "accent"].map((ink) => ({
      label: `${ink} on a badge at level ${level}`,
      fg: liftInk(ink, level),
      bg: [under],
      floor: TEXT,
      source: S.badges,
    })),
  ]),
  // A status's icon tile: its white glyph on the status's solid fill, in
  // both schemes (theme.css `lift-solid`).
  ...STATUS_INKS.map((ink) => ({
    label: `on-fill on a ${ink} tile`,
    fg: "on-fill",
    bg: [`${ink}-fill`],
    floor: UI,
    source: S.statusTile,
  })),
  // A tooltip's words on its ground, a level above the page (theme.css
  // tip, the ladder's level 1).
  {
    label: "tx on a tooltip (level 1)",
    fg: "tx",
    bg: ["light-dark({neutral-98}, {base-950})"],
    floor: TEXT,
    source: S.tip,
  },
  // A toast's title and its line, on its level-2 ground (app.css), whatever
  // scheme sonner's own theme names.
  ...["tx", "tx-2"].map((ink) => ({
    label: `${ink} on a toast (level 2)`,
    fg: ink,
    bg: ["light-dark({neutral-100}, {base-900})"],
    floor: TEXT,
    source: S.toast,
  })),
  // The interface grey's words, on the page.
  {
    label: "tx on ui over bg",
    fg: "tx",
    bg: ["bg", "ui"],
    floor: TEXT,
    source: S.inks,
  },
  // Text inks on the surfaces they stand on.
  ...["tx", "tx-2"].flatMap((ink) =>
    ["bg", "bg-2", "ui"].map((bg) => ({
      label: `${ink} on ${bg}`,
      fg: ink,
      bg: groundOf(bg),
      floor: TEXT,
      source: S.inks,
    }))
  ),
  // White on coral: accent fill, its sheen stops, and hover.
  ...(
    [
      ["accent", "accent"],
      [
        "accent-surface top stop",
        "oklch(from {color.accent} calc(l + 0.025) c h)",
      ],
      [
        "accent-surface bottom stop",
        "oklch(from {color.accent} calc(l - 0.025) c h)",
      ],
      ["accent hover", "oklch(from {color.accent} calc(l - 0.045) c h)"],
      [
        "accent-surface-hover top stop",
        "oklch(from {color.accent} calc(l - 0.02) c h)",
      ],
      [
        "accent-surface-hover bottom stop",
        "oklch(from {color.accent} calc(l - 0.07) c h)",
      ],
    ] as const
  ).map(([name, bg]) => ({
    label: `on-accent on ${name}`,
    fg: "on-accent",
    bg: groundOf(bg),
    floor: TEXT,
    source: S.action,
  })),
  // Coral text and selection ink on surfaces it sits on.
  ...["bg", "bg-2", "ui"].map((bg) => ({
    label: `accent on ${bg}`,
    fg: "accent",
    bg: groundOf(bg),
    floor: TEXT,
    source: bg === "ui" ? S.selected : S.brandInk,
  })),
  {
    label: "bg on tx",
    fg: "bg",
    bg: ["tx"],
    floor: TEXT,
    source: S.inkSolid,
  },
  ...STATUS_INKS.flatMap((ink) =>
    ["bg", "bg-2"].map((bg) => ({
      label: `${ink} on ${bg}`,
      fg: ink,
      bg: groundOf(bg),
      floor: TEXT,
      source: S.chips,
    }))
  ),
  ...CODE_INKS.flatMap((ink) =>
    CODE_GROUNDS.map(([name, bg]) => ({
      label: `${ink} on ${name}`,
      fg: ink,
      bg,
      floor: TEXT,
      source: S.syntax,
    }))
  ),
  ...IDENTITY_HUES.map((h) => ({
    label: `identity-ink at hue ${h} on ui`,
    fg: `light-dark(oklch(46% 0.12 ${h}), oklch(74% 0.11 ${h}))`,
    bg: ["bg", "ui"],
    floor: TEXT,
    source: S.identity,
  })),
  // Non-text: edges, rings, rims, marks.
  ...["bg", "bg-2"].map((bg) => ({
    label: `tx-2 edge on ${bg}`,
    fg: "tx-2",
    bg: groundOf(bg),
    floor: UI,
    source: S.strongEdge,
  })),
  // The quiet control edge: no 3:1 floor, held to its shipped figures.
  {
    label: "ui-2 on bg",
    fg: "ui-2",
    bg: ["bg"],
    floor: { light: 1.36, dark: 1.43 },
    source: "token ui-2 (theme.css)",
  },
  // A float's edge (theme.css `surface` at level 2 and up): its ring over the
  // page, read against the float's own fill. By night the ring's share steps
  // to ui-3's at level 2 and 0.05 more each level up.
  ...(
    [
      [2, "0.064"],
      [3, "0.114"],
    ] as const
  ).map(([level, step]) => ({
    label: `float edge at level ${level} against its fill`,
    fg: `light-dark({color.ui-2}, oklch(from {color.ui-2} l c h / calc(alpha + ${step})))`,
    bg: ["bg"],
    against: [LIFT_GROUNDS.find(([l]) => l === level)?.[1] ?? ""],
    floor: { light: 1.35, dark: 1.35 },
    source: "the surface ladder's float edge (theme.css surface)",
  })),
  ...["bg", "bg-2", "ui"].map((bg) => ({
    label: `accent focus ring on ${bg}`,
    fg: "accent",
    bg: groundOf(bg),
    floor: UI,
    source: S.ring,
  })),
  {
    label: "accent hairline on bg",
    fg: "accent",
    bg: ["bg"],
    floor: UI,
    source: S.hairline,
  },
  ...STATUS_INKS.flatMap((ink) =>
    [["bg"], ["bg", "ui"], ["bg-2"]].map((bg) => ({
      label: `${ink} glyph on ${bg[0]}`,
      fg: ink,
      bg,
      floor: UI,
      source: S.glyphs,
    }))
  ),
  // Every breather at its floor, on every surface it stands on.
  ...[
    "tx-2",
    "danger",
    "caution",
    "success",
    "live",
    "label-yellow",
    "label-blue",
    "label-purple",
    "label-magenta",
  ].flatMap((ink) =>
    ["bg", "bg-2"].map((bg) => ({
      label: `${ink} at breath-floor on ${bg}`,
      fg: ink,
      fgOpacity: "motion.breath-floor",
      bg: groundOf(bg),
      floor: UI,
      source: S.breath,
    }))
  ),
  // The chosen session tab's rim over bg-2, read against sunk and neighbours.
  ...(
    [
      ["live", { light: 0.97, dark: 0.78 }],
      ["caution", { light: 0.97, dark: 0.78 }],
      ["danger", { light: 0.97, dark: 0.78 }],
      ["tx-2", { light: 0.86, dark: 0.62 }],
    ] as const
  ).flatMap(([ink, mix]) =>
    ([["against bg-2", "bg-2"]] as const).map(([where, against]) => ({
      label: `${ink} rim: ${where}`,
      fg: ink,
      fgOpacity: mix,
      bg: ["bg-2"],
      against: [against],
      floor: UI,
      source: S.rim,
    }))
  ),
  // The recall wheel's rows on the grown shape (bg, grown.ts).
  ...(
    [
      ["tx", "a row's words"],
      ["tx-2", "a row's time"],
    ] as const
  ).map(([ink, what]) => ({
    label: `${ink} (${what}) at the top row's 94% on bg`,
    fg: ink,
    fgOpacity: 0.94,
    bg: ["bg"],
    floor: TEXT,
    source: S.recall,
  })),
  ...(
    [
      ["accent", "the pick"],
      ["tx-2", "an empty draft's hint"],
    ] as const
  ).map(([ink, what]) => ({
    label: `${ink} (${what}) on bg`,
    fg: ink,
    bg: ["bg"],
    floor: TEXT,
    source: S.recall,
  })),
  // Accounts (mapped onto the eight label roles, as mark.ts `accountMark`): disc, rim and week sector on ui-2.
  ...ACCOUNT_HUES.flatMap((hue) => {
    const mark = ACCOUNT_LABEL[hue];
    return [
      {
        label: `account ${hue} (${mark}) disc on ui-2`,
        fg: mark,
        bg: ["bg", "ui-2"],
        floor: 3.9,
        source: S.dial,
      },
      {
        label: `account ${hue} (${mark}) week rim on ui-2`,
        fg: weekRim(mark),
        bg: ["bg", "ui-2"],
        floor: 7.8,
        source: `${S.dial}; ${S.week}`,
      },
      {
        label: `account ${hue} (${mark}) week rim against its disc`,
        fg: weekRim(mark),
        bg: [mark],
        floor: { light: 1.9, dark: 1.8 },
        source: S.dial,
      },
      {
        label: `account ${hue} (${mark}) at stale opacity on ui-2`,
        fg: mark,
        fgOpacity: 0.82,
        bg: ["bg", "ui-2"],
        floor: UI,
        source: S.stale,
      },
    ];
  }),
  {
    label: "nest on bg",
    fg: "nest",
    bg: ["bg"],
    floor: 2.3,
    source: S.nest,
  },
];

/** A value with each `var(--x)` written `{x}`, as the evaluator reads a reference. */
const refs = (value: string) => value.replace(/var\(--([\w-]+)\)/gu, "{$1}");
/** Variables declared in theme.css, design.css, and libraries.css (:root + dark overrides). */
const themeLight = new Map<string, string>();
const themeDark = new Map<string, string>();
for (const file of [THEME, LIBRARIES, DESIGN]) {
  postcss.parse(readFileSync(file, "utf8")).walkDecls((decl) => {
    const rule = decl.parent;
    if (!decl.prop.startsWith("--")) {
      return;
    }
    if (
      (rule?.type === "atrule" &&
        rule.name === "theme" &&
        rule.params === "static") ||
      (rule?.type === "rule" && rule.selectors.includes(":root"))
    ) {
      themeLight.set(decl.prop.slice(2), refs(decl.value));
    } else if (
      rule?.type === "rule" &&
      rule.selectors.includes('[data-scheme="dark"]')
    ) {
      themeDark.set(decl.prop.slice(2), refs(decl.value));
    }
  });
}
/** A token path (`color.bg`) as the stylesheets name it: its last segment, under `--color-` or as it stands. */
const lookup = (path: string): CssToken | undefined => {
  const leaf = path.split(".").at(-1) ?? path;
  for (const name of [`color-${leaf}`, leaf]) {
    const css = themeLight.get(name);
    if (css !== undefined) {
      const variant = themeDark.get(name);
      return {
        css,
        name,
        variants: variant === undefined ? {} : { dark: variant },
      };
    }
  }
  return undefined;
};
const ev = new CssEvaluator(lookup, new Set(["dark"]));
const MODE: Record<Theme, string> = { light: "base", dark: "dark" };

const isCss = (s: string) => s.includes("(") || s.startsWith("#");
const tokenPath = (s: string) => (s.includes(".") ? s : `color.${s}`);

/** `{motion.x}` inside a raw form is a number token: its value under `mode`. */
const numbersIn = (css: string, mode: string) =>
  css.replace(/\{((?:motion|effect)\.[^}]+)\}/gu, (_, path: string) =>
    String(ev.numeric(ev.cssOf(path, mode, path), path, mode))
  );

/** `calc(n * 100%)` the evaluator's color-mix reads as a plain percentage. */
const plainPercent = (css: string) =>
  css.replace(
    /calc\(([\d.]+) \* 100%\)/gu,
    (_, n: string) => `${Number(n) * 100}%`
  );

function paint(spec: string, mode: string): Color {
  if (isCss(spec)) {
    return ev.colour(plainPercent(numbersIn(spec, mode)), mode, spec);
  }
  return ev.colourOf(tokenPath(spec), mode, spec);
}

/**
 * Into sRGB as the screen draws it: each channel clipped to 0..1. Browsers
 * clip an out-of-gamut colour per channel rather than gamut-map it ("Because
 * Chrome and Firefox do naive clipping", w3c/csswg-drafts#9449), and so did
 * the probe that measured the breath floor's 3.13:1 and 3.14:1.
 */
const srgb = (c: Color): [number, number, number, number] => {
  const s = c.to("srgb");
  const [r, g, b] = s.coords.map((v) =>
    Math.min(1, Math.max(0, Number(v ?? 0)))
  );
  return [r, g, b, Number(s.alpha ?? 1)];
};

/** `top` laid over the opaque `under`, source-over in sRGB. */
function over(
  top: Color,
  under: [number, number, number]
): [number, number, number] {
  const [r, g, b, a] = srgb(top);
  return [
    r * a + under[0] * (1 - a),
    g * a + under[1] * (1 - a),
    b * a + under[2] * (1 - a),
  ];
}

const opacity = (
  spec: string | Floor | undefined,
  theme: Theme,
  mode: string
): number => {
  if (spec === undefined) {
    return 1;
  }
  if (typeof spec === "number") {
    return spec;
  }
  if (typeof spec === "object") {
    return spec[theme];
  }
  return ev.numeric(ev.cssOf(spec, mode, spec), spec, mode);
};

const hex = (rgb: [number, number, number]) =>
  new Color("srgb", rgb).toString({ format: "hex", collapse: false });

interface Measure {
  bg: [number, number, number];
  fg: [number, number, number];
  ratio: number;
}

/** A stack of layers, bottom first, painted into one opaque colour. */
function ground(layers: string[], mode: string, where: string) {
  const [first, ...rest] = layers;
  if (!first) {
    throw new Error(`${where}: no ground`);
  }
  const base = srgb(paint(first, mode));
  if (base[3] < 1) {
    throw new Error(`${where}: its first ground ${first} is translucent`);
  }
  let painted: [number, number, number] = [base[0], base[1], base[2]];
  for (const layer of rest) {
    painted = over(paint(layer, mode), painted);
  }
  return painted;
}

function measure(pair: Pair, theme: Theme): Measure {
  const mode = MODE[theme];
  const under = ground(pair.bg, mode, pair.label);
  const ink = paint(pair.fg, mode).clone();
  ink.alpha = Number(ink.alpha ?? 1) * opacity(pair.fgOpacity, theme, mode);
  const fg = over(ink, under);
  const bg = pair.against ? ground(pair.against, mode, pair.label) : under;
  const ratio = Color.contrastWCAG21(
    new Color("srgb", fg),
    new Color("srgb", bg)
  );
  return { bg, fg, ratio };
}

const floorOf = (floor: Floor, theme: Theme) =>
  typeof floor === "number" ? floor : floor[theme];
/** Two-decimal slack on a known ratio, so a rounding in the mark never fails it. */
const SLACK = 0.005;

const table = process.argv.includes("--table");
const failures: string[] = [];
const knownRows: string[] = [];
const healed: string[] = [];
for (const pair of PAIRS) {
  const cells: string[] = [];
  for (const theme of ["light", "dark"] as const) {
    const m = measure(pair, theme);
    const floor = floorOf(pair.floor, theme);
    const known = pair.known?.[theme];
    const detail = `${pair.label} [${theme}]: ${hex(m.fg)} on ${hex(m.bg)} = ${m.ratio.toFixed(2)}:1, floor ${floor}:1 (${pair.source})`;
    cells.push(m.ratio.toFixed(2));
    if (m.ratio >= floor) {
      if (known !== undefined) {
        healed.push(`${detail}; marked known at ${known}, take the mark off`);
      }
    } else if (known !== undefined && m.ratio >= known - SLACK) {
      knownRows.push(`${detail}; known`);
    } else {
      failures.push(
        known === undefined
          ? detail
          : `${detail}; fell under its known ${known}`
      );
    }
  }
  if (table) {
    const floor =
      typeof pair.floor === "number"
        ? `${pair.floor}`
        : `${pair.floor.light} / ${pair.floor.dark}`;
    console.log(
      `| ${pair.label} | ${floor} | ${pair.source} | ${cells[0]} | ${cells[1]} |`
    );
  }
}

for (const line of knownRows) {
  console.log(`token-contrast: ${line}`);
}
for (const line of healed) {
  console.log(`token-contrast: now holds: ${line}`);
}
if (failures.length > 0) {
  for (const line of failures) {
    console.error(`token-contrast: FAIL ${line}`);
  }
  console.error(
    `token-contrast: ${failures.length} of ${PAIRS.length * 2} promised pairs fall under their floor`
  );
  process.exit(1);
}
console.log(
  `token-contrast: ${PAIRS.length * 2 - knownRows.length} of ${PAIRS.length * 2} promised pairs hold their floor in both themes${knownRows.length > 0 ? `, ${knownRows.length} known under it` : ""}`
);
