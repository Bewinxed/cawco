/**
 * Several asks waiting on one conversation (Component Story Format 3,
 * live): a permission, questions of the agent's and of its delegates', a
 * decision card and a design's directions, walked in the head of the card
 * that is up and folded to one bar together (ask-run.svelte.ts). The
 * composer and the cards are the product's; the conversation round them is
 * parked-prompt-live.svelte.
 */
import { presentPermission } from "@cawco/core/permission-presentation";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import type { PendingPermission } from "../stores/sessions.svelte";
import { DECISION_CARD, TWO_DIRECTIONS } from "./parked-fixtures";
import ParkedPromptLive, {
  ASKS_MOVED,
  type AsksMoved,
} from "./parked-prompt-live.svelte";
import { ASKED_FROM } from "./prompt-ask-fixture";

/** Ask `id` of `asker`'s, as the hub parks it. */
const ask = (
  id: string,
  asker: string,
  toolName: string,
  input: Record<string, unknown>
): PendingPermission => ({
  heard: 0,
  input,
  instanceId: `s-${id}`,
  presentation: {
    ...presentPermission(toolName, input, ASKED_FROM),
    asker,
  },
  requestId: `r-run-${id}`,
  toolName,
});

const PROOF = ask("proof", "Claude Code", "Bash", {
  command: "bun run test:binary",
  description: "Run the release proof",
});

const RELEASE = ask("release", "Claude Code", "AskUserQuestion", {
  questions: [
    {
      question: "Put the queue fix live tonight, or with Thursday's release?",
      header: "Release",
      multiSelect: false,
      options: [
        {
          label: "Tonight",
          description: "It ships at 22:00, once the proof passes.",
        },
        {
          label: "Thursday",
          description: "It waits with the four other fixes.",
        },
      ],
    },
  ],
});

/** Two parts in one ask, which it counts beside its own words. */
const LOGS = ask("logs", "Rotate the old logs", "AskUserQuestion", {
  questions: [
    {
      question: "How long should the old logs stay on build-box?",
      header: "Keep",
      multiSelect: false,
      options: [
        { label: "30 days", description: "" },
        { label: "90 days", description: "" },
      ],
    },
    {
      question: "Which machines should follow the same rule?",
      header: "Machines",
      multiSelect: true,
      options: [
        { label: "nixbox", description: "" },
        { label: "obelisk", description: "" },
      ],
    },
  ],
});

/** Raised while another is being read. */
const LATE = ask("late", "Name the queue's badge", "AskUserQuestion", {
  questions: [
    {
      question: "Should the badge name the delegate that asked?",
      header: "Badge",
      multiSelect: false,
      options: [
        { label: "Name it", description: "" },
        { label: "Count alone", description: "" },
      ],
    },
  ],
});

export default {
  title: "Composer/Asks waiting",
  component: ParkedPromptLive,
  args: {
    also: [PROOF, RELEASE, LOGS],
    height: 820,
    items: [DECISION_CARD, TWO_DIRECTIONS],
  },
  async beforeEach() {
    await standHub({});
  },
};

interface Play {
  userEvent: { wait: (ms: number) => Promise<void> };
}

/** How long one press's move runs, and its card is measured. */
const MOVE_MS = 700;
/** Presses `selector` in the card that is up, `times` over. */
const press =
  (selector: string, times = 1) =>
  async ({ userEvent }: Play): Promise<void> => {
    for (let pressed = 0; pressed < times; pressed += 1) {
      await userEvent.wait(MOVE_MS);
      const up = [
        ...document.querySelectorAll<HTMLElement>(
          `[data-slot="stack-card"][data-form="whole"] ${selector}`
        ),
      ].at(-1);
      up?.click();
    }
    await userEvent.wait(MOVE_MS);
  };
const NEXT = '[data-walks="next"]';

const moved = (move: AsksMoved) =>
  dispatchEvent(new CustomEvent(ASKS_MOVED, { detail: move }));

/** The first of five waiting, a permission. */
export const First = {};

/** Walked to the second, a question. */
export const Second = { play: press(NEXT) };

/** Walked to the third, which has two parts of its own. */
export const Third = { play: press(NEXT, 2) };

/** The fourth, a decision card. */
export const Fourth = { play: press(NEXT, 3) };

/** The last, a design's directions: no next. */
export const Last = { play: press(NEXT, 4) };

/** An answer half written on the second, walked away from and back to. */
export const HalfWritten = {
  play: async (play: Play) => {
    await press(NEXT)(play);
    await press('[data-slot="option"]:last-of-type')(play);
    const field = document.querySelector<HTMLInputElement>("input[data-other]");
    if (field) {
      field.value = "Tonight, but tell the on-call first";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await press(NEXT)(play);
    await press('[data-walks="previous"]')(play);
  },
};

/** On the second, the first was answered elsewhere: the second stays up, now first of four. */
export const SettledElsewhere = {
  play: async (play: Play) => {
    await press(NEXT)(play);
    moved({ withdraw: PROOF.requestId });
    await play.userEvent.wait(MOVE_MS);
  },
};

/** On the second, one more is raised: the second stays up, of six. */
export const OneMoreRaised = {
  play: async (play: Play) => {
    await press(NEXT)(play);
    moved({ raise: LATE });
    await play.userEvent.wait(MOVE_MS);
  },
};

/** Folded from the third: one bar, the third's, with the four others counted. */
export const Folded = {
  play: async (play: Play) => {
    await press(NEXT, 2)(play);
    await press('[aria-label="Minimize"]')(play);
  },
};
