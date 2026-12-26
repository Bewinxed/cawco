/**
 * Every artifact's stored update log weighed once the hub listens, and each
 * that outweighs its doc (docs.ts `logOwesSnapshot`) but is not in memory
 * compacted, its doc's draws moved out on the way (draws-out.ts). A doc in
 * memory compacts itself (docs.ts `compactWhenQuiet`), so this reaches the
 * logs no open will compact: one kept before the log counted its bytes, as
 * a design graph's 291 updates of 214 MB for a 2.4 MB doc (2026-12-10).
 *
 * The work is cut into steps of the loop's own: an artifact weighed a turn,
 * by key, and a log to compact read one update at a time and applied
 * for at most {@link SLICE_MS} a turn, so no open of a large log holds the
 * loop whole. A log that moved while it was read (its doc was loaded, and
 * took a write) is left to its doc, which compacts it by the same rule.
 */
import { clearOfRetired, readRetired } from "@cawco/core/doc-swap";
import { applyUpdate, Doc, encodeStateAsUpdate } from "yjs";
import type { ArtifactsDb } from "../db/artifacts";
import { nextTurn } from "../next-turn";
import {
  type ArtifactDocs,
  COMPACT_FLOOR_BYTES,
  logOwesSnapshot,
} from "./docs";
import { drawsOut } from "./draws-out";

/** The longest a turn applies a log's updates before it gives the loop back, ms: under the loop watch's 125 ms bound with room for what else the turn holds. Ours. */
const SLICE_MS = 20;

/** What compacting the stored logs came to: how many were compacted, and their bytes before and after. */
export interface LogsCompacted {
  after: number;
  before: number;
  compacted: number;
  weighed: number;
}

/**
 * Artifact `id`'s doc read from its log in slices, or null once its doc was
 * loaded meanwhile; with the seq of its last update read.
 */
export const readSliced = async (
  db: ArtifactsDb,
  docs: Pick<ArtifactDocs, "isLoaded">,
  id: string
): Promise<{ doc: Doc; seq: number } | null> => {
  const doc = new Doc();
  // As docs.ts `load`: a client the replaced docs held is never this doc's own.
  const retired = db.retired(id);
  clearOfRetired(doc, retired ? readRetired(retired) : null);
  let seq = -1;
  let sliced = performance.now();
  for (;;) {
    const next = db.updateAfter(id, seq);
    if (!next) {
      return { doc, seq };
    }
    applyUpdate(doc, next.update);
    ({ seq } = next);
    if (performance.now() - sliced >= SLICE_MS) {
      await nextTurn();
      if (docs.isLoaded(id)) {
        doc.destroy();
        return null;
      }
      sliced = performance.now();
    }
  }
};

/**
 * Artifact `id`'s log compacted, when its doc is not in memory and the log
 * outweighs it: its bytes before and after, or null when it was left. A log
 * is read when it is owed its snapshot by its size alone
 * ({@link logOwesSnapshot}), or, with `sweep`, holds
 * {@link COMPACT_FLOOR_BYTES} at all: a log whose first update was a
 * snapshot holding draws weighs that snapshot, not the doc. Read, it is
 * weighed against the doc's own snapshot, and compacted when it is owed it
 * by that, or its doc held draws.
 */
const compactOne = async (
  db: ArtifactsDb,
  docs: Pick<ArtifactDocs, "isLoaded">,
  id: string,
  sweep: boolean
): Promise<{ after: number; before: number } | null> => {
  const size = db.logSize(id);
  const read =
    (logOwesSnapshot(size) || (sweep && size.bytes >= COMPACT_FLOOR_BYTES)) &&
    !docs.isLoaded(id)
      ? await readSliced(db, docs, id)
      : null;
  if (!read || docs.isLoaded(id)) {
    read?.doc.destroy();
    return null;
  }
  const { doc, seq } = read;
  try {
    const moved = drawsOut(id, doc, db.draws, "hub");
    const snapshot = encodeStateAsUpdate(doc);
    if (!(moved || logOwesSnapshot({ ...size, first: snapshot.length }))) {
      return null;
    }
    // The row stands at its log's last update's seq: a write since moved it, and the log is left to its doc.
    if (!db.compactAt(id, seq, snapshot, moved)) {
      return null;
    }
    return { before: size.bytes, after: snapshot.length };
  } finally {
    doc.destroy();
  }
};

/**
 * Every artifact's log weighed, one a turn, and each that outweighs its doc
 * compacted ({@link compactOne}); the first time, as a sweep of every log
 * past {@link COMPACT_FLOOR_BYTES}, marked done once it has walked them all
 * (`swept`), so a hub stopped part way sweeps again.
 */
export const compactStoredLogs = async (
  db: ArtifactsDb,
  docs: Pick<ArtifactDocs, "isLoaded">,
  swept: { done: () => boolean; mark: () => void }
): Promise<LogsCompacted> => {
  const sweep = !swept.done();
  const done: LogsCompacted = { after: 0, before: 0, compacted: 0, weighed: 0 };
  let id = db.idAfter(null);
  while (id !== undefined) {
    await nextTurn();
    const one = await compactOne(db, docs, id, sweep);
    done.weighed += 1;
    if (one) {
      done.compacted += 1;
      done.before += one.before;
      done.after += one.after;
      console.info(
        `[artifacts] ${id}: its stored log compacted, ${one.before.toLocaleString("en")} bytes to ${one.after.toLocaleString("en")}`
      );
    }
    id = db.idAfter(id);
  }
  if (sweep) {
    swept.mark();
  }
  console.info(
    `[artifacts] ${done.compacted} of ${done.weighed} stored logs compacted, ${done.before.toLocaleString("en")} bytes to ${done.after.toLocaleString("en")}`
  );
  return done;
};
