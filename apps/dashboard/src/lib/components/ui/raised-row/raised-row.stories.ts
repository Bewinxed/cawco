/**
 * The kit's RaisedRow (Component Story Format 3, live components) in a frame
 * of its own (raised-row-frame): the way somewhere, as a row.
 */
import RaisedRowFrame from "./raised-row-frame.svelte";

export default {
  title: "Kit/Raised row",
  component: RaisedRowFrame,
};

/** Ways on from a card: into a session, and to a question. */
export const Ways = {
  args: {
    rows: [
      { to: "/session", words: "Moving the Linux tokens onto Secret Service" },
      { words: "Where does a new machine's approval open on a phone?" },
      {
        words:
          "Should a machine that slept say so in the same words as one that lost its network, or name the lid, the battery and the network each apart?",
      },
    ],
  },
};
