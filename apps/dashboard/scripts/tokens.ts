/**
 * Writes the surface ladder's values, one set for each level a surface
 * stands at (src/lib/tokens/tokens.css, which design.css imports beside
 * theme.css): each a literal colour for light and one for dark, worked out
 * here once from theme.css's palette and roles by the token build's
 * evaluator (@cawco/design-tokens design-css), so no element works one out
 * as it is styled.
 *
 * A surface names its level with `data-level` (ui/elevated `rise`); the
 * rule for that level declares, on the surface, the grounds, the float
 * edge and the lifted inks that stand at it, one step up and one step
 * down, and everything inside inherits them. A piece picks the one it
 * stands at by its recipe alone (theme.css `lift`, `recess`, `surface`,
 * `edge-float`), and a lifted ink by its role (`ink-<role>` beside
 * `lift-ink`): no calc and no colour maths per element.
 *
 * The ladder, as theme.css's surface recipes say it:
 * - its ground: by day level -2 is the recess under bg-2 at 89.3%, -1 bg-2,
 *   0 the page, 1 a panel at 98%, 2 and up the raised white; by night base
 *   1000 under the page, the page's black at level 0, then Flexoki's base 950, 900, 850, 800, and
 *   750 from level 5;
 * - a glass's ground: the ground at 72%, at the level (`--glass`, a glass
 *   that is a level of its own) and a step up (`--glass-up`);
 * - a float's edge at its level (2 where it stands lower): its ring by night
 *   ui-2 at its own share and 0.064 more at level 2, 0.05 more each level
 *   up; its tiers, each the shadow ink at its share once the level reaches
 *   it (0.95 of it from level 3, all of it from 4, then from 5);
 * - a lifted ink (`lift-ink`) at k = its level less one, from 0: by night
 *   0.05 lighter and 12% less chroma for each k;
 * - a tinted ring (`lift-tint`): the ink at 0.28 by day and 0.34 by night;
 * - a recess's edge: sunk below the page (level 0 and under), flat from
 *   level 1, where the level it lands on is some surface's own ground;
 * - one ladder for the pane, `pane`: the session pane, a step above the
 *   shell's ground (the page's, level 0) in both schemes, level 1, and
 *   each level a surface rises to from it (`pane+1` up), a step higher.
 *
 *   bun run tokens
 *   bun scripts/tokens.ts --check   (part of `bun run check`: writes nothing,
 *     and fails when the committed file is not what theme.css makes)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CssEvaluator, type CssToken } from "@cawco/design-tokens/design-css";
import postcss from "postcss";
import { writeOrCheck } from "./lib/generated";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["apps/dashboard/src/lib/tokens/theme.css"];

const DASHBOARD = join(import.meta.dir, "..");
const THEME = "src/lib/tokens/theme.css";
const OUT = "src/lib/tokens/tokens.css";

/** The deepest level a surface opens at: a menu in a popover in a dialog in a sheet, and two more. */
const TOP = 12;
/**
 * The lowest: a well cut into a recess of the shell's bar (level -1, the
 * tab shelf's ground), a level under that; the pane stands at level 1 and
 * its recess at 0, the shell's own ground.
 */
const BOTTOM = -2;

/** The roles a lifted ink is written in (`ink-<role>`, each `--color-<role>`). */
const INKS = [
  "accent",
  "caution",
  "danger",
  "live",
  "needs",
  "success",
  "tx",
  "tx-2",
  "label-blue",
  "label-cyan",
  "label-orange",
  "label-purple",
] as const;

/** A value with each `var(--x)` written `{x}`, as the evaluator reads a reference. */
const refs = (value: string) => value.replace(/var\(--([\w-]+)\)/gu, "{$1}");

/** Every custom property theme.css declares on its root or in its @theme, by name. */
const declared = new Map<string, string>();
postcss
  .parse(readFileSync(join(DASHBOARD, THEME), "utf8"))
  .walkDecls((decl) => {
    const rule = decl.parent;
    const onRoot =
      (rule?.type === "atrule" && rule.name === "theme") ||
      (rule?.type === "rule" && rule.selectors.includes(":root"));
    if (
      onRoot &&
      decl.prop.startsWith("--") &&
      !declared.has(decl.prop.slice(2))
    ) {
      declared.set(decl.prop.slice(2), refs(decl.value));
    }
  });

