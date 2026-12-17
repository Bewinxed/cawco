/**
 * The pane's switch pressed from each tab to each other (reading only):
 * each move starts on one tab's scene and presses another's segment in the
 * pane's floating switch. A measure of each reads what the switch costs.
 */

import SidePaneLive from "./side-pane-live.svelte";
import type { SideScene } from "./side-scenario.svelte";

export default {
  title: "Session pane switches",
  component: SidePaneLive,
  parameters: { viewport: 1440 },
};

const on = (scene: SideScene) => async () => {
  const { sideScenario } = await import("./side-scenario.svelte");
  sideScenario.scene = scene;
};

interface Play {
  userEvent: {
    click: (el: Element) => Promise<void>;
    wait: (ms: number) => Promise<void>;
  };
}

const visible = (tab: string) =>
  [...document.querySelectorAll(`[role="tab"][data-segment="${tab}"]`)].find(
    (el) => el.getClientRects().length > 0
  );

/** Presses the segment of `tab` the person sees, once the switch has landed in the pane's head. */
const press = (tab: "preview" | "changes" | "files") => async (play: Play) => {
  let segment = visible(tab);
  for (let tries = 0; !segment && tries < 15; tries += 1) {
    await play.userEvent.wait(100);
    segment = visible(tab);
  }
  if (!segment) {
    throw new Error(`no visible ${tab} segment`);
  }
  await play.userEvent.click(segment);
};

/** The pane on Library. */
export const OnFiles = { beforeEach: on("open") };
/** The pane on Preview. */
export const OnPreviewTab = { beforeEach: on("preview") };
/** The pane on Changes. */
export const OnChangesTab = { beforeEach: on("diff") };

/** From Library to Preview. */
export const FilesToPreview = {
  beforeEach: on("open"),
  from: "OnFiles",
  play: press("preview"),
};
/** From Library to Changes. */
export const FilesToChanges = {
  beforeEach: on("open"),
  from: "OnFiles",
  play: press("changes"),
};
/** From Preview to Library. */
export const PreviewToFiles = {
  beforeEach: on("preview"),
  from: "OnPreviewTab",
  play: press("files"),
};
/** From Preview to Changes. */
export const PreviewToChanges = {
  beforeEach: on("preview"),
  from: "OnPreviewTab",
  play: press("changes"),
};
/** From Changes to Library. */
export const ChangesToFiles = {
  beforeEach: on("diff"),
  from: "OnChangesTab",
  play: press("files"),
};
/** From Changes to Preview. */
export const ChangesToPreview = {
  beforeEach: on("diff"),
  from: "OnChangesTab",
  play: press("preview"),
};
