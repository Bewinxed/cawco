/**
 * `bun run dot-matrix`: writes src/lib/tokens/dot-matrix.css, the dot-matrix
 * status glyphs' strips (B · Micro-glyph, the owner's pick on artifact
 * 5b3d81ce), from their frames (scripts/lib/dot-matrix). With `--check`
 * (part of `bun run check`) it writes nothing and fails when the committed
 * file is not what the frames make.
 *
 * Each glyph is a strip of its distinct frames, one under the next, drawn
 * as a mask (an SVG in a data URL: white dots at each cell's level) over a
 * fill of the element's own ink, so it takes `currentColor` in any tree,
 * a shadow root's or a canvas frame's, with no `<use>` to reach across and
 * no markup of its own. A clip one frame tall shows one frame; the strip
 * steps by `transform` from frame to frame (`steps(1, end)` at each stop),
 * so a frame costs the compositor a move and the page no paint or layout.
 * Under the lit strip stands the grid's unlit dots, at 18% of the ink by
 * day and 22% by night. A glyph is a size container: under 14px it draws the
 * 3×3 grid, from 14px the 4×4 (both strips are in it; the one not drawn is
 * `display: none`, so it runs nothing).
 *
 * The avatar's corner tracer is the same engine on a strip of the ring's
 * frames, in a box as wide as the avatar plus its ring.
 */
import { formatText } from "../../../scripts/fmt";
import { PATTERNS, type Pattern, STATUSES } from "./lib/dot-matrix/patterns";
import { clusterGeo, type Dot, relayFrames } from "./lib/dot-matrix/tracers";
import { writeOrCheck } from "./lib/generated";

const OUT = "src/lib/tokens/dot-matrix.css";
// Below this a glyph draws the 3×3 grid, every dot still legible.
const GRID_STEP = "14px";

const fixed = (v: number, digits = 3) => Number(v.toFixed(digits));
const percent = (v: number) => `${fixed(v * 100, 4)}%`;

/** An SVG as a CSS `url()`, escaped for a data URL. */
const svgUrl = (viewBox: string, body: string) =>
  `url("data:image/svg+xml,${`<svg xmlns='http://www.w3.org/2000/svg' viewBox='${viewBox}' preserveAspectRatio='none' fill='white'>${body}</svg>`
    .replaceAll("#", "%23")
    .replaceAll("<", "%3C")
    .replaceAll(">", "%3E")}")`;

const circle = (cx: number, cy: number, r: number, level = 1) =>
  `<circle cx='${fixed(cx, 2)}' cy='${fixed(cy, 2)}' r='${fixed(r, 2)}'${level < 1 ? ` fill-opacity='${level}'` : ""}/>`;

interface Strip {
  css: string[];
}

/**
 * A strip's rules: its custom properties and mask on its class, and its
 * keyframes, each stop a frame's place in the strip, held to the next.
 */
function strip(
  name: string,
  frames: { l: number[]; d: number }[],
  draw: (levels: number[], row: number) => string,
  view: (count: number) => string,
  rest: number,
  once: boolean
): Strip {
  const key = (l: number[]) => l.map((v) => fixed(v, 2)).join(",");
  const distinct: number[][] = [];
  const index = new Map<string, number>();
  const order = frames.map((f) => {
    const k = key(f.l);
    const known = index.get(k);
    if (known !== undefined) {
      return known;
    }
    index.set(k, distinct.length);
    distinct.push(f.l);
    return distinct.length - 1;
  });
  const count = distinct.length;
  const body = distinct.map((levels, row) => draw(levels, row)).join("");
  const total = frames.reduce((sum, f) => sum + f.d, 0);
  const shift = (frame: number) =>
    `translateY(${fixed((-frame / count) * 100, 5)}%)`;
  let t = 0;
  const stops = order.map((frame, i) => {
    const stop = `  ${percent(t / total)} { transform: ${shift(frame)}; animation-timing-function: steps(1, end); }`;
    t += frames[i]?.d ?? 0;
    return stop;
  });
  const end = once ? (order.at(-1) ?? 0) : (order[0] ?? 0);
  stops.push(`  100% { transform: ${shift(end)}; }`);
  return {
    css: [
      `.${name} {`,
      `  --dm-frames: ${count};`,
      `  --dm-time: ${fixed(total, 0)}ms;`,
      `  --dm-rest: ${fixed((-(order[rest] ?? 0) / count) * 100, 5)}%;`,
      `  animation-name: ${name};`,
      `  mask-image: ${svgUrl(view(count), body)};`,
      "}",
      `@keyframes ${name} {`,
      ...stops,
      "}",
    ],
  };
}

