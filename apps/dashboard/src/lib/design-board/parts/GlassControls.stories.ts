/**
 * CawCo's Liquid Glass and capsule controls at the glass's 36px height, on
 * one page as they stand today (Component Story Format 3, live
 * components; glass-controls-part.svelte), light over dark: the capsule
 * Button, a side panel's head, the glass beside a block in a reply, a
 * layer's Close, the phone's bar glass and the 32/36/52 heights side by
 * side. An audit to judge their height and chrome by, nothing restyled.
 */
import GlassControlsPart from "./glass-controls-part.svelte";

export default {
  title: "Parts/Glass controls",
  component: GlassControlsPart,
  /* Today's values, which the page's dials start from: the 36px control;
     the side padding the mark box works out for it in the body face,
     (36 - 1lh) / 2 less the 1px edge, plus (1lh - 1cap) / 2 (design.css
     `mark-box`); no least width. */
  args: { height: 36, padding: 12.38, minWidth: 0 },
};

/** Every glass and capsule control together, light over dark. */
export const All = { parameters: { viewport: 1440 } };
