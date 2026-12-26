/**
 * THE ONE READING of the open questions a session waits on, whoever is to
 * answer each: the person, the session that directs it, or a member of Who
 * decides. A question stays open until it is answered or withdrawn, and its
 * answer is its asker's next turn, so a session at rest on one is waiting,
 * never stuck. A work item's rest (work-items.ts `onAnswer`), fleet watch's
 * stall sweep, a trigger session's idle sweep, `delegate_list`
 * (delegation-tree.ts), `open_items` (open-asks.ts) and what a check says it
 * waits on (check-waits.ts) all read it here.
 *
 * What waits on the person alone (Needs you, an account's admission) is
 * core activity.ts `heldOnPerson`'s, a narrower question: an ask with the
 * session's parent, or an artifact he put away with Not now, asks nothing
 * of him now, and is open still.
 *
 * The sources, each where its questions stand:
 * - an ask parked under it (pending.ts): a question, an approval, a
 *   harness's prompt; with the session that directs it while its frame says
 *   `routedTo: "parent"`, else with the person;
 * - a question of its own off the person's list while what it asks about is
 *   changed (changing.ts), which is back by itself;
 * - a sign-in or a take-over the person did (asks.ts `acted`), off every
 *   screen while what came of it is still to come: the browser in their
 *   hands, or its machine's word on the server's tools;
 * - a reach ask (reach-calls.ts), which no ledger parks: its
 *   `delegate_events` row, pending;
 * - an artifact of it in the lane (artifacts/lane.ts), put away or not;
 * - an artifact it made into another session's panel (artifacts/service.ts
 *   `madeWaiting`).
 */

import type { ArtifactNeed } from "@cawco/core/artifact-needs";
import type { AskRecord } from "@cawco/core/asks";
import { memberOf } from "@cawco/core/decides";
import type { ParkedAsk } from "@cawco/core/frames";
import type { Changing } from "./changing";
import type { DbShape } from "./db";
import { holds } from "./db/decides";
import { askWhat } from "./delegate-waits";
import { isLive } from "./work-item-state";

/** Who an ask waits on: the person, the session that directs its asker, its asker's machine, or the change under way of what it asks about, which puts it to the person again. */
type AskedOf = "change" | "controller" | "machine" | "person";

/** One open ask a session waits on, with when it was asked (ms epoch; null when nothing kept it). */
export interface AskWait {
  on: AskedOf;
  requestId: string;
  since: number | null;
  /** The session that is to answer it, while one is: its `delegate_events` record's. */
  to?: string;
  what: string;
}

/** The open questions a session waits on, each with when it was asked. */
export interface AnswerWait {
  asks: AskWait[];
  /** Each artifact that puts a pick to someone, at its first open card when it is a decision page. */
  cards: {
    artifactId: string;
    card: string | null;
    /** The member in Decision rules settling that card, by name; null: the person. */
    member: string | null;
    since: number | null;
    title: string;
  }[];
}

export interface AnswerWaitsDeps {
  /** The session's questions off the person's list while what they ask about is changed (changing.ts `ofAsker`). */
  readonly changing: Changing["ofAsker"];
  readonly db: Pick<
    DbShape,
    "asks" | "decides" | "delegateAsk" | "openReachAsks" | "workItem"
  >;
  /** The artifacts it made into another session's panel that wait on an answer (artifacts/service.ts `madeWaiting`). */
  readonly made: (instanceId: string) => {
    artifactId: string;
    card: string | null;
    since: number | null;
    title: string;
  }[];
  /** The lane's artifacts as they stand, those put away with Not now included. */
  readonly needs: () => readonly ArtifactNeed[];
  /** Every ask parked now (pending.ts `list`). */
  readonly parked: () => readonly ParkedAsk[];
}

/** An ask the person's act answered, as what its session still waits on; an approved call is the hub's to run, and nobody's to answer. */
const underWayAsk = ({
  asked,
  id,
  raisedAt,
}: AskRecord): AnswerWait["asks"] => {
  if (asked.kind === "browser") {
    const what = asked.browser.reason;
    return [{ on: "person", requestId: id, since: raisedAt, what }];
  }
  if (asked.kind === "connect") {
    const what = asked.connect.reason;
    return [{ on: "machine", requestId: id, since: raisedAt, what }];
  }
  return [];
};

export const createAnswerWaits = (deps: AnswerWaitsDeps) => {
  /** The member settling card `card` of `artifactId` now, by name; null while it is the person's, as it is once its member's run is over with the card open. */
  const memberOn = (artifactId: string, card: string | null): string | null => {
    const kept = card ? deps.db.decides.settling(artifactId, card) : undefined;
    if (!kept || kept.instanceId === null || !holds(kept)) {
      return null;
    }
    const run = kept.workItemId ? deps.db.workItem(kept.workItemId) : undefined;
    return !run || isLive(run.state)
      ? (memberOf(deps.db.decides.fleet(), kept.route)?.name ?? kept.route)
      : null;
  };

  /** What session `instanceId` waits on now; undefined when it has no open question. */
  return (instanceId: string): AnswerWait | undefined => {
    const asks: AnswerWait["asks"] = [
      ...deps
        .parked()
        .filter((ask) => ask.instanceId === instanceId)
        .map((ask) => ({
          on:
            ask.payload.routedTo === "parent"
              ? ("controller" as const)
              : ("person" as const),
          requestId: ask.requestId ?? "",
          since: ask.payload.raisedAt ?? null,
          what: askWhat(ask),
        })),
      ...deps.changing(instanceId).map(({ at, question, words }) => ({
        on: "change" as const,
        requestId: question,
        since: at,
        what: words,
      })),
      ...deps.db.asks.underWay(instanceId).flatMap(underWayAsk),
      ...deps.db.openReachAsks(instanceId),
    ].map((ask) => {
      const to =
        ask.on === "controller"
          ? deps.db.delegateAsk(ask.requestId)?.parentInstanceId
          : undefined;
      return to ? { ...ask, to } : ask;
    });
    const cards = [
      ...deps
        .needs()
        .filter((need) => need.instanceId === instanceId)
        .map((need) => ({
          artifactId: need.artifactId,
          card: "card" in need.stop ? need.stop.card : null,
          since: need.raisedAt,
          title: need.title,
        })),
      ...deps.made(instanceId),
    ].map((one) => ({ ...one, member: memberOn(one.artifactId, one.card) }));
    return asks.length > 0 || cards.length > 0 ? { asks, cards } : undefined;
  };
};
