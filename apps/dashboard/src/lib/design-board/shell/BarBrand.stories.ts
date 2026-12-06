/**
 * The bar's brand over the rail, the owner's pick (his pin on the reference
 * layout, "why is this container even here at ALL"): the real Shell over
 * the parts' fleet (shell-live.svelte), a conversation open in front. One
 * live story; each direction is the value it sets on `brandPlace`: `items`
 * (the mark, the wordmark and Start session as plain bar items, no row as
 * wide as the rail) and `toggle` (no brand on the bar, Start session beside
 * the sidebar's toggle).
 */
import ShellLive from "./shell-live.svelte";

export default {
  title: "App/Bar brand",
  component: ShellLive,
  args: { brandPlace: "items" },
  parameters: { viewport: 1440 },
};

/** A conversation open, three more beside it as tabs, the bar's brand as the direction sets it. */
export const Bar = {};
