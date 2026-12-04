/**
 * CawCo's screen as it ships (Component Story Format 3, live components):
 * the real Shell mounted whole over the parts' fleet (fleet.ts), its top
 * bar, sidebar, pane and Caw's column, at a desk's width. The graph's View
 * draws it at each width and in either scheme.
 */
import ShellLive from "./shell-live.svelte";

export default {
  title: "App/Screen",
  component: ShellLive,
  // The sidebar's room, each a step of the spacing ladder: the tokens'
  // own (theme.css `--spacing-rail-pad-x`, `--spacing-rail-pad-y`). The
  // faces and Allo's settings (type-faces.ts): the product's own faces,
  // Allo's defaults where it is put.
  args: {
    open: "conversation",
    railPadX: "space-2",
    railPadY: "space-1",
    bodyFace: "Timeless Sans",
    titleFace: "Timeless Sans",
    roundness: "Friendly",
    titleWeight: "SemiBold",
    markTile: "16px",
  },
  parameters: { viewport: 1440 },
};

/** A conversation open, three more beside it as tabs. */
export const Conversation = {};

/** caw-landing's page open in its tab. */
export const ProjectPage = { args: { open: "project" } };
