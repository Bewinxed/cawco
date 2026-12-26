/**
 * THE TREE STOP (decision page workflows-future, "The delegation tree is the
 * run"): "A stop walks the tree: every delegate an orchestrator started ends
 * first, the orchestrator last, and its report lists their outcomes."
 *
 * A stop asked of a session (the person's Stop, its parent's
 * `stop_delegate`) files one row per session of its delegation tree
 * (`tree_stops`): its live work items' sessions, level by level, and the
 * sessions it started with no item, background work excepted (a routine's
 * run, what an event's turn started: work-items.ts `backgroundOf`), which
 * outlives whoever asked. Each item is held from that moment (work-items.ts
 * `stopping`): nothing reports, retries, wakes or fails it, and nothing new
 * starts under it.
 *
 * Then, deepest first: a session whose rows below it are all gone has its
 * own end asked of its machine; once the machine confirms it ended
 * (session-lifecycle.ts `confirmed`), its item takes its final state and its
 * row goes, which may free the session above it. The engine's protections
 * keep their place here: an item's final state waits on its own confirmed
 * end and on every child's (the engine's pending ends, 84861fb4b), and a
 * stop that is not confirmed holds the item (its held stops, 156e913bb). A
 * machine that is away keeps its rows waiting; its stops are stored and sent
 * when it is back. The rows are the stop's whole state, so a hub that starts
 * mid-stop carries it on (its `resume`).
 *
 * The root's report lists how each delegate under it ended, nested as the
 * tree was; it goes to the root's parent as any report does.
 *
 * THE END TAKEN BACK. A stop's end is stored on its session's row
 * (`endIntent`) until its machine confirms it; a new start of that row
 * clears it (db `openInstance`), and with it the only thing that would
 * ever confirm the stop. A held item then stood live for good: its turns'
 * ends, the sweep and finish_item all wait on the stop (work-items.ts
 * `stopping`), and a second stop found its row's end already asked.
 * So each look ({@link look}, from the work items' sweep and from a held
 * item's turn's end) asks again the end of a session whose live item a
 * stop holds and whose end is no longer on record; a row of the walk with
 * no such item was carried on by the word that started it again, and
 * leaves the walk.
 */

import type { EndedBy } from "@cawco/core/accounts";
import type { InstanceStatus } from "@cawco/core/protocol";
import { shortId } from "@cawco/core/short-id";
import { isHubParent } from "@cawco/core/triggers";
import { workWords } from "@cawco/core/words/work";
import type { DbShape } from "./db";
import type { WorkItemRow } from "./db/project-work";
import type { TreeStopRow } from "./db/tree-stops";
import { reportLine } from "./landing-run";
import { isLive } from "./work-item-state";
import type { WorkItems } from "./work-items";

/** A session the walk reached, and the one above it (null for the root). */
interface Reached {
  id: string;
  parentId: string | null;
}

/** Statuses of a session with no work item that may still run, and so is stopped with its tree. */
const MAY_RUN: ReadonlySet<InstanceStatus> = new Set([
  "starting",
  "running",
  "sleeping",
  "unknown",
]);

export interface TreeStopDeps {
  readonly db: DbShape;
  /**
   * Asks the session's end of its machine for `by`, stored first and sent
   * now, or when an away machine is back (server.ts `askEnd`). Its stop was
   * given as the walk was filed (`given`).
   */
  readonly end: (instanceId: string, by: EndedBy, requestId?: string) => void;
  /**
   * The stop is given to `instanceIds`, `store` filing it: it ends what each
   * was sent until now, and nothing sent after (sends.ts `stopGiven`).
   */
  readonly given: (instanceIds: readonly string[], store: () => void) => void;
  /** The stop is over for a session, its item's final state taken: what it was sent since may go. */
  readonly settled: (instanceId: string) => void;
  readonly workItems: Pick<
    WorkItems,
    "reportStopped" | "stopConfirmed" | "stopping"
  >;
}

