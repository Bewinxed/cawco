/**
 * CawCo's screen in one font set, a direction of the font-set pick: the
 * real Shell over the parts' fleet (shell-live.svelte), its conversation in
 * front, in Allo + Fragment Mono (type-faces.ts `FONT_SETS`).
 */
import ShellLive from "../shell-live.svelte";
import type { FontSet } from "../type-faces";

const fontSet: FontSet =
  "Allo + Fragment Mono · Allo is Josh Puckett's; the mono is the research's suggestion";

export default {
  title: "App/Font sets/Allo + Fragment Mono",
  component: ShellLive,
  args: { fontSet },
  parameters: { viewport: 1440 },
};

/** The conversation open in front, three more beside it as tabs. */
export const Conversation = {};
