/**
 * Fleet watch's causes and hits (schema `fleet_watch_causes`,
 * `fleet_watch_hits`; hub fleet-watch.ts): written only when an episode
 * opens, climbs or closes, and when an overseer decides, never on a frame.
 */
import type {
  CauseKind,
  FleetWatchSignal,
  HitClose,
} from "@cawco/core/fleet-watch";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { fleetWatchCauses, fleetWatchHits } from "./schema";

export type FleetCauseRow = typeof fleetWatchCauses.$inferSelect;
export type FleetHitRow = typeof fleetWatchHits.$inferSelect;

/** A cause by its key. */
interface CauseKey {
  fingerprint: string;
  projectId: string;
}

/** Which rung a hit was told at, each once. */
export type HitRung = "self" | "steward" | "person";

const RUNG_COLUMN = {
  self: "toldSelfAt",
  steward: "toldStewardAt",
  person: "toldPersonAt",
} as const satisfies Record<HitRung, keyof FleetHitRow>;

const keyed = ({ projectId, fingerprint }: CauseKey) =>
  and(
    eq(fleetWatchCauses.projectId, projectId),
    eq(fleetWatchCauses.fingerprint, fingerprint)
  );

export interface FleetWatchDb {
  /** The cause, when one is kept. */
  readonly cause: (key: CauseKey) => FleetCauseRow | undefined;
  /** The cause a task was filed for, in its project. */
  readonly causeOfTask: (
    projectId: string,
    taskId: string
  ) => FleetCauseRow | undefined;
  /** A hit closed, once, and why. */
  readonly closeHit: (id: string, by: HitClose) => void;
  /** The overseer's verdict on a cause, and its finding. */
  readonly decideCause: (
    key: CauseKey,
    verdict: CauseKind,
    finding: string
  ) => void;
  /** A cause's hits, oldest first. */
  readonly hitsOf: (key: CauseKey) => FleetHitRow[];
  /** A hit's rung told, written only while it is unset: true when this call wrote it. */
  readonly hitTold: (id: string, rung: HitRung) => boolean;
  /** A hit opened on its cause, the cause made or its last time moved. */
  readonly openHit: (
    cause: CauseKey & {
      identity: string;
      signal: FleetWatchSignal;
      tool: string;
    },
    hit: { harness: string; instanceId: string; line: string }
  ) => { cause: FleetCauseRow; hit: FleetHitRow };
  /** Every hit not closed: what a restart reads back. */
  readonly openHits: () => FleetHitRow[];
  /** The issue a cause's filing made. */
  readonly setCauseIssue: (key: CauseKey, url: string) => void;
  /** The task filed for a cause, set once: true when this call set it. */
  readonly setCauseTask: (key: CauseKey, taskId: string) => boolean;
  /** The causes judged CawCo's bug whose task is filed and no issue posted yet: the drafts. */
  readonly unposted: () => FleetCauseRow[];
}

export const fleetWatchDb = (db: BunSQLiteDatabase): FleetWatchDb => {
  const cause = (key: CauseKey) =>
    db.select().from(fleetWatchCauses).where(keyed(key)).get();
  return {
    cause,
    causeOfTask: (projectId, taskId) =>
      db
        .select()
        .from(fleetWatchCauses)
        .where(
          and(
            eq(fleetWatchCauses.projectId, projectId),
            eq(fleetWatchCauses.taskId, taskId)
          )
        )
        .get(),
    closeHit: (id, by) => {
      db.update(fleetWatchHits)
        .set({ closedAt: new Date(), closedBy: by })
        .where(and(eq(fleetWatchHits.id, id), isNull(fleetWatchHits.closedAt)))
        .run();
    },
    decideCause: (key, verdict, finding) => {
      db.update(fleetWatchCauses)
        .set({ verdict, finding, decidedAt: new Date() })
        .where(keyed(key))
        .run();
    },
    hitsOf: ({ projectId, fingerprint }) =>
      db
        .select()
        .from(fleetWatchHits)
        .where(
          and(
            eq(fleetWatchHits.projectId, projectId),
            eq(fleetWatchHits.fingerprint, fingerprint)
          )
        )
        .orderBy(fleetWatchHits.openedAt)
        .all(),
    hitTold: (id, rung) => {
      const column = RUNG_COLUMN[rung];
      return (
        db
          .update(fleetWatchHits)
          .set({ [column]: new Date() })
          .where(and(eq(fleetWatchHits.id, id), isNull(fleetWatchHits[column])))
          .returning({ id: fleetWatchHits.id })
          .all().length > 0
      );
    },
    openHits: () =>
      db
        .select()
        .from(fleetWatchHits)
        .where(isNull(fleetWatchHits.closedAt))
        .all(),
    openHit: (key, hit) =>
      db.transaction((tx) => {
        const now = new Date();
        tx.insert(fleetWatchCauses)
          .values({
            projectId: key.projectId,
            fingerprint: key.fingerprint,
            signal: key.signal,
            tool: key.tool,
            identity: key.identity,
            firstAt: now,
            lastAt: now,
          })
          .onConflictDoUpdate({
            target: [fleetWatchCauses.projectId, fleetWatchCauses.fingerprint],
            set: { lastAt: now },
          })
          .run();
        const made = tx
          .insert(fleetWatchHits)
          .values({
            id: crypto.randomUUID(),
            projectId: key.projectId,
            fingerprint: key.fingerprint,
            instanceId: hit.instanceId,
            harness: hit.harness,
            line: hit.line,
            openedAt: now,
          })
          .returning()
          .get();
        const kept = tx.select().from(fleetWatchCauses).where(keyed(key)).get();
        if (!kept) {
          throw new Error(
            `fleet watch's cause ${key.fingerprint} was not kept`
          );
        }
        return { cause: kept, hit: made };
      }),
    unposted: () =>
      db
        .select()
        .from(fleetWatchCauses)
        .where(
          and(
            eq(fleetWatchCauses.verdict, "cawco-bug"),
            isNotNull(fleetWatchCauses.taskId),
            isNull(fleetWatchCauses.issueUrl)
          )
        )
        .all(),
    setCauseIssue: (key, url) => {
      db.update(fleetWatchCauses)
        .set({ issueUrl: url })
        .where(keyed(key))
        .run();
    },
    setCauseTask: (key, taskId) =>
      db
        .update(fleetWatchCauses)
        .set({ taskId })
        .where(and(keyed(key), isNull(fleetWatchCauses.taskId)))
        .returning({ id: fleetWatchCauses.fingerprint })
        .all().length > 0,
  };
};
