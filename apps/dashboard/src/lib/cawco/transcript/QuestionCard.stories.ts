/**
 * A question card grown out of the composer, over the conversation it is
 * asked in (Component Story Format 3, live): the real composer
 * (parked-prompt-live.svelte) grown into what the agent asks. Where the
 * composer has a desk's width, what the question gives to read stands on
 * the left, scrolling by itself, and the question with its every answer on
 * the right (theme.css `ask-columns`); on a phone the card is one column, as
 * before. The card keeps its height cap: its share of the composer's column,
 * passed by what the answer needs up to 60%.
 */

import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { DECISION_CARD } from "./parked-fixtures";
import ParkedPromptLive from "./parked-prompt-live.svelte";
import {
  CHECKOUT_PLAN,
  REFUND_WINDOW,
  ROUTE_NAME,
} from "./question-card-fixtures";

export default {
  title: "Composer/Question card",
  component: ParkedPromptLive,
  args: { items: [], questions: CHECKOUT_PLAN, height: 860 },
  // The hub reached (hub/hub-fixture.ts): the page's socket met at the
  // network's edge, its board sent.
  async beforeEach() {
    await standHub({});
  },
};

interface Play {
  canvas: {
    getByRole: (role: string, options: { name: RegExp }) => HTMLElement;
  };
  userEvent: {
    click: (element: Element) => Promise<void>;
    type: (element: Element, text: string) => Promise<void>;
    wait: (ms: number) => Promise<void>;
  };
}

const CARD_FIRST = /Card first/u;
const NEXT = /^Next$/u;
const OTHER = /Other/u;
const YOUR_ANSWER = /Your answer to/u;

/** Longer than the card takes to grow out of the composer. */
const GROWN_MS = 1500;

/** A plan of twenty steps beside the first of three questions and its five answers. */
export const Live = {};

/** Two lines to read beside one question. */
export const ShortContext = { args: { questions: REFUND_WINDOW } };

/** A question with nothing to read first: one column, as it was. */
export const NothingToRead = { args: { questions: ROUTE_NAME } };

/** Card first picked and Next pressed: the second of three, its own two lines beside it. */
export const SecondOfThree = {
  from: "Live",
  play: async ({ canvas, userEvent }: Play) => {
    // The card grows out of the composer first.
    await userEvent.wait(GROWN_MS);
    await userEvent.click(canvas.getByRole("radio", { name: CARD_FIRST }));
    await userEvent.click(canvas.getByRole("button", { name: NEXT }));
    await userEvent.wait(400);
  },
};

/** Other picked on the refund window, a note written in its line. */
export const OtherWithANote = {
  from: "ShortContext",
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.wait(GROWN_MS);
    await userEvent.click(canvas.getByRole("radio", { name: OTHER }));
    await userEvent.type(
      canvas.getByRole("textbox", { name: YOUR_ANSWER }),
      "30 days for the offices, 7 for everyone else"
    );
    await userEvent.wait(300);
  },
};

/** A card from the agent's page: its reason beside its question and options. */
export const DecisionCard = { args: { items: [DECISION_CARD], questions: [] } };
