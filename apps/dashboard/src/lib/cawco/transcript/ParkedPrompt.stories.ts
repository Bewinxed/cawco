/**
 * A pick parked in a session's composer (Component Story Format 3, live):
 * the agent put a design's directions or a decision card to the person,
 * and the composer grows into it as it does into a question, answered there
 * as where it lives or in his own words on its Other line, or dismissed
 * there as a question is. The composer, the card, the decision
 * host's card and options, the direction wells and the transcript's record
 * are the product's; the conversation round them is
 * parked-prompt-live.svelte, the picks shaped as the hub lists them
 * (parked-fixtures.ts). A pick answers the item: the composer folds back,
 * the next comes in, and its record joins the turns.
 */

import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import {
  CARD_IN_WORDS,
  DECISION_CARD,
  DIRECTIONS_IN_WORDS,
  DISMISSED_CARD,
  DISMISSED_PICK,
  DRAWN_CARD,
  ENLARGED_CARD,
  NOTE_ONLY,
  ONE_DRAWING,
  PICKED,
  THREE_DIRECTIONS,
  TWO_DIRECTIONS,
} from "./parked-fixtures";
import ParkedPromptLive from "./parked-prompt-live.svelte";
import {
  NIGHTLY,
  OLD_LOGS_SHORT,
  PITCH_ONE,
  PITCH_THREE,
} from "./question-fixtures";

export default {
  title: "Composer/Parked pick",
  component: ParkedPromptLive,
  args: { items: [TWO_DIRECTIONS, DECISION_CARD], height: 820 },
  // The hub reached (hub/hub-fixture.ts): the page's socket met at the
  // network's edge, its board sent.
  async beforeEach() {
    await standHub({});
  },
};

/** Which grey hovered rows and buttons take at night: two directions side by side, a card waiting behind. */
export const Live = {};

/** Three directions of the grey, the warm one beside the two. */
export const ThreeDirections = { args: { items: [THREE_DIRECTIONS] } };

/** The two greys tried on one drawing: the button pressed in it is the pick. */
export const PickedByUsingIt = { args: { items: [ONE_DRAWING] } };

/** Directions too large to draw here: each by its name, decided on the graph. */
export const EnlargedPick = {
  args: { items: [{ ...THREE_DIRECTIONS, pick: "enlarged" }] },
};

/** A decision card from the agent's page, its recommended option and why. */
export const DecisionCard = { args: { items: [DECISION_CARD] } };

/** The same card, each option showing its moves under its words. */
export const DrawnCard = { args: { items: [DRAWN_CARD] } };

/** A card whose options are too large to draw here: in words, decided on its page. */
export const EnlargedCard = { args: { items: [ENLARGED_CARD] } };

/** The agent's question about the nightly comes up first, as it holds its turn; the grey pick waits behind it. */
export const QuestionQueued = {
  args: { items: [TWO_DIRECTIONS], questions: NIGHTLY },
};

/** A question with a pitch to read first: the conversation stays in view over it. */
export const QuestionWithAPitch = {
  args: { items: [], questions: PITCH_ONE },
};

/** Three questions asked as one, the first with a pitch to read. */
export const ThreeQuestionsWithAPitch = {
  args: { items: [], questions: PITCH_THREE },
};

/** A question with one line to read first. */
export const QuestionWithALine = {
  args: { items: [], questions: OLD_LOGS_SHORT },
};

/** The live drawings still on their way. */
export const StillDrawing = {
  args: { items: [TWO_DIRECTIONS], drawing: "loading" },
};

/** A direction's component threw as the stage drew it. */
export const DrawingFailed = {
  args: { items: [TWO_DIRECTIONS], drawing: "failed" },
};

/** Two steps up was picked on the graph while the pick stood here. */
export const PickedOnGraph = {
  args: { items: [TWO_DIRECTIONS, DECISION_CARD], picked: "Two steps up" },
};

/** The pick folded to its bar so the conversation can be read. */
export const Minimized = {
  args: { items: [TWO_DIRECTIONS, DECISION_CARD], minimized: true },
};

/** The grey picked, its record in the turns, and the card answered with a note alone. */
export const Answered = {
  args: { items: [], settled: [PICKED, NOTE_ONLY] },
};

/** The grey and the card each answered in his own words, with no pick. */
export const InOwnWords = {
  args: { items: [], settled: [DIRECTIONS_IN_WORDS, CARD_IN_WORDS] },
};

/** The grey and the card each dismissed without a word. */
export const Dismissed = {
  args: { items: [], settled: [DISMISSED_PICK, DISMISSED_CARD] },
};
