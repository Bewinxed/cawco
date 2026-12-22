/**
 * What the stage bundles for a build (host.ts `mountModule`, served to it
 * as `cawco:stage/story.js`), one bundle for the two that draw its stories:
 * the mount any page of its origin calls (mount.ts), and the build's own
 * page, which draws a Preview with it (preview-page.ts).
 */
import type { MountInPage } from "@cawco/core/stage-mount";
import { type BuiltLoads, type MountStory, storyMounter } from "./mount";
import { drawPreview } from "./preview-page";

/** The stories of a build, over its own loads. */
export function builtStories(loads: BuiltLoads): {
  /** Draws what this page's address asks. */
  drawPage: () => Promise<void>;
  mountStory: MountInPage & MountStory;
} {
  const mountStory = storyMounter(loads);
  return { mountStory, drawPage: () => drawPreview(mountStory) };
}
