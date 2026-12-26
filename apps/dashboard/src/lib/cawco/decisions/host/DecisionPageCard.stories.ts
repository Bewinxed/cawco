/**
 * A decision page's card on its page (Component Story Format 3, live
 * components; tsk-521): Other is its last option, his own words kept as his
 * answer with no pick. The card and its options are the product's; the
 * page's overlay is page-card-live.svelte's stand-in.
 */
import { commentEntry } from "@cawco/core/words-with-files";
import { hub } from "#lib/platform/hub.js";
import { DECISION_CARD } from "../../transcript/parked-fixtures";
import PageCardLive from "./page-card-live.svelte";

export default {
  title: "Decisions/A card on its page",
  component: PageCardLive,
  args: { card: DECISION_CARD.card, again: 0 },
  parameters: { viewport: "desk" },
};

/** Where a minimized pick stands: two options, the recommended one first, and Other last. */
export const OnPage = {};

const FILE = "6fd1f79555636fd1f79555636fd1f79555636fd1f79555636fd1f79555630002";

/** A note written in CawCo's composer, as the page draws it once it is kept: his words with a session named in them, and the file with them by name. */
export const Noted = {
  args: {
    noted: commentEntry(
      "Per machine, but only once [@Fix the invoice total](cawco:session/ledger#5a167bde) is in: the sheet says why.",
      [
        {
          kind: "file",
          mediaType: "application/pdf",
          name: "retries-by-machine-march.pdf",
          ref: hub.api.files({ hash: FILE })["~path"],
          size: 212_480,
        },
      ]
    ),
  },
};
