/**
 * Where a hub answers, kept beside its database (`listens.json`, paths/hub.ts
 * `hubListensPath`): on this computer alone (`here`), or on every network the
 * computer is on (`network`).
 *
 * A hub made with one requires paired devices from its first start (hub
 * hub-auth.ts), on this computer too: what reaches loopback is not only the
 * person (another account on the computer, a page whose name was pointed at
 * it, a tunnel or proxy, a machine's SSH forward), and nothing a request says
 * tells them apart. The person's browser is let in by a link this computer's
 * own user is given (cli open.ts).
 *
 * A hub is made with one: the installer writes it before any service starts
 * (cli binary-install.ts), and a hub started by hand with no database yet
 * writes `here` (hub index.ts). It moves once, when the person opens the hub to
 * their network (hub open-network.ts). A hub with a database and no record is from
 * before there was one: it answers where it always did, every address
 * unless `HOST` names one, and nothing here changes that. `HOST` in the hub's
 * own environment stands over the record.
 */
import { existsSync } from "node:fs";
import { isIP } from "node:net";
import { z } from "zod";
import type { HubListens } from "./hub-auth";
import { hubDbPath, hubListensPath } from "./paths/hub";
import { plainAddress } from "./public-address";
import {
  isDamagedRecord,
  readRecordSync,
  writeStateFileSync,
} from "./state-file";

const HubListensRecordSchema = z.object({
  listens: z.enum(["here", "network"]),
});

/** The address a hub that answers on this computer alone binds; `::1` is bound beside it (loopback-binds.ts). */
export const HERE_HOST = "127.0.0.1";
/** The address a hub open to its networks binds. */
export const NETWORK_HOST = "0.0.0.0";

/**
 * The record this hub keeps; undefined when it keeps none. A damaged one is
 * read as `here`, which lets nobody else in, and said.
 */
export const keptListens = (): HubListens | undefined => {
  try {
    return readRecordSync(hubListensPath(), HubListensRecordSchema)?.listens;
  } catch (error) {
    if (!isDamagedRecord(error)) {
      throw error;
    }
    console.warn(
      `[listens] ${error.message}: this hub answers on this computer only until it is opened to the network again`
    );
    return "here";
  }
};

export const keepListens = (listens: HubListens): void =>
  writeStateFileSync(hubListensPath(), `${JSON.stringify({ listens })}\n`, {
    mode: 0o600,
  });

/** Whether this machine keeps a hub already: its database, or the record made before it. */
export const hubKept = (): boolean =>
  existsSync(hubDbPath()) || keptListens() !== undefined;

/**
 * Where this machine's hub answers: its record's word, `here` for a hub not
 * made yet, and null for one from before the record.
 */
export const hubListens = (): HubListens | null =>
  keptListens() ?? (existsSync(hubDbPath()) ? null : "here");

const BRACKETS = /^\[|\]$/gu;
const LOOPBACK_V4 = /^127\./u;

/** Whether `host`, a name or an address, bracketed or not, is this computer's own loopback. */
export const isLoopbackHost = (host: string): boolean => {
  const name = plainAddress(host.trim().replace(BRACKETS, "").toLowerCase());
  return (
    name === "localhost" ||
    name === "::1" ||
    (isIP(name) === 4 && LOOPBACK_V4.test(name))
  );
};
