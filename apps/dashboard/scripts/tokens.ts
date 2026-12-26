/**
 * Writes the surface ladder's values, one set for each level a surface
 * stands at (src/lib/tokens/tokens.css, which design.css imports beside
 * theme.css): each a literal colour for light and one for dark, worked out
 * here once from theme.css's palette and roles by the token build's
 * evaluator (@cawco/design-tokens design-css), so no element works one out
 * as it is styled.
 *
 * A level is CSS alone. The page's root is level 0 and the session pane
 * a root of its own (`level-pane`); every other piece takes its level from
 * where it stands, by its recipe (theme.css `lift`, `control`,
 * `surface-flow`, `glass-ground` a step up, `recess` a step down,
 * `surface` and `tip` two, a float): the piece takes its rung itself, by a
 * style query on its parent's `--level` in a rule keyed to its own
 * selector (the ladder's rule, `levelRules` below), and everything inside
 * it inherits that rung; what the piece draws reads the rung it stands on
 * (`--from-*`). A rung declares the grounds, the float edge, the sunk
 * shadow and the lifted inks that stand at it, one step up, one step down
 * and two up. A piece picks the one it stands at by its recipe alone, and
 * a lifted ink by its role (`ink-<role>` beside `lift-ink`): no calc and no
 * colour maths per element, and no script.
 *
 * The ladder, as theme.css's surface recipes say it (scripts/lib/ladder.ts):
 * - its ground: by day paper on the page and on every piece raised off it,
 *   told apart by its shadow, and a recess one step into Flexoki's light
 *   base run from what it is cut into (`--sink`, a depth beside the
 *   level); by night base 1000 under the page, the page's black at level 0,
 *   then Flexoki's base 950, 900, 850, 800, and 750 from level 5;
 * - the interface greys (`--color-ui`, `-ui-2`, `-ui-3`): Flexoki's border,
 *   hovered and active border, two, three and four steps into the run from
 *   the ground they are drawn on;
 * - a glass's ground: the ground at 72%, at the level (`--glass`) and a
 *   step up (`--glass-up`);
 * - the ground fully clear (`--ground-clear`), what a fade into the ground
 *   runs to from it: the ground's own colour at no strength, so the
 *   gradient between them stays the ground's and passes through no grey;
 * - the ring of a float opened at a level (`--float-ring`), which stands
 *   two up: by night its share 0.064 more at level 2, 0.05 more each level
 *   up;
 * - the shadow of a piece lifted at a level and of a float opened there
 *   (`--lift-shadow`, `--float-shadow`), one per level (`shadowOf`), the
 *   float's cast by its arrow's turned box (`--float-shadow-arrow`,
 *   `arrowShadowOf`), and
 *   the room a clip keeps at its foot for the lift of what stands in it
 *   (`--fold-reach`, `reachOf`): one value, a lift's on the pane and one
 *   step in flow above it;
 * - a lifted ink (`lift-ink`) at k = its level less one, from 0: by night
 *   0.05 lighter and 12% less chroma for each k;
 * - a tinted ring (`lift-tint`): the ink at 0.28 by day and 0.34 by night;
 * - a recess's sunk shadow (`--sunk`), cut into a level and landing a step
 *   under it: the contact inside its top always, and under it the step's
 *   inset at the share of a step its ground cannot show;
 * - one ladder for the pane, `pane`: the session pane, level 1, and each
 *   level a surface rises to from it (`pane-1` up), a step higher.
 *
 * It writes the names too (src/lib/tokens/token-names.ts): the durations, the
 * curves and the numbers script may read off the root (motion/curves `dur`,
 * `ease`, `numberOf`), so a token taken out of the theme fails the type check
 * where script still reads it, instead of reading as NaN there.
 *
 * And the values of a page drawn outside the dashboard, on an origin with
 * none of its CSS: the preview's own page (packages/preview own-page.ts),
 * each token its style reads as the page's root holds it, with what that
 * one reads (packages/preview/src/own-page-tokens.ts).
 *
 *   bun run tokens
 *   bun scripts/tokens.ts --check   (part of `bun run check`: writes nothing,
 *     and fails when the committed file is not what theme.css makes)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CssEvaluator, type CssToken } from "@cawco/design-tokens/design-css";
import postcss from "postcss";
import { formatText } from "../../../scripts/fmt";
import { writeOrCheck } from "./lib/generated";
import {
  BOTTOM,
  DEPTH,
  dayCss,
  liftInkCss,
  nightCss,
  UI,
  type Ui,
  uiDayCss,
  uiNightCss,
} from "./lib/ladder";

// Read at run time beyond its imports, the files it makes among them;
// check.ts keys the check on them.
export const checkReads = [
  "apps/dashboard/src/lib/tokens/",
  "apps/dashboard/src/design.css",
  "apps/dashboard/src/app.css",
  "packages/preview/src/empty-page.ts",
  "packages/preview/src/figures.ts",
  "packages/preview/src/own-page.ts",
  "packages/preview/src/own-page-tokens.ts",
];
/** The sheets whose root and theme it reads, from the repository's root. */
const SHEETS = [
  "apps/dashboard/src/lib/tokens/theme.css",
  "apps/dashboard/src/design.css",
  "apps/dashboard/src/lib/tokens/libraries.css",
  "apps/dashboard/src/app.css",
];

