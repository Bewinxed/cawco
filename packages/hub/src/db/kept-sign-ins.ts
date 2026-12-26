import type { BrowserSignIn, CarriedStores } from "@cawco/core/browser";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { keptSignIns } from "./schema";

/** A sign-in the person gave (schema.ts `keptSignIns`), without its secret. */
export interface StoredSignIn extends BrowserSignIn {
  /** The session that asked; null once it is gone. */
  instanceId: string | null;
  /** The machine whose agent keeps it; null for one every project has. */
  machineId: string | null;
  own: string[];
  site: string | null;
  /** When the person took it back, ms epoch; null while it stands. */
  takenBackAt: number | null;
}

/** The rows kept-sign-ins.ts keeps. */
export interface KeptSignInsDb {
  /** Its cookies and storage, opened; null once it was taken back, or when the hub's key does not open them. */
  readonly carried: (id: string) => CarriedStores | null;
  readonly get: (id: string) => StoredSignIn | undefined;
  /** Every one, those taken back and not given up everywhere yet among them, oldest first. */
  readonly list: () => StoredSignIn[];
  /** One the person gave, kept as it is first heard of; of one kept already, the sites it is on alone move. */
  readonly put: (
    row: Omit<StoredSignIn, "takenBackAt">,
    carried?: CarriedStores
  ) => void;
  readonly remove: (id: string) => void;
  /** Taken back at `at`: its secret gone from the row at once. */
  readonly takeBack: (id: string, at: Date) => void;
}

/** Every column but the secret, which only {@link KeptSignInsDb.carried} opens. */
const FACTS = {
  id: keptSignIns.id,
  instanceId: keptSignIns.instanceId,
  machineId: keptSignIns.machineId,
  origin: keptSignIns.origin,
  own: keptSignIns.own,
  share: keptSignIns.share,
  since: keptSignIns.since,
  site: keptSignIns.site,
  sites: keptSignIns.sites,
  takenBackAt: keptSignIns.takenBackAt,
};

type Facts = Omit<typeof keptSignIns.$inferSelect, "carried">;

const stored = ({ since, takenBackAt, ...row }: Facts): StoredSignIn => ({
  ...row,
  since: since.getTime(),
  takenBackAt: takenBackAt?.getTime() ?? null,
});

export const keptSignInsDb = (db: BunSQLiteDatabase): KeptSignInsDb => ({
  carried: (id) =>
    db
      .select({ carried: keptSignIns.carried })
      .from(keptSignIns)
      .where(eq(keptSignIns.id, id))
      .get()?.carried ?? null,
  get: (id) => {
    const row = db
      .select(FACTS)
      .from(keptSignIns)
      .where(eq(keptSignIns.id, id))
      .get();
    return row && stored(row);
  },
  list: () =>
    db
      .select(FACTS)
      .from(keptSignIns)
      .orderBy(asc(keptSignIns.since))
      .all()
      .map(stored),
  put: ({ since, ...row }, carried) => {
    db.insert(keptSignIns)
      .values({ ...row, since: new Date(since), carried: carried ?? null })
      .onConflictDoUpdate({
        target: keptSignIns.id,
        set: { own: row.own, sites: row.sites },
      })
      .run();
  },
  remove: (id) => {
    db.delete(keptSignIns).where(eq(keptSignIns.id, id)).run();
  },
  takeBack: (id, at) => {
    db.update(keptSignIns)
      .set({ takenBackAt: at, carried: null })
      .where(and(eq(keptSignIns.id, id), isNull(keptSignIns.takenBackAt)))
      .run();
  },
});
