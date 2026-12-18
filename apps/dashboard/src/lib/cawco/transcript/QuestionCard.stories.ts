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
    // The card at its own size, whatever this page's storage kept.
    (await import("./ask-size.svelte")).askSize.hold(null);
    (await import("./composer-stack.svelte")).stackSizes.hold({});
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
const RESIZE_CARD = /^Resize the question$/u;
const NEXT = /^Next$/u;
const OTHER = /Other/u;
const YOUR_ANSWER = /Your answer to/u;

/** The longest a play waits for the card to grow out of the composer. */
const GROWN_MS = 2000;
/** A wait between looks for what the card has not drawn yet. */
const LOOK_MS = 100;

/** The element of `role` named `name` once the card draws it: it grows out of the composer first. */
async function drawn(
  { canvas, userEvent }: Play,
  role: string,
  name: RegExp
): Promise<HTMLElement> {
  for (let waited = 0; ; waited += LOOK_MS) {
    try {
      return canvas.getByRole(role, { name });
    } catch (missing) {
      if (waited >= GROWN_MS) {
        throw missing;
      }
      await userEvent.wait(LOOK_MS);
    }
  }
}

/** A pointer's drag on `grip` by `dy` px, one step a frame, as a person's hand moves it. */
async function drag(grip: HTMLElement, dy: number, steps = 20): Promise<void> {
  const box = grip.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const at = (type: string, along: number) =>
    grip.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        button: 0,
        clientX: x,
        clientY: y + along,
        isPrimary: true,
        pointerId: 1,
        pointerType: "mouse",
      })
    );
  at("pointerdown", 0);
  for (let step = 1; step <= steps; step += 1) {
    await new Promise(requestAnimationFrame);
    at("pointermove", (dy * step) / steps);
  }
  at("pointerup", dy);
}

/** A plan of twenty steps beside the first of three questions and its five answers. */
export const Live = {};

/** Two lines to read beside one question. */
export const ShortContext = { args: { questions: REFUND_WINDOW } };

/** A question with nothing to read first: one column, as it was. */
export const NothingToRead = { args: { questions: ROUTE_NAME } };

/** Card first picked and Next pressed: the second of three, its own two lines beside it. */
export const SecondOfThree = {
  from: "Live",
  play: async (play: Play) => {
    await play.userEvent.click(await drawn(play, "radio", CARD_FIRST));
    await play.userEvent.click(await drawn(play, "button", NEXT));
    await play.userEvent.wait(400);
  },
};

/** Other picked on the refund window, a note written in its line. */
export const OtherWithANote = {
  from: "ShortContext",
  play: async (play: Play) => {
    await play.userEvent.click(await drawn(play, "radio", OTHER));
    await play.userEvent.type(
      await drawn(play, "textbox", YOUR_ANSWER),
      "30 days for the offices, 7 for everyone else"
    );
    await play.userEvent.wait(300);
  },
};

/** A card from the agent's page: its reason beside its question and options. */
export const DecisionCard = { args: { items: [DECISION_CARD], questions: [] } };

/** Dragged taller by its top edge: every answer whole, the plan beside them. */
export const DraggedTall = {
  async beforeEach() {
    (await import("./composer-stack.svelte")).stackSizes.hold({ ask: 760 });
  },
};

/** The divider dragged left: the plan in its narrowest column, the answers wider. */
export const NarrowContext = {
  async beforeEach() {
    (await import("./ask-size.svelte")).askSize.hold(0.2);
  },
};

/** Its top edge dragged up 240px, frame by frame, as a hand moves it. */
export const DraggingTaller = {
  from: "Live",
  play: async (play: Play) => {
    await drag(await drawn(play, "separator", RESIZE_CARD), -240);
  },
};

/** Its top edge double-clicked after a drag: back to the card's own height. */
export const AfterReset = {
  from: "DraggedTall",
  play: async (play: Play) => {
    (await drawn(play, "separator", RESIZE_CARD)).dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true })
    );
    await play.userEvent.wait(400);
  },
};
