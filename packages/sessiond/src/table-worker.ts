/**
 * The keeper's process-table reader, on a thread of its own ({@link ./table}).
 * Each message asks for one reading; the answer is every process's pid,
 * parent, group and start, or the reason there is none. A reading asked
 * `marked` also reads each process's environment for the keeper's tree mark
 * (`CAWCO_SESSIOND_TREE`, core `CAWCO_ENV.sessiondTree`), and a process that
 * carries one is answered with it and its command line. Spawned by table.ts,
 * and shipped in the binary as scripts/binary/process-table-worker.ts.
 */
import { markedRow, type TreeRow } from "@cawco/core/child-tree";
import { processLineage } from "@cawco/core/process-identity";

export type TableAnswer = { rows: TreeRow[] } | { error: string };

/** What a reading is asked: with the tree marks, or the lineage alone. */
export interface TableAsk {
  marked: boolean;
}

declare const self: Worker;

self.onmessage = async (event: MessageEvent<TableAsk>) => {
  let answer: TableAnswer;
  try {
    const rows: TreeRow[] = (await processLineage()).map(
      ({ pid, ppid, pgid, since }) => ({ pid, ppid, pgid, started: since })
    );
    answer = {
      rows: event.data.marked ? await Promise.all(rows.map(markedRow)) : rows,
    };
  } catch (error) {
    answer = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(answer);
};
