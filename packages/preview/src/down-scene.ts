/** Each hop's figure, on the proxy's own page (down-page.ts) and over a frame (dashboard FrameDown.svelte) alike: the preview's window, dark, with the hop that failed drawn beside it. */
import type { PreviewDown } from "@cawco/core/preview/protocol";

/** The figures the down states draw, by the dashboard's names for them (ui/empty scenes.ts). */
export type DownScene =
  | "page-failed"
  | "preview-gone"
  | "preview-hub"
  | "preview-machine"
  | "preview-server";

const SCENES: Record<PreviewDown, DownScene> = {
  server: "preview-server",
  workspace: "preview-server",
  machine: "preview-machine",
  reach: "preview-machine",
  hub: "preview-hub",
  closed: "preview-gone",
  gone: "preview-gone",
  error: "page-failed",
  crashed: "page-failed",
};

export const downScene = (down: PreviewDown): DownScene => SCENES[down];
