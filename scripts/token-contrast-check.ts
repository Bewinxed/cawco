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
 * plus the component-local paints in design.css and libraries.css
 * (lib/theme-tokens.ts), read by the evaluator (packages/design-tokens/src/design-css.ts, on colorjs.io),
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
import { groundAt, liftInkCss } from "../apps/dashboard/scripts/lib/ladder";
import {
  ACCOUNT_HUES,
  type AccountHue,
} from "../packages/core/src/accounts/kinds";
import { THEME_PATH, themeEvaluator } from "./lib/theme-tokens";

const ev = themeEvaluator();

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
  pickEdge:
    "an off pick's edge (theme.css pick-key, non-text 3:1 WCAG 2.2 SC 1.4.11)",
  strongEdge: "token tx-2 (theme.css, non-text 3:1 WCAG 2.2 SC 1.4.11)",
  inks: "the text inks (theme.css)",
  subtle: "token tx-2 (theme.css)",
  identity: "DESIGN.md, Colour: identity hues; utility identity-ink",
  rim: "session tabs' status rim (design.css pane-tab-rims)",
  tabs: "a pane's session tabs and their shelf (fluid-tabs strips; theme.css shelf)",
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
  strand: "a graph's lines on the surface they are drawn on (PlanLines)",
  textRoles:
    "a text role's words on the ground of the level they stand at (tokens.css, each rung's --color-<role>)",
  tip: "a tooltip's words: tx on its ground, a level above the page (theme.css tip)",
  toast:
    "a toast's words: a float two steps up the ladder, its title tx and its line tx-2 in both schemes (app.css, sonner's toasts)",
  tint: "a change's lines on a label's tint of the ground they stand on (ChangeGlimpse; theme.css --color-label-<hue>-tint, which reads --ground)",
  neutralLabel:
    "a face no hue was picked for: muted ink on the neutral label (MemberFace; theme.css --color-label-neutral)",
  neutralTint:
    "muted words on the neutral label's tint of the ground they stand on (theme.css --color-label-neutral-tint, which reads --ground)",
  statusTile:
    "a status's icon tile: its white glyph on the status's solid fill (icon-tile.svelte, theme.css lift-solid; a glyph is non-text 3:1, WCAG 2.2 SC 1.4.11)",
};

/** A ground: an interface grey is translucent, so it is measured over the page. */
const groundOf = (name: string): string[] =>
  name.startsWith("ui") ? ["bg", name] : [name];

/** An unchosen session tab's fill: the pane's ground a step down (fluid-tabs strips `--tab-fill`). */
/**
 * The session tabs' steps on the ladder (fluid-tabs strips): the chosen tab at the
 * pane's ground (level 1), an unchosen tab a step below it at the shell's
 * (level 0), and the shelf under them a step below that (level -1).
 */
const tabChosen = () => groundAt(1);
const tabFill = () => groundAt(0);
const tabShelf = () => groundAt(-1);

/** The inks that carry a status: fail, needs you, done, live. */
const STATUS_INKS = ["danger", "caution", "needs", "success", "live"];

/**
 * The surface ladder's ground at each level a badge takes (theme.css
 * `surface-ground`, scripts/lib/ladder.ts): from a well cut into a recess of
 * the shell's bar (level -2) to a popover in a dialog (level 5).
 */
const liftGrounds = (): [number, string][] =>
  [-2, -1, 0, 1, 2, 3, 4, 5].map((level) => [level, groundAt(level)]);
/**
 * A text role's words by night on the lighter grounds, measured under the
 * floor (the night ladder is Flexoki's as it ships, its roles unchanged):
 * `${role} ${level}` to its ratio.
 */
const TEXT_ROLE_KNOWN_DARK: Record<string, number> = {
  // tx-2 on the night's lightest ground (750) under 4.30:1 already, washed
  // red over it.
  "tx-2 on red tint 5": 3.94,
  "danger 3": 4.07,
  "caution 3": 4.49,
  "accent 3": 4.45,
  "danger 4": 3.43,
  "caution 4": 3.79,
  "needs 4": 4.26,
  "success 4": 4.41,
  "live 4": 4.17,
  "accent 4": 3.75,
  "danger 5": 2.84,
  "caution 5": 3.14,
  "needs 5": 3.53,
  "success 5": 3.66,
  "live 5": 3.46,
  "accent 5": 3.11,
  "tx-2 5": 4.3,
};

/** theme.css's text, for the declarations the evaluator cannot resolve on their own. */
const THEME_TEXT = readFileSync(
  join(import.meta.dir, "..", THEME_PATH),
  "utf8"
);

