/**
 * The kit's IconToggle (Component Story Format 3, live components): a
 * ghost icon switch with a tooltip whose glyph names its state.
 */
import { IconSound, IconSoundOff } from "#lib/icons.js";
import IconToggle from "./icon-toggle.svelte";

export default {
  title: "Kit/Icon toggle",
  component: IconToggle,
  args: {
    shows: "off",
    label: "Turn sound on",
    ariaLabel: "Sound",
    pressed: false,
    glyphs: { on: IconSound, off: IconSoundOff },
    onclick: () => undefined,
  },
};

/** Off state. */
export const Off = {};

/** Active state. */
export const On = {
  args: { shows: "on", pressed: true, label: "Turn sound off" },
};
