import type { HeldSends, HoldCause } from "@cawco/core/held-sends";
import {
  byTriggerKind,
  type Thing,
  type TriggerKind,
  type TriggerSetting,
  UNSET_TRIGGER_SETTING,
} from "@cawco/core/triggers";
import { and, asc, eq } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { type BriefSays, writingOf } from "../task-writing";
import type { Carried } from "../trigger-event";
import { inArray } from "./in-array";
import {
  fleetTriggerSettings,
  heldTriggers,
  projectTriggerSettings,
} from "./schema";
import type { OwnSaid, TaskPiece } from "./stored-types";

export type HeldTriggerRow = typeof heldTriggers.$inferSelect;

/** The kind of a held row that is a delegate's report to the project's Caw (ask-routing.ts `holdReport`): it goes to him, never to the session that reads the rest. */
export const HELD_REPORT = "delegate-report";

/** A trigger held on its project, as the router holds it (hub triggers.ts). */
export interface HeldTrigger {
  at: Date;
  /** The pictures and files that came with it. */
  carried?: Carried;
  /** Why it waits; a delegate's report held for Caw says none. */
  cause?: HoldCause;
  /** What refused it, in the hub's sentence (cause `session`). */
  causeWhy?: string;
  delta: string;
  kind: string;
  /** How its thing's own session hears it. */
  own?: OwnSaid;
  /** What the person wrote of `delta` (core `NeutralUserMessage.personSaid`). */
  personSaid?: string[];
  /** What the person wrote on its task that it carries. */
  pieces?: TaskPiece[];
  thing: Thing & { name: string };
  what: string;
  who: string;
}

/** The rows the trigger router keeps (hub triggers.ts, trigger-settings.ts). */
export interface TriggersDb {
  /** The fleet's own setting for each kind; unset fields null. */
  readonly fleetSettings: () => Record<TriggerKind, TriggerSetting>;
  /** The person's comments on task `taskId` that project `projectId` holds, each by when it was written, ms, with why it waits; none whose hold says no reason yet. */
  readonly heldComments: (
    projectId: string,
    taskId: string
  ) => ReadonlyMap<number, HeldSends>;
  /** What the person sent of artifact `artifactId` that a project holds: its Sends and its comments (core held-sends.ts), oldest first. */
  readonly heldOf: (artifactId: string) => HeldTriggerRow[];
  /** The triggers held on the project, oldest first, left where they are. */
  readonly heldOn: (projectId: string) => HeldTriggerRow[];
  /** The projects that hold a trigger now. */
  readonly heldProjects: () => string[];
  /** Holds one trigger on its project, nothing started for it: its row's id. */
  readonly hold: (projectId: string, held: HeldTrigger) => string;
  /** Lets go of held triggers by id: in the transaction that records who has them, or once their thing is gone. */
  readonly letGo: (ids: readonly string[]) => void;
  /**
   * Lets go of what project `projectId` holds of the person's writing on
   * task `taskId` that a new session's brief says, in the transaction that
   * records that brief. A row that carries more than the brief says is held
   * on for the rest alone; one with pictures or files, which a brief has no
   * place for, stays whole.
   */
  readonly letGoSaid: (
    projectId: string,
    taskId: string,
    says: BriefSays
  ) => void;
  /** The project's own setting for each kind; unset fields null. */
  readonly projectSettings: (
    projectId: string
  ) => Record<TriggerKind, TriggerSetting>;
  /** Why held triggers `ids` wait now, with `why` a session refused them. */
  readonly sayWhy: (
    ids: readonly string[],
    cause: HoldCause,
    why: string | null
  ) => void;
  /** Writes the fleet's setting for `kind` as given whole. */
  readonly setFleet: (kind: TriggerKind, setting: TriggerSetting) => void;
  /** Writes the project's setting for `kind` as given whole. */
  readonly setProject: (
    projectId: string,
    kind: TriggerKind,
    setting: TriggerSetting
  ) => void;
}

const settingOf = (row: TriggerSetting | undefined): TriggerSetting =>
  row
    ? {
        account: row.account,
        harness: row.harness,
        mode: row.mode,
        model: row.model,
      }
    : UNSET_TRIGGER_SETTING;

