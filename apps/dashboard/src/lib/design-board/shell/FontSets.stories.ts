/**
 * CawCo's screen in the font sets of the font-set pick: the real Shell
 * over the parts' fleet (shell-live.svelte), its conversation in front.
 * Each direction of the pick sets `fontSet` (type-faces.ts `FONT_SETS`)
 * over this one states file, so the graph flips between them in place.
 */
import ShellLive from "./shell-live.svelte";
import type { FontSet } from "./type-faces";

const fontSet: FontSet = "Timeless Sans + Fragment Mono · today's set";

export default {
  title: "App/Font sets",
  component: ShellLive,
  args: { fontSet },
  parameters: { viewport: 1440 },
};

/** The conversation open in front, three more beside it as tabs. */
export const Conversation = {};