/** A token path (`color.bg`, `neutral-92`) as theme.css names it. */
const lookup = (path: string): CssToken | undefined => {
  const leaf = path.split(".").at(-1) ?? path;
  for (const name of [`color-${leaf}`, leaf]) {
    const css = declared.get(name);
    if (css !== undefined) {
      return { css, name, variants: {} };
    }
  }
  return undefined;
};
const evaluator = new CssEvaluator(lookup, new Set(["dark"]));

/** A colour's CSS, written to six significant places in the space it was worked out in. */
const literal = (css: string, mode: "base" | "dark") => {
  const colour = evaluator.colour(css, mode, css);
  if (colour.space.id === "oklch") {
    const [l = 0, c = 0, h = 0] = colour.coords.map(Number);
    // As the browser clamps a relative colour's channels.
    colour.coords = [Math.min(1, Math.max(0, l)), Math.max(0, c), h];
  }
  return colour.toString({ precision: 6 });
};

/** A colour in light and in dark, as one value: `light-dark()` where the two differ. */
const pair = (css: string) => {
  const light = literal(css, "base");
  const dark = literal(css, "dark");
  return light === dark ? light : `light-dark(${light}, ${dark})`;
};

/** The ladder's grounds by day, from level -2 (`BOTTOM`) to 2 and over. */
const DAY = [
  "{neutral-89}",
  "{neutral-92}",
  "{neutral-95}",
  "{neutral-98}",
  "{neutral-100}",
];
/** And by night, from level 0 to 5 and over. */
const NIGHT = [
  "{base-black}",
  "{base-950}",
  "{base-900}",
  "{base-850}",
  "{base-800}",
  "{base-750}",
];

/**
 * Where a surface stands on the ladder, by day and by night: one level for
 * both on every surface but a split one, whose ground is one role that
 * may stand at a different level in each scheme.
 */
interface Place {
  day: number;
  night: number;
}

/** A place a whole level up or down. */
const moved = (place: Place, by: number): Place => ({
  day: place.day + by,
  night: place.night + by,
});

/**
 * By night, the one step under the page's black: Flexoki's base 1000, where
 * a surface stands under the page (the top bar's shelf under the tabs, a
 * well cut into the page), so it still reads a step down in the dark.
 */
const NIGHT_UNDER = "{base-1000}";

/** The ground a piece at `place` stands on (theme.css's ladder). */
const groundCss = (place: Place) => {
  const day = DAY[Math.min(DAY.length - 1, Math.max(0, place.day - BOTTOM))];
  const night =
    place.night < 0
      ? NIGHT_UNDER
      : NIGHT[Math.min(NIGHT.length - 1, place.night)];
  return `light-dark(${day}, ${night})`;
};

/** A float's ring and tiers at its own `level` (2 where it stands lower). */
const floatOf = (level: number) => {
  const fl = Math.max(level, 2);
  const step = (0.064 + 0.05 * (fl - 2)).toFixed(3);
  const tier = (share: number) =>
    share === 0
      ? "transparent"
      : pair(
          `light-dark(oklch(from {neutral-0} l c h / ${(0.11 * share).toFixed(4)}), oklch(from {neutral-0} l c h / ${(0.32 * share).toFixed(4)}))`
        );
  return {
    ring: pair(
      `light-dark({color.ui-2}, oklch(from {color.ui-2} l c h / calc(alpha + ${step})))`
    ),
    a: tier(0.95 * Math.min(1, Math.max(0, fl - 2))),
    b: tier(Math.min(1, Math.max(0, fl - 3))),
    c: tier(Math.min(1, Math.max(0, fl - 4))),
  };
};

/** A lifted ink of `role` at k steps above the first level. */
const inkAt = (role: string, k: number) =>
  k === 0
    ? pair(`{color.${role}}`)
    : pair(
        `light-dark({color.${role}}, oklch(from {color.${role}} calc(l + ${(0.05 * k).toFixed(2)}) calc(c * ${(1 - 0.12 * k).toFixed(2)}) h))`
      );