const byKind = (
  rows: (TriggerSetting & { kind: TriggerKind })[]
): Record<TriggerKind, TriggerSetting> => {
  const found = new Map(rows.map((row) => [row.kind, row]));
  return byTriggerKind((kind) => settingOf(found.get(kind)));
};

export const triggersDb = (db: BunSQLiteDatabase): TriggersDb => ({
  fleetSettings: () => byKind(db.select().from(fleetTriggerSettings).all()),
  projectSettings: (projectId) =>
    byKind(
      db
        .select()
        .from(projectTriggerSettings)
        .where(eq(projectTriggerSettings.projectId, projectId))
        .all()
    ),
  setFleet: (kind, setting) => {
    db.insert(fleetTriggerSettings)
      .values({ kind, ...setting })
      .onConflictDoUpdate({ target: fleetTriggerSettings.kind, set: setting })
      .run();
  },
  setProject: (projectId, kind, setting) => {
    db.insert(projectTriggerSettings)
      .values({ projectId, kind, ...setting })
      .onConflictDoUpdate({
        target: [projectTriggerSettings.projectId, projectTriggerSettings.kind],
        set: setting,
      })
      .run();
  },
  heldProjects: () =>
    db
      .selectDistinct({ projectId: heldTriggers.projectId })
      .from(heldTriggers)
      .all()
      .map((row) => row.projectId),
  heldOn: (projectId) =>
    db
      .select()
      .from(heldTriggers)
      .where(eq(heldTriggers.projectId, projectId))
      .orderBy(asc(heldTriggers.at))
      .all(),
  heldOf: (artifactId) =>
    db
      .select()
      .from(heldTriggers)
      .where(
        and(
          eq(heldTriggers.thingKind, "artifact"),
          eq(heldTriggers.thingId, artifactId),
          eq(heldTriggers.kind, "person-request")
        )
      )
      .orderBy(asc(heldTriggers.at))
      .all(),
  heldComments: (projectId, taskId) =>
    new Map(
      db
        .select()
        .from(heldTriggers)
        .where(
          and(
            eq(heldTriggers.projectId, projectId),
            eq(heldTriggers.thingKind, "task"),
            eq(heldTriggers.thingId, taskId)
          )
        )
        .all()
        .flatMap(({ at, cause, causeWhy, pieces }) =>
          (pieces ?? []).flatMap((piece): [number, HeldSends][] =>
            cause && piece.kind === "comment"
              ? [
                  [
                    piece.at,
                    {
                      at: at.toISOString(),
                      cause,
                      ...(causeWhy ? { why: causeWhy } : {}),
                    },
                  ],
                ]
              : []
          )
        )
    ),
  sayWhy: (ids, cause, why) => {
    db.update(heldTriggers)
      .set({ cause, causeWhy: why })
      .where(inArray(heldTriggers.id, [...ids]))
      .run();
  },
  hold: (projectId, held) => {
    const id = crypto.randomUUID();
    db.insert(heldTriggers)
      .values({
        id,
        projectId,
        kind: held.kind,
        thingKind: held.thing.kind,
        thingId: held.thing.id,
        thingName: held.thing.name,
        what: held.what,
        delta: held.delta,
        carried: held.carried ?? null,
        who: held.who,
        at: held.at,
        pieces: held.pieces ?? null,
        cause: held.cause ?? null,
        causeWhy: held.causeWhy ?? null,
        own: held.own ?? null,
        personSaid: held.personSaid ?? null,
      })
      .run();
    return id;
  },
  letGo: (ids) => {
    db.delete(heldTriggers)
      .where(inArray(heldTriggers.id, [...ids]))
      .run();
  },
  letGoSaid: (projectId, taskId, says) => {
    const held = db
      .select()
      .from(heldTriggers)
      .where(
        and(
          eq(heldTriggers.projectId, projectId),
          eq(heldTriggers.thingKind, "task"),
          eq(heldTriggers.thingId, taskId)
        )
      )
      .all();
    for (const { id, pieces, thingName } of held) {
      if (!pieces?.some(says)) {
        continue;
      }
      const rest = pieces.filter((piece) => !says(piece));
      const row = eq(heldTriggers.id, id);
      if (rest.length === 0) {
        db.delete(heldTriggers).where(row).run();
      } else {
        db.update(heldTriggers)
          .set({ carried: null, ...writingOf(thingName, rest), pieces: rest })
          .where(row)
          .run();
      }
    }
  },
});