/** A grid pattern's strip: each lit cell a dot of radius .37 at its level. */
function gridStrip(status: string, pattern: Pattern): Strip {
  const { n } = pattern;
  return strip(
    `dm-${n}-${status}`,
    pattern.frames,
    (levels, row) =>
      levels
        .map((level, c) => {
          const lit = fixed(level, 2);
          return lit > 0
            ? circle(
                (c % n) + 0.5,
                row * n + Math.floor(c / n) + 0.5,
                0.37,
                lit
              )
            : "";
        })
        .join(""),
    (count) => `0 0 ${n} ${n * count}`,
    pattern.rest,
    Boolean(pattern.once)
  );
}

/** A grid's unlit dots, radius .2. */
function gridBase(n: number): string[] {
  const dots = Array.from({ length: n * n }, (_, c) =>
    circle((c % n) + 0.5, Math.floor(c / n) + 0.5, 0.2)
  ).join("");
  return [
    `.dm-base-${n} {`,
    `  mask-image: ${svgUrl(`0 0 ${n} ${n}`, dots)};`,
    "}",
  ];
}

/** The corner tracer for an avatar of side `av`: its box, its unlit ring and its strip. */
function tracer(av: number, geometry: Parameters<typeof clusterGeo>): string[] {
  const g = clusterGeo(...geometry);
  const { levels, d } = relayFrames(g);
  const lit = (dots: Dot[], row: number, l: number[]) =>
    dots
      .map((dot, j) => {
        const level = fixed(l[j] ?? 0, 2);
        return level > 0
          ? circle(dot.x, row * g.box + dot.y, dot.r, level)
          : "";
      })
      .join("");
  const ring = strip(
    `dm-tracer-${av}`,
    levels.map((l) => ({ l, d })),
    (l, row) => lit(g.dots, row, l),
    (count) => `0 0 ${g.box} ${g.box * count}`,
    0,
    false
  );
  const unlit = g.dots.map((dot) => circle(dot.x, dot.y, dot.r * 0.5)).join("");
  const inset = (g.box - av) / 2;
  return [
    `.dm-tracer-box-${av} {`,
    `  inset: ${fixed(-inset, 2)}px;`,
    "}",
    `.dm-tracer-base-${av} {`,
    `  mask-image: ${svgUrl(`0 0 ${g.box} ${g.box}`, unlit)};`,
    "}",
    ...ring.css,
  ];
}

