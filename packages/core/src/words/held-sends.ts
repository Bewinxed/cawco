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

/** What the person sent for a session whose machine is offline: kept, and gone by itself once it is back. */
export const awaySendWords = {
  /** When it goes, wherever a held send says so. */
  goesOnceBack: (machine: string): string => `It goes once ${machine} is back.`,
  /** A waiting message's note, beside who wrote it. */
  queuedUntilBack: (machine: string): string =>
    `queued until ${machine} is back`,
  /** What a deletion takes with it, said in its question. */
  goWithIt: (count: number): string =>
    count === 1
      ? "1 message of yours still waits to be sent there, and goes with it."
      : `${count} messages of yours still wait to be sent there, and go with it.`,
  /** What an agent that would delete them is told: only the person is asked. */
  refusedToAgents: (count: number): string =>
    `${count === 1 ? "A message of the person's waits" : `${count} messages of the person's wait`} to be sent there and would be deleted with it, so only they can delete this. Tell them what you wanted to remove and why.`,
  /** Why one ends unsent: its machine left the fleet. */
  machineRemoved: (machine: string): string =>
    `${machine} was removed before this reached its session.`,
  /** Why an answer ends unsent: its question was settled on the machine first. */
  askClosedThere: (machine: string): string =>
    `The question was already answered on ${machine}.`,
  /** Why one ends that its session may have read: `why`, its conversation could not be read to tell. */
  readUnknown: (why: string): string =>
    `Whether the session read this isn't known: ${why.replace(FINAL_STOP, "")}.`,
  /** Why the person's words to Caw end unsent: `why`, his conversation could not go on from the summary they waited for. */
  notCarried: (why: string): string =>
    `Caw couldn't go on from a summary (${why.replace(FINAL_STOP, "")}). Your message is kept here: send it again to put it in the conversation as it stands.`,
  /** An answer whose session has it, asked to be taken back. */
  answerGone: "Its session already has this answer, so it stays.",
};
