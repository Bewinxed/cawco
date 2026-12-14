/**
 * THE RETURN'S RECAP (the owner, 2026-11-23, cockpit#8eabb628): as the
 * person comes back from being away (notifications.ts: the rollup of every
 * device's facts went from away to here), the hub draws, in each session
 * that talks with them, one line of what moved of that session's records
 * while they were away (core `RETURN_RECAP`, return-recap.ts `ReturnRecap`):
 *
 * - what of it waits on them now: its items in Needs you (artifacts/lane.ts)
 *   and its open asks (asks.ts);
 * - the tasks its plan names, or that work it started was an attempt at,
 *   whose stage moved (`task_moves`), from the stage they left first to the
 *   one they stand in;
 * - the work it started that landed (its work item's commit and headline).
 *
 * A delegate's records are its starter's: said in the nearest session up
 * the chain that talks with the person.
 *
 * Built from the hub's own records, never a session's words, and no turn is
 * sent to anyone. Every return draws it in each such session that has any of
 * these (PRD §5.5, "has something of the stretch: what of the session waits
 * on them now, …"): a wait raised before they left still waits on them, so
 * it is said on every return, at the foot of the transcript they come back
 * to, unless the line the last return drew there still stands at the foot
 * saying the same ({@link saidAlready}). Kept on the session's row (`session_lines` kind `recap`), so a later
 * read of its transcript draws it where it landed.
 */

import type { ArtifactNeed } from "@cawco/core/artifact-needs";
import { unparked } from "@cawco/core/artifact-needs";
import { askLink } from "@cawco/core/asks";
import { RETURN_RECAP } from "@cawco/core/harness";
import type { InstanceRow } from "@cawco/core/protocol";
import { sessionLink, taskLink } from "@cawco/core/references";
import type { ReturnRecap } from "@cawco/core/return-recap";
import { ReturnRecapSchema } from "@cawco/core/stored-shapes";
import type { HubLineMessage } from "./compaction";
import type { DbShape } from "./db";
import type { AwayStretch } from "./db/presence";
import { talksWithPerson } from "./roles";

export interface ReturnRecapDeps {
  db: Pick<
    DbShape,
    | "asks"
    | "getInstancesByIds"
    | "noteRecapLine"
    | "recapLinesOf"
    | "returnRecap"
    | "taskIndex"
  >;
  /** Draws a line of the hub's in a session's transcript, live (transcripts.ts `line`). */
  line: (row: InstanceRow, message: HubLineMessage) => void;
  /** Needs you as it stands (artifacts/lane.ts `now`). */
  needs: () => readonly ArtifactNeed[];
}

/**
 * The recap of a return as its row keeps the line (core `RETURN_RECAP`):
 * the same on the live stream and a later transcript read.
 */
export const recapLine = (
  row: { sessionId: string | null },
  line: { at: number; id: string; content: string }
): HubLineMessage => ({
  type: "system",
  subtype: RETURN_RECAP,
  uuid: line.id,
  session_id: row.sessionId ?? "",
  content: line.content,
  timestamp: new Date(line.at).toISOString(),
});

