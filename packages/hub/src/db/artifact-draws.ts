/**
 * A design graph's last draw of each states file, kept beside its doc
 * (schema.ts `artifactDraws`): read a file at a time, as a report's
 * section the stage holds no draw of asks for it, and replaced whole per
 * file as a new draw arrives (artifacts/component.ts `drawsHeld`).
 */
import type { DrawnKept } from "@cawco/core/stage";
import { and, eq, notInArray, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { artifactDraws } from "./schema";
import type { Tx } from "./tx";

export interface ArtifactDraws {
  /** Artifact `to`'s draws made a copy of `from`'s: a held next version's start. */
  readonly copy: (from: string, to: string) => void;
  /** Artifact `id`'s kept draw of states file `file`; undefined when none is kept. */
  readonly drawOf: (id: string, file: string) => DrawnKept | undefined;
  /** Whether artifact `id` keeps a draw of any states file. */
  readonly has: (id: string) => boolean;
  /**
   * Artifact `id`'s draws made `kept`, one per states file it has, in one
   * transaction: a file it no longer has goes, and a file's row is written
   * only when its draw (when and by whom) or its page errors moved.
   */
  readonly keep: (
    id: string,
    kept: Readonly<Record<string, DrawnKept>>
  ) => void;
  /** Artifact `to`'s draws made those of `from`, its held next version, as it is promoted. */
  readonly take: (from: string, to: string) => void;
}

export const artifactDrawsDb = (db: BunSQLiteDatabase): ArtifactDraws => {
  // Copied as stored, in SQLite: a section is read back through its schema only by a report that asks for it.
  const copyInto = (tx: Tx, from: string, to: string) => {
    tx.delete(artifactDraws).where(eq(artifactDraws.artifactId, to)).run();
    tx.run(
      sql`INSERT INTO artifact_draws (artifact_id, file, at, by, errors, section) SELECT ${to}, file, at, by, errors, section FROM artifact_draws WHERE artifact_id = ${from}`
    );
  };
  return {
    has: (id) =>
      db
        .select({ file: artifactDraws.file })
        .from(artifactDraws)
        .where(eq(artifactDraws.artifactId, id))
        .limit(1)
        .get() !== undefined,
    drawOf: (id, file) => {
      const row = db
        .select()
        .from(artifactDraws)
        .where(
          and(eq(artifactDraws.artifactId, id), eq(artifactDraws.file, file))
        )
        .get();
      return row
        ? {
            at: row.at,
            by: row.by,
            errors: row.errors,
            section: row.section,
          }
        : undefined;
    },
    keep: (id, kept) =>
      db.transaction((tx) => {
        const files = Object.keys(kept);
        tx.delete(artifactDraws)
          .where(
            and(
              eq(artifactDraws.artifactId, id),
              notInArray(artifactDraws.file, files)
            )
          )
          .run();
        const stood = new Map(
          tx
            .select({
              file: artifactDraws.file,
              at: artifactDraws.at,
              by: artifactDraws.by,
              errors: artifactDraws.errors,
            })
            .from(artifactDraws)
            .where(eq(artifactDraws.artifactId, id))
            .all()
            .map((row) => [row.file, row])
        );
        for (const [file, draw] of Object.entries(kept)) {
          const was = stood.get(file);
          // One draw is one section: its time names it, and its page errors are all that move with the report around it.
          if (
            was &&
            was.at === draw.at &&
            was.by === draw.by &&
            Bun.deepEquals(was.errors, draw.errors)
          ) {
            continue;
          }
          const row = {
            at: draw.at,
            by: draw.by,
            errors: draw.errors,
            section: draw.section,
          };
          tx.insert(artifactDraws)
            .values({ artifactId: id, file, ...row })
            .onConflictDoUpdate({
              target: [artifactDraws.artifactId, artifactDraws.file],
              set: row,
            })
            .run();
        }
      }),
    copy: (from, to) => db.transaction((tx) => copyInto(tx, from, to)),
    take: (from, to) =>
      db.transaction((tx) => {
        copyInto(tx, from, to);
        tx.delete(artifactDraws)
          .where(eq(artifactDraws.artifactId, from))
          .run();
      }),
  };
};