/** What a surface at `place`, named `name` (`--level`), declares for what stands in it. */
const levelDecls = (place: Place, name: string): string[] => {
  // A float's edge and a lifted ink differ by level only by night, and a
  // recess is flat only where both schemes stand on a surface's own ground.
  const level = place.night;
  const float = floatOf(Math.max(place.day, place.night));
  return [
    `--level: ${name};`,
    `--ground: ${pair(groundCss(place))};`,
    `--ground-up: ${pair(groundCss(moved(place, 1)))};`,
    `--ground-down: ${pair(groundCss(moved(place, -1)))};`,
    `--glass: ${pair(`color-mix(in oklab, ${groundCss(place)} 72%, transparent)`)};`,
    `--glass-up: ${pair(`color-mix(in oklab, ${groundCss(moved(place, 1))} 72%, transparent)`)};`,
    `--float-ring: ${float.ring};`,
    `--float-tier-a: ${float.a};`,
    `--float-tier-b: ${float.b};`,
    `--float-tier-c: ${float.c};`,
    // A recess in it lands one level down: below the page (from level 0)
    // it is sunk, the contact shadow inside its top, read where it stands
    // (theme.css `recess`); from level 1 that level is a surface's own
    // ground, and it is flat.
    `--level-flat: ${Math.min(place.day, place.night) >= 1 ? "0 0 #0000" : "initial"};`,
    ...INKS.flatMap((role) => [
      `--ink-${role}-up: ${inkAt(role, Math.max(0, level))};`,
      `--ink-${role}-here: ${inkAt(role, Math.max(0, level - 1))};`,
      `--ink-${role}-down: ${inkAt(role, Math.max(0, level - 2))};`,
    ]),
  ];
};

const block = (selector: string, decls: string[]) =>
  `${selector} {\n${decls.map((one) => `  ${one}`).join("\n")}\n}`;

/**
 * The session pane's place on the ladder (PaneLeaf), below: a step above
 * the shell's ground in both schemes, so the pane reads as the one raised,
 * flat surface between the rail and Caw's column, which stand on the
 * ground.
 */
const PANE: Place = { day: 1, night: 1 };

/** A level as `--level` names it, an ident a style query matches. */
const nameOf = (level: number) => `level-${level}`;
const paneName = (by: number) => (by === 0 ? "pane" : `pane-${by}`);

/**
 * Every level once, by name: its place, and the levels a step up and a
 * step down from it, where the ladder has them (`stepped`).
 */
interface Rung {
  down?: { name: string; place: Place };
  name: string;
  place: Place;
  up?: { name: string; place: Place };
}
const rungs: Rung[] = [];

const levels: string[] = [];
for (let level = BOTTOM; level <= TOP; level += 1) {
  const named = `[data-level="${level}"], .level-${level}`;
  const place = { day: level, night: level };
  levels.push(
    block(
      level === 0 ? `:root,\n${named}` : named,
      levelDecls(place, nameOf(level))
    )
  );
  rungs.push({
    name: nameOf(level),
    place,
    up:
      level < TOP
        ? { name: nameOf(level + 1), place: moved(place, 1) }
        : undefined,
    down:
      level > BOTTOM
        ? { name: nameOf(level - 1), place: moved(place, -1) }
        : undefined,
  });
}
/**
 * The session pane (PaneLeaf): a step above the shell's ground (the page's,
 * level 0), the ladder's level 1 in both schemes, so what is lifted in it stands a real step
 * above it in both schemes; and each level a surface rises to inside it
 * (ui/elevated `rise` from the pane: `pane+1`, `pane+2`, …), the pane's
 * split carried up a step at a time, as far as the ladder's top by night.
 */
for (let by = 0; PANE.night + by <= TOP; by += 1) {
  const place = moved(PANE, by);
  levels.push(
    block(
      by === 0
        ? '[data-level="pane"], .level-pane'
        : `[data-level="pane+${by}"]`,
      levelDecls(place, paneName(by))
    )
  );
  rungs.push({
    name: paneName(by),
    place,
    up:
      PANE.night + by < TOP
        ? { name: paneName(by + 1), place: moved(place, 1) }
        : undefined,
    down: {
      name: by === 0 ? nameOf(PANE.night - 1) : paneName(by - 1),
      place: moved(place, -1),
    },
  });
}

