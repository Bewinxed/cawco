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

/** The card's minimize, at the end of its title row. */
const MINIMIZE = '[aria-label="Minimize question"]';
/** Its bar on the pill, which brings the card back. */
const RESTORE = '[data-slot="asked-chip"]';
/** The longest a play waits for what it presses to be drawn. */
const DRAWN_MS = 2000;
/** A wait between looks for what is not drawn yet. */
const LOOK_MS = 100;
/** How long the turn is watched after the press. */
const TURN_MS = 600;

interface Play {
  userEvent: {
    wait: (ms: number) => Promise<void>;
  };
}

/** Presses `selector` once it is drawn, then watches the turn. */
const pressing =
  (selector: string) =>
  async ({ userEvent }: Play): Promise<void> => {
    for (let waited = 0; ; waited += LOOK_MS) {
      const target = document.querySelector<HTMLElement>(selector);
      if (target) {
        target.click();
        break;
      }
      if (waited >= DRAWN_MS) {
        throw new Error(`${selector} was never drawn`);
      }
      await userEvent.wait(LOOK_MS);
    }
    await userEvent.wait(TURN_MS);
  };

/** Minimized in a pane 1000px wide: the card folds to its bar and the composer glides back to 720px with it. */
export const Minimized = { from: "Pane1000", play: pressing(MINIMIZE) };

/** Minimized and brought back from its bar in a pane 1000px wide: the card rises again and the composer glides out to 948px with it. */
export const Restored = {
  from: "Pane1000",
  play: async (play: Play) => {
    await pressing(MINIMIZE)(play);
    await pressing(RESTORE)(play);
  },
};

/** Minimized in a pane 1200px wide: the composer glides from 1148px back to 720px. */
export const MinimizedWide = {
  args: { pane: 1200 },
  from: "Pane1200",
  play: pressing(MINIMIZE),
};

/** Minimized and brought back in a pane 1200px wide: the composer glides out to 1148px again. */
export const RestoredWide = {
  args: { pane: 1200 },
  from: "Pane1200",
  play: async (play: Play) => {
    await pressing(MINIMIZE)(play);
    await pressing(RESTORE)(play);
  },
};
