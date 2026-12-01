/**
 * The kit's screen frame (ScreenFrame) in a frame of its own
 * (screen-frame-frame): a page drawn at its own size on a page. Component
 * Story Format 3, live components.
 */
import ScreenFrameFrame from "./screen-frame-frame.svelte";

export default {
  title: "Kit/Screen frame",
  component: ScreenFrameFrame,
};

/** A phone in a bench. */
export const Phone = { args: { look: "phone" } };

/** A page framed under its address. */
export const Framed = { args: { look: "framed" } };

/** The preview's phone, floating over its well. */
export const Floating = { args: { look: "phone", float: true } };
