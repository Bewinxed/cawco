/** What the person sent and no session has: that it isn't sent, and what it waits for (core held-sends.ts) or what refused it. */

import type { HeldSends, HoldCause } from "../held-sends";

/** A reason's own full stop, which the line that says it puts back. */
const FINAL_STOP = /\.$/u;

/** Said wherever a send no session has is shown: `why`, in sentences of its own. */
export const notSent = (why: string): string =>
  `Not sent. ${why.replace(FINAL_STOP, "")}.`;

const GOES: Record<HoldCause, string> = {
  asleep: "It goes once Caw wakes.",
  cap: "It goes once the project is under its spend cap.",
  checking: "It goes once the machine is ready.",
  folder: "It goes once the project has a folder to work in.",
  machine: "It goes once a machine is online.",
  session: "It goes once a session can take it.",
  stopped: "It goes once its session runs again.",
};

/** When a held send goes, or what stops the session that would take it. */
export const goesOnce = ({
  cause,
  why,
}: Pick<HeldSends, "cause" | "why">): string => why ?? GOES[cause];
