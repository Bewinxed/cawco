/**
 * CawCo's screen in one font set, a direction of the font-set pick: the
 * real Shell over the parts' fleet (shell-live.svelte), its conversation in
 * front, in Inter + Commit Mono (type-faces.ts `FONT_SETS`).
 */
import ShellLive from "../shell-live.svelte";
import type { FontSet } from "../type-faces";

const fontSet: FontSet =
  "Inter + Commit Mono · the research's free neutral mono";

export default {
  title: "App/Font sets/Inter + Commit Mono",
  component: ShellLive,
  args: { fontSet },
  parameters: { viewport: 1440 },
};

/** The conversation open in front, three more beside it as tabs. */
export const Conversation = {};
