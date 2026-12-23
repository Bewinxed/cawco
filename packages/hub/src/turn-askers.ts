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
 *
 * An answer asks nothing of its own either: it carries on the work its
 * question came from, whoever gave it. So a question the session's
 * controller was handed is still the controller's when it answers, and when
 * the person answers one it passed on to them; any other ask, an approval
 * among them, is whose the session's work was as it was raised. Until
 * 2026-12-23 every answer read as the person's word, and a controller that
 * answered a question never heard what came of it.
 */
import { byPerson } from "@cawco/core/harness";
import { ASK_ORIGIN } from "@cawco/core/harness/kinds";
import type { InstanceRow } from "@cawco/core/protocol";
import type { DbShape } from "./db";
import { answeredAskOf, type SentMessageRow } from "./db/sends";
import { CARRY_ON_ORIGINS, RULE_ORIGIN } from "./hub-words";

export interface TurnAskers {
  /** What another session or the hub asked it. */
  others: SentMessageRow[];
  /** What the person asked it: their words, picks (core `byPerson`), and the answers to what it asked in work of theirs. */
  person: SentMessageRow[];
}

type AskersDb = Pick<
  DbShape,
  "askedBefore" | "asks" | "delegateAsk" | "turnAsks"
>;

/** Whether `send` is the person's asking (this module's rule). */
const persons = (db: AskersDb, id: string, send: SentMessageRow): boolean => {
  const { origin } = send.body;
  if (!(origin && byPerson(origin))) {
    return false;
  }
  if (!(origin.kind === "system" && origin.name === ASK_ORIGIN)) {
    return true;
  }
  const answered = answeredAskOf(send);
  // The hub's own word about an ask, sent under the answers' origin by a hub
  // from before core `ASK_TOLD_ORIGIN`, is no answer of theirs.
  if (answered === undefined || db.delegateAsk(answered)) {
    return false;
  }
  const raised = db.asks.get(answered)?.raisedAt;
  const before =
    raised === undefined
      ? undefined
      : db.askedBefore(id, new Date(raised), CARRY_ON_ORIGINS, RULE_ORIGIN);
  return before === undefined || persons(db, id, before);
};

/** Who asked `row`'s turn, `row` as it read before that turn's end was filed. */
export const turnAskersOf = (
  db: AskersDb,
  row: Pick<InstanceRow, "id" | "turnEndedAt">
): TurnAskers => {
  const asks = db.turnAsks(
    row.id,
    row.turnEndedAt ? new Date(row.turnEndedAt) : null,
    CARRY_ON_ORIGINS,
    RULE_ORIGIN
  );
  const his = (send: SentMessageRow): boolean => persons(db, row.id, send);
  return {
    person: asks.filter(his),
    others: asks.filter((send) => !his(send)),
  };
};
