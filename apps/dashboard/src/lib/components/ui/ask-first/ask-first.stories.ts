/**
 * The kit's AskFirst (Component Story Format 3, live components): an act
 * that asks first, asked in the floating surface it was picked in, the
 * surface morphing in place into its question and back (ask-first-frame).
 * The meta's args are every story's.
 */
import AskFirstFrame from "./ask-first-frame.svelte";

export default {
  title: "Kit/Ask first",
  component: AskFirstFrame,
  args: { asking: false, height: 300 },
};

/** The menu at rest: its rows, the last one an act that asks first. */
export const Rows = { parameters: { viewport: 390 } };

/** The act picked: the menu itself is its question, with Cancel and the act. */
export const Asking = { args: { asking: true }, parameters: { viewport: 390 } };
