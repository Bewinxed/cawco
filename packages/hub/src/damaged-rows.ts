/**
 * What a machine says of its damaged records ({@link DamagedRecordReport},
 * on every 15s beat), and how the board says it on the rows they belong to:
 * every session of a damaged workspace's work items (archive the workspace),
 * and a session whose own record is damaged (end it); and what is in force on
 * a machine whose rules files were ({@link rulesInForce}), on the machine's
 * row. In memory: the machine
 * says them again on every beat, so the hub holds only its last word.
 */
import type { DamagedRecordReport, DamagedRow } from "@cawco/core/protocol";
import { damagedWords } from "@cawco/core/words/damaged";
import { Context, Effect, Layer } from "effect";
import { Db } from "./db";

/** What is in force on a machine whose rules files were damaged: none, while any of them waits for the hub. */
export const rulesInForce = (
  reports: readonly DamagedRecordReport[]
): "hub" | "kept" | undefined => {
  const said = reports.flatMap(({ rules }) => (rules ? [rules] : []));
  return said.includes("hub") ? "hub" : said[0];
};

export interface DamagedRecordsShape {
  /**
   * Takes a beat's list for `machineId`; answers the sessions whose rows it
   * moved (damaged before or after), none when it is the last one again.
   */
  heard: (machineId: string, reports: DamagedRecordReport[]) => string[];
  /**
   * `rows` with each damaged one saying so: `damaged` names the file and the
   * way out. A damaged workspace's row with no running process is `error`
   * too, its `lastError` the same words: it does not run until the workspace
   * is archived. One whose process runs keeps its status, and so does a
   * session whose own record is damaged.
   */
  overlay: <
    Row extends { id: string; status: string; lastError?: string | null },
  >(
    rows: Row[]
  ) => (Row & { damaged?: DamagedRow })[];
}

const damagedRecordsOf = (
  workItemsIn: (workspaceId: string) => { instanceId: string }[]
): DamagedRecordsShape => {
  const byMachine = new Map<string, DamagedRecordReport[]>();

  /** Each session a damaged record belongs to; a workspace's damage is said first. */
  const byRow = (): Map<string, DamagedRow> => {
    const rows = new Map<string, DamagedRow>();
    const reports = [...byMachine.values()].flat();
    for (const { file, reason, workspaceId } of reports) {
      if (!workspaceId) {
        continue;
      }
      const damaged: DamagedRow = {
        file,
        reason,
        remedy: "archive",
        workspaceId,
      };
      for (const item of workItemsIn(workspaceId)) {
        if (!rows.has(item.instanceId)) {
          rows.set(item.instanceId, damaged);
        }
      }
    }
    for (const { file, reason, instanceId } of reports) {
      if (instanceId && !rows.has(instanceId)) {
        rows.set(instanceId, { file, reason, remedy: "end" });
      }
    }
    return rows;
  };

  return {
    heard(machineId, reports) {
      if (Bun.deepEquals(byMachine.get(machineId) ?? [], reports)) {
        return [];
      }
      const before = [...byRow().keys()];
      if (reports.length > 0) {
        byMachine.set(machineId, reports);
      } else {
        byMachine.delete(machineId);
      }
      return [...new Set([...before, ...byRow().keys()])];
    },
    overlay(rows) {
      if (byMachine.size === 0) {
        return rows;
      }
      const damagedRows = byRow();
      return rows.map((row) => {
        const damaged = damagedRows.get(row.id);
        if (!damaged) {
          return row;
        }
        // A session's own damaged record (the sends it took) does not stop a
        // running one. A workspace's does.
        const running = row.status === "running" || row.status === "starting";
        if (damaged.remedy === "end" || running) {
          return { ...row, damaged };
        }
        return {
          ...row,
          damaged,
          status: "error",
          lastError: damagedWords(damaged),
        };
      });
    },
  };
};

/**
 * Each machine's damaged records (`damagedRecordsOf`), as one of the hub's
 * services: built once, from its layer, by `createServer` (hub-layer.ts).
 */
export class DamagedRecords extends Context.Service<
  DamagedRecords,
  DamagedRecordsShape
>()("DamagedRecords") {}

export const DamagedRecordsLayer = Layer.effect(DamagedRecords)(
  Effect.gen(function* () {
    const db = yield* Db;
    return damagedRecordsOf((workspaceId) => db.workItemsIn(workspaceId));
  })
);
