/**
 * The Comments card (Component Story Format 3, live components): the real
 * CommentsCard hung open from a side card's head glass (comments-card-frame),
 * down to the side card's foot, with stand-in comments and no store read.
 * The card stands at the glass's level and draws its fill, and the glass
 * draws its join solid at that level while the card hangs.
 */
import CommentsCardFrame from "./comments-card-frame.svelte";

export default {
  title: "Preview/Comments card",
  component: CommentsCardFrame,
  args: {
    comments: [
      {
        who: "Maya Okafor",
        words: "The pricing table's second column wraps at 1280.",
      },
      {
        who: "Design pass",
        words: "Moved the plan names onto one line and tightened the gutter.",
      },
      {
        who: "Maya Okafor",
        words:
          "Better. The annual toggle still sits a pixel low next to the heading.",
      },
    ],
  },
};

/** Open on a desk: the card hung from the head's Comments item. */
export const Open = { parameters: { viewport: 1440 } };
