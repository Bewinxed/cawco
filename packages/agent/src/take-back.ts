/**
 * Where an agent goes on hearing a session's process that outlived the agent
 * before it, held by its keeper (session.ts `#adoptClaimed`): from the hub's
 * own mark, so what the process wrote while nobody listened reaches the hub
 * once and in order, each harness's adapter saying what its ring has let go
 * since (`FRAMES_LOST`: the hub reads the conversation from the machine).
 *
 * A turn's end is in those lines and nowhere else, and a turn nobody ends
 * leaves its session working for ever. So where the hub still has a turn
 * open (core `RegisterAckPayload.turnsOpen`) that the process says is over,
 * its end is said, whatever became of the mark:
 *
 * - no mark in this process's ring (a hub from before it kept them, or one
 *   that never took a line of it): the lines from the last turn's end on;
 * - a mark at or past that end: that end again, by its own id, which the hub
 *   counts once (hub db delegate-events.ts `claimCompletedTurn`);
 * - no end in the ring any more: one in its place, saying so
 *   (core `END_UNHEARD`).
 *
 * A hub from before `turnsOpen` names none, and hears what its mark asks for.
 */

import {
  FRAMES_LOST,
  type NeutralResultMessage,
  type NeutralSystemMessage,
} from "@cawco/core/session-messages";
import { END_UNHEARD_WORDS } from "@cawco/core/words/harness-lines";

/** The last turn's end a ring holds: its line, and its harness's id for it. */
export interface RingEnd {
  seq: number;
  uuid: string;
}

/** What the hub has heard of the process taken back. */
export interface Heard {
  /** The hub's mark as a line of this process's ring; none when it has none there. */
  mark: number | undefined;
  /** The hub never heard the session's turn end. */
  turnOpen: boolean;
}

/** Where a take back starts reading, and the end it says itself once attached. */
export interface TakeBack {
  /** Read what comes after this line; from the ring's head when absent. */
  afterSeq?: number;
  end?: { isKnown: boolean; uuid: string };
}

/**
 * Where the process whose ring `named` (its epoch and `head`) is heard from.
 * `running` is its own word on its turn; `lastEnd` reads its ring, asked only
 * when the hub waits for an end.
 */
export const takeBackFrom = async (
  { mark, turnOpen }: Heard,
  running: boolean,
  named: string,
  lastEnd: () => Promise<RingEnd | undefined>
): Promise<TakeBack> => {
  const from = mark === undefined ? {} : { afterSeq: mark };
  if (running || !turnOpen) {
    return from;
  }
  const end = await lastEnd();
  if (!end) {
    return {
      ...from,
      end: { isKnown: false, uuid: `end-unheard-${named}` },
    };
  }
  if (mark !== undefined && mark >= end.seq) {
    return { ...from, end: { isKnown: true, uuid: end.uuid } };
  }
  return { afterSeq: mark ?? end.seq - 1 };
};

/** The end said in place of one the hub waits for ({@link TakeBack.end}). */
export const endSaid = (uuid: string): NeutralResultMessage => ({
  type: "result",
  subtype: "success",
  is_error: false,
  recovered: true,
  result: END_UNHEARD_WORDS,
  uuid,
});

/** What `harness` wrote past the hub's mark that its keeper no longer has: the hub reads the conversation from the machine instead. */
export const linesLost = (harness: string): NeutralSystemMessage => ({
  type: "system",
  subtype: FRAMES_LOST,
  content: `lines ${harness} wrote while nobody listened were no longer in its keeper's memory`,
});
