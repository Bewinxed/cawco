/**
 * Every ask CawCo puts to the person, as the design system builds it
 * (Component Story Format 3, live components), each the real component
 * drawn once, in the graph's scheme, over the parts' fleet (fleet.ts) and its asks
 * (asks.ts). The kinds are the code's:
 * - in the composer, grown into the ask (Composer, grown-ask.svelte.ts):
 *   Prompt's three cards, a question, a permission and a browser ask, and
 *   ParkedPrompt's picks put outside a tool call, a decision card and a
 *   design's directions; a question folded to its bar;
 * - in the conversation's turns: a delegate's reach ask on its card
 *   (Delegate), a sign-in (ConnectCard), a Pick in a reply (InlineBlock),
 *   and each as it stands once answered (QuestionCard, ParkedRecord,
 *   ConnectCard's record).
 *
 * The section runs in a runner of its own (its `beforeEach`), so the asks
 * it parks stand on no other part's page. The design graph's width and
 * scheme selectors draw each on a desk or a phone, light or dark.
 */

import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { withTypeDial } from "../type-dial";
import AskPart from "./ask-part.svelte";
import AskTranscriptPart from "./ask-transcript-part.svelte";
import { partsHub } from "./fleet";

export default {
  title: "Parts/Asks",
  component: AskPart,
  // Each part is drawn as the pane holds it, at a desk's width.
  // The body-size dial (type-dial.ts): the desk's body, 16 as the
  // product sets it, every role and row following its turn.
  args: { bodySize: 16 },
  decorators: [withTypeDial],
  parameters: { viewport: 1440 },
  async beforeEach() {
    const { seedAsks } = await import("./asks");
    seedAsks();
    // The parts' hub reached (fleet.ts, hub/hub-fixture.ts): each ask as the person answers it.
    await standHub(partsHub);
  },
};

/** A question with one answer, each option with its line. */
export const QuestionOneAnswer = { args: { kind: "question" } };

/** A question that takes several answers. */
export const QuestionSeveralAnswers = { args: { kind: "several" } };

/** A question answered in my own words on its Other line. */
export const QuestionOtherWords = { args: { kind: "other" } };

/** The first of three questions waiting, one at a time: "1 of 3". */
export const QuestionsInARow = { args: { kind: "inARow" } };

/** Two questions in one ask, answered together. */
export const QuestionsInOneAsk = { args: { kind: "twoInOne" } };

/** A question waiting while I write one line under it. */
export const QuestionOverOneLine = {
  args: { kind: "question", draftLines: 1 },
};

/** A question waiting while I write three lines under it. */
export const QuestionOverThreeLines = {
  args: { kind: "question", draftLines: 3 },
};

/** A question waiting while I write twelve lines under it, past the field's ceiling. */
export const QuestionOverTwelveLines = {
  args: { kind: "question", draftLines: 12 },
};

/** A question folded to its bar over the composer while I read. */
export const QuestionMinimized = { args: { kind: "minimized" } };

/** A command to run, its reason over it. */
export const PermissionBash = { args: { kind: "bash" } };

/** A file edit, its change as a diff. */
export const PermissionFileEdit = { args: { kind: "edit" } };

/** A web page to fetch. */
export const PermissionWebFetch = { args: { kind: "webFetch" } };

/** Another server's tool, through MCP, with what it would send. */
export const PermissionMcpTool = { args: { kind: "mcp" } };

/** A change to the fleet's CLAUDE.md, every session's, with why. */
export const PermissionFleetConfig = { args: { kind: "fleetMemory" } };

/** A routine's trim of a starting set: what leaves, and its calls. */
export const PermissionStartingSet = { args: { kind: "startingSet" } };

/** A plan to approve before the work starts. */
export const PlanToApprove = { args: { kind: "plan" } };

/** A browser that needs my hands: Take over or Deny. */
export const BrowserAsk = { args: { kind: "browser" } };

/** A delegate's command, put to me in its parent's composer. */
export const DelegateAsk = { args: { kind: "delegate" } };

/** A decision card the agent's page puts to me, its recommended option and why. */
export const DecisionCard = { args: { kind: "decision" } };

/** A design's two directions, live, to pick between. */
export const DesignDirections = { args: { kind: "directions" } };

/** A delegate's ask to see another session's work, on its card: Allow or Deny. */
export const ReachAsk = {
  component: AskTranscriptPart,
  args: { kind: "reach" },
};

/** A sign-in the agent needs: Connect or Not now. */
export const ConnectAsk = {
  component: AskTranscriptPart,
  args: { kind: "connect" },
};

/** A Pick in the agent's reply, answered where it is drawn. */
export const PickInReply = {
  component: AskTranscriptPart,
  args: { kind: "pick" },
};

/** Asks as they stand once answered: a question, a decision card, and a sign-in. */
export const Answered = {
  component: AskTranscriptPart,
  args: { kind: "answered" },
};