const SHARED = [
  "/* A glyph: one frame tall, a size container choosing its grid. */",
  ".dm {",
  "  position: relative;",
  "  display: inline-block;",
  "  flex: none;",
  "  overflow: hidden;",
  "  contain: strict;",
  "  container-type: size;",
  "}",
  "/* The tracer's box round its avatar, which stands `relative`. */",
  ".dm-tracer {",
  "  position: absolute;",
  "  overflow: hidden;",
  "  contain: strict;",
  "  pointer-events: none;",
  "}",
  "/* The unlit dots, at a share of the ink. */",
  ".dm-base {",
  "  position: absolute;",
  "  inset: 0;",
  "  background-color: light-dark(",
  "    color-mix(in oklab, currentColor 18%, transparent),",
  "    color-mix(in oklab, currentColor 22%, transparent)",
  "  );",
  "  mask-size: 100% 100%;",
  "  mask-repeat: no-repeat;",
  "}",
  "/* The lit strip, stepped by transform; a loop stands where the wall",
  "   clock does in it (`--loop-at`, motion/in-step), a one-shot from 0. */",
  ".dm-strip {",
  "  position: absolute;",
  "  inset-inline: 0;",
  "  top: 0;",
  "  block-size: calc(var(--dm-frames) * 100%);",
  "  background-color: currentColor;",
  "  mask-size: 100% 100%;",
  "  mask-repeat: no-repeat;",
  "  will-change: transform;",
  "  animation-duration: var(--dm-time);",
  "  animation-iteration-count: infinite;",
  "  animation-fill-mode: both;",
  "  animation-delay: var(--loop-at, 0s);",
  "}",
  ".dm-once {",
  "  animation-iteration-count: 1;",
  "  animation-delay: 0s;",
  "}",
  `@container (width < ${GRID_STEP}) {`,
  "  .dm-grid-4 {",
  "    display: none;",
  "  }",
  "}",
  `@container (width >= ${GRID_STEP}) {`,
  "  .dm-grid-3 {",
  "    display: none;",
  "  }",
  "}",
  "/* Less motion: each holds its rest frame, but an indeterminate spinner",
  "   keeps turning (The Reduced Motion Rule). */",
  "@media (prefers-reduced-motion: reduce) {",
  "  .dm-strip:not(.dm-keep) {",
  "    animation: none;",
  "    transform: translateY(var(--dm-rest));",
  "  }",
  "}",
];

/**
 * The progress bar's two rows of dots on a 4px pitch, one 4 by 8px tile
 * repeated along the bar, so it fills any width with no measure: the
 * track's unlit dots and the window its lit fill shows through.
 */
const BAR = [
  ".dm-bar-track,",
  ".dm-bar-lit {",
  "  position: absolute;",
  "  inset: 0;",
  "  mask-size: 4px 8px;",
  "  mask-repeat: repeat-x;",
  "}",
  ".dm-bar-track {",
  "  background-color: light-dark(",
  "    color-mix(in oklab, currentColor 18%, transparent),",
  "    color-mix(in oklab, currentColor 22%, transparent)",
  "  );",
  `  mask-image: ${svgUrl("0 0 1 2", circle(0.5, 0.5, 0.2) + circle(0.5, 1.5, 0.2))};`,
  "}",
  ".dm-bar-lit {",
  "  overflow: hidden;",
  `  mask-image: ${svgUrl("0 0 1 2", circle(0.5, 0.5, 0.37) + circle(0.5, 1.5, 0.37))};`,
  "}",
];

const rules = [
  ...SHARED,
  ...BAR,
  ...gridBase(3),
  ...gridBase(4),
  ...([3, 4] as const).flatMap((n) =>
    STATUSES.flatMap((status) => gridStrip(status, PATTERNS[n][status]).css)
  ),
  ...tracer(18, [18, 5, 2.5, 2.7, 2.5, 1.9, 5, 3]),
  ...tracer(32, [32, 9, 3.5, 3, 2.5, 2.1, 7, 5]),
];

const made = await formatText(
  OUT,
  [
    "/* Generated by `bun run dot-matrix` (scripts/dot-matrix.ts) from the",
    "   glyphs' frames. Do not edit: change the frames, or the script, and",
    "   rebuild. */",
    "",
    "@layer components {",
    ...rules,
    "}",
    "",
  ].join("\n")
);

await writeOrCheck({
  made,
  name: "dot-matrix",
  out: OUT,
  standing: `the glyphs' strips, as their frames make them (${STATUSES.length} statuses on two grids, two tracers)`,
  stale: "is unlike what the frames make",
});
