/**
 * The person's own OpenCode sign-ins, as the servers that run a workspace's
 * sessions on them have them. The person's are in one database, the
 * machine's, which their own OpenCode and the machine's server share: OpenCode
 * refreshes each there, one process at a time (its core credential.ts
 * `refresh`, under a lock file). A workspace's server keeps a database of its
 * own, and in it a copy of each that can only be used: its access token, and
 * in OpenCode's own terms no refresh token and no expiry. The copy is brought
 * up to the person's row here, on the stores thread, where a refresh token is
 * read and goes no further.
 *
 * A copy's value is written in the database, for OpenCode's API sets none on a
 * credential that is there, and removes one by revoking it at its provider
 * first. Its server reads the row at each use, so it has what was written last.
 *
 * Two are handed on whole and then left to the workspace's server: an MCP
 * server's sign-in, which OpenCode renews only as that server is called, and a
 * copy an earlier build made that has since been renewed where it is.
 */
import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "@cawco/core/is-record";
import type { OpencodeOwnCredential } from "../agent-ports";
import { PERSON_COPY } from "../harnesses/opencode-person-sign-ins";
import { holdsSignIns, signInsInUse } from "./opencode-reads";

/** What the copies of builds before this one were labelled, whose ids were the person's own. */
const EARLIER_LABEL = "The machine's own sign-in, for workspace ";

/** How long before its expiry OpenCode refreshes a sign-in as it is used (its core credential.ts `expiring`). */
const DUE_MS = 5 * 60_000;

/** How long a write waits out the workspace's server's own. Ours: a commit's moment. */
const BUSY_MS = 1000;

/** How one of the person's sign-ins stands. */
interface SignInStanding {
  /** Due a refresh, which OpenCode makes as the person's own is used. */
  readonly due: boolean;
  readonly integrationID: string;
  /** Its row as it was read: another value once a refresh or a sign-in wrote it. */
  readonly mark: string;
  /** Its token has run out. */
  readonly over: boolean;
}

/** A workspace's copies brought up to the person's sign-ins. */
export interface KeptSignIns {
  /** The copies its database has none of yet, for its server to take. */
  readonly missing: OpencodeOwnCredential[];
  /** Each of the person's sign-ins in use, by its copy's id. */
  readonly standing: Record<string, SignInStanding>;
}

/**
 * The integrations whose OpenCode plugin refreshes a sign-in once a request
 * was refused, whatever its expiry (2.6.7's google-ai-plan.ts and
 * snowflake-cortex.ts, their `retry` hooks), with what a request needs beside
 * the token. Each takes its token as a key as well, which nothing refreshes.
 */
const AS_KEY: Readonly<
  Record<string, (metadata: unknown) => Record<string, unknown>>
> = {
  "google-ai-plan": () => ({}),
  "snowflake-cortex": (metadata) => (isRecord(metadata) ? { metadata } : {}),
};

/** Whether a sign-in is an MCP server's: OpenCode files each under an integration of its own (2.6.7's core mcp/index.ts `register`). */
const isMcp = ({ integrationID }: OpencodeOwnCredential): boolean =>
  integrationID.startsWith("mcp_");

/**
 * A sign-in as a workspace's server has it: a key as it is, and an MCP
 * server's; any other OAuth one with
 * its access token alone, `refresh: ""` and `expires: 0` being OpenCode's own
 * words for none of either. One whose access token is its refresh token
 * (GitHub Copilot's, which never runs out) is sent as that token, and stays.
 */
const copyOf = (one: OpencodeOwnCredential): Record<string, unknown> => {
  const { integrationID, value } = one;
  if (value.type !== "oauth" || value.refresh === value.access || isMcp(one)) {
    return value;
  }
  const key = AS_KEY[integrationID];
  return key
    ? { type: "key", key: value.access, ...key(value.metadata) }
    : { ...value, refresh: "", expires: 0 };
};