/** A recap as its line keeps it (JSON); null for content that is none. */
const recapOf = (content: string): ReturnRecap | null => {
  try {
    const read = ReturnRecapSchema.safeParse(JSON.parse(content));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
};

export const createReturnRecap = (deps: ReturnRecapDeps) => {
  const { db } = deps;

  /** The session that goes on from `instanceId` now: itself, or the last it was continued into. */
  const goingOn = (instanceId: string): InstanceRow | undefined => {
    let [row] = db.getInstancesByIds([instanceId]);
    const seen = new Set([instanceId]);
    while (row?.continuedInto && !seen.has(row.continuedInto)) {
      seen.add(row.continuedInto);
      [row] = db.getInstancesByIds([row.continuedInto]);
    }
    return row;
  };

  /** A task by its link, its title the label, as the project's board indexes it. */
  const taskNamed = (projectId: string, taskId: string): string => {
    const title = db
      .taskIndex(projectId)
      .find((one) => one.id === taskId)?.title;
    return taskLink(projectId, taskId, title ?? taskId);
  };

  /**
   * The session `instanceId`'s records are said in: the nearest that talks
   * with the person, from where it goes on up the sessions that started it.
   * A delegate's ask, card, task or landing is its starter's news, said
   * where the person reads that starter. Undefined when none up the chain
   * talks with them.
   */
  const saidIn = (instanceId: string): InstanceRow | undefined => {
    const seen = new Set<string>();
    let row = goingOn(instanceId);
    while (row && !talksWithPerson(row) && !seen.has(row.id)) {
      seen.add(row.id);
      row = row.parentInstanceId ? goingOn(row.parentInstanceId) : undefined;
    }
    return row && talksWithPerson(row) ? row : undefined;
  };

  /** The tasks whose stage moved from `since` to `back`, each from the stage it left first to the one it stands in. */
  const movesOf = (since: Date, back: Date) => {
    const runs = Map.groupBy(
      db.returnRecap.movesBetween(since, back),
      (move) => `${move.projectId}\t${move.taskId}`
    );
    return [...runs.values()].flatMap((run) => {
      const [first] = run;
      const last = run.at(-1);
      return first && last && first.from !== last.to
        ? [
            {
              hearing: db.returnRecap.hearing(first.projectId, first.taskId),
              moved: {
                task: taskNamed(first.projectId, first.taskId),
                from: first.from,
                to: last.to,
              },
            },
          ]
        : [];
    });
  };

  /**
   * The recaps of the stretch from `since` to `back`, by the session each is
   * drawn in ({@link saidIn}), gathered from the records: each such session
   * that has anything waiting on the person, a task moved or work landed.
   */
  const recapsOf = (since: Date, back: Date): Map<string, ReturnRecap> => {
    const recaps = new Map<string, ReturnRecap>();
    const of = (instanceId: string): ReturnRecap | undefined => {
      const row = saidIn(instanceId);
      if (!row) {
        return;
      }
      const made = recaps.get(row.id) ?? {
        since: since.getTime(),
        back: back.getTime(),
        waiting: [],
        moved: [],
        landed: [],
      };
      recaps.set(row.id, made);
      return made;
    };
    // An ask routed to its asker's parent is that session's to answer, off
    // the person's screens (core asks.ts `routedTo`): nothing waits on them.
    const waits = [
      ...unparked(deps.needs()).map((need) => ({
        instanceId: need.instanceId,
        link: need.link,
      })),
      ...db.asks
        .open()
        .filter((ask) => ask.routedTo !== "parent")
        .map((ask) => ({ instanceId: ask.instanceId, link: askLink(ask) })),
    ];
    for (const { instanceId, link } of waits) {
      const one = of(instanceId);
      if (one && !one.waiting.includes(link)) {
        one.waiting.push(link);
      }
    }
    for (const { hearing, moved } of movesOf(since, back)) {
      const told = new Set(hearing.map(of));
      for (const one of told) {
        one?.moved.push(moved);
      }
    }
    for (const item of db.returnRecap.landedBetween(since, back)) {
      of(item.parentInstanceId)?.landed.push({
        work: sessionLink(item.instanceId, item.title),
        commit: item.landedSha,
        headline: item.headline,
      });
    }
    return recaps;
  };

  /**
   * Whether the session's newest recap already says `recap` where the person
   * reads: it holds the same waits and this one has no task moved and no
   * work landed, and nothing of the session moved since it was drawn (no
   * activity, turn end or send of his after it, no turn under way), so it
   * still stands at the foot. An
   * idle session waiting on them otherwise stacked one identical line per
   * return (five returns, five lines "While you were away: 1 waiting on
   * you" one under another, scratch stack 2026-12-14).
   */
  const saidAlready = (row: InstanceRow, recap: ReturnRecap): boolean => {
    if (recap.moved.length > 0 || recap.landed.length > 0) {
      return false;
    }
    const newest = db
      .recapLinesOf(row.id)
      .reduce<{ at: number; content: string } | undefined>(
        (last, one) => (last && last.at >= one.at ? last : one),
        undefined
      );
    if (!newest || row.status === "running") {
      return false;
    }
    // Its last word, its turn's end, his send to it: any after the line
    // put rows under it.
    const moved = Math.max(
      ...[row.updatedAt, row.turnEndedAt, row.wroteAt].map((at) =>
        at ? new Date(at).getTime() : 0
      )
    );
    const said = recapOf(newest.content);
    return (
      said !== null &&
      moved <= newest.at &&
      said.waiting.length === recap.waiting.length &&
      recap.waiting.every((link) => said.waiting.includes(link))
    );
  };

  /** Draws `recap` in session `instanceId`'s transcript, once: kept on its row, then live. Whether it was drawn. */
  const draw = (instanceId: string, recap: ReturnRecap): boolean => {
    const [row] = db.getInstancesByIds([instanceId]);
    if (!row || saidAlready(row, recap)) {
      return false;
    }
    const line = {
      at: recap.back,
      id: `recap-${recap.back}`,
      content: JSON.stringify(recap),
    };
    if (!db.noteRecapLine(row.id, line)) {
      return false;
    }
    deps.line(row, recapLine(row, line));
    return true;
  };

  return {
    /** The person came back (`stretch`, its `backAt` just set): each session's recap of it is drawn, once per return. */
    returned(stretch: AwayStretch): void {
      const { awaySince, backAt } = stretch;
      if (!(awaySince && backAt)) {
        return;
      }
      const recaps = recapsOf(awaySince, backAt);
      const drawn = [...recaps].filter(([instanceId, recap]) =>
        draw(instanceId, recap)
      ).length;
      console.log(
        `[presence] the person is back after away since ${awaySince.toISOString()}: a recap drawn in ${drawn} session(s), from the records; ${recaps.size - drawn} more still showing the same at their foot`
      );
    },
  };
};

export type ReturnRecaps = ReturnType<typeof createReturnRecap>;
