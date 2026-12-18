/**
 * A question card on a desk in a conversation's pane as wide as a split
 * leaves it, its context a table of four columns: while it stands, the
 * composer, pill and card as one shape, grows to the pane's column (up to
 * 1200px), and the width it gains goes to what is read (theme.css
 * `dock-reads-wide`, `ask-columns`).
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { REFUND_WINDOW, SEARCH_MODES } from "./question-card-fixtures";
import QuestionCardPaneLive from "./question-card-pane-live.svelte";

export default {
  title: "Composer/Question card in a pane",
  component: QuestionCardPaneLive,
  args: { pane: 1000, questions: SEARCH_MODES },
  parameters: { viewport: 1440 },
  async beforeEach() {
    await standHub({});
    // The card at its own size and split, whatever this page's storage kept.
    (await import("./ask-size.svelte")).askSize.hold(null);
    (await import("./composer-stack.svelte")).stackSizes.hold({});
  },
};

/** A question with a table to read first, in a pane 1000px wide: the composer grows to 948px. */
export const Pane1000 = {};

/** The same in a whole window's pane, 1440px wide: the composer grows to its most, 1200px. */
export const Pane1440 = { args: { pane: 1440 } };

/** The same in a pane 1200px wide. */
export const Pane1200 = { args: { pane: 1200 } };

/** The same in a pane 700px wide, beside another conversation: the composer already fills the column, and the table scrolls. */
export const Pane700 = { args: { pane: 700 } };

/** Two lines to read beside one question, in a pane 1000px wide: it grows as any card with something to read does. */
export const ShortContext = { args: { questions: REFUND_WINDOW } };