/** Whether `copy`, one an earlier build made of `own`, has been renewed since where it is: it has a refresh token of its own, and the person's is not the later one. */
const renewedApart = (
  copy: Record<string, unknown>,
  { value: own }: OpencodeOwnCredential
): boolean =>
  copy.type === "oauth" &&
  Boolean(copy.refresh) &&
  copy.refresh !== own.refresh &&
  !(Number(own.expires) > Number(copy.expires));

const standingOf = (
  { integrationID, value }: OpencodeOwnCredential,
  mark: string
): SignInStanding => {
  const left =
    value.type === "oauth" && value.expires !== 0
      ? Number(value.expires) - Date.now()
      : Number.POSITIVE_INFINITY;
  return {
    due: left <= DUE_MS && Boolean(value.refresh),
    integrationID,
    mark,
    over: left <= 0 || (value.type === "oauth" && !value.access),
  };
};

/** What becomes of the row `stored` of a workspace's database: taken out, left as it is, or written as the copy `id` with `value`; nothing when it is no copy of the person's. */
type Fate =
  | { readonly drop: true }
  | { readonly id: string; readonly value?: Record<string, unknown> };

const fateOf = (
  stored: { id: string; label: string; value: string },
  own: ReadonlyMap<string, OpencodeOwnCredential>
): Fate | undefined => {
  const ours = stored.id.startsWith(PERSON_COPY);
  // One an earlier build made has the person's own id, and becomes this one's copy in its place.
  const id = ours ? stored.id : `${PERSON_COPY}${stored.id}`;
  const one = own.get(id);
  if (!one) {
    return ours ? { drop: true } : undefined;
  }
  if (!(ours || stored.label.startsWith(EARLIER_LABEL))) {
    return;
  }
  const held = JSON.parse(stored.value);
  if (isMcp(one) || (!ours && renewedApart(held, one))) {
    return { id };
  }
  const value = copyOf(one);
  return ours && Bun.deepEquals(held, value) ? { id } : { id, value };
};

/** Brings what the database at `path` has of the sign-ins `own`, by their copies' ids, up to them, and takes out each copy of one no longer in use; answers the ids of those it has. */
const write = (
  path: string,
  own: ReadonlyMap<string, OpencodeOwnCredential>
): Set<string> => {
  const db = new Database(path, { readwrite: true });
  try {
    db.exec(`PRAGMA busy_timeout = ${BUSY_MS}`);
    const held = new Set<string>();
    if (!holdsSignIns(db)) {
      return held;
    }
    const stored = db.query<{ id: string; label: string; value: string }, []>(
      "SELECT id, label, value FROM credential"
    );
    const take = db.query(
      "UPDATE OR REPLACE credential SET id = ?1, value = ?2, time_updated = ?3 WHERE id = ?4"
    );
    const drop = db.query("DELETE FROM credential WHERE id = ?1");
    db.transaction(() => {
      for (const row of stored.all()) {
        const fate = fateOf(row, own);
        if (!fate) {
          continue;
        }
        if ("drop" in fate) {
          drop.run(row.id);
          continue;
        }
        held.add(fate.id);
        if (fate.value) {
          take.run(fate.id, JSON.stringify(fate.value), Date.now(), row.id);
        }
      }
    }).immediate();
    return held;
  } finally {
    db.close();
  }
};

/** The copies in the data home `home` of a workspace's server, brought up to the person's sign-ins. */
export const keepSignIns = async (home: string): Promise<KeptSignIns> => {
  const rows = await signInsInUse();
  const own = new Map(rows.map((row) => [`${PERSON_COPY}${row.id}`, row]));
  const path = join(home, "opencode", "opencode.db");
  const held = existsSync(path) ? write(path, own) : new Set<string>();
  return {
    missing: [...own]
      .filter(([id]) => !held.has(id))
      .map(([id, one]) => ({
        id,
        integrationID: one.integrationID,
        value: copyOf(one),
      })),
    standing: Object.fromEntries(
      [...own].map(([id, one]) => [
        id,
        standingOf(one, `${one.id}/${one.changed}`),
      ])
    ),
  };
};
