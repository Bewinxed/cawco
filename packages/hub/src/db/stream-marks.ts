import type { DeliveryMark, IngestMark } from "@cawco/core/protocol";
import { eq, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { instances, streamMarks } from "./schema";

/** How far the hub has taken what one session says (schema `streamMarks`). */
export interface StreamMarks {
  delivered?: DeliveryMark;
  ingested?: IngestMark;
}

/** The hub's marks in each session's output, kept so a hub that starts again asks for what came after them, and nothing before. */
export interface StreamMarksDb {
  /** Every session's marks. */
  readonly list: () => [string, StreamMarks][];
  /** Session `instanceId`'s marks as they stand now, in the transaction that keeps what the frame at them did. Nothing for a session with no row. */
  readonly put: (instanceId: string, marks: StreamMarks) => void;
}

export const streamMarksDb = (db: BunSQLiteDatabase): StreamMarksDb => ({
  list: () =>
    db
      .select()
      .from(streamMarks)
      .all()
      .map(({ instanceId, lineEpoch, lineSeq, sentEpoch, sentSeq }) => [
        instanceId,
        {
          ...(lineEpoch !== null && lineSeq !== null
            ? { ingested: { epoch: lineEpoch, srcSeq: lineSeq } }
            : {}),
          ...(sentEpoch !== null && sentSeq !== null
            ? { delivered: { epoch: sentEpoch, seq: sentSeq } }
            : {}),
        },
      ]),
  put: (instanceId, { delivered, ingested }) => {
    const marks = {
      lineEpoch: ingested?.epoch ?? null,
      lineSeq: ingested?.srcSeq ?? null,
      sentEpoch: delivered?.epoch ?? null,
      sentSeq: delivered?.seq ?? null,
    };
    db.insert(streamMarks)
      .select(
        db
          .select({
            instanceId: instances.id,
            lineEpoch: sql<string | null>`${marks.lineEpoch}`.as("line_epoch"),
            lineSeq: sql<number | null>`${marks.lineSeq}`.as("line_seq"),
            sentEpoch: sql<string | null>`${marks.sentEpoch}`.as("sent_epoch"),
            sentSeq: sql<number | null>`${marks.sentSeq}`.as("sent_seq"),
          })
          .from(instances)
          .where(eq(instances.id, instanceId))
      )
      .onConflictDoUpdate({ target: streamMarks.instanceId, set: marks })
      .run();
  },
});
