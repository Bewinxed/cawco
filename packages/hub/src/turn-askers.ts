/**
 * WHO ASKED A SESSION'S TURN: the one reading of it, from the messages the
 * turn read. A reply goes to whoever asked (agent-socket/turn-ended-steps.ts
 * `turnAnswered`), and so do the questions the turn raises (ask-routing.ts
 * `delegateAskParent`) and the artifacts it makes (artifact-events.ts
 * `artifactsTo`).
 *
 * A turn reads every message handed to it until it ends, so it may answer
 * both the person and another. One that read none (its own background work
 * woke it), or only the hub's word that an earlier turn goes on (hub-words.ts
 * `CARRY_ON_ORIGINS`), is still what the session was last asked.
 */
import { byPerson } from "@cawco/core/harness";
import type { InstanceRow } from "@cawco/core/protocol";
import type { DbShape } from "./db";
import type { SentMessageRow } from "./db/sends";
import { CARRY_ON_ORIGINS, RULE_ORIGIN } from "./hub-words";

export interface TurnAskers {
  /** What another session or the hub asked it. */
  others: SentMessageRow[];
  /** What the person asked it: their words, picks, answers (core `byPerson`). */
  person: SentMessageRow[];
}

/** Who asked `row`'s turn, `row` as it read before that turn's end was filed. */
export const turnAskersOf = (
  db: Pick<DbShape, "turnAsks">,
  row: Pick<InstanceRow, "id" | "turnEndedAt">
): TurnAskers => {
  const asks = db.turnAsks(
    row.id,
    row.turnEndedAt ? new Date(row.turnEndedAt) : null,
    CARRY_ON_ORIGINS,
    RULE_ORIGIN
  );
  const his = (send: SentMessageRow): boolean =>
    !!send.body.origin && byPerson(send.body.origin);
  return {
    person: asks.filter(his),
    others: asks.filter((send) => !his(send)),
  };
};
