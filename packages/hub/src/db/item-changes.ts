/**
 * What each finished work item changed, as find answers with it: its
 * report's commits and files, worked out once, where the report is taken
 * in, and kept as rows (schema.ts `workItemCommits`, `workItemFiles`).
 * Before, the views thread read them out of every report's text at every
 * start: 9,685 reports of 3 KB were 3.3 s of parsing in which find answered
 * nothing (2026-12-28).
 */
import { fencedBlocks } from "@cawco/core/markdown-code";
import { desc, eq, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import type { NonEmptyReadonlyArray } from "effect/Array";
import { inArray } from "./in-array";
import {
  workItemChangesOwed,
  workItemCommits,
  workItemFiles,
  workItemTexts,
} from "./schema";

/** The commits and the files of one work item's report. */
export interface ItemChanges {
  commits: { sha: string; subject: string }[];
  files: string[];
}

const COMMIT_LINE = /^([0-9a-f]{7,40}) (.+)$/u;
const DIFFSTAT_LINE = /^\s*(\S.*?)\s+\|\s+/u;

/**
 * A report's commits and diffstat, read back (landing-run.ts
 * `reportedChanges`): the code of the fence under its `Commits:` line, and
 * of the one under its `Diffstat:` line (core markdown-code.ts).
 */
const changesOf = (result: string): ItemChanges => {
  const lines = result.split("\n");
  const blocks = fencedBlocks(result);
  const under = (label: string): string[] =>
    (
      blocks.find((block) => lines[block.from - 1]?.trim() === label)?.code ??
      ""
    ).split("\n");
  const commits = under("Commits:").flatMap((line) => {
    const hit = COMMIT_LINE.exec(line.trim());
    return hit ? [{ sha: hit[1], subject: hit[2] }] : [];
  });
  const files = under("Diffstat:").flatMap((line) => {
    const hit = DIFFSTAT_LINE.exec(line);
    return hit && !hit[1].startsWith("...") ? [hit[1]] : [];
  });
  return { commits, files };
};

/**
 * Item `itemId`'s changes kept as its report `result` says them, in place
 * of those its last report said; none once it has no report. The item is
 * owed them no more.
 */
export const keepChanges = (
  tx: Pick<BunSQLiteDatabase, "delete" | "insert">,
  itemId: string,
  result: string | null
): void => {
  tx.delete(workItemCommits).where(eq(workItemCommits.itemId, itemId)).run();
  tx.delete(workItemFiles).where(eq(workItemFiles.itemId, itemId)).run();
  const { commits, files } = changesOf(result ?? "");
  for (const commit of commits) {
    tx.insert(workItemCommits)
      .values({ itemId, ...commit })
      .onConflictDoNothing()
      .run();
  }
  for (const path of files) {
    tx.insert(workItemFiles)
      .values({ itemId, path })
      .onConflictDoNothing()
      .run();
  }
  tx.delete(workItemChangesOwed)
    .where(eq(workItemChangesOwed.itemId, itemId))
    .run();
};

/** What each finished item changed, by its id: every one, or these ids'; none for an item that changed nothing. */
export const changesIn = (
  db: BunSQLiteDatabase,
  ids?: NonEmptyReadonlyArray<string>
): Map<string, ItemChanges> => {
  const found = new Map<string, ItemChanges>();
  const of = (itemId: string): ItemChanges => {
    let changes = found.get(itemId);
    if (!changes) {
      changes = { commits: [], files: [] };
      found.set(itemId, changes);
    }
    return changes;
  };
  for (const { itemId, sha, subject } of db
    .select()
    .from(workItemCommits)
    .where(ids ? inArray(workItemCommits.itemId, ids) : undefined)
    .orderBy(sql`${workItemCommits}.rowid`)
    .all()) {
    of(itemId).commits.push({ sha, subject });
  }
  for (const { itemId, path } of db
    .select()
    .from(workItemFiles)
    .where(ids ? inArray(workItemFiles.itemId, ids) : undefined)
    .orderBy(sql`${workItemFiles}.rowid`)
    .all()) {
    of(itemId).files.push(path);
  }
  return found;
};

/**
 * Works out the changes owed (schema.ts `workItemChangesOwed`), the last
 * marked first, for `ms`, in one transaction; answers whether more are owed.
 * An item gone since is only taken off.
 */
export const keepOwedChanges = (db: BunSQLiteDatabase, ms: number): boolean =>
  db.transaction((tx) => {
    const until = performance.now() + ms;
    for (;;) {
      const owed = tx
        .select({
          itemId: workItemChangesOwed.itemId,
          result: workItemTexts.result,
        })
        .from(workItemChangesOwed)
        .leftJoin(
          workItemTexts,
          eq(workItemTexts.workItemId, workItemChangesOwed.itemId)
        )
        .orderBy(desc(sql`${workItemChangesOwed}.rowid`))
        .limit(1)
        .get();
      if (!owed) {
        return false;
      }
      keepChanges(tx, owed.itemId, owed.result);
      if (performance.now() >= until) {
        return true;
      }
    }
  });
