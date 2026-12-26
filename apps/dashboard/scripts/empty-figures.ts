/**
 * `bun run empty-figures`: draws the empty states' figures with the Anatomy
 * kit (vendor/anatomy) into src/lib/components/ui/empty/figures/, one SVG each, and
 * writes src/lib/tokens/empty-figure.css, the sheet that paints the kit's
 * parts in the figure's inks (`figure-inks`, theme.css) and runs each
 * figure's one moving part. The page only shows them: no figure costs it
 * script work. With `--check` (part of `bun run check`) it writes nothing
 * and fails when a committed file is not what the drawings make.
 *
 * What a figure draws: CawCo's own objects, literally, in the state the
 * empty's words say, in the kit's isometric finish (lib/empty-figures,
 * parts.ts the objects they share): the machines a person joins, none
 * joined; a project's board with every column empty; a session's pane with
 * nothing said; a Configure page with its list empty; a preview's window
 * dark with the hop that failed beside it. Never a machine or contraption
 * standing in for the idea. Caw is no part of a drawing: where a scene has
 * him, the page stands the product's own flat Caw beside it (ui/empty
 * EmptyState's `caw`).
 *
 * The kit marks a part's tone and its facing with data attributes; the
 * shipped drawing carries them as classes (`tone-hi`, `shade-0`, `lit`),
 * so the sheet reads no attribute state the house's variants would name.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { formatText } from "../../../scripts/fmt";
import type { FigureScene } from "../src/lib/components/ui/empty/scenes";
import {
  accounts,
  configMissing,
  delegateTypes,
  hooks,
  mcp,
  memoryNoMatch,
  phones,
  rules,
  rulesNoneWaiting,
  subagents,
  tools,
} from "./lib/empty-figures/configure";
import { machines } from "./lib/empty-figures/machines";
import {
  previewGone,
  previewHub,
  previewMachine,
  previewServer,
  previewStalled,
} from "./lib/empty-figures/preview";
import {
  board,
  boardUnread,
  decisionPageFailed,
  decisions,
  decisionsUnread,
  routines,
  routinesUnread,
  setup,
  sources,
  viewFailed,
} from "./lib/empty-figures/project";
import { review } from "./lib/empty-figures/review";
import {
  conversation,
  files,
  sessionMissing,
  sessionOffline,
  transcript,
  transcriptUnread,
} from "./lib/empty-figures/session";
import { sessions } from "./lib/empty-figures/sessions";
import {
  artifactFailed,
  pageFailed,
  pageMissing,
  signInFailed,
} from "./lib/empty-figures/shell";
import { writeOrCheck } from "./lib/generated";

/** Every figure, by its scene, the name of the file it is written to. */
const FIGURES: Record<FigureScene, () => string> = {
  machines,
  review,
  sessions,
  board,
  setup,
  "board-unread": boardUnread,
  decisions,
  "decisions-unread": decisionsUnread,
  "decision-page-failed": decisionPageFailed,
  routines,
  "routines-unread": routinesUnread,
  sources,
  "view-failed": viewFailed,
  transcript,
  "transcript-unread": transcriptUnread,
  "session-offline": sessionOffline,
  "session-missing": sessionMissing,
  conversation,
  files,
  hooks,
  rules,
  "rules-none-waiting": rulesNoneWaiting,
  mcp,
  "delegate-types": delegateTypes,
  subagents,
  accounts,
  "memory-no-match": memoryNoMatch,
  "config-missing": configMissing,
  phones,
  tools,
  "page-missing": pageMissing,
  "page-failed": pageFailed,
  "artifact-failed": artifactFailed,
  "sign-in-failed": signInFailed,
  "preview-server": previewServer,
  "preview-machine": previewMachine,
  "preview-hub": previewHub,
  "preview-gone": previewGone,
  "preview-stalled": previewStalled,
};

const TAG = /<([a-zA-Z]+)((?:\s[^>]*?)?)(\/?)>/gu;
const MARK = /\sdata-(tone|shade)="([a-z0-9]+)"/gu;
const FLAG = /\sdata-(lit|seamless)=""/gu;
const FREE = /\sdata-free="[a-z]*"/gu;
const CLASS = /\sclass="([^"]*)"/u;

