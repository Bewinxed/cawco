/**
 * CawCo's screen in one font set, a direction of the font-set pick: the
 * real Shell over the parts' fleet (shell-live.svelte), its conversation in
 * front, in Timeless Sans + Fragment Mono (type-faces.ts `FONT_SETS`).
 */
import ShellLive from "../shell-live.svelte";
import type { FontSet } from "../type-faces";

const fontSet: FontSet = "Timeless Sans + Fragment Mono · today's set";

export default {
  title: "App/Font sets/Timeless Sans + Fragment Mono",
  component: ShellLive,
  args: { fontSet },
  parameters: { viewport: 1440 },
};

/** The conversation open in front, three more beside it as tabs. */
export const Conversation = {};
