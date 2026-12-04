/**
 * The figures of the empties that fill a panel (EmptyState's `scene`): each
 * one's drawing, as scripts/empty-figures.ts draws it once at build time
 * into ./figures, one SVG named for its scene. Each shows CawCo's own
 * objects, literally, in the state its empty's words say, never a machine
 * standing in for the idea; the words are the caller's. Caw is never
 * drawn: where he has a part, the page stands the product's own flat Caw
 * beside the figure (EmptyState's `caw`), and `CAW_IN` names the status he
 * stands in where the kit draws one alone.
 */
import type { CawStatus } from "@cawco/core/project-conversation";

/** Every panel empty with a figure, each drawn to ./figures/<scene>.svg. */
export type FigureScene =
  | "machines"
  | "review"
  | "sessions"
  | "board"
  | "setup"
  | "board-unread"
  | "decisions"
  | "decisions-unread"
  | "decision-page-failed"
  | "routines"
  | "routines-unread"
  | "sources"
  | "view-failed"
  | "transcript"
  | "transcript-unread"
  | "session-offline"
  | "session-missing"
  | "conversation"
  | "files"
  | "hooks"
  | "rules"
  | "rules-none-waiting"
  | "mcp"
  | "delegate-types"
  | "subagents"
  | "accounts"
  | "memory-no-match"
  | "config-missing"
  | "phones"
  | "tools"
  | "page-missing"
  | "page-failed"
  | "artifact-failed"
  | "sign-in-failed"
  | "preview-server"
  | "preview-machine"
  | "preview-hub"
  | "preview-gone"
  | "preview-stalled";

const DRAWN = import.meta.glob<string>("./figures/*.svg", {
  eager: true,
  import: "default",
  query: "?raw",
});

/** A moving part of a drawing: a glow that breathes, or a light that blinks (its glow and its lens). */
const MOVING =
  /<path class="fig-glow loops"[^>]*\/>|<g class="fig-blink loops">.*?<\/g>/gu;
const GLOW = /^<path class="fig-glow[^"]*"/u;
const PATH = /<path[^>]*\/>/gu;
const ROLE = /\srole="[^"]*"/u;
const LABEL = /\saria-label="[^"]*"/u;

/**
 * A drawing as stacked layers, each a whole SVG at the drawing's size: its
 * still parts in drawing order, and each moving part on a layer of its own
 * whose root carries the motion (tokens/empty-figure.css): a glow's breath
 * on its layer's `<svg>`, a light's blink on the box holding its glow's
 * layer and its lens's. An `<svg>` element is a box the compositor can run
 * an opacity on; a part inside one is not, and its loop restyled and
 * repainted the drawing on the main thread every frame it ran, and with it
 * the page's layers (the desk's rail sweep at 4x CPU in Chromium: half the
 * sweep's main thread with a preview's empty figure beside it). The first
 * layer keeps the drawing's name; the rest are hidden from a screen reader.
 */
function layered(svg: string): string {
  const head = svg.slice(0, svg.indexOf(">") + 1);
  const end = svg.lastIndexOf("</svg>");
  const body = svg.slice(head.length, end);
  const parts = [...body.matchAll(MOVING)];
  if (parts.length === 0) {
    return svg;
  }
  const bare = head
    .replace(ROLE, "")
    .replace(LABEL, "")
    .replace("<svg ", '<svg aria-hidden="true" ');
  const layer = (inner: string, motion = "") =>
    `${motion ? bare.replace('class="iso-svg"', `class="iso-svg ${motion}"`) : bare}${inner}</svg>`;
  const moving = (part: string) =>
    GLOW.test(part)
      ? layer(part.replace("fig-glow loops", "fig-glow"), "fig-breath loops")
      : `<span class="fig-blink loops" aria-hidden="true">${[
          ...part.matchAll(PATH),
        ]
          .map(([path]) =>
            GLOW.test(path) ? layer(path, "fig-breath loops") : layer(path)
          )
          .join("")}</span>`;
  let out = "";
  let at = 0;
  for (const part of parts) {
    const still = body.slice(at, part.index);
    if (at === 0) {
      out += `${head}${still}</svg>`;
    } else if (still) {
      out += layer(still);
    }
    out += moving(part[0]);
    at = (part.index ?? 0) + part[0].length;
  }
  const rest = body.slice(at);
  return rest ? out + layer(rest) : out;
}

/** Each scene's drawing, layered once. */
const shown = new Map<string, string>();

/** A scene's drawing, as the build made it, its moving parts on layers of their own (`layered`). */
export const figureOf = (scene: FigureScene): string => {
  const key = `./figures/${scene}.svg`;
  let made = shown.get(key);
  if (made === undefined) {
    made = layered(DRAWN[key] ?? "");
    shown.set(key, made);
  }
  return made;
};

/** Caw's status beside a scene he has a part in, as the kit's own frames draw him. */
export const CAW_IN: Partial<Record<FigureScene, CawStatus>> = {
  board: "idle",
  setup: "idle",
  decisions: "idle",
  routines: "idle",
  review: "idle",
  sessions: "sleeping",
  conversation: "idle",
};