/**
 * A label's tint of `ground` (theme.css `--color-label-<hue>-tint`, which
 * mixes its hue into the ground a piece stands on, `--ground`).
 */
const tintOver = (hue: string, under: string) => {
  const found = new RegExp(`--color-label-${hue}-tint:([^;]+);`, "u").exec(
    THEME_TEXT
  )?.[1];
  if (!found) {
    throw new Error(`theme.css declares no --color-label-${hue}-tint`);
  }
  return found
    .replace(/var\(--([\w-]+)\)/gu, "{$1}")
    .replaceAll("{ground}", under);
};

/** A badge's ink at `level`, as `lift-ink` draws it (tokens.css, scripts/lib/ladder.ts). */
const liftInk = (ink: string, level: number) => liftInkCss(ink, level);

/** Every pair. */
const pairsFor = (): Pair[] => [
  // A badge: one step above the surface it stands in (badge.svelte, theme.css
  // `lift`), at each level a badge can take, 1 on the page to 5 in a
  // popover in a dialog. Neutral and status badges both sit on that level's
  // clean lifted ground; status badges carry their hue in ink and ring (`lift-tint`).
  ...liftGrounds().flatMap(([level, under]) => [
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
  // Words in a text role on the ground of each level they stand at: each
  // rung's `--color-<role>` (tokens.css), from a well cut under the page to
  // a popover in a dialog. By night a role is as it ships at every level,
  // and its words on the lighter grounds from level 3 up stand under the
  // floor as measured (TEXT_ROLE_KNOWN_DARK).
  ...liftGrounds().flatMap(([level, under]) =>
    [...STATUS_INKS, "accent", "tx-2"].map((ink) => {
      const known = TEXT_ROLE_KNOWN_DARK[`${ink} ${level}`];
      return {
        label: `${ink} as text at level ${level}`,
        fg: ink,
        bg: [under],
        floor: TEXT,
        ...(known === undefined ? {} : { known: { dark: known } }),
        source: S.textRoles,
      };
    })
  ),
  // A change's added and removed lines on their label's tint of the ground
  // they stand on, at every level (ChangeGlimpse: tx on green, tx-2 on red).
  ...liftGrounds().flatMap(([level, under]) =>
    (
      [
        ["tx", "green"],
        ["tx-2", "red"],
      ] as const
    ).map(([ink, hue]) => {
      const known = TEXT_ROLE_KNOWN_DARK[`${ink} on ${hue} tint ${level}`];
      return {
        label: `${ink} on a ${hue} tint at level ${level}`,
        fg: ink,
        bg: [tintOver(hue, under)],
        floor: TEXT,
        ...(known === undefined ? {} : { known: { dark: known } }),
        source: S.tint,
      };
    })
  ),
  // A face no hue was picked for: its initials or glyph in muted ink on the
  // neutral label (MemberFace; theme.css --color-label-neutral).
  {
    label: "tx-2 on the neutral label",
    fg: "tx-2",
    bg: ["label-neutral"],
    floor: TEXT,
    source: S.neutralLabel,
  },
  // Words on the neutral label's tint of the ground they stand on, at every
  // level, as on any label's tint.
  ...liftGrounds().map(([level, under]) => ({
    label: `tx-2 on the neutral tint at level ${level}`,
    fg: "tx-2",
    bg: [tintOver("neutral", under)],
    floor: TEXT,
    source: S.neutralTint,
  })),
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
    bg: [groundAt(1)],
    floor: TEXT,
    source: S.tip,
  },
  // A toast's title and its line, on its level-2 ground (app.css), whatever
  // scheme sonner's own theme names.
  ...["tx", "tx-2"].map((ink) => ({
    label: `${ink} on a toast (level 2)`,
    fg: ink,
    bg: [groundAt(2)],
    floor: TEXT,
    source: S.toast,
  })),
  // The interface grey's words, on the page.
  {
    label: "tx on ui over bg",
    fg: "tx",
    bg: groundOf("ui"),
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
  // An off pick's edge (theme.css `pick-key`): a key one step above the
  // surface it stands on, its ring the boundary a person reads, against both
  // the key's own fill and that surface, at every level a pick stands on.
  ...[-1, 0, 1, 2, 3, 4].flatMap((level) =>
    (
      [
        ["its fill", level + 1],
        ["its surface", level],
      ] as const
    ).map(([what, at]) => ({
      label: `tx-2 pick-key edge at level ${level} against ${what}`,
      fg: "tx-2",
      bg: [groundAt(at)],
      floor: UI,
      source: S.pickEdge,
    }))
  ),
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
    fg: `light-dark({float-edge-ink}, oklch(from {float-edge-ink} l c h / calc(alpha + ${step})))`,
    bg: ["bg"],
    against: [liftGrounds().find(([l]) => l === level)?.[1] ?? ""],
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
  // A pane's session tabs (fluid-tabs strips): the chosen tab at the pane's ground
  // (level 1), an unchosen tab a step below it, the shelf under them a step
  // below that. The chosen rim meets an unchosen tab and the shelf at its
  // edge; an unchosen tab's name and status mark stand on its fill; the "+"
  // stands on the shelf.
  ...(
    [
      ["live", { light: 0.97, dark: 0.78 }],
      ["caution", { light: 0.97, dark: 0.78 }],
      ["danger", { light: 0.97, dark: 0.78 }],
      ["tx-2", { light: 0.86, dark: 0.62 }],
    ] as const
  ).flatMap(([ink, mix]) =>
    (
      [
        ["against an unchosen tab", tabFill()],
        ["against the shelf", tabShelf()],
      ] as const
    ).map(([where, against]) => ({
      label: `${ink} rim: ${where}`,
      fg: ink,
      fgOpacity: mix,
      bg: [tabChosen()],
      against: [against],
      floor: UI,
      source: S.rim,
    }))
  ),
  {
    label: "tx-2 (an unchosen tab's name) on its fill",
    fg: "tx-2",
    bg: [tabFill()],
    floor: TEXT,
    source: S.tabs,
  },
  ...STATUS_INKS.map((ink) => ({
    label: `${ink} glyph on an unchosen tab`,
    fg: ink,
    bg: [tabFill()],
    floor: UI,
    source: S.tabs,
  })),
  {
    label: 'tx-2 (the "+" glyph) on the shelf',
    fg: "tx-2",
    bg: [tabShelf()],
    floor: UI,
    source: S.tabs,
  },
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
  ...[1, 2, 3, 4]
    .flatMap((n) => [`strand-${n}`, `strand-${n}-quiet`])
    .flatMap((strand) =>
      [0, 1, 2].map((level) => ({
        label: `${strand} at level ${level}`,
        fg: strand,
        bg: [groundAt(level)],
        floor: UI,
        source: S.strand,
      }))
    ),
  {
    label: "nest on bg",
    fg: "nest",
    bg: ["bg"],
    floor: 2.3,
    source: S.nest,
  },
];

const MODE: Record<Theme, string> = { light: "base", dark: "dark" };

const isCss = (s: string) =>
  s.includes("(") || s.startsWith("#") || s.startsWith("{");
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

/** Where one pair's measure in one theme is filed: under its floor, known under it, or holding again. */
interface Rows {
  failures: string[];
  healed: string[];
  knownRows: string[];
}

/** Measures `pair` in `theme`, files it in `rows`, and answers its ratio. */
const judge = (pair: Pair, theme: Theme, rows: Rows) => {
  const m = measure(pair, theme);
  const floor = floorOf(pair.floor, theme);
  const known = pair.known?.[theme];
  const detail = `${pair.label} [${theme}]: ${hex(m.fg)} on ${hex(m.bg)} = ${m.ratio.toFixed(2)}:1, floor ${floor}:1 (${pair.source})`;
  if (m.ratio >= floor) {
    if (known !== undefined) {
      rows.healed.push(
        `${detail}; marked known at ${known}, take the mark off`
      );
    }
  } else if (known !== undefined && m.ratio >= known - SLACK) {
    rows.knownRows.push(`${detail}; known`);
  } else {
    rows.failures.push(
      known === undefined ? detail : `${detail}; fell under its known ${known}`
    );
  }
  return m.ratio.toFixed(2);
};

/** Measures every pair: its failures, the pairs known under their floor and those that now hold. */
const measureAll = () => {
  const pairs = pairsFor();
  const failures: string[] = [];
  const knownRows: string[] = [];
  const healed: string[] = [];
  for (const pair of pairs) {
    const cells = (["light", "dark"] as const).map((theme) =>
      judge(pair, theme, { failures, healed, knownRows })
    );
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
  return { count: pairs.length * 2, failures, healed, knownRows };
};

const { count, failures, healed, knownRows } = measureAll();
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
    `token-contrast: ${failures.length} of ${count} promised pairs fall under their floor`
  );
  process.exit(1);
}
console.log(
  `token-contrast: ${count - knownRows.length} of ${count} promised pairs hold their floor in both themes${knownRows.length > 0 ? `, ${knownRows.length} known under it` : ""}`
);
