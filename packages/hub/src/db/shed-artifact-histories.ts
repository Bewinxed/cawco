/**
 * Every artifact's doc whose deleted history outweighs its live content,
 * shed once as the hub opens its store (db/migrate.ts's `opened` step),
 * through the same sheds and the same log write a doc's compaction makes
 * (artifacts/shed.ts `shedOf` and `shedForked`, db/artifacts.ts
 * `shedLogs`). The design-system board held 4.2 MB for some 350 KB of live
 * content (2026-11-26), and the cawco.dev landing page 14.1 MB for 400 KB
 * (2026-12-05), kept whole behind its held next version: nearly all of
 * both their pins' places rewritten by placing loops since fixed. An
 * artifact with a held next version is shed with it. No client is joined
 * while the store opens; each device that holds an old copy is told as it
 * syncs (artifacts/sync.ts).
 */
import { asc, eq, isNotNull, isNull } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { applyUpdate, Doc, encodeStateAsUpdate } from "yjs";
import {
  type Shed,
  type ShedInput,
  shedForked,
  shedLine,
  shedOf,
} from "../artifacts/shed";
import { type ShedLog, shedLogs } from "./artifacts";
import {
  artifactRetired,
  artifacts,
  artifactUpdates,
  dataMigrations,
} from "./schema";

/** Artifact `id`'s doc as its log builds it, read for a shed. */
const inputOf = (db: BunSQLiteDatabase, id: string): ShedInput => {
  const doc = new Doc();
  for (const { update } of db
    .select({ update: artifactUpdates.update })
    .from(artifactUpdates)
    .where(eq(artifactUpdates.artifactId, id))
    .orderBy(asc(artifactUpdates.seq))
    .all()) {
    applyUpdate(doc, update);
  }
  const before =
    db
      .select({ retired: artifactRetired.retired })
      .from(artifactRetired)
      .where(eq(artifactRetired.artifactId, id))
      .get()?.retired ?? null;
  return { before, doc, whole: encodeStateAsUpdate(doc) };
};

/** Artifact `id`'s doc shed, with its held next version `held` when it has one, when either's history outweighs its content. Whether it was. */
const shedOne = (
  db: BunSQLiteDatabase,
  id: string,
  held: string | undefined
): boolean => {
  const parent = inputOf(db, id);
  const next = held === undefined ? null : inputOf(db, held);
  try {
    const sheds: { id: string; shed: Shed }[] = [];
    if (next && held !== undefined) {
      const pair = shedForked(parent, next);
      if (pair) {
        sheds.push({ id, shed: pair.parent }, { id: held, shed: pair.held });
      }
    } else {
      const shed = shedOf(parent.doc, parent.whole, parent.before);
      if (shed) {
        sheds.push({ id, shed });
      }
    }
    if (sheds.length === 0) {
      return false;
    }
    shedLogs(
      db,
      sheds.map(({ id: one, shed }): ShedLog => ({
        id: one,
        snapshot: shed.live,
        retired: shed.retired,
      }))
    );
    for (const { id: one, shed } of sheds) {
      console.info(shedLine(one, shed));
    }
    return true;
  } finally {
    parent.doc.destroy();
    next?.doc.destroy();
  }
};

/** The sheds above, once, under the step's name: how many docs were shed, or null when it had run before. */
export const shedArtifactHistoriesOnce = (
  db: BunSQLiteDatabase,
  name: string
): number | null => {
  if (
    db.select().from(dataMigrations).where(eq(dataMigrations.name, name)).get()
  ) {
    return null;
  }
  const heldOf = new Map(
    db
      .select({ id: artifacts.id, heldFor: artifacts.heldFor })
      .from(artifacts)
      .where(isNotNull(artifacts.heldFor))
      .all()
      .flatMap((row) => (row.heldFor ? [[row.heldFor, row.id] as const] : []))
  );
  const ids = db
    .select({ id: artifacts.id })
    .from(artifacts)
    .where(isNull(artifacts.heldFor))
    .all()
    .map((row) => row.id);
  let shed = 0;
  for (const id of ids) {
    shed += shedOne(db, id, heldOf.get(id)) ? 1 : 0;
  }
  console.info(
    `[artifacts] ${shed} of ${ids.length} artifact docs shed their deleted history`
  );
  db.insert(dataMigrations).values({ name, at: new Date() }).run();
  return shed;
};
