/**
 * The Comments card (Component Story Format 3, live components): the real
 * CommentsCard open from a side card's head glass (comments-card-frame), and
 * on a phone the sheet that stands in its place, its list, bar and thread
 * the product's own on stand-in comments, no store read.
 */
import tabIcon from "#lib/assets/brand/tab-icon-working.png";
import CommentsCardFrame from "./comments-card-frame.svelte";

export default {
  title: "Preview/Comments card",
  component: CommentsCardFrame,
  args: {
    comments: [
      {
        on: "Pricing table",
        said: [
          "The second column wraps at 1280.",
          "Moved the plan names onto one line and tightened the gutter, so the three columns hold their width down to 1180. Below that the table scrolls inside its own box, with the plan name column kept in view.\n\n- The Team column was 12px wider than the other two, because its price carried the currency twice.\n- The feature rows took their height from the longest name. They now wrap to two lines at most.\n- The footnote under the table moved up with it.",
          "Better. The annual toggle still sits a pixel low next to the heading.",
          "Fixed: the toggle was centred on the heading's box, which carries room for descenders. It's centred on the letters now.\n\nI checked it at 1440, 1280 and 390, in light and dark, and with the browser's text size at 200%.",
          "And the save badge?",
          "It stands beside the toggle at every width, and wraps under it only at 390.",
        ],
      },
      {
        on: "Monthly or annual, the switch over the plans",
        said: ["Say how much annual saves before I press it."],
      },
      { on: "Footer", said: ["The links are one step too grey."] },
      {
        on: "Start free trial",
        said: [
          "Same words as the button in the header, please.",
          "Both say Start free trial now.",
        ],
        resolved: true,
      },
    ],
  },
};

/** Open on a desk, under the head's Comments item, its bar in the card's own glass; on a phone in the well's foot sheet, Close leading the bar. */
export const Open = { parameters: { viewport: 1440 } };

/** Search pressed: the bar is its field, Cancel in glass beside it. */
export const Searching = {
  args: { searching: true },
  parameters: { viewport: 1440 },
};

/** A comment's thread open beside the list, longer than the card: it scrolls between its title and its reply; on a phone in the sheet, Close and Back leading its bar. */
export const ThreadOpen = {
  args: { threaded: true },
  parameters: { viewport: 1440 },
};

const HOLDING = [
  {
    held: true,
    on: "Pricing table",
    said: ["The second column wraps at 1280."],
  },
  {
    held: true,
    on: "Monthly or annual, the switch over the plans",
    said: ["Say how much annual saves before I press it."],
  },
  { on: "Footer", said: ["The links are one step too grey."] },
];

/** Two comments held: Send, with their count, ends the bar; pressed, the note to go with them unfolds under it. */
export const Holding = {
  args: { comments: HOLDING },
  parameters: { viewport: 1440 },
};

/** Send all the hub wouldn't keep: the note stands open again, its words and its picture as they were, and why over them. */
export const NoteRefused = {
  args: {
    comments: HOLDING,
    refused: {
      note: {
        attachments: [
          {
            height: 512,
            kind: "image",
            mediaType: "image/png",
            name: "pricing-1280.png",
            ref: tabIcon,
            size: 48_213,
            width: 780,
          },
        ],
        text: "/frontend-design first, then these two together: they are the same row at 1280.",
      },
      why: "This page's comments hold 4,198,400 of 4,198,400 bytes, so they hold no more. Resolve or delete a comment, then try again.",
    },
  },
  parameters: { viewport: 1440 },
};
