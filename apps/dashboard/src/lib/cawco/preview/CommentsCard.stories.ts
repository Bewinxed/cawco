/**
 * The Comments card (Component Story Format 3, live components): the real
 * CommentsCard open from a side card's head glass (comments-card-frame), with
 * stand-in comments and no store read.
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

/** Open on a desk, under the head's Comments item. */
export const Open = { parameters: { viewport: 1440 } };

/** A comment's thread open beside the list. */
export const ThreadOpen = {
  args: { threaded: true },
  parameters: { viewport: 1440 },
};
