import { desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { designChecks, designProposals } from "./schema";

export type DesignCheckRow = typeof designChecks.$inferSelect;
export type DesignProposalRow = typeof designProposals.$inferSelect;

/** Design checks (design-verify.ts) and design proposals (design-system.ts). */
export interface DesignChecksDb {
  /** Each proposal the person approved, its change owed to the default branch still. */
  readonly approvals: () => DesignProposalRow[];
  /** The person approved a proposal at `at`: committed in work item `itemId`'s clone (null for none), cut from `repository`. */
  readonly approveProposal: (
    id: string,
    approved: { at: Date; itemId: string | null; repository: string | null }
  ) => void;
  /** Every check a verifier works on now. */
  readonly checking: () => DesignCheckRow[];
  readonly dropProposal: (id: string) => void;
  /** An approved proposal was delivered or closed at `at`: only its branch is left to delete. */
  readonly endProposal: (id: string, at: Date) => void;
  /** The newest check of a builder's item. */
  readonly latest: (itemId: string) => DesignCheckRow | undefined;
  /** The person was told at `at` that a proposal they approved could not be written. */
  readonly markRefused: (id: string, at: Date) => void;
  /** A proposal is written at `root` from now on, on the machine it was made on. */
  readonly moveProposal: (id: string, root: string) => void;
  /** The check a verifier's own item runs. */
  readonly ofVerifier: (verifierItemId: string) => DesignCheckRow | undefined;
  readonly open: (row: DesignCheckRow) => void;
  readonly proposal: (id: string) => DesignProposalRow | undefined;
  /** Each proposal waiting on the person. */
  readonly proposals: () => DesignProposalRow[];
  readonly propose: (row: DesignProposalRow) => void;
  /** The hub opened `url` to carry an approved proposal: what told the person it couldn't goes. */
  readonly pullOpened: (id: string, url: string) => void;
  /** The hub is pushing an approved proposal's change to `pushed.branch` from that checkout. */
  readonly pushing: (
    id: string,
    pushed: NonNullable<DesignProposalRow["pushed"]>
  ) => void;
  readonly set: (
    id: string,
    change: Partial<Omit<DesignCheckRow, "id">>
  ) => void;
}

export const designChecksDb = (db: BunSQLiteDatabase): DesignChecksDb => ({
  checking: () =>
    db
      .select()
      .from(designChecks)
      .where(eq(designChecks.state, "checking"))
      .all(),
  latest: (itemId) =>
    db
      .select()
      .from(designChecks)
      .where(eq(designChecks.itemId, itemId))
      .orderBy(desc(designChecks.createdAt))
      .get(),
  ofVerifier: (verifierItemId) =>
    db
      .select()
      .from(designChecks)
      .where(eq(designChecks.verifierItemId, verifierItemId))
      .get(),
  open: (row) => {
    db.insert(designChecks).values(row).run();
  },
  set: (id, change) => {
    db.update(designChecks).set(change).where(eq(designChecks.id, id)).run();
  },
  proposal: (id) =>
    db.select().from(designProposals).where(eq(designProposals.id, id)).get(),
  proposals: () =>
    db
      .select()
      .from(designProposals)
      .where(isNull(designProposals.approvedAt))
      .orderBy(designProposals.createdAt)
      .all(),
  approvals: () =>
    db
      .select()
      .from(designProposals)
      .where(isNotNull(designProposals.approvedAt))
      .orderBy(designProposals.createdAt)
      .all(),
  approveProposal: (id, { at, itemId, repository }) => {
    db.update(designProposals)
      .set({
        approvedAt: at,
        approvedIn: itemId,
        approvedRepository: repository,
      })
      .where(eq(designProposals.id, id))
      .run();
  },
  propose: (row) => {
    db.insert(designProposals).values(row).run();
  },
  markRefused: (id, at) => {
    db.update(designProposals)
      .set({ refusedAt: at })
      .where(eq(designProposals.id, id))
      .run();
  },
  pullOpened: (id, url) => {
    db.update(designProposals)
      .set({ pullUrl: url, refusedAt: null })
      .where(eq(designProposals.id, id))
      .run();
  },
  moveProposal: (id, root) => {
    db.update(designProposals)
      .set({ root })
      .where(eq(designProposals.id, id))
      .run();
  },
  endProposal: (id, at) => {
    db.update(designProposals)
      .set({ endedAt: at })
      .where(eq(designProposals.id, id))
      .run();
  },
  pushing: (id, pushed) => {
    db.update(designProposals)
      .set({ pushed })
      .where(eq(designProposals.id, id))
      .run();
  },
  dropProposal: (id) => {
    db.delete(designProposals).where(eq(designProposals.id, id)).run();
  },
});