const DASHBOARD = join(import.meta.dir, "..");
const THEME = "src/lib/tokens/theme.css";
const OUT = "src/lib/tokens/tokens.css";
const DESIGN = "src/design.css";
const NAMES_OUT = "src/lib/tokens/token-names.ts";
/** The preview's own page, the empty state on it and its figures, and the values their styles read. */
const OWN_PAGE = [
  "packages/preview/src/own-page.ts",
  "packages/preview/src/empty-page.ts",
  "packages/preview/src/figures.ts",
];
const OWN_PAGE_OUT = "../../packages/preview/src/own-page-tokens.ts";

/** The deepest level a surface opens at: a menu in a popover in a dialog in a sheet, and two more. */
const TOP = 12;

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
/** Each custom property `sheet` declares on the page's root or in a @theme. */
const rootDecls = (
  sheet: string,
  take: (name: string, value: string) => void
): void => {
  postcss
    .parse(readFileSync(join(DASHBOARD, sheet), "utf8"))
    .walkDecls((decl) => {
      const rule = decl.parent;
      if (
        decl.prop.startsWith("--") &&
        ((rule?.type === "atrule" && rule.name === "theme") ||
          (rule?.type === "rule" && rule.selectors.includes(":root")))
      ) {
        take(decl.prop.slice(2), decl.value);
      }
    });
};
rootDecls(THEME, (name, value) => {
  if (!declared.has(name)) {
    declared.set(name, refs(value));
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

/** A colour read in one scheme alone, as a literal. */
const lit = (css: string, mode: "base" | "dark") => literal(css, mode);

const block = (selector: string, decls: string[]) =>
  `${selector} {\n${decls.map((one) => `  ${one}`).join("\n")}\n}`;

/** A float's ring at its own `level` (2 where it stands lower): by night its share steps up 0.064 at level 2 and 0.05 more a level. */
const floatRingOf = (level: number) => {
  const step = (0.064 + 0.05 * (Math.max(level, 2) - 2)).toFixed(3);
  return pair(
    `light-dark({float-edge-ink}, oklch(from {float-edge-ink} l c h / calc(alpha + ${step})))`
  );
};

/**
 * A piece's shadow at its own `level`, on Fluid Functionalism's surface
 * model (fluidfunctionalism.com/docs/surfaces; its globals.css
 * `--shadow-light-*`): one shadow per level for every piece that stands
 * there, lifted or floating, so two paper pieces by day read apart by their
 * shadows. Its drops fall straight down (x = 0), each a layer of the drop
 * ink (theme.css `--color-shadow-drop`) at FF's offsets, its blur the
 * offset and its spread half of it drawn in; a piece at level n wears its
 * first n (one from the page up, FF's surface 2), up to all seven (FF's
 * surface 8). Its ring is the edge rule's, drawn apart (`--edge`).
 */
const FF_DROPS = [1, 3, 6, 12, 24, 48, 96];
/** The drops a piece at `level` wears: its first n, one at the least. */
const dropsAt = (level: number) =>
  FF_DROPS.slice(0, Math.min(FF_DROPS.length, Math.max(1, level)));
const shadowOf = (level: number) => {
  const ink = pair("{color.shadow-drop}");
  return dropsAt(level)
    .map((at) => `0 ${at}px ${at}px ${-at / 2}px ${ink}`)
    .join(", ");
};
/**
 * How far a piece's shadow at `level` reaches past its box's foot. A drop
 * at offset Y (blur Y, spread drawn in by Y/2) reaches Y/2 past the box's
 * left and right, nothing past its top, and Y/2 + Y past its foot; the
 * deepest drop reaches furthest.
 */
const reachOf = (level: number) => {
  const deepest = dropsAt(level).at(-1) ?? 0;
  return `${deepest / 2 + deepest}px`;
};
/**
 * The same shadow cast by a box turned 45° (`--float-shadow-arrow`), for a
 * float's arrow (theme.css `layer-arrow`): a box-shadow turns with its box,
 * so each drop's offset is turned back by 45° (down becomes down and to the
 * right by its share, 1/√2) and lands straight down on the page. No shadow
 * is a `filter`: WebKit paints a filter again on every frame something
 * moves over or under it.
 */
const arrowShadowOf = (level: number) => {
  const ink = pair("{color.shadow-drop}");
  return dropsAt(level)
    .map((at) => {
      const along = Number((at / Math.SQRT2).toFixed(3));
      return `${along}px ${along}px ${at}px ${-at / 2}px ${ink}`;
    })
    .join(", ");
};

/** A lifted ink of `role` on a piece standing at `level`, worked out once. */
const inks = new Map<string, string>();
const inkAt = (role: string, level: number) => {
  const key = `${role} ${level}`;
  const known = inks.get(key);
  if (known !== undefined) {
    return known;
  }
  const made = pair(liftInkCss(role, level));
  inks.set(key, made);
  return made;
};

/** The ground's lightness (OKLCH L, 0–1) by night at `level`. */
const nightLightness = (level: number) =>
  Number(
    evaluator.colour(nightCss(level), "dark", nightCss(level)).to("oklch")
      .coords[0] ?? 0
  );
/** The smallest whole step between two night grounds: what a step reads as where its colour alone says it. */
const NIGHT_WHOLE = Math.min(
  ...Array.from({ length: TOP - BOTTOM }, (_, at) => {
    const level = BOTTOM + at;
    return nightLightness(level + 1) - nightLightness(level);
  }).filter((step) => step > 0.001)
);

/** The sunk shadow's ink, worked out from the shadow ink, at `share` of it (a number or a `var()`). */
const sunkInk = (mode: "base" | "dark", share: string) => {
  const ink = evaluator
    .colour(
      "oklch(from {color.shadow-ink} l c h / calc(0.75 * alpha))",
      mode,
      "sunk ink"
    )
    .to("oklch");
  const [l = 0, c = 0, h = 0] = ink.coords.map(Number);
  return `oklch(${(l * 100).toFixed(4)}% ${c.toFixed(6)} ${Number.isNaN(h) ? 0 : h.toFixed(4)} / calc(${Number(ink.alpha ?? 1).toFixed(4)} * ${share}))`;
};

/**
 * A recess's sunk shadow, cut into a rung at `level` and landing a step
 * under it (the owner's ruling, 2026-12-09: "it should always be the
 * current level - 1, with the proper shadow to visually indicate that it's
 * sunk, depending on level"): the shade inside its top (the edge rule's
 * `--sunk-top`), and the step's inset at the share of a step the two
 * grounds cannot show: by day its depth's (`--sink-share`, whole only where
 * the run stops), by night its level's.
 */
const sunkOf = (level: number) => {
  const shown = nightLightness(level) - nightLightness(level - 1);
  const night = Math.min(1, Math.max(0, 1 - shown / NIGHT_WHOLE)).toFixed(3);
  return `var(--sunk-top), inset 0 2px 4px light-dark(${sunkInk("base", "var(--sink-share)")}, ${sunkInk("dark", night)})`;
};

/** A rung's names: its own, and those a step up, a step down and two up from it. */
interface Names {
  down: string;
  float: string;
  here: string;
  label: string;
  up: string;
}

/** A custom property's name (without its `--`) and its value. */
type Decl = readonly [name: string, value: string];

/**
 * What a rung at `level` declares for what stands at it: by night its
 * level's grounds and greys; by day the grounds and greys of the recess
 * depth it stands at (`depthDecls`, `--day-*`), paper a step up and as a
 * float; the ring and shadows of what opens in it, a well's sunk shadow and
 * its lifted inks.
 */
const rungDecls = (level: number, names: Names): Decl[] => {
  const night = (at: number) => lit(nightCss(at), "dark");
  const paper = lit(dayCss(0), "base");
  return [
    ["level", names.here],
    ["level-label", `"${names.label}"`],
    ["ground", `light-dark(var(--day-ground), ${night(level)})`],
    ["ground-up", `light-dark(${paper}, ${night(level + 1)})`],
    ["ground-down", `light-dark(var(--day-ground-down), ${night(level - 1)})`],
    ["ground-float", `light-dark(${paper}, ${night(level + 2)})`],
    ...(Object.keys(UI) as Ui[]).map((role): Decl => [
      `color-${role}`,
      `light-dark(var(--day-${role}), ${lit(uiNightCss(role, level), "dark")})`,
    ]),
    // A float opened here stands two up, a piece lifted here one.
    ["float-ring", floatRingOf(level + 2)],
    ["lift-shadow", shadowOf(level + 1)],
    ["float-shadow", shadowOf(level + 2)],
    ["float-shadow-arrow", arrowShadowOf(level + 2)],
    ["sunk", sunkOf(level)],
    ...INKS.map((role): Decl => [`ink-${role}`, inkAt(role, level)]),
  ];
};

/** A recess depth as `--sink` names it. */
const sinkName = (depth: number) => `sink-${Math.min(DEPTH, depth)}`;

/**
 * What a recess depth declares for what stands at it (the grounds by day):
 * a lift or a float is a fresh sheet of paper (depth 0), a recess one step
 * into the run from what it is cut into, as far as `DEPTH`, where its sunk
 * shadow carries the whole step; the interface greys counted from it.
 */
const depthDecls = (depth: number): Decl[] => [
  ["sink", sinkName(depth)],
  ["day-ground", lit(dayCss(depth), "base")],
  ["day-ground-down", lit(dayCss(depth + 1), "base")],
  ["sink-share", depth + 1 > DEPTH ? "1" : "0"],
  ...(Object.keys(UI) as Ui[]).map((role): Decl => [
    `day-${role}`,
    lit(uiDayCss(role, depth), "base"),
  ]),
];

/**
 * The session pane's level (PaneLeaf): a step above the shell's ground in
 * both schemes, so the pane reads as the one raised surface beside the
 * rail, which stands on the ground.
 */
const PANE = 1;

/** A level as `--level` names it, an ident a style query matches. */
const nameOf = (level: number) =>
  `level-${Math.min(TOP, Math.max(BOTTOM, level))}`;
/** The pane's rungs, as far as the ladder's top. */
const PANE_TOP = TOP - PANE;
const paneName = (by: number) => {
  const at = Math.min(PANE_TOP, by);
  return at === 0 ? "pane" : `pane-${at}`;
};

/** Every rung once: its level, its names, and the selector of a root that stands at it. */
interface Rung {
  level: number;
  names: Names;
  root?: string;
}
const rungs: Rung[] = [];
for (let level = BOTTOM; level <= TOP; level += 1) {
  rungs.push({
    level,
    names: {
      here: nameOf(level),
      up: nameOf(level + 1),
      down: nameOf(level - 1),
      float: nameOf(level + 2),
      label: String(level),
    },
    // The page's root is level 0: what opens on the page climbs from it.
    root: level === 0 ? ":root" : undefined,
  });
}
/**
 * The session pane (PaneLeaf), a root of its own (`level-pane`): level 1, a
 * step above the shell's ground (the page's, level 0), so what is lifted in
 * it stands a real step above it; and each rung a piece steps to inside it
 * (`pane-1`, `pane-2`, …), a step higher each, as far as the ladder's top.
 */
for (let by = 0; by <= PANE_TOP; by += 1) {
  rungs.push({
    level: PANE + by,
    names: {
      here: paneName(by),
      up: paneName(by + 1),
      down: by === 0 ? nameOf(PANE - 1) : paneName(by - 1),
      float: paneName(by + 2),
      label: by === 0 ? "pane" : `pane+${by}`,
    },
    root: by === 0 ? ".level-pane" : undefined,
  });
}
const rungNamed = new Map(rungs.map((rung) => [rung.names.here, rung]));

/**
 * The pane's frame (Shell: the sidebar, and the bar its tabs stand in), a
 * root a step below the pane in both schemes (`level-pane-down`): by night
 * the page's level, by day a recess one deep, so the conversation is the
 * base the desk counts from (the owner's pin on Home's elevations,
 * 2026-12-23: "convo is base, left bar one level down … inactive tabs 1
 * level down, and the tab bar behind them is 1 level below"). What steps
 * inside it steps from there: a well a step deeper by day as by night.
 */
const PANE_FRAME = (() => {
  const rung = rungNamed.get(nameOf(PANE - 1));
  if (!rung) {
    throw new Error("the ladder makes no rung a step below the pane");
  }
  return {
    selector: ".level-pane-down",
    level: rung.level,
    names: { ...rung.names, label: "pane-1" },
    depth: 1,
  };
})();
/** The values of the rung `name` names. */
const rungOf = (name: string): Decl[] => {
  const rung = rungNamed.get(name);
  if (!rung) {
    throw new Error(`the ladder names a rung it does not make: ${name}`);
  }
  return rungDecls(rung.level, rung.names);
};

/** Every custom property the stylesheets declare on the root or in @theme, by name. */
const rootValues = (() => {
  const values = new Map<string, string>();
  for (const sheet of SHEETS) {
    postcss
      .parse(readFileSync(join(DASHBOARD, "../..", sheet), "utf8"))
      .walkDecls((decl) => {
        const holder = decl.parent;
        const onRoot =
          (holder?.type === "rule" && holder.selectors.includes(":root")) ||
          (holder?.type === "atrule" && holder.name === "theme");
        if (!(decl.prop.startsWith("--") && onRoot)) {
          return;
        }
        for (
          let up = holder?.parent;
          up && up.type !== "root";
          up = up.parent
        ) {
          if (up.type === "atrule" && up.name !== "layer") {
            return;
          }
        }
        values.set(decl.prop.slice(2), decl.value.replace(/\s+/gu, " "));
      });
  }
  return values;
})();

/**
 * What a rung's values are read into, wherever they are declared again (a
 * root, a piece that steps): its glass, and from the root's own values, as
 * far as one reads another, a label's tint and the edge rule's inks and
 * stacks. Each is worked out where the ground it reads is declared, and
 * what stands inside inherits it.
 */
const READ_FROM_THE_GROUND = ((): Decl[] => {
  const from = new Set([
    "ground",
    ...Object.keys(UI).map((role) => `color-${role}`),
  ]);
  const derived: Decl[] = [
    ["glass", "color-mix(in oklab, var(--ground) 72%, transparent)"],
    ["glass-up", "color-mix(in oklab, var(--ground-up) 72%, transparent)"],
    ["ground-clear", "color-mix(in oklab, var(--ground) 0%, transparent)"],
  ];
  for (let grew = true; grew;) {
    grew = false;
    for (const [name, value] of rootValues) {
      if (
        !from.has(name) &&
        [...from].some((one) => value.includes(`var(--${one})`))
      ) {
        from.add(name);
        derived.push([name, value]);
        grew = true;
      }
    }
  }
  return derived;
})();

/**
 * The ladder's names, each a set a piece that steps declares under its own
 * prefix:
 * - `--from-<name>`: the value of `<name>` on the rung the piece stands on,
 *   its parent's. Whatever the piece itself draws reads it (the stylesheet's
 *   reads of a rung's name are written `var(--from-<name>, var(--<name>))`
 *   where it enters the build, core ladder-steps.ts), so a piece that steps
 *   draws where it stands as it did when only its children stepped.
 * - `--next-<step>-<name>`: the value on the rung a step `up`, `down` or
 *   `float` (two up) from there, which its step (`steps-up`, …) declares
 *   under the rung's own names, for everything inside it.
 */
const RUNG_NAMES = rungOf(nameOf(0)).map(([name]) => name);
const DEPTH_NAMES = depthDecls(0).map(([name]) => name);
/** What a piece that steps draws with: the values of the rung it stands on, but the two its rung is matched by. */
const FROM_NAMES = [
  ...RUNG_NAMES,
  ...DEPTH_NAMES,
  ...READ_FROM_THE_GROUND.map(([name]) => name),
].filter((name) => name !== "level" && name !== "sink");
const FROM = new Set(FROM_NAMES);

const write = (decls: readonly Decl[]) =>
  decls.map(([name, value]) => `--${name}: ${value};`);
/** `decls` under `prefix`, each of `renamed` it reads read under it too. */
const under = (
  prefix: string,
  decls: readonly Decl[],
  renamed: ReadonlySet<string> = new Set()
): Decl[] =>
  decls.map(([name, value]) => [
    `${prefix}${name}`,
    value.replace(/var\(--([\w-]+)/gu, (whole, read: string) =>
      renamed.has(read) ? `var(--${prefix}${read}` : whole
    ),
  ]);
/** The values on the rung a piece stands on, as it reads them for what it draws. */
const fromDecls = (decls: readonly Decl[]) =>
  under(
    "from-",
    decls.filter(([name]) => FROM.has(name)),
    FROM
  );

/** The selectors core ladder-steps.ts writes in, where the stylesheet enters the build. */
const STEPPERS = ".ladder-steppers";
/**
 * What a piece that steps draws on its `::before` and `::after`, and a
 * recipe drawn on a `::before` (`before:lift`): each takes what its element
 * draws with (`--from-*`, which does not inherit), or, where its element
 * steps not, nothing, and reads the rung it stands in.
 */
const STEPPER_PARTS = ".ladder-stepper-parts";

const container = (query: string, decls: readonly Decl[]) =>
  [
    `@container ${query} {`,
    block(STEPPERS, write(decls))
      .split("\n")
      .map((line) => `  ${line}`)
      .join("\n"),
    "}",
  ].join("\n");

/**
 * The ladder's rule, for each rung a piece can stand on: a piece whose
 * recipe steps (theme.css `lift`, `control`, `surface-flow` and
 * `glass-ground` a step up, `recess` a step down, `surface` and `tip` two)
 * takes its rung by a style query on its parent's `--level`, in a rule keyed
 * to the piece's own selector, which core ladder-steps.ts reads from the
 * stylesheet's rules that step and writes in for `.ladder-steppers`; no rule
 * stands on every element. It declares the values of the rung the piece
 * stands on (`--from-*`, what it draws with) and of the rungs a step up, down
 * and two up from it (`--next-*`), and its step (`steps-up`, `stepValues`
 * below) declares the rung it takes under the rung's own names, which
 * everything inside it inherits: a badge in an option row lifts from the row, a well in a frame
 * sinks from the frame and a menu in a card floats from the card, at any
 * depth, with nothing written per component (the owner's pin 28 on Home:
 * "ideally the token should automatically pick up that it's on an elevated
 * surface"; and 2026-12-09: no script decides a level). A root
 * (`level-pane`) says its own.
 */
const levelRules = rungs.map((rung) =>
  container(`style(--level: ${rung.names.here})`, [
    ...fromDecls(rungDecls(rung.level, rung.names)),
    ...under("next-up-", rungOf(rung.names.up)),
    ...under("next-down-", rungOf(rung.names.down)),
    ...under("next-float-", rungOf(rung.names.float)),
  ])
);
/** The same by its parent's recess depth (`--sink`): its own grounds by day, and a well's, a step deeper. */
const depthRules = Array.from({ length: DEPTH + 1 }, (_, depth) =>
  container(`style(--sink: ${sinkName(depth)})`, [
    ...fromDecls(depthDecls(depth)),
    ...under("next-down-", depthDecls(depth + 1)),
  ])
);

/**
 * A step's values (theme.css `steps-up`, `steps-down`, `steps-float`): the
 * rung it takes, under the rung's own names, a lift's or a float's a fresh
 * sheet. Core ladder-steps.ts writes them into each rule that steps, where
 * the step stands in the cascade, and drops this rule.
 */
const stepValues = (step: "up" | "down" | "float") =>
  block(
    `.ladder-step-${step}`,
    write([
      ...RUNG_NAMES.map((name): Decl => [name, `var(--next-${step}-${name})`]),
      ...(step === "down"
        ? DEPTH_NAMES.map((name): Decl => [name, `var(--next-down-${name})`])
        : depthDecls(0)),
    ])
  );

const registered = (name: string) =>
  `@property --${name} {\n  syntax: "*";\n  inherits: false;\n}`;
/**
 * The names a piece that steps reads what it draws with: never inherited,
 * so an element inside it reads its own rung. The `--next-*` a step takes
 * from are left to inherit, unread below the piece that declares them: a
 * registered property is worked out on every element, and the 82 of them
 * cost a whole-tree restyle of the session screen about a tenth of its time
 * (Chromium at 4x, 249 against 237ms).
 */
const REGISTERED = FROM_NAMES.map((name) => `from-${name}`);

/** The roots: the page (with the root's own values, `root` below) and the pane, each at its rung, a fresh sheet. */
const rootsWith = (own: string[]) =>
  rungs
    .flatMap((rung) =>
      rung.root
        ? [
            block(rung.root, [
              ...(rung.root === ":root" ? own : []),
              ...write(rungDecls(rung.level, rung.names)),
              ...write(depthDecls(0)),
              ...write(READ_FROM_THE_GROUND),
            ]),
          ]
        : []
    )
    .concat(
      block(PANE_FRAME.selector, [
        ...write(rungDecls(PANE_FRAME.level, PANE_FRAME.names)),
        ...write(depthDecls(PANE_FRAME.depth)),
        ...write(READ_FROM_THE_GROUND),
      ])
    );

/** What draws a lifted ink: `lift-ink`, and the two recipes that take it (`lift-tint`, `lift-solid`). */
const INKED = ":is(.lift-ink, .lift-tint, .lift-solid)";
/**
 * Each role's lifted ink and tinted ring, as `lift-ink` and `lift-tint`
 * take it: a piece's at the level it stands at, a lift's a step up, a
 * well's a step down.
 */
const inkRules = INKS.map((role) =>
  [
    block(`.ink-${role}:where(${INKED})`, [
      `color: var(--lift-on, var(--ink-${role}));`,
    ]),
    block(`.ink-${role}:where(${INKED}.lift)`, [
      `color: var(--lift-on, var(--next-up-ink-${role}));`,
    ]),
    block(`.ink-${role}:where(${INKED}.recess)`, [
      `color: var(--lift-on, var(--next-down-ink-${role}));`,
    ]),
    block(`.ink-${role}:where(.lift-tint)`, [
      `--lift-ring: ${pair(`light-dark(oklch(from {color.${role}} l c h / 0.28), oklch(from {color.${role}} l c h / 0.34))`)};`,
    ]),
  ].join("\n")
);

/**
 * The same under a title that stands over the rows in no glass of its own
 * (scroll-edge/head-fade.svelte `titled`), each stop its alpha and how far
 * down the band it stands, percent: near whole down to the title's foot, so
 * what passes under it is a trace of itself, then gone by the band's foot;
 * and its blur, whole as far, then with it.
 */
const HEAD_TITLE = [
  [0.9, 62],
  [0.8, 70],
  [0.45, 81],
  [0.1, 92],
  [0, 100],
] as const;
const HEAD_TITLE_BLUR = [
  [1, 62],
  [0.5, 81],
  [0, 100],
] as const;
const stopsOf = (stops: readonly (readonly [number, number])[]) =>
  stops.map(([alpha, at]) => `oklch(0% 0 0 / ${alpha}) ${at}%`).join(", ");
/**
 * A head's tint as a mask (design.css `mask-head-tint`): its share at each
 * stop, eased out from whole to none. A mask reads only its alpha, so it is
 * black at each share, with no colour to work out. The curve is its own
 * mirror, so the same stops read upwards (`--head-tint-mask-up`) are what it
 * leaves: a fill coming up out of its top edge (`mask-top-dissolve-*`).
 */
const HEAD_TINT = [
  1, 0.996, 0.968, 0.892, 0.744, 0.5, 0.256, 0.108, 0.032, 0.004, 0,
];

/** A control's focus glows, a list's bullet (app.css `prose`) and a head's tint mask, each worked out once. */
const root = [
  `--glow-accent: ${pair("color-mix(in oklab, {color.accent} 35%, transparent)")};`,
  `--glow-danger: ${pair("color-mix(in oklab, {color.danger} 35%, transparent)")};`,
  `--prose-bullet: ${pair("oklch(from {color.tx-2} l c h / 0.55)")};`,
  `--head-tint-mask: linear-gradient(${HEAD_TINT.map((alpha) => `oklch(0% 0 0 / ${alpha})`).join(", ")});`,
  `--head-tint-mask-up: linear-gradient(to top, ${HEAD_TINT.map((alpha) => `oklch(0% 0 0 / ${alpha})`).join(", ")});`,
  `--head-title-mask: linear-gradient(${stopsOf(HEAD_TITLE)});`,
  `--head-title-blur-mask: linear-gradient(${stopsOf(HEAD_TITLE_BLUR)});`,
];

const made = [
  "/* Generated by `bun run tokens` (scripts/tokens.ts) from theme.css's",
  "   palette and roles. Do not edit: change theme.css or the script, and",
  "   rebuild. Each surface level's grounds, greys, float edge, shadows and",
  "   lifted inks, each recess depth's grounds by day, and each role's",
  "   lifted ink and tinted ring, worked out once. */",
  "",
  "/* A piece's step (theme.css `steps-up`, `steps-down`, `steps-float`): its",
  "   own, never inherited; core ladder-steps.ts finds the rules that step by it. */",
  registered("ladder-next"),
  "",
  "/* The room a clip keeps at its foot (design.css `fold-room-*`,",
  "   edge-fade.css `kit-edge-fade-block`): a lift's on the pane and one step",
  "   in flow above it (a lifted piece inside a lifted piece there), at every",
  "   level alike; a deeper shadow is cut at a fold. Its own, never inherited:",
  "   a clip that says its content is flat (`fold-flat`, 0px) says it of",
  "   itself, never of a scroller inside it. */",
  `@property --fold-reach {\n  syntax: "<length>";\n  inherits: false;\n  initial-value: ${reachOf(PANE + 2)};\n}`,
  "",
  "/* The values a piece that steps draws with (`from-`): its own, never",
  "   inherited (tokens.ts, the ladder's rule). */",
  ...REGISTERED.map(registered),
  "",
  "@layer theme {",
  stepValues("up"),
  stepValues("down"),
  stepValues("float"),
  ...rootsWith(root),
  ...levelRules,
  ...depthRules,
  block(STEPPERS, [
    ...write(READ_FROM_THE_GROUND),
    ...write(fromDecls(READ_FROM_THE_GROUND)),
  ]),
  block(
    STEPPER_PARTS,
    FROM_NAMES.map((name) => `--from-${name}: inherit;`)
  ),
  "}",
  "",
  "@layer utilities {",
  ...inkRules,
  "}",
  "",
].join("\n");

/** The names script reads a token by, with its value: design.css's own on the root among them. */
const named = new Map(declared);
rootDecls(DESIGN, (name, value) => {
  if (!named.has(name)) {
    named.set(name, refs(value));
  }
});
const unionOf = (type: string, says: string, of: string[]): string =>
  `/** ${says} */\nexport type ${type} =\n${of.map((name) => `  | "--${name}"`).join("\n")};\n`;
const family = (prefix: string): string[] =>
  [...named.keys()].filter((name) => name.startsWith(prefix));
/**
 * What reads as a number: a custom property registered as one, which the
 * browser works out to px or a bare number, or one written as such. Any
 * other is read as it is written (`calc(…)`), which is no number.
 */
const NUMBER_SYNTAX = /syntax:\s*"<(?:length|number|integer)>"/u;
const PLAIN_NUMBER = /^-?[\d.]+(?:px)?$/u;
const measured = new Set<string>();
postcss
  .parse(readFileSync(join(DASHBOARD, DESIGN), "utf8"))
  .walkAtRules("property", (rule) => {
    if (NUMBER_SYNTAX.test(rule.toString())) {
      measured.add(rule.params.trim().slice(2));
    }
  });
const numbers = [...named]
  .filter(
    ([name, value]) =>
      measured.has(name) ||
      (PLAIN_NUMBER.test(value.trim()) && !name.startsWith("font-weight"))
  )
  .map(([name]) => name)
  .sort();

/** Each token `source` reads by `var()`, and what each of those reads in turn, as the page's root (level 0, a fresh sheet) holds it: a colour worked out, any other as it is written. */
const rootTokensRead = (source: string): Decl[] => {
  const onRoot = new Map<string, string>([
    ...rootValues,
    ...READ_FROM_THE_GROUND,
    ...depthDecls(0),
    ...rungOf(nameOf(0)),
  ]);
  const read = new Map<string, string>();
  // What the page's own rules declare (the figure's inks) is none of the root's.
  const own = new Set(
    [...source.matchAll(/--([\w-]+):/gu)].map(([, name]) => name)
  );
  const take = (css: string, by: string): void => {
    for (const [, name = "", spare] of css.matchAll(
      /var\(--([\w-]+)\s*(,)?/gu
    )) {
      // One written with a value of its own to fall back on may be undeclared.
      if (read.has(name) || own.has(name) || (spare && !onRoot.has(name))) {
        continue;
      }
      const held = onRoot.get(name);
      if (held === undefined) {
        throw new Error(`${by} reads --${name}, which no root declares`);
      }
      const value =
        name.startsWith("color-") && !RUNG_NAMES.includes(name)
          ? pair(`{color.${name.slice("color-".length)}}`)
          : held;
      read.set(name, value);
      take(value, `--${name}`);
    }
  };
  take(source, "own-page.ts");
  return [...read].sort(([a], [b]) => (a < b ? -1 : 1));
};

await writeOrCheck({
  made: await formatText(
    OWN_PAGE_OUT,
    [
      "/** Generated by `bun run tokens` (apps/dashboard/scripts/tokens.ts): each token own-page.ts reads, as the dashboard's root holds it. Do not edit: change theme.css, or what own-page.ts reads, and rebuild. */",
      "export const OWN_PAGE_TOKENS = `",
      ...write(
        rootTokensRead(
          OWN_PAGE.map((file) =>
            readFileSync(join(DASHBOARD, "../..", file), "utf8")
          ).join("\n")
        )
      ),
      "`;",
      "",
    ].join("\n")
  ),
  name: "tokens",
  out: OWN_PAGE_OUT,
  standing: "the preview's own page, as the root's tokens make it",
  stale: "is unlike the tokens own-page.ts reads",
});
await writeOrCheck({
  made: await formatText(
    NAMES_OUT,
    [
      "/* Generated by `bun run tokens` (scripts/tokens.ts) from the root's tokens in\n   theme.css and design.css. Do not edit: change them, and rebuild. */\n",
      unionOf(
        "DurationToken",
        "A length of the house's motion.",
        family("duration-")
      ),
      unionOf("EaseToken", "A curve of the house's motion.", family("ease-")),
      unionOf(
        "NumberToken",
        "A length, a scale or a share on the root.",
        numbers
      ),
    ].join("\n")
  ),
  name: "tokens",
  out: NAMES_OUT,
  standing: `${named.size} token names, as the root declares them`,
  stale: "is unlike the tokens on the root",
});
await writeOrCheck({
  made,
  name: "tokens",
  out: OUT,
  standing: `the ladder's ${TOP - BOTTOM + 1} levels, the pane's ${PANE_TOP + 1}, ${DEPTH + 1} recess depths and ${INKS.length} inks, as theme.css makes them`,
  stale: "is unlike what theme.css makes",
});