/** The kit's drawing as the page takes it: its data marks as classes, its line-check marks dropped. */
function shipped(svg: string) {
  return svg.replace(TAG, (_, tag: string, attrs: string, close: string) => {
    const classes: string[] = [];
    const rest = attrs
      .replace(MARK, (_whole, kind: string, value: string) => {
        classes.push(`${kind}-${value}`);
        return "";
      })
      .replace(FLAG, (_whole, flag: string) => {
        classes.push(flag);
        return "";
      })
      .replace(FREE, "");
    if (classes.length === 0) {
      return `<${tag}${rest}${close}>`;
    }
    const merged = CLASS.test(rest)
      ? rest.replace(
          CLASS,
          (_whole, names: string) => ` class="${names} ${classes.join(" ")}"`
        )
      : `${rest} class="${classes.join(" ")}"`;
    return `<${tag}${merged}${close}>`;
  });
}

const SHADES = [0, 1, 2, 3];
const TONES = ["hi", "mid", "faint"];
const DOTS = { hi: 0.85, mid: 0.45, lo: 0.22, faint: 0.12 };

// The figures it makes, held to what it makes; check.ts keys the check on them.
export const checkReads = [
  "apps/dashboard/src/lib/components/ui/empty/",
  "apps/dashboard/src/lib/tokens/",
  "packages/preview/src/figures.ts",
];

/** How a figure is drawn, standing still. */
const STILL = `  /* The figure stands as stacked layers in one cell, each a whole SVG at
     the figure's size (ui/empty/scenes.ts \`layered\`): its still parts,
     and each moving part on a layer of its own, so its loop is the
     compositor's. */
  .empty-figure,
  .empty-figure .fig-blink {
    display: grid;
  }
  .empty-figure > *,
  .empty-figure .fig-blink > * {
    grid-area: 1 / 1;
  }
  .empty-figure svg {
    display: block;
    max-width: 100%;
    height: auto;
    overflow: visible;
  }
  .empty-figure path {
    vector-effect: non-scaling-stroke;
  }
  .empty-figure .iso-fill {
    fill: var(--figure-paper);
    stroke: none;
  }
  /* Every body's tone bands and top, each edged in its own fill at a
     hairline so no seam shows between them (the owner's pin 41: the seams
     read as aliasing); a lit body's in its lit fills. */
  .empty-figure .iso-shade,
  .empty-figure .iso-top {
    stroke-width: 0.4px;
  }
${SHADES.map((shade) => `  .empty-figure .iso-shade.shade-${shade} {\n    fill: var(--figure-shade-${shade});\n    stroke: var(--figure-shade-${shade});\n  }`).join("\n")}
  .empty-figure .iso-top {
    fill: var(--figure-top);
    stroke: var(--figure-top);
  }
  .empty-figure .iso-solid.lit > .iso-top {
    fill: var(--figure-lit-top);
    stroke: var(--figure-lit-top);
  }
  .empty-figure .iso-solid.lit > .iso-shade {
    fill: var(--figure-lit-shade);
    stroke: var(--figure-lit-shade);
  }
  .empty-figure .iso-solid.lit > .iso-edge,
  .empty-figure .iso-line.fig-lit-line {
    stroke: var(--figure-lit);
  }
  .empty-figure .iso-halo {
    fill: var(--figure-halo);
    stroke: none;
    filter: blur(var(--figure-halo-blur));
  }
  .empty-figure .iso-line {
    fill: none;
    stroke: var(--figure-ink-lo);
    stroke-width: var(--figure-weight);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
${TONES.map((tone) => `  .empty-figure .iso-line.tone-${tone} {\n    stroke: var(--figure-ink-${tone});\n  }`).join("\n")}
  .empty-figure .iso-line.tone-lit {
    stroke: var(--figure-lit);
  }
  /* A cable: its outline, and its body inside it in the top's tone. */
  .empty-figure .fig-cable,
  .empty-figure .fig-cable-core {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .empty-figure .fig-cable {
    stroke: var(--figure-ink-mid);
    stroke-width: calc(var(--figure-weight) * 3.6);
  }
  .empty-figure .fig-cable-core {
    stroke: var(--figure-top);
    stroke-width: calc(var(--figure-weight) * 1.8);
  }
  .empty-figure .iso-dots circle {
    fill: var(--figure-ink-hi);
    stroke: none;
  }
${Object.entries(DOTS)
  .map(
    ([tone, share]) =>
      `  .empty-figure .iso-dots.tone-${tone} circle {\n    opacity: ${share};\n  }`
  )
  .join("\n")}
  .empty-figure .fig-lens {
    fill: var(--figure-lit);
    stroke: var(--figure-lit);
    stroke-width: var(--figure-weight);
  }
  .empty-figure .fig-glow {
    fill: var(--figure-glow);
    stroke: none;
    filter: blur(var(--figure-glow-blur));
  }
  .empty-figure .fig-screen {
    fill: var(--figure-glass);
  }
`;

