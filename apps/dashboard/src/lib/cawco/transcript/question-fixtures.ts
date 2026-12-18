/**
 * What a session's agent asks in its composer, as core `UserQuestion`s: the
 * asks ParkedPrompt.stories.ts draws the question's card by, from one bare
 * line to a pitch with three questions under it.
 */
import type { UserQuestion } from "@cawco/core/session-messages";

/** One question with two bare answers, and nothing to read first. */
export const NIGHTLY: UserQuestion[] = [
  {
    question:
      "The nightly is held for the host checks. Ship it now, or wait for them to pass?",
    header: "Nightly",
    multiSelect: false,
    options: [
      { label: "Ship it now", description: "" },
      { label: "Wait for the checks", description: "" },
    ],
  },
];

/** One question with a line to read first. */
export const OLD_LOGS_SHORT: UserQuestion[] = [
  {
    context:
      "The disk on **obelisk** is at 91%, and session logs take 126 GB of it.",
    question: "What should happen to session logs older than 30 days?",
    header: "Old logs",
    multiSelect: false,
    options: [
      {
        label: "Archive them",
        recommended: true,
        description:
          "Frees about 95 GB; each one opens again in a few seconds.",
      },
      {
        label: "Delete them",
        description: "Frees 108 GB; their transcripts can't be opened again.",
      },
    ],
  },
];

const PITCH =
  "**One composer stack.** Today eight things grow out of the composer: the question, the recap, the delegate tray, the plan, the recall wheel, the `/` menu, find's places and a queued edit. Each works out its own room, so two of them up at once cover each other or push the conversation out of sight.\n\n" +
  "The stack gives the composer one column. Whatever opens joins it at the foot, the ones already there step up, and the column never takes more than its share of the pane. Closing one lets the rest down in the same movement.\n\n" +
  "What I found on the way:\n\n" +
  "- The recap and the question each measure the pane by themselves, a frame apart, which is the jump you saw on Tuesday.\n" +
  "- The delegate tray hides under an open question, so a delegate that fails meanwhile says nothing until you answer.\n" +
  "- On a phone the recall wheel opens under the keyboard when a question is up.\n\n" +
  "It takes about two days. The first day changes nothing you can see: the eight move onto one column where they stand now. The second day is the new movement, behind your look at it on the graph.\n\n" +
  "It would replace the work on the tray's shelf that landed last week. That shelf's drawing stays; the code that places it goes.";

/** A pitch of several paragraphs, then one question on it. */
export const PITCH_ONE: UserQuestion[] = [
  {
    context: PITCH,
    question: "Build the composer stack as pitched?",
    header: "Build",
    multiSelect: false,
    options: [
      {
        label: "Build it",
        recommended: true,
        description: "Both days, and you look at the movement before it lands.",
      },
      {
        label: "First day only",
        description: "The eight move onto one column, and nothing looks new.",
      },
      {
        label: "Leave it",
        description: "The jump between the recap and the question stays.",
      },
    ],
  },
];

/** The same pitch, with three questions asked as one. */
export const PITCH_THREE: UserQuestion[] = [
  ...PITCH_ONE,
  {
    question: "What stands on top when a question and the recap are both up?",
    header: "Order",
    multiSelect: false,
    options: [
      {
        label: "The recap",
        recommended: true,
        description: "The question stays next to the field you answer it from.",
      },
      {
        label: "The question",
        description: "It is the one waiting on you.",
      },
    ],
  },
  {
    question: "Which of these may stay open under a question?",
    header: "Stay open",
    multiSelect: true,
    options: [
      { label: "Delegate tray", description: "A failed delegate still shows." },
      { label: "Plan", description: "Its progress keeps moving." },
      { label: "Find", description: "Search the conversation while you read." },
    ],
  },
];