/** Who asked, as a stopped item's report says it. */
const askerWords = (by: EndedBy): string => {
  switch (by.kind) {
    case "person":
      return "the person";
    case "session":
      return by.name;
    case "hub":
      return `the hub (${by.why})`;
    case "itself":
      return `its own process (${by.why})`;
    case "outside":
      return `a ${by.signal} from outside CawCo`;
  }
};

export const createTreeStops = ({
  db,
  end,
  given,
  settled,
  workItems,
}: TreeStopDeps) => {
  /**
   * The request a person's Stop of a session with nothing under it waits
   * on, by session: its end's own receipt (server.ts `stopByPerson`).
   */
  const receipts = new Map<string, string>();

  /** Whether `id`'s session has ended: its row gone, or its end confirmed by its machine. */
  const ended = (id: string): boolean => {
    const owned = db.ownedInstance(id);
    return !owned || (!!owned.endIntent && !!owned.endConfirmedAt);
  };

  /**
   * The tree under `rootId`, root first, one level at a time: the sessions
   * of live items each level started that are not background work, and the
   * sessions it started with no item that may still run. A session already
   * reached is never reached twice.
   */
  const walk = (rootId: string): Reached[] => {
    const reached: Reached[] = [{ id: rootId, parentId: null }];
    const seen = new Set([rootId]);
    let level = [rootId];
    while (level.length > 0) {
      const next: Reached[] = [];
      for (const item of db.workItemsOfParents(level)) {
        if (
          isLive(item.state) &&
          !item.background &&
          !seen.has(item.instanceId)
        ) {
          seen.add(item.instanceId);
          next.push({ id: item.instanceId, parentId: item.parentInstanceId });
        }
      }
      for (const row of db.getInstancesByIds(db.childIdsOfParents(level))) {
        if (
          !(row.workItemId || seen.has(row.id)) &&
          MAY_RUN.has(row.status) &&
          row.parentInstanceId
        ) {
          seen.add(row.id);
          next.push({ id: row.id, parentId: row.parentInstanceId });
        }
      }
      reached.push(...next);
      level = next.map((one) => one.id);
    }
    return reached;
  };

  /**
   * The delegates under `id` this stop reached or that ended while it ran
   * (ended at or after `since`, or live still: background work, which
   * the stop leaves), newest item per session, nested as the tree was.
   */
  const outcomes = (id: string, since: Date, depth = 0): string[] => {
    const newest = new Map<string, WorkItemRow>();
    for (const item of db.workItemsOfParents([id])) {
      if (!newest.has(item.instanceId)) {
        newest.set(item.instanceId, item);
      }
    }
    return [...newest.values()]
      .filter((item) => !item.endedAt || item.endedAt >= since)
      .reverse()
      .flatMap((item) => {
        const said =
          item.headline ??
          (item.state === "failed" ? item.error?.split("\n")[0] : undefined) ??
          (item.background && isLive(item.state)
            ? "background work: it runs on"
            : undefined);
        return [
          `${"  ".repeat(depth)}- ${item.title} (work item ${shortId(item.id)}): ${item.state}${said ? ` — ${said}` : ""}`,
          ...(item.background
            ? []
            : outcomes(item.instanceId, since, depth + 1)),
        ];
      });
  };

  /** The root's report to its parent: who stopped it, and how each delegate under it ended. */
  const reportRoot = (row: TreeStopRow, item: WorkItemRow): void => {
    const [session] = db.getInstancesByIds([row.instanceId]);
    if (!session || isHubParent(item.parentInstanceId)) {
      return;
    }
    const lines = outcomes(row.instanceId, row.askedAt);
    const headline = workWords.stoppedHeadline(item.title, lines.length);
    workItems.reportStopped(
      session,
      [
        headline,
        workWords.stoppedBy(askerWords(row.by)),
        ...(lines.length > 0
          ? [`${workWords.stoppedDelegates}\n${lines.join("\n")}`]
          : []),
        // Its way on: a handoff to it continues the same session.
        reportLine(item).trimStart(),
      ].join("\n\n"),
      headline
    );
  };

  /** `row`'s session ended: its item takes its final state, its row goes, and the root reports. */
  const settle = (row: TreeStopRow): void => {
    const [session] = db.getInstancesByIds([row.instanceId]);
    // A session whose row is gone names no item: the live one still names it.
    const workItemId =
      session?.workItemId ??
      db.liveWorkItems().find((one) => one.instanceId === row.instanceId)?.id ??
      null;
    workItems.stopConfirmed({ workItemId }, row.by);
    db.treeStops.drop(row.instanceId);
    const item = workItemId ? db.workItem(workItemId) : undefined;
    console.log(
      `[tree-stops] ${row.instanceId}: ended${item ? `, its item ${item.id} ${item.state}` : ""}${row.parentId ? `; ${db.treeStops.under(row.parentId).length} left under ${row.parentId}` : "; the stop is over"}`
    );
    if (row.instanceId === row.rootId && item) {
      reportRoot(row, item);
    }
    settled(row.instanceId);
  };

  /**
   * One pass over the standing rows, deepest first by construction: a row
   * with nothing under it has its end asked; one whose end is confirmed
   * settles. Answers whether anything moved, so a settle that freed the
   * session above is acted on in the next pass.
   */
  const step = (): boolean => {
    let moved = false;
    for (const row of db.treeStops.all()) {
      if (db.treeStops.under(row.instanceId).length > 0) {
        continue;
      }
      if (ended(row.instanceId)) {
        settle(row);
        moved = true;
        continue;
      }
      if (row.endedAt) {
        if (!endOnRecord(row.instanceId)) {
          takenBack(row);
          moved = true;
        }
        continue;
      }
      db.treeStops.ended(row.instanceId, new Date());
      console.log(
        `[tree-stops] ${row.instanceId}: nothing under it is left; its end is asked of its machine`
      );
      end(row.instanceId, row.by, receipts.get(row.instanceId));
      receipts.delete(row.instanceId);
      moved = true;
    }
    return moved;
  };

  const advance = (): void => {
    while (step()) {
      // Each pass may free the level above.
    }
  };

  /** Whether `id`'s session's end is stored on its row, waiting on its machine or confirmed. */
  const endOnRecord = (id: string): boolean =>
    !!db.ownedInstance(id)?.endIntent;

  /** Whether a stop given to `id` waits for the sessions under it, its own end not asked yet. */
  const awaited = (id: string): boolean => {
    const row = db.treeStops.get(id);
    return !!row && !row.endedAt;
  };

  /**
   * `id`'s end asked now, ahead of the sessions under it: someone who may
   * start it again wrote to it since its stop, and goes on with the process
   * after this one. Its row keeps its place until those under it have ended.
   */
  const endAhead = (id: string): void => {
    const row = db.treeStops.get(id);
    if (!row || row.endedAt) {
      return;
    }
    db.treeStops.ended(id, new Date());
    console.log(
      `[tree-stops] ${id}: written to since its stop; its end is asked of its machine ahead of the ${db.treeStops.under(id).length} session(s) under it`
    );
    end(id, row.by, receipts.get(id));
    receipts.delete(id);
  };

  /** Whether `id`'s session runs a live item a stop holds (work-items.ts `stopping`). */
  const holdsItem = (id: string): boolean => {
    const [session] = db.getInstancesByIds([id]);
    const item = session?.workItemId
      ? db.workItem(session.workItemId)
      : undefined;
    return !!item?.stoppingAt && isLive(item.state);
  };

  /**
   * `row`'s end was asked and is no longer on record: a start took it back
   * ({@link look}). Its held item's end is asked again; a session with none
   * leaves the walk, which may free the session above it.
   */
  const takenBack = (row: TreeStopRow): void => {
    if (holdsItem(row.instanceId)) {
      db.treeStops.ended(row.instanceId, new Date());
      console.log(
        `[tree-stops] ${row.instanceId}: its end was taken back while its item is held; its end is asked of its machine again`
      );
      end(row.instanceId, row.by);
      return;
    }
    db.treeStops.drop(row.instanceId);
    console.log(
      `[tree-stops] ${row.instanceId}: its end was taken back by a new start, which carries it on; it leaves the stop`
    );
  };

  /**
   * A live item a stop asked outside any walk (a discard, a project's, the
   * hub's start reading an end it stored) whose session's end is no longer
   * on record: stopped again as a walk of its own, so its machine's
   * confirmation settles it and its parent hears how it ended.
   */
  const heldAlone = (): WorkItemRow[] =>
    db
      .liveWorkItems()
      .filter(
        (item) =>
          item.stoppingAt &&
          !db.treeStops.get(item.instanceId) &&
          !endOnRecord(item.instanceId)
      );

  /**
   * Stops `rootId` and its tree for `by`. Answers how many sessions under
   * it the stop reached.
   */
  const stop = (
    rootId: string,
    by: EndedBy,
    requestId?: string,
    /** The hub's own asking of a stop given before ({@link heldAlone}): what `rootId` was sent since stays its next process's. */
    again = false
  ): { under: number } => {
    if (requestId && !db.ownedInstance(rootId)) {
      throw new Error(
        "This session is no longer recorded. Refresh, then retry."
      );
    }
    const reached = walk(rootId);
    if (requestId && reached.length === 1) {
      receipts.set(rootId, requestId);
    }
    const askedAt = new Date();
    given(
      reached.flatMap(({ id }) => (again && id === rootId ? [] : [id])),
      () => {
        // One a stop holds already keeps its place there. Started again since
        // its end was asked, it is running once more: this stop has its end
        // asked anew, where the row's own would find it taken back. So is
        // the end of one stopped again by someone who waits on the answer.
        for (const { id } of reached) {
          if (
            db.treeStops.get(id)?.endedAt &&
            (!endOnRecord(id) || (requestId && id === rootId))
          ) {
            db.treeStops.ended(id, null);
          }
        }
        db.treeStops.put(
          reached.map(({ id, parentId }) => ({
            instanceId: id,
            rootId,
            parentId,
            by,
            askedAt,
          }))
        );
      }
    );
    for (const { id } of reached) {
      const [row] = db.getInstancesByIds([id]);
      if (row) {
        workItems.stopping(row, by);
      }
    }
    console.log(
      `[tree-stops] ${rootId}: stop asked by ${askerWords(by)}; ${reached.length - 1} session(s) under it end first`
    );
    advance();
    receipts.delete(rootId);
    return { under: reached.length - 1 };
  };

  return {
    /**
     * Stops `rootId` and its tree for `by`. Answers how many sessions under
     * it the stop reached. A session another stop holds keeps that stop's
     * place in it. `requestId`: a person's Stop waiting on the machine's
     * receipt, which the root's end carries when nothing is under it.
     */
    stop,
    awaited,
    endAhead,

    /**
     * The machine confirmed `row`'s session ended: its live item takes its
     * final state now, whether or not a tree stop holds it (a stop asked
     * any other way: a discard, a project's), and a tree stop moves on.
     */
    confirmed(row: { id: string; workItemId: string | null }): void {
      const held = db.treeStops.get(row.id);
      workItems.stopConfirmed(row, held?.by ?? null);
      if (held) {
        advance();
      }
    },

    /**
     * THE END TAKEN BACK's look: each held item stopped outside a walk
     * whose end is no longer on record is stopped again, then every row
     * moves on ({@link takenBack}). From the work items' sweep, and as a
     * held item's turn ends.
     */
    look(): void {
      for (const item of heldAlone()) {
        console.log(
          `[tree-stops] ${item.instanceId}: its item ${item.id} is held by a stop whose end is no longer on record; stopped again`
        );
        stop(
          item.instanceId,
          item.stoppedBy ?? { kind: "hub", why: workWords.stopTakenBack },
          undefined,
          true
        );
      }
      advance();
    },

    /**
     * Carries the standing stops on, as the hub starts: an end confirmed
     * while it was down settles, and a level freed asks the next end.
     * Every item held by a stop whose session ended meanwhile takes its
     * final state too.
     */
    resume(): void {
      for (const item of db.liveWorkItems()) {
        if (
          item.stoppingAt &&
          !db.treeStops.get(item.instanceId) &&
          ended(item.instanceId)
        ) {
          workItems.stopConfirmed({ workItemId: item.id });
        }
      }
      advance();
    },
  };
};