/**
 * The ladder's one rule for a piece that stands a step off what it is in
 * without a level of its own (no `data-level`): a lifted piece (theme.css
 * `control`, `lift`: an option row, a button, a chip, a badge) a step up,
 * a cut one (`recess`: a well) a step down. What stands inside it takes
 * its level from it: each child is the level a step from where the piece
 * stands (its `--level`, read by a style query), with every value that
 * level declares, and what is inside that child inherits them, so a badge
 * in an option row lifts from the row, and a badge in a well from the
 * well, with nothing written per component (the owner's pin 28 on Home:
 * "ideally the token should automatically pick up that it's on an
 * elevated surface"). The piece itself stands where it did: its own
 * recipe reads the level it stands in. A child that is a level of its own
 * (`data-level`, a surface) says its own.
 */
const LIFTED = ":is(.control, .lift):not([data-level]) > :not([data-level])";
const CUT = ".recess:not([data-level]) > :not([data-level])";
const stepped = rungs.flatMap((rung) =>
  [
    rung.up && { inside: LIFTED, to: rung.up },
    rung.down && { inside: CUT, to: rung.down },
  ]
    .filter((one) => one !== undefined)
    .map(({ inside, to }) =>
      [
        `@container style(--level: ${rung.name}) {`,
        block(inside, levelDecls(to.place, to.name))
          .split("\n")
          .map((line) => `  ${line}`)
          .join("\n"),
        "}",
      ].join("\n")
    )
);

/** Each role's lifted ink and tinted ring, as `lift-ink` and `lift-tint` take it, the lift's own level's, a well's or a piece at its own level's. */
/** What draws a lifted ink: `lift-ink`, and the two recipes that take it (`lift-tint`, `lift-solid`). */
const INKED = ":is(.lift-ink, .lift-tint, .lift-solid)";
const inks = INKS.map((role) =>
  [
    block(`.ink-${role}:where(${INKED})`, [
      `color: var(--lift-on, var(--ink-${role}-here));`,
    ]),
    block(`.ink-${role}:where(${INKED}.lift:not([data-level]))`, [
      `color: var(--lift-on, var(--ink-${role}-up));`,
    ]),
    block(`.ink-${role}:where(${INKED}.recess)`, [
      `color: var(--lift-on, var(--ink-${role}-down));`,
    ]),
    block(`.ink-${role}:where(.lift-tint)`, [
      `--lift-ring: ${pair(`light-dark(oklch(from {color.${role}} l c h / 0.28), oklch(from {color.${role}} l c h / 0.34))`)};`,
    ]),
  ].join("\n")
);

/**
 * A head's tint as a mask (design.css `mask-head-tint`): its share at each
 * stop, eased out from whole to none. A mask reads only its alpha, so it is
 * black at each share, with no colour to work out.
 */
const HEAD_TINT = [
  1, 0.996, 0.968, 0.892, 0.744, 0.5, 0.256, 0.108, 0.032, 0.004, 0,
];

/** The edge rule's inks, a control's focus glows, a list's bullet (app.css `prose`) and a head's tint mask, each worked out once. */
const root = [
  `--edge-step-ink: ${pair("oklch(from {color.shadow-ink} l c h / calc(0.75 * alpha))")};`,
  `--edge-tier-ink: ${pair("oklch(from {color.shadow-ink} l c h / calc(0.85 * alpha))")};`,
  `--glow-accent: ${pair("color-mix(in oklab, {color.accent} 35%, transparent)")};`,
  `--glow-danger: ${pair("color-mix(in oklab, {color.danger} 35%, transparent)")};`,
  `--prose-bullet: ${pair("oklch(from {color.tx-2} l c h / 0.55)")};`,
  `--head-tint-mask: linear-gradient(${HEAD_TINT.map((alpha) => `oklch(0% 0 0 / ${alpha})`).join(", ")});`,
];

const made = [
  "/* Generated by `bun run tokens` (scripts/tokens.ts) from theme.css's",
  "   palette and roles. Do not edit: change theme.css or the script, and",
  "   rebuild. Each surface level's grounds, float edge and lifted inks, and",
  "   each role's lifted ink and tinted ring, worked out once. */",
  "",
  "@layer theme {",
  block(":root", root),
  ...levels,
  ...stepped,
  "}",
  "",
  "@layer utilities {",
  ...inks,
  "}",
  "",
].join("\n");

await writeOrCheck({
  made,
  name: "tokens",
  out: OUT,
  standing: `the ladder's ${TOP - BOTTOM + 1} levels, the pane's split ones and ${INKS.length} inks, as theme.css makes them`,
  stale: "is unlike what theme.css makes",
});
