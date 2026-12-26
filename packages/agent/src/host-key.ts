/**
 * This machine's host key: what a harness this agent configured shows its
 * gateway for the servers the machine runs itself (mcp-host.ts). Kept
 * owner-only beside the sessions' credentials (private-files.ts), hidden from
 * every workspace boundary, and in no other file: a reboot empties that
 * folder, and a key it made anew left the old one in the fleet's set, so
 * every shared server refused every session until the next sync of the
 * fleet's servers (2026-12-26). Whoever needs it reads it here as it is now.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { FleetMcpConfig } from "@cawco/core/fleet";
import { HOSTED_PREFIX } from "@cawco/core/gateway-paths";
import { privatePlaces, readPrivate, writePrivate } from "./private-files";

const HOST_KEY = "mcp-host.key";

/** Every place {@link hostKey} may be kept: OpenCode's plugin reads the newest there for its workspace locations' gates. */
export const hostKeyFiles = (): string[] => privatePlaces(HOST_KEY);

let key: string | undefined;

const madeKey = (): string => randomBytes(32).toString("base64url");

/**
 * The key, made and kept where none is yet. One that can't be read stays
 * where it is, for the next start to read: this agent goes on with one of its
 * own meanwhile, and says so, since the sessions running since before can't
 * call their servers with theirs.
 */
export const hostKey = (): string => {
  if (key) {
    return key;
  }
  let kept: string | undefined;
  try {
    kept = readPrivate(HOST_KEY)?.trim() || undefined;
  } catch (error) {
    console.warn(
      `[mcp-host] this machine's host key could not be read, so sessions already running lose their MCP servers until they start again: ${error instanceof Error ? error.message : String(error)}`
    );
    key = madeKey();
    return key;
  }
  key = kept ?? madeKey();
  if (!kept) {
    writePrivate(HOST_KEY, key);
  }
  return key;
};

/** Whether `header` is `Bearer <this machine's host key>`. */
export const carriesHostKey = (header: string | null): boolean => {
  const given = Buffer.from(header ?? "");
  const wanted = Buffer.from(`Bearer ${hostKey()}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
};

/** `url`, a path of this gateway's, as a harness config that carries the host key. */
export const hostedEntry = (
  url: string
): Extract<FleetMcpConfig, { url: string }> => ({
  type: "http",
  url,
  headers: { Authorization: `Bearer ${hostKey()}` },
});

/** Whether `config` dials the agent's own gateway for a server the machine runs itself (mcp-host.ts). */
export const isHosted = (
  config: FleetMcpConfig
): config is Extract<FleetMcpConfig, { url: string }> =>
  "url" in config &&
  (URL.parse(config.url)?.pathname.startsWith(HOSTED_PREFIX) ?? false);
