/** The hub's own data on its machine: its database and what lies beside it. */

import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { darwinSocketRoot, hubDataDir } from "./roots";

/**
 * A socket of this machine's CawCo by its name, where a deep HOME cannot
 * push it past a socket path's length: `$XDG_RUNTIME_DIR/cawco` on Linux,
 * {@link darwinSocketRoot} on macOS, else `~/.cawco`. No workspace reads or
 * connects into either.
 */
const runtimeSocket = (name: string): string => {
  const runtime = process.env.XDG_RUNTIME_DIR;
  if (process.platform === "linux" && runtime) {
    return join(runtime, "cawco", name);
  }
  if (process.platform === "darwin") {
    return join(darwinSocketRoot(), name);
  }
  return join(homedir(), ".cawco", name);
};

/** What a second CawCo is given to keep its sockets apart from this one's: what {@link runtimeSocket} places them by, as a person sets it. */
export const ownSocketsBy = (): string => {
  if (process.platform === "darwin") {
    return "a HOME or an XDG_DATA_HOME";
  }
  return process.env.XDG_RUNTIME_DIR ? "an XDG_RUNTIME_DIR" : "a HOME";
};

/**
 * The agent's socket that answers `cawco git-credential` outside a session:
 * this machine's credential for the hub's git remote, so a checkout whose
 * `origin` is the hub pulls and pushes from a terminal.
 */
export const hubCredentialSocket = (): string =>
  runtimeSocket("git-credential.sock");

/**
 * The preview server's own socket (hub preview-server/main.ts), which
 * answers whether it stands: what `cawco service status` and the first
 * machine's readiness probe connect to.
 */
export const previewServerSocket = (): string => runtimeSocket("preview.sock");

/**
 * The socket one Antigravity session's judge answers its hook on (agent
 * harnesses/agy-hook.ts), by the session's instance.
 */
export const agyJudgeSocket = (instanceId: string): string =>
  runtimeSocket(`agy-${instanceId}.sock`);

/**
 * The hub's sqlite file, as an absolute path: `CAWCO_DB_PATH`, else
 * `cawco.db` in {@link hubDataDir}. The one rule every end reads it by: the
 * hub itself, the unit the CLI writes for it, the binary installer, and the
 * agent's workspace policy (its data dir denied, its projects dir's folders).
 * Everything else the hub keeps lies beside it.
 */
export const hubDbPath = (): string =>
  resolve(process.env.CAWCO_DB_PATH ?? join(hubDataDir(), "cawco.db"));

/**
 * Why the hub's last start stopped before it opened its database `db`: it
 * holds a migration this build does not have (core migration-state.ts), or
 * this build's pending migrations left a declared table or column missing
 * (hub db/migrate.ts). A sentence, written by the start that stopped and
 * removed by the next that opens it, beside the database. `cawco status` says it when the hub does not answer.
 */
export const hubStoppedPath = (db: string): string => `${db}.stopped`;

/**
 * Where the hub keeps every project's folder: `projects/` beside its
 * database ({@link hubDbPath}). Only on the hub's machine does it exist.
 */
export const hubProjectsDir = (): string =>
  join(dirname(hubDbPath()), "projects");

/**
 * Where the hub keeps every area's folder (core areas.ts): `areas/` beside
 * its database, each `areas/<id>/` holding the area's `decides.md` and
 * `delegates/`. Only on the hub's machine does it exist.
 */
export const hubAreasDir = (): string => join(dirname(hubDbPath()), "areas");

/**
 * The fleet's update policy (hub binary-updates.ts): `update-policy.json`
 * beside the hub's database ({@link hubDbPath}), a file of its own, never
 * inside a cache anything trims. Only on the hub's machine does it exist.
 */
export const hubUpdatePolicyPath = (): string =>
  join(dirname(hubDbPath()), "update-policy.json");

/** The hub's secret key (hub secret-box.ts), beside its database `db`: 32 bytes, 0600. */
export const hubSecretKeyPath = (db: string): string =>
  join(dirname(db), "secrets.key");

/** Where this hub answers (core hub-listens.ts), beside its database. */
export const hubListensPath = (): string =>
  join(dirname(hubDbPath()), "listens.json");

/**
 * What a command on the hub's own machine asks its running hub for, as the
 * user the hub runs as:
 * - `pairing-off`: stop requiring paired devices (`cawco pairing off`);
 * - `way-in`: a one-time way in for a browser (`cawco open`).
 */
export type HubRequestKind = "pairing-off" | "way-in";

/**
 * The folder those requests and the hub's answers pass through: one of their
 * own inside the database's folder, so the hub's watch on it wakes for them
 * alone. Watched, the database's own folder woke it on
 * every write to `cawco.db-wal`, `usage.db-wal` and every other file there,
 * each wake a listing of the whole folder: 15% of the hub's CPU in its
 * profiles of 2026-12-21.
 */
export const hubRequestsDir = (db: string): string =>
  join(dirname(db), "requests");

/**
 * A command's request to a running hub (cli hub-request.ts, hub
 * hub-requests.ts): an empty file beside the hub's database, the user's
 * own (0600), named for its kind and id. The hub takes it, does it on its own
 * connection (while the hub runs, only it writes its database), and answers
 * in {@link hubAnswerPath}.
 */
export const hubRequestPath = (
  db: string,
  kind: HubRequestKind,
  id: string
): string => join(hubRequestsDir(db), `${kind}.${id}.request`);

/** The hub's answer to the request named `id` ({@link HubRequestAnswer}), read and removed by the command that asked. */
export const hubAnswerPath = (db: string, id: string): string =>
  join(hubRequestsDir(db), `${id}.answer`);

/** A request's file name: its kind, then its id. */
export const HUB_REQUEST = /^(pairing-off|way-in)\.([0-9a-f-]{36})\.request$/u;

/** An answer's file name, which a hub at its start clears. */
export const HUB_ANSWER = /^[0-9a-f-]{36}\.answer$/u;

/**
 * What the hub answers a request: done, or why not. A `way-in` carries the
 * token a browser opens with, once, while the hub requires paired devices;
 * none while any browser that reaches it is let in.
 */
export type HubRequestAnswer = { ok: true; token?: string } | { error: string };
