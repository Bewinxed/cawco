/** What what the person sent waits for while no session has it (core held-sends.ts): said after "Not sent". */

import type { HeldSends, HoldCause } from "../held-sends";

const GOES: Record<HoldCause, string> = {
  asleep: "It goes once Caw wakes.",
  cap: "It goes once the project is under its spend cap.",
  checking: "It goes once the machine is ready.",
  folder: "It goes once the project has a folder to work in.",
  machine: "It goes once a machine is online.",
  session: "It goes once a session can take it.",
};

/** When a held send goes, or what stops the session that would take it. */
export const goesOnce = ({
  cause,
  why,
}: Pick<HeldSends, "cause" | "why">): string => why ?? GOES[cause];
