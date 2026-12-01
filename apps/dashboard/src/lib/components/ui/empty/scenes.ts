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

/** A scene's drawing, as the build made it. */
export const figureOf = (scene: FigureScene): string =>
  DRAWN[`./figures/${scene}.svg`] ?? "";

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
