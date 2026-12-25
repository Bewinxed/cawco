/**
 * How the dashboard's server says to the hub on its own computer where a
 * request came from. Everything it relays reaches the hub from loopback, as
 * does whatever else runs there, so the address it names counts only beside
 * a proof that it is the dashboard's server: a token derived from the hub's
 * secret key, which this user's processes alone can read. The SSH door names
 * its machine the same way beside a mark of its own (hub ssh-door.ts).
 *
 * A dashboard with no such key (one on another computer, a scratch vite
 * server) names no address, and the hub keeps the one the connection has.
 */
import { hkdfSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { hubDbPath, hubSecretKeyPath } from "./paths/hub";

/** Where a request came from, as a relay that proves itself says it. */
export const CLIENT_ADDRESS_HEADER = "x-cawco-client-address";
/** The dashboard's server's proof, beside {@link CLIENT_ADDRESS_HEADER}. */
export const DASHBOARD_RELAY_HEADER = "x-cawco-dashboard-relay";

/** When the dashboard's server started, in ms since the epoch, on every page of the app it answers: an update's trial reads it (cli binary-health.ts). */
export const DASHBOARD_STARTED_HEADER = "x-cawco-dashboard-started";

const HUB_KEY_BYTES = 32;
const RELAY_LABEL = "cawco dashboard relay v1";

/** A 32-byte key for one use, named by `label`, derived from the hub's secret `key` (HKDF-SHA256). */
export const deriveHubKey = (key: Buffer, label: string): Buffer =>
  Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), label, HUB_KEY_BYTES));

/** The dashboard's server's token, its key made by `derive` from the hub's secret key. */
export const dashboardRelayToken = (
  derive: (label: string) => Buffer
): string => derive(RELAY_LABEL).toString("base64url");

let own: string | undefined;

/**
 * The headers this dashboard's server names `address` to the hub in; none
 * while it can read no key. A key not there yet is looked for again: on a
 * first start the hub is still making it.
 */
export const clientAddressHeaders = (
  address: string | undefined
): Record<string, string> => {
  if (!address) {
    return {};
  }
  if (own === undefined) {
    try {
      const key = readFileSync(hubSecretKeyPath(hubDbPath()));
      own = dashboardRelayToken((label) => deriveHubKey(key, label));
    } catch {
      return {};
    }
  }
  return { [CLIENT_ADDRESS_HEADER]: address, [DASHBOARD_RELAY_HEADER]: own };
};
