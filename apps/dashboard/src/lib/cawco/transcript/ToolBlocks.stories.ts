/**
 * The blocks an orchestrator's transcript draws for what it hands to other
 * sessions (Component Story Format 3, live components): a delegate's card,
 * a delegate's ask to reach another session's work, and a message sent.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { partsHub } from "#lib/design-board/parts/fleet.js";
import ToolBlocksLive from "./tool-blocks-live.svelte";

export default {
  title: "Transcript/Tool blocks",
  component: ToolBlocksLive,
  parameters: { viewport: 1440 },
  // The parts' hub reached (fleet.ts): an answer the person gives stays in flight.
  async beforeEach() {
    await standHub(partsHub);
  },
};

/** A delegate at work while the orchestrator thinks on under its card. */
export const DelegateWorking = {
  args: { delegates: ["working"], thinking: true },
};

/** A delegate that finished, its report on its card. */
export const DelegateDone = { args: { delegates: ["done"] } };

/** A delegate asks for work only I can let it reach. */
export const ReachOnlyMine = { args: { delegates: ["personOnly"] } };

/** A delegate asks for work I or its orchestrator can let it reach. */
export const ReachEither = { args: { delegates: ["either"] } };

/** I answered the ask, and it is gone from the delegate's card. */
export const ReachAnswered = { args: { delegates: ["answered"] } };

/** Messages to other sessions: one sent, one on its way, one refused with why. */
export const Messaged = {
  args: { messages: ["sent", "sending", "refused"] },
};

/** What delegates told it: a report, one with its own headline, one that failed, and an ask waiting, allowed by me, allowed by the orchestrator, refused, and left by a delegate that stopped. */
export const Told = {
  args: {
    peers: [
      "report",
      "headlined",
      "reportFailed",
      "either",
      "answered",
      "granted",
      "denied",
      "ended",
    ],
  },
};

/** A delegate that stopped at its budget with an ask open: nothing on its card waits. */
export const ReachEnded = { args: { delegates: ["ended"] } };

/** An artifact made, and one the hub refused with why. */
export const Artifacts = {
  args: { messages: ["artifactRefused", "artifactMade"] },
};

/** Calls that came back undone, among one that ran: the agent read each answer, so each is one quiet line. My own message that no session read stands out under them. */
export const NotDone = {
  args: {
    messages: [
      "inputsRefused",
      "shortRefused",
      "commandRan",
      "linksRefused",
      "delegateRefused",
      "commandFailed",
      "editFailed",
    ],
    undelivered: true,
  },
};

/** The same, each opened on why. */
export const NotDoneOpen = { args: { ...NotDone.args, open: true } };
