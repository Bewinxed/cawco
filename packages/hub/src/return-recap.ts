/**
 * THE RETURN'S RECAP (the owner, 2026-11-23, cockpit#8eabb628; its card,
 * ask_f918ff45, 2026-12-15): as the person comes back from being away
 * (notifications.ts: the rollup of every device's facts went from away to
 * here), the hub keeps, in each session that talks with them, what happened
 * in it while they were away (core `RETURN_RECAP`, return-recap.ts
 * `ReturnRecap`):
 *
 * - what of it waits on them now: its items in Needs you (artifacts/lane.ts)
 *   and its open asks (asks.ts);
 * - the tasks its plan names, or that work it started was an attempt at,
 *   whose stage moved (`task_moves`), from the stage they left first to the
 *   one they stand in;
 * - the work it started that landed (its work item's commit and headline);
 * - what it did itself: the turns it ended (`completed_turns`), the first
 *   line of each reply it wrote (`session_replies`, session-replies.ts), and
 *   the commits its shell made (`session_commits`, session-commits.ts), each
 *   by the subject git gave it.
 *
 * Each thing that happened carries when, so the card tells the stretch in
 * order and catches the person up by itself, with no turn of the session's
 * (the owner, ask_86240d78: "if this is done correctly u shouldn't need to
 * spend a turn to catch me up").
 *
 * A delegate's records are its starter's: said in the nearest session up
 * the chain that talks with the person. Its own turns and commits are not:
 * its landing says them.
 *
 * Built from what the hub already holds, the session's replies among it,
 * and no turn is sent to anyone. Every return draws it in each such session
 * that has any of these (PRD §5.5).
 *
 * It is shown twice. Its line in the transcript stands where it happened
 * (`session_lines` kind `recap`), so a later read draws it there. And until
 * the person puts it away, by its Close or by writing to the session
 * (`seen_at`), it stands as a card over the composer ({@link standing}):
 * one card a session, what its recaps not yet put away say together (core
 * `standingRecap`), so a return that never opened the session loses
 * nothing. A return with nothing more to say than the one still standing
 * draws none ({@link saidAlready}).
 */

import type { ArtifactNeed } from "@cawco/core/artifact-needs";
import { unparked } from "@cawco/core/artifact-needs";
import { askLink } from "@cawco/core/asks";
import { RETURN_RECAP } from "@cawco/core/harness";
import type { InstanceRow } from "@cawco/core/protocol";
import { sessionLink, taskLink } from "@cawco/core/references";
import {
  type ReturnRecap,
  type StandingRecap,
  standingRecap,
} from "@cawco/core/return-recap";
import { ReturnRecapSchema } from "@cawco/core/stored-shapes";
import { returnRecapWords } from "@cawco/core/words/return-recap";
import { problem } from "elysia";
import type { HubLineMessage } from "./compaction";
import type { DbShape } from "./db";
import type { AwayStretch } from "./db/presence";
import type { RecapLine } from "./db/session-lines";
import { recordsProjectOf } from "./records-project";
import { talksWithPerson } from "./roles";

export interface ReturnRecapDeps {
  db: Pick<
    DbShape,
    | "asks"
    | "getInstancesByIds"
    | "project"
    | "workItem"
    | "noteRecapLine"
    | "recapLinesOf"
    | "recapsStanding"
    | "returnRecap"
    | "seeRecaps"
    | "standRecapAgain"
    | "taskIndex"
  >;
  /** Draws a line of the hub's in a session's transcript, live (transcripts.ts `line`). */
  line: (row: InstanceRow, message: HubLineMessage) => void;
  /** Needs you as it stands (artifacts/lane.ts `now`). */
  needs: () => readonly ArtifactNeed[];
  /** The recap standing over a session's composer, told to every screen; null once none does. */
  stands: (row: InstanceRow, recap: StandingRecap | null) => void;
}

