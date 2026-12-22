/**
 * A conversation as the transcript draws it (conversation-frame): the
 * reader's run of turns on its surface, the agent's turns bare on the pane,
 * and the inline chips in both speakers' words. The design board's
 * Transcript section draws the meta's args. Component Story Format 3, live
 * components.
 */
import {
  LONG_SESSION as LONG_ID,
  REFERENCES_HUB,
  SESSION as SESSION_ID,
} from "../fixtures/references";
import { standHub } from "../hub/hub-fixture";
import ConversationFrame from "./conversation-frame.svelte";

/** The sessions the stand-in hub holds, as the words link them. */
const SESSION = `cawco:session/${SESSION_ID}`;
const LONG_SESSION = `cawco:session/${LONG_ID}`;
const TURNS = [
  {
    you: true,
    words: `Where is [Fix tray chip overflow](${SESSION})? It was meant to land before the release.`,
  },
  {
    you: false,
    words: [
      "The deploy to **build-box** finished, and all 14 checks passed. Two things changed since the last run:",
      "",
      "1. The hub now restarts `cawco-hub` only after its migrations land, so a session no longer sees a half-written database.",
      "2. The board reads `--font-sans` and `--font-mono` from one place, so a face changes every role at once.",
      "",
      "```ts",
      'const machine = "build-box";',
      "await deploy(machine, { retries: 3, timeoutMs: 90_000 });",
      "// 0O 1lI 5S 8B: every glyph apart",
      "```",
      "",
      "| Check | Took | Result |",
      "| --- | --- | --- |",
      "| Type check | 41.2s | Passed |",
      "| Lint | 18.7s | Passed |",
      "| Migrations | 1.9s | Passed |",
      "",
      `[Fix tray chip overflow](${SESSION}) is running [Tray chip overflow on a phone](cawco:task/cockpit/tsk-142) now; [Release health tiles](cawco:task/cockpit/tsk-97) already landed.`,
    ].join("\n"),
  },
  {
    you: true,
    words:
      "Hold the release until [Sign-in move for stored transcripts](cawco:task/cockpit/tsk-151) lands.",
  },
  {
    you: true,
    words: "And keep `cawco-hub` on the old port until then.",
  },
  {
    you: true,
    words: `Ask [the hub session](${LONG_SESSION}) for its estimate.`,
  },
  {
    you: false,
    words: `I'll hold it. [Move the sign-in for stored transcripts](${LONG_SESSION}) expects to report within the hour, and I pinned [Release health](cawco:artifact/art-page) for you to judge once it does.`,
  },
];

export default {
  title: "Transcript/Conversation",
  component: ConversationFrame,
  parameters: { viewport: 1440 },
  args: { turns: TURNS },
  async beforeEach() {
    await standHub({ http: REFERENCES_HUB });
  },
};

/** Your run of three messages between the agent's turns, chips in both. */
export const YourRunAndChips = {};

/** A reply that heads its parts: a title, two sections and a part of one, with a list and a table under them. */
export const ReplyWithHeadings = {
  args: {
    turns: [
      { you: true, words: "Write up what the release changes." },
      {
        you: false,
        words: [
          "# Release 0.14",
          "",
          "Three changes ship tonight, all behind the migration check.",
          "",
          "## The hub",
          "",
          "- It restarts `cawco-hub` only after its migrations land.",
          "- A session no longer sees a half-written database.",
          "  - Sessions started mid-migration wait for it.",
          "",
          "### Migrations",
          "",
          "| Migration | Took |",
          "| --- | --- |",
          "| 0525 artifact draws | 1.3s |",
          "| 0524 ledger cursor | 0.4s |",
          "",
          "## The board",
          "",
          "The board reads `--font-sans` and `--font-mono` from one place, so a face changes every role at once.",
          "",
          "A second paragraph under the same heading, to show the gap between two.",
        ].join("\n"),
      },
    ],
  },
};
