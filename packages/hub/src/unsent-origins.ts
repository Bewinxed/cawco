/**
 * The preview origins that stood when this hub first ran the version whose
 * pages no longer keep the person's words, for the dashboard to read each
 * once: this move's alone (core unsent-words.ts), and deleted with it.
 *
 * Kept in `unsent-origins.json` beside the database, written before any
 * port moves: which origin held which port. A browser keeps a page's stores
 * by its address, so what an origin kept stays readable at its port,
 * whichever origin holds that port now.
 */
import { dirname, resolve } from "node:path";
import type { PreviewAddress } from "@cawco/core/preview/routes";
import { readRecordSync, writeStateFileSync } from "@cawco/core/state-file";
import { z } from "zod";
import { DB_PATH } from "./config";
import type { PreviewsDb } from "./db/previews";

const KEPT_PATH = resolve(dirname(DB_PATH), "unsent-origins.json");

/** How long a page's copy of an artifact stays on a device unopened (core doc-link.ts `tendDeviceDocs`), and so how long a load's own origin of before the update keeps its port for it. */
const HELD_MS = 30 * 24 * 60 * 60_000;

const keptSchema = z.object({
  at: z.number(),
  origins: z.array(z.object({ key: z.string(), port: z.number() })),
});

export interface UnsentOriginsEnv {
  db: Pick<PreviewsDb, "ports">;
  /** False for a hub built only to be read (server.ts `serves`): it keeps no record, and no origin is its to name. */
  keeps: boolean;
  /** Whether origin `key` serves artifact `id`, or could while it showed another: a session's panel moves on. */
  served: (id: string, key: string) => boolean;
}

/** The origins of before the update; written on this version's first start, read on every other. */
export const createUnsentOrigins = ({
  db,
  keeps,
  served,
}: UnsentOriginsEnv) => {
  const read = (): z.output<typeof keptSchema> => {
    if (!keeps) {
      return { at: 0, origins: [] };
    }
    try {
      const kept = readRecordSync(KEPT_PATH, keptSchema);
      if (kept) {
        return kept;
      }
    } catch (error) {
      // A damaged one names no origin; the hub starts all the same.
      console.warn("[preview] the origins of before the update:", error);
      return { at: 0, origins: [] };
    }
    const made = { at: Date.now(), origins: db.ports() };
    writeStateFileSync(KEPT_PATH, `${JSON.stringify(made)}\n`);
    return made;
  };
  const { at, origins } = read();

  return {
    /** Whether origin `key`, one load's own, keeps its port with no page on it, for the words a device may still hold there. */
    holds: (key: string): boolean =>
      Date.now() - at < HELD_MS && origins.some((one) => one.key === key),

    /** Each port of before the update an origin still holds, with its address now (`bound`). */
    standing: (
      bound: (key: string) => PreviewAddress | null
    ): { address: PreviewAddress; port: number }[] => {
      const now = new Map(db.ports().map(({ key, port }) => [port, key]));
      return origins.flatMap(({ port }) => {
        const key = now.get(port);
        const address = key === undefined ? null : bound(key);
        return address ? [{ address, port }] : [];
      });
    },

    /**
     * Which of the artifacts a store at `port` names were served there: by
     * the origin that held it before the update, or the one that holds it
     * now. Any page that once stood on the port could have written a store
     * for any other: those are said by count alone, and left where they are.
     */
    held: (
      port: number,
      artifacts: { count: number; id: string }[]
    ): string[] => {
      const keys = [...origins, ...db.ports()]
        .filter((one) => one.port === port)
        .map((one) => one.key);
      const [ours, others] = [true, false].map((is) =>
        artifacts.filter(({ id }) => keys.some((key) => served(id, key)) === is)
      ) as [typeof artifacts, typeof artifacts];
      if (others.length > 0) {
        const count = others.reduce((sum, one) => sum + one.count, 0);
        console.warn(
          `[preview] port ${port}: ${count} unsent on the device for ${others.length} artifacts never served there; not taken`
        );
      }
      return ours.map((one) => one.id);
    },
  };
};

export type UnsentOrigins = ReturnType<typeof createUnsentOrigins>;