/** A recap as its line keeps it (JSON); null for content that is none. */
const recapOf = (content: string): ReturnRecap | null => {
  try {
    const read = ReturnRecapSchema.safeParse(JSON.parse(content));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
};

/** A standing recap's line, marked so (core `ReturnRecap.stands`). */
const standingContent = (content: string): string => {
  const recap = recapOf(content);
  return recap ? JSON.stringify({ ...recap, stands: true }) : content;
};

/**
 * The recap of a return as its row keeps the line (core `RETURN_RECAP`),
 * saying whether it stands over the composer: the same on the live stream
 * and a later transcript read.
 */
/** A commit's name as git prints it, which a page on its forge takes; a quiet one is known by its call. */
const SHA = /^[0-9a-f]{7,64}$/u;

export const recapLine = (
  row: { sessionId: string | null },
  line: RecapLine
): HubLineMessage => ({
  type: "system",
  subtype: RETURN_RECAP,
  uuid: line.id,
  session_id: row.sessionId ?? "",
  content: line.seenAt === null ? standingContent(line.content) : line.content,
  timestamp: new Date(line.at).toISOString(),
});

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
                at: last.at.getTime(),
              },
            },
          ]
        : [];
    });
  };

  /**
   * The recaps of the stretch from `since` to `back`, by the session each is
   * drawn in ({@link saidIn}), gathered from the records: each such session
   * that has anything waiting on the person, a task moved, work landed, or
   * a turn or commit of its own.
   */
  const recapsOf = (since: Date, back: Date): Map<string, ReturnRecap> => {
    const recaps = new Map<string, ReturnRecap>();
    const at = (row: InstanceRow): ReturnRecap => {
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
    const of = (instanceId: string): ReturnRecap | undefined => {
      const row = saidIn(instanceId);
      return row ? at(row) : undefined;
    };
    /** The recap of session `instanceId`'s own work, where it goes on; a delegate's is its landing's to say. */
    const own = (instanceId: string): ReturnRecap | undefined => {
      const row = goingOn(instanceId);
      // A summary's internal worker is on no screen.
      return row && talksWithPerson(row) && row.kind !== "summariser"
        ? at(row)
        : undefined;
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
        ...(item.endedAt ? { at: item.endedAt.getTime() } : {}),
      });
    }
    ownWork(since, back, own);
    ownReplies(since, back, own);
    return recaps;
  };

  /** The first line of each reply each session wrote from `since` to `back`, on the recap `own` finds for it. */
  const ownReplies = (
    since: Date,
    back: Date,
    own: (instanceId: string) => ReturnRecap | undefined
  ): void => {
    for (const said of db.returnRecap.repliesBetween(since, back)) {
      const one = own(said.instanceId);
      if (one) {
        one.replies = [
          ...(one.replies ?? []),
          { line: said.line, record: said.record, at: said.at.getTime() },
        ];
      }
    }
  };

  /**
   * Commit `sha`'s page on the forge of session `instanceId`'s project: its
   * one linked repository's (`host/owner/repo`, projects.ts
   * `normaliseRemote`), GitLab's under `/-/`. None for a project linked to
   * no forge or to several, where which one holds the commit is not known.
   */
  const commitPage = (instanceId: string, sha: string): string | undefined => {
    const [row] = db.getInstancesByIds([instanceId]);
    const links = row
      ? (db.project(recordsProjectOf(db, row))?.links ?? []).filter(
          (link) => link.includes("/") && !link.startsWith("cawco/")
        )
      : [];
    const [remote] = links;
    if (!remote || links.length > 1) {
      return;
    }
    const host = remote.split("/")[0] ?? "";
    return `https://${remote}/${host.includes("gitlab") ? "-/" : ""}commit/${sha}`;
  };

  /** A commit as the card tells it: its subject, when, its short name, where it was pushed, and its forge page; none for one with no subject. */
  const commitTold = (made: {
    at: Date;
    commit: string;
    instanceId: string;
    pushedTo: string | null;
    stat: { added: number; files: number; removed: number } | null;
    subject: string | null;
  }): NonNullable<ReturnRecap["commits"]>[number] | undefined => {
    if (!made.subject) {
      return;
    }
    const sha = SHA.test(made.commit) ? made.commit : undefined;
    const url = sha ? commitPage(made.instanceId, sha) : undefined;
    return {
      subject: made.subject,
      at: made.at.getTime(),
      ...(sha ? { sha } : {}),
      ...(made.pushedTo ? { pushedTo: made.pushedTo } : {}),
      ...(made.stat ? { stat: made.stat } : {}),
      ...(url ? { url } : {}),
    };
  };

  /** What each session did itself from `since` to `back`, on the recap `own` finds for it: the turns it ended, and the commits it made, by subject. */
  const ownWork = (
    since: Date,
    back: Date,
    own: (instanceId: string) => ReturnRecap | undefined
  ): void => {
    const worked = (one: ReturnRecap) => {
      one.worked ??= { turns: 0, commits: 0 };
      return one.worked;
    };
    for (const { instanceId, n } of db.returnRecap.turnsBetween(since, back)) {
      const one = own(instanceId);
      if (one) {
        worked(one).turns += n;
      }
    }
    for (const made of db.returnRecap.commitsBetween(since, back)) {
      const one = own(made.instanceId);
      if (one) {
        worked(one).commits += 1;
        const told = commitTold(made);
        if (told) {
          one.commits = [...(one.commits ?? []), told];
        }
      }
    }
  };

  /** The recap standing over session `instanceId`'s composer; null with none. */
  const standingOf = (instanceId: string): StandingRecap | null => {
    const open = db.recapLinesOf(instanceId).flatMap((line) => {
      const recap = line.seenAt === null ? recapOf(line.content) : null;
      return recap ? [{ line: line.id, recap }] : [];
    });
    const recap = standingRecap(open.map((one) => one.recap));
    const newest = open.at(-1);
    return recap && newest ? { instanceId, line: newest.line, recap } : null;
  };

  /** Tells every screen what stands over `row`'s composer now, and `moved`, the lines that came to stand or were put away. */
  const sayStanding = (row: InstanceRow, moved: readonly string[]): void => {
    for (const line of db.recapLinesOf(row.id)) {
      if (moved.includes(line.id)) {
        deps.line(row, recapLine(row, line));
      }
    }
    deps.stands(row, standingOf(row.id));
  };

  /** The person is done with what stood over `row`'s composer, up to `through`. */
  const seen = (row: InstanceRow, through?: Date): void => {
    const moved = db.seeRecaps(row.id, new Date(), through);
    if (moved.length > 0) {
      sayStanding(row, moved);
    }
  };

  /** Whether `recap` is only what waits on the person: nothing of it happened. */
  const onlyWaits = (recap: ReturnRecap): boolean =>
    recap.moved.length === 0 &&
    recap.landed.length === 0 &&
    !recap.worked &&
    !recap.replies?.length;

  /**
   * The session's newest recap when it already says `recap`: the same waits
   * and nothing that happened since. Drawn again it would be one identical
   * line per return (five returns, five lines "While you were away: 1
   * waiting on you" one under another, scratch stack 2026-12-14). One the
   * person put away says it only when the waits were all it said: what
   * moved, landed or was done in it they have read.
   */
  const saidAlready = (
    row: InstanceRow,
    recap: ReturnRecap
  ): RecapLine | undefined => {
    const newest = db.recapLinesOf(row.id).at(-1);
    const said = newest ? recapOf(newest.content) : null;
    return newest &&
      said &&
      onlyWaits(recap) &&
      (newest.seenAt === null || onlyWaits(said)) &&
      said.waiting.length === recap.waiting.length &&
      recap.waiting.every((link) => said.waiting.includes(link))
      ? newest
      : undefined;
  };

  /**
   * `recap` stands over session `instanceId`'s composer, its line kept on
   * its row, then live. Whether anything changed on a screen: one that
   * stands and says it already is left; one put away that does stands again.
   */
  const draw = (instanceId: string, recap: ReturnRecap): boolean => {
    const [row] = db.getInstancesByIds([instanceId]);
    if (!row) {
      return false;
    }
    const said = saidAlready(row, recap);
    if (said?.seenAt === null) {
      return false;
    }
    if (said) {
      db.standRecapAgain(row.id, said.id);
      sayStanding(row, [said.id]);
      return true;
    }
    const line = {
      at: recap.back,
      id: `recap-${recap.back}`,
      content: JSON.stringify(recap),
    };
    if (!db.noteRecapLine(row.id, line)) {
      return false;
    }
    sayStanding(row, [line.id]);
    return true;
  };

  /**
   * The person put session `instanceId`'s card away as it stood at the
   * recap `lineId`: every recap up to it is seen, and one drawn since stands.
   */
  const putAway = (instanceId: string, lineId: string) => {
    const [row] = db.getInstancesByIds([instanceId]);
    const line = row
      ? db.recapLinesOf(row.id).find((one) => one.id === lineId)
      : undefined;
    if (!(row && line)) {
      return problem(404, {
        code: "recap-gone",
        detail: returnRecapWords.gone,
      });
    }
    seen(row, new Date(line.at));
    return { seen: line.id };
  };

  return {
    putAway,
    /** The person wrote to session `instanceId`: what stood over its composer is put away. */
    wrote(instanceId: string): void {
      const [row] = db.getInstancesByIds([instanceId]);
      if (row) {
        seen(row);
      }
    },
    /** Every recap standing over a session's composer (the dashboard's greeting). */
    standing: (): StandingRecap[] =>
      db.recapsStanding().flatMap((id) => standingOf(id) ?? []),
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
        `[presence] the person is back after away since ${awaySince.toISOString()}: a recap drawn in ${drawn} session(s), from the records; ${recaps.size - drawn} more still standing with the same`
      );
    },
  };
};

export type ReturnRecaps = ReturnType<typeof createReturnRecap>;