/** Its one moving part. */
const MOVES = `  .empty-figure[data-run] .fig-breath {
    animation: var(--animate-breath);
  }
  .empty-figure[data-run] .fig-blink {
    animation: figure-blink calc(var(--duration-loop) * 1.2) steps(1, end)
      infinite;
  }
  @keyframes figure-blink {
    50% {
      opacity: 0;
    }
  }
`;

const SHEET = `/* Generated by \`bun run empty-figures\` (scripts/empty-figures.ts). Do not
   edit: change the script, and rebuild. The kit's parts (vendor/anatomy,
   ISO_CSS) in an empty state's figure (ui/empty/empty-figure), painted in
   its inks (\`figure-inks\`, theme.css), and its one moving part, which runs
   while the figure is seen and motion is allowed (\`data-run\`): a light
   breathes, a cursor blinks; none moves or is scaled. */

@layer components {
${STILL}${MOVES}}
`;

/**
 * The figures of the pages CawCo serves where none of the dashboard's CSS is
 * (packages/preview empty-page.ts): a preview's down page, a design that
 * can't be drawn.
 */
const SERVED = [
  "page-failed",
  "page-missing",
  "preview-gone",
  "preview-hub",
  "preview-machine",
  "preview-server",
] as const satisfies readonly FigureScene[];
const THEME = "src/lib/tokens/theme.css";
const SERVED_OUT = "../../packages/preview/src/figures.ts";

/** The figure's inks, as theme.css's `figure-inks` declares them. */
function inks(): string {
  const theme = readFileSync(join(import.meta.dir, "..", THEME), "utf8");
  let found: string | undefined;
  postcss.parse(theme).walkAtRules("utility", (rule) => {
    if (rule.params === "figure-inks") {
      found = (rule.nodes ?? [])
        .filter((node) => node.type === "decl")
        .map((node) => `${node.toString()};`)
        .join("\n");
    }
  });
  if (!found) {
    throw new Error(`${THEME} has no figure-inks`);
  }
  return `.empty-figure {\n${found}\n}\n`;
}

const PATHS = /<path class="([^"]*)" d="([^"]*)"/gu;
const WIDTH = /\swidth="([\d.]+)"/u;
const VIEW = /viewBox="(\S+) \S+ (\S+)/u;
const SHADE = /halo|glow/u;
const POINTS = /(-?[\d.]+) -?[\d.]+/gu;

/** `svg` pulled to its start by the room left before its first line, so what is drawn starts on the words' edge; a shadow or a glow is no edge. */
function fromStart(svg: string): string {
  const [, width = "0"] = WIDTH.exec(svg) ?? [];
  const [, left = "0", across = "1"] = VIEW.exec(svg) ?? [];
  const starts = [...svg.matchAll(PATHS)].flatMap(([, names = "", d = ""]) =>
    SHADE.test(names) ? [] : [...d.matchAll(POINTS)].map(([, x]) => Number(x))
  );
  const room =
    ((Math.min(...starts) - Number(left)) * Number(width)) / Number(across);
  return svg.replace(
    "<svg ",
    `<svg style="margin-inline-start:${(-room).toFixed(1)}px" `
  );
}

/** `page-failed` as `PAGE_FAILED`. */
const constantOf = (scene: string) => scene.toUpperCase().replaceAll("-", "_");

for (const [name, draw] of Object.entries(FIGURES)) {
  await writeOrCheck({
    name: "empty-figures",
    out: `src/lib/components/ui/empty/figures/${name}.svg`,
    made: `${shipped(draw())}\n`,
    standing: `${name}.svg stands as drawn`,
    stale: "is not what its drawing makes",
  });
}
await writeOrCheck({
  name: "empty-figures",
  out: "src/lib/tokens/empty-figure.css",
  made: await formatText("src/lib/tokens/empty-figure.css", SHEET),
  standing: "empty-figure.css stands as made",
  stale: "is not what the script makes",
});
await writeOrCheck({
  name: "empty-figures",
  out: SERVED_OUT,
  made: await formatText(
    SERVED_OUT,
    [
      "/** Generated by `bun run empty-figures` (apps/dashboard/scripts/empty-figures.ts): the empty states' figures the pages CawCo serves draw, still, and the sheet that paints them. Do not edit: change the script, and rebuild. */",
      `export const FIGURE_CSS = ${JSON.stringify(inks() + STILL)};`,
      ...SERVED.map(
        (scene) =>
          `export const ${constantOf(scene)} = ${JSON.stringify(fromStart(shipped(FIGURES[scene]())))};`
      ),
      "",
    ].join("\n")
  ),
  standing: "the served pages' figures stand as drawn",
  stale: "is not what its drawings make",
});
