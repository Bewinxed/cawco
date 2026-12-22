/**
 * `cawco pairing off`: "Require paired devices" turned off from the hub's own
 * machine, as the user the hub runs as. It forgets every paired device and
 * machine key, as the dashboard's switch does (hub db/hub-auth.ts
 * `setPairingRequired`), and the hub trusts whatever reaches it again at
 * once. A browser that only lost its way in has `cawco open` (open.ts), which
 * leaves the requirement standing.
 *
 * While the hub runs, only the hub writes its database (hub db/wal.ts): it is
 * asked (hub-request.ts). With no hub running, the command takes the hub's
 * lock (core db-lock.ts), as the update helper's restore does, and writes the
 * setting itself.
 */

import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import {
  DatabaseHeld,
  lockDatabase,
  releaseDatabase,
} from "@cawco/core/db-lock";
import { keptListens } from "@cawco/core/hub-listens";
import { hubDbPath } from "@cawco/core/paths/hub";
import { configurePage } from "@cawco/core/words/configure";
import { listensWords } from "@cawco/core/words/listens";
import { askHub } from "./hub-request";

/** Thrown when there is no hub here to change: a sentence for the person. */
class PairingError extends Error {}

/** The setting written by this process, the hub stopped and held off by its lock. */
const writeDirectly = (path: string): void => {
  const db = new Database(path);
  try {
    const table = db
      .query(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'pairing_settings'"
      )
      .get();
    if (!table) {
      throw new PairingError(
        `the hub at ${path} has no pairing setting yet: start the hub once on this build, then run this again.`
      );
    }
    db.transaction(() => {
      db.query(
        "INSERT INTO pairing_settings (id, required, changed_at) VALUES ('pairing', 0, ?) ON CONFLICT(id) DO UPDATE SET required = 0, changed_at = excluded.changed_at"
      ).run(Date.now());
      db.query("DELETE FROM owner_devices").run();
      db.query("DELETE FROM machine_keys").run();
    }).immediate();
  } finally {
    db.close();
  }
};

export const pairingOff = async (): Promise<number> => {
  const path = hubDbPath();
  if (!existsSync(path)) {
    throw new PairingError(
      `no hub database at ${path}: run this on the hub's own machine, as the user the hub runs as (or set CAWCO_DB_PATH to its database).`
    );
  }
  // Never while the hub answers on this computer alone (hub hub-auth.ts `mode`).
  if (keptListens() === "here") {
    throw new PairingError(listensWords.pairingStays);
  }
  for (;;) {
    try {
      await lockDatabase(path);
    } catch (error) {
      if (!(error instanceof DatabaseHeld)) {
        throw error;
      }
      if ((await askHub(path, "pairing-off")) !== "gone") {
        break;
      }
      continue;
    }
    try {
      writeDirectly(path);
    } finally {
      await releaseDatabase(path);
    }
    break;
  }
  console.log(
    `Paired devices are no longer required: every device on your network reaches the fleet again, and the paired devices and machine keys are forgotten. Turn it on again in ${configurePage("devices")}.`
  );
  return 0;
};
