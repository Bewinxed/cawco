import { createHash, randomBytes } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fetchHeard, readWhileLive } from "@cawco/core/bounded";
import { makeJoin } from "@cawco/core/effect/join";
import { lookUntil } from "@cawco/core/effect/poll";
import { makeFolder } from "@cawco/core/folders";
import {
  opencodeV1Sessions,
  opencodeV1Statuses,
} from "@cawco/core/harness/opencode-wire";
import { makeLock } from "@cawco/core/keyed-lock";
import {
  commandLines,
  listeningPorts,
  processStart as osProcessStart,
  processArgs,
  processStartMs,
} from "@cawco/core/process-identity";
import { watchTreeCpu } from "@cawco/core/run-captured";
import {
  type ProcSpec,
  sessiondEndpoint,
  sessiondHomePath,
} from "@cawco/core/sessiond";
import { shortId } from "@cawco/core/short-id";
import {
  identifiedPid,
  isAlive,
  listedPid,
  signalGroup,
  signal as signalPid,
} from "@cawco/core/signal";
import { writeStateFile } from "@cawco/core/state-file";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { Effect } from "effect";
import { runFork, runPromise } from "../daemon-runtime";
import { launchGateForm } from "../gate-form";
import { readJson } from "../json-file";
import type { HeldProc } from "../keepers";
import {
  OPENCODE_SERVER_PROC_ID,
  opencodeServerProcId,
  opencodeServerServes,
  parseProcId,
} from "../proc-id";
import { fromPromise, type Rejected } from "../rejected";
import type { SessiondClient } from "../sessiond-client";
import { OpencodeServerRecordSchema } from "../stored-shapes";

import { readOpencodeWhile, type ServerLife } from "./opencode-client";

/**
 * Generation `procId`'s signs of life as its keeper hears them: each line
 * it writes to the keeper's ring, from now, and with `cpu` each beat its
 * process tree (from `pid`) spends CPU time; `gone` once the keeper says it
 * exited or holds it no more. A wait that asks the server something on a
 * loop takes no `cpu`: its own asking spends the server's.
 */
export const serverLife =
  (
    keeper: SessiondClient,
    procId: string,
    pid: number | undefined,
    cpu: boolean
  ): ServerLife =>
  ({ alive, gone }, signal) => {
    if (signal.aborted) {
      return;
    }
    const stop = keeper.subscribe(procId, {
      line: () => alive(),
      exit: () => gone(),
      gone: () => gone(),
    });
    if (cpu && pid !== undefined) {
      watchTreeCpu(pid, alive, signal);
    }
    signal.addEventListener("abort", stop, { once: true });
  };

/**
 * The environment variable an OpenCode 2.0 server takes its password from
 * (HTTP Basic, user `opencode`). Each generation gets its own, minted when it
 * is launched and kept in its record, which only this user reads; never in
 * its argv.
 */
const PASSWORD_ENV = "OPENCODE_SERVER_PASSWORD";

export interface ServerIdentity {
  epoch: string;
  /**
   * The launch flags this generation was started with ({@link launchOf}),
   * when this owner started it. A generation adopted from outside carries
   * none, and so matches no launch: its flags are unknown.
   */
  launch?: string;
  /**
   * The password it was launched with, as its HTTP Basic auth takes it: every
   * 2.0 generation's, minted here. A 1.x server carries one only when it was
   * launched with one, which its own environment says.
   */
  password?: string;
  pid: number;
  procId: string;
  startedAt: string;
  /**
   * One no record named, taken in ({@link OpencodeServerOwner.takeIn}):
   * another release's sessions may have left a command running on it, which
   * would end with it.
   */
  stray?: true;
  url: string;
  /**
   * An OpenCode 1.x server an earlier CawCo started (a record 1.x left, or a
   * stray whose launch config is 1.x's). 2.0's client cannot reach it: it is
   * read with 1.x's own API ({@link readV1Activity}) and retired once idle,
   * before any 2.0 server converts the database it writes.
   */
  v1?: true;
}

/**
 * Whether a generation never announced where it listens: a launch's candidate
 * whose announcement did not come in time, kept running and recorded retired
 * with no URL so it is ended ({@link OpencodeServerOwner}'s launch). Nobody
 * was ever given its URL, so it serves no session: nothing reads its activity
 * (no read can reach it) and nothing waits on it.
 */
const neverAnnounced = (identity: ServerIdentity): boolean =>
  identity.url === "";

/**
 * Whether a generation is an OpenCode 1.x server: one marked so, or one a 1.x
 * record names, which never carried a password (every 2.0 generation has one).
 */
export const isV1 = (identity: ServerIdentity): boolean =>
  identity.v1 === true || identity.password === undefined;

/** What a 1.x server says it is running. */
export type V1Activity =
  | { kind: "read"; running: string[] }
  | { kind: "refused"; reason: string }
  | { kind: "unreachable"; reason: string }
  | { kind: "unanswered"; after: number };

/** The `x-next-cursor` of a 1.x session inventory page. */
const NEXT_CURSOR = "x-next-cursor";

/**
 * What an OpenCode 1.x server runs, by its own API (1.18.34): a turn there is
 * a directory's (`GET /session/status?directory=`, a session not `idle` is
 * running; `/api/session/active` does not list a 1.x-style turn, observed),
 * and the directories it can run one in are those of the sessions updated
 * since it started (`GET /experimental/session?start=<its birth>`, paged by
 * `x-next-cursor`): a turn updates its session as it starts. Reading only
 * those keeps the read from booting every directory the database ever saw.
 * An answer that is no answer (401, an error) is `refused`; a request that
 * never reached it is `unreachable`. It boots each directory it reads, which
 * can take a while on a cold one, so the read is waited on while the server
 * shows life: each byte of its answers, and each beat it spends CPU time
 * (core bounded.ts `readWhileLive`); one quiet for the fleet's quiet spell
 * is `unanswered`.
 */
export const readV1Activity = async (
  identity: ServerIdentity
): Promise<V1Activity> => {
  const born = await processStartMs(identity.pid);
  if (born === undefined) {
    return { kind: "unreachable", reason: "its process is gone" };
  }
  const headers: Record<string, string> = identity.password
    ? {
        authorization: `Basic ${Buffer.from(`opencode:${identity.password}`).toString("base64")}`,
      }
    : {};
  const read = await readWhileLive(
    async (signal, alive): Promise<V1Activity> => {
      const get = (path: string): Promise<Response> =>
        fetchHeard(new URL(path, identity.url), { headers, signal }, alive);
      const working = new AbortController();
      watchTreeCpu(identity.pid, alive, working.signal);
      try {
        const directories = await v1Directories(get, born);
        if (typeof directories === "string") {
          return { kind: "refused", reason: directories };
        }
        const running: string[] = [];
        for (const directory of directories) {
          const status = await get(
            `/session/status?directory=${encodeURIComponent(directory)}`
          );
          if (!status.ok) {
            return {
              kind: "refused",
              reason: `its status of ${directory} answered HTTP ${status.status}`,
            };
          }
          const states = opencodeV1Statuses(await status.json());
          running.push(
            ...Object.entries(states)
              .filter(([, state]) => state.type !== "idle")
              .map(([id]) => id)
          );
        }
        return { kind: "read", running };
      } catch (error) {
        return {
          kind: "unreachable",
          reason: error instanceof Error ? error.message : String(error),
        };
      } finally {
        working.abort();
      }
    }
  );
  switch (read.kind) {
    case "answered":
      return read.value;
    case "unanswered":
      return { kind: "unanswered", after: read.after };
    default:
      unhandled("read", read);
  }
};

/**
 * The directories of a 1.x server's sessions updated since it was born, by
 * its own inventory (`GET /experimental/session?start=`, paged by
 * `x-next-cursor`); why not, as a sentence, when it answers with an error.
 */
const v1Directories = async (
  get: (path: string) => Promise<Response>,
  born: number
): Promise<Set<string> | string> => {
  const directories = new Set<string>();
  let cursor: string | null = null;
  do {
    const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const page: Response = await get(
      `/experimental/session?limit=200&start=${born}${query}`
    );
    if (!page.ok) {
      return `its session inventory answered HTTP ${page.status}`;
    }
    const sessions = opencodeV1Sessions(await page.json());
    for (const session of sessions) {
      if (typeof session.directory === "string") {
        directories.add(session.directory);
      }
    }
    cursor = page.headers.get(NEXT_CURSOR);
  } while (cursor);
  return directories;
};

/**
 * How one generation is started: the process spec, and the launch flags it
 * is started under, which name what it was started on (its gate form, its
 * account's provider settings) without ever entering its environment, where
 * every shell and MCP server it starts would read them.
 */
export interface ServerLaunch {
  flags: Record<string, string>;
  spec: ProcSpec;
}

/**
 * A launch's identity: its flags and its environment apart from the config
 * content, which is verified against the running server on its own, and the
 * password, which is each generation's own. Two generations with the same
 * identity were started the same way.
 */
export const launchOf = (launch: ServerLaunch): string =>
  JSON.stringify(
    Object.entries({ ...launch.spec.env, ...launch.flags })
      .filter(
        ([name]) => name !== "OPENCODE_CONFIG_CONTENT" && name !== PASSWORD_ENV
      )
      .sort(([a], [b]) => a.localeCompare(b))
  );

/**
 * What a start is asked on: `inputs`, everything its outcome depends on as
 * it stands now (the harness's `startInputs`: its launch, the binary at its
 * path, the config file and the sign-in it reads), and whether it is asked
 * for a session (`attempt`: one being started, or sent a message), which
 * always tries.
 */
export interface ServerStart {
  attempt?: boolean;
  inputs: string;
}

/** The log tag a start's error leads with. */
const LOG_TAG = /^\[opencode\]\s*/u;
/** The process each try was given; the reason is the same without it. */
const TRY_PROC = / from opencode-server-[\w-]+/u;

/**
 * A failed start, said once for every caller that meets it, in the person's
 * words (DESIGN.md's error formula: what happened, why, how to fix it, what
 * happens next).
 */
const startRefused = (error: unknown, whose: string): Error => {
  const detail = (error instanceof Error ? error.message : String(error))
    .replace(LOG_TAG, "")
    .replace(TRY_PROC, "");
  return new Error(
    `${whose} did not start: ${detail}. Fix OpenCode, its config or its sign-in, or start an OpenCode session or send one a message, and it is tried again.`
  );
};

/**
 * A start whose server went quiet before it answered: no refusal, so
 * nothing holds the next start back.
 */
const startUnanswered = (what: string, after: number, whose: string): Error =>
  new Error(
    `${whose} did not answer ${what} within ${secondsOf(after)} s. Its next start is tried at the next OpenCode session or message.`
  );

/** What a keeper's record file says of the servers it keeps: the one current, and the ones retired that may still run. */
export interface OpencodeServerRecord {
  active: ServerIdentity | null;
  retired: ServerIdentity[];
}

/** A server record as it was written, or undefined when it is not one. */
const serverRecordOf = (value: unknown): OpencodeServerRecord | undefined =>
  OpencodeServerRecordSchema.safeParse(value).data;

type Attach = (
  client: SessiondClient,
  procId: string,
  spec: ProcSpec,
  signal?: AbortSignal
) => Promise<string>;

/** OS start identity plus sessiond epoch/procId/pid prevents signalling a reused PID. */
const processStart = async (pid: number): Promise<string> =>
  (await osProcessStart(pid)) ?? "";

/**
 * The record files' common start: one keeper (sessiond endpoint, as it lies
 * on disk, whichever name reached it), one file per server it keeps.
 */
// @limit measured: 16 hex characters are 64 bits of SHA-256; the record stems one machine holds, so two collide after about 2^32 names
const recordStem = (): string =>
  `opencode-server-${createHash("sha256")
    .update(
      sessiondHomePath(
        process.env.CAWCO_SESSIOND_ENDPOINT ?? sessiondEndpoint()
      )
    )
    .digest("hex")
    .slice(0, 16)}`;

/** What an account's own server is recorded under: its account id, as a file name. */
const ACCOUNT_ID = /^[A-Za-z0-9_-]+$/u;
const ACCOUNT_RECORD =
  /^(opencode-server-[0-9a-f]{16})-account-([A-Za-z0-9_-]+)\.json$/u;
/** A workspace id as a view's server's record names it. */
const VIEW_ID = /^[0-9a-f-]{36}$/u;
/** What a workspace's view's own server is recorded under: its workspace id, its account's after a dot. */
const VIEW_RECORD =
  /^(opencode-server-[0-9a-f]{16})-view-([0-9a-f-]{36})(?:\.([A-Za-z0-9_-]+))?\.json$/u;
/** Every record file, of any keeper of this home: the machine's server's, an account's or a view's. */
const ANY_RECORD =
  /^opencode-server-[0-9a-f]{16}(-account-[A-Za-z0-9_-]+|-view-[0-9a-f-]{36}(\.[A-Za-z0-9_-]+)?)?\.json$/u;

/**
 * A server of a workspace's Linux view (layer.ts): the workspace, and how a
 * spawn of its server is run there: entered into the view while it runs,
 * on the host otherwise (one that only reads or moves the view's sessions).
 */
export interface ViewServer {
  enter: (spec: ProcSpec) => ProcSpec;
  workspace: string;
}

/** A server in words, as its errors and log lines name it. */
const serverWords = (
  account: string | undefined,
  view: string | undefined
): { name: string; whose: string } => {
  if (view !== undefined) {
    return {
      name: `workspace ${shortId(view)}'s view's`,
      whose: `Workspace ${shortId(view)}'s OpenCode server`,
    };
  }
  return account === undefined
    ? { name: "the machine's", whose: "OpenCode's server" }
    : {
        name: `account ${account}'s`,
        whose: `Account ${account}'s OpenCode server`,
      };
};

/** A record holds each generation's password: written whole, owner-only. */
const writeRecord = async (path: string, record: unknown): Promise<void> => {
  await makeFolder(dirname(path), { mode: 0o700 });
  await writeStateFile(path, JSON.stringify(record, null, 2), { mode: 0o600 });
};

/**
 * Every server a record in this home names, current or retired, as
 * `pid/start`. A record that cannot be read proves no server unheld.
 */
const recordedServers = async (): Promise<Set<string>> => {
  const dir = join(homedir(), ".cawco");
  const files = (await readdir(dir).catch((): string[] => [])).filter((file) =>
    ANY_RECORD.test(file)
  );
  const named = new Set<string>();
  for (const file of files) {
    const record = await readJson(join(dir, file), serverRecordOf);
    if (!record) {
      throw new Error(
        `OpenCode server record ${file} is unreadable: no server is taken for a stray.`
      );
    }
    for (const row of [
      ...(record.active ? [record.active] : []),
      ...record.retired,
    ]) {
      named.add(`${row.pid}/${row.startedAt}`);
    }
  }
  return named;
};

const launchEnv = (env: string[], name: string): string | undefined =>
  env.find((entry) => entry.startsWith(`${name}=`))?.slice(name.length + 1);

/** A server of CawCo's that no record names, and the data home (`XDG_DATA_HOME`) it was started on: undefined for the machine's. */
export interface StrayServer {
  dataHome: string | undefined;
  identity: ServerIdentity;
}

/**
 * The `opencode serve` process `pid` is, as a generation, when CawCo of this
 * home started it: a keeper of this agent holds it (`kept`), or its launch
 * config names `cawcoMcp`, this agent's own gateway; and its HOME is this
 * one. Its environment is readable only to its own user, so no other user's
 * server is ever one. Its config says which OpenCode it is: 2.0's names the
 * gateway under `mcp.servers.cawco`, 1.x's under `mcp.cawco`. Either is
 * reached where the kernel says it listens, with the password its own launch
 * environment carries, when it carries one (every 2.0 server CawCo starts
 * does; a 1.x server CawCo started ran with none, unsecured). One a keeper
 * holds that listens nowhere serves nobody ({@link neverAnnounced}), when
 * its name is one this build writes; one of any other name is let be until
 * it can be asked what it runs.
 */
const strayServer = async (
  pid: number,
  cawcoMcp: string,
  kept: HeldProc | undefined
): Promise<StrayServer | undefined> => {
  const read = await processArgs(pid);
  if (
    !(read?.env && read.argv.includes("serve")) ||
    launchEnv(read.env, "HOME") !== homedir()
  ) {
    return;
  }
  let config: {
    mcp?: {
      cawco?: { url?: unknown };
      servers?: { cawco?: { url?: unknown } };
    };
  } | null = null;
  try {
    config = JSON.parse(launchEnv(read.env, "OPENCODE_CONFIG_CONTENT") ?? "");
  } catch {
    return;
  }
  const startedAt = await processStart(pid);
  // A keeper's child is CawCo's whatever address its gateway had then.
  const ours = (url: unknown): boolean =>
    kept ? url !== undefined : url === cawcoMcp;
  const v2 = ours(config?.mcp?.servers?.cawco?.url);
  const v1 = ours(config?.mcp?.cawco?.url);
  const ports = await listeningPorts(pid);
  if (!ports) {
    // Whether it listens is not known: it is looked at again.
    return;
  }
  const [port] = ports;
  const known = kept && opencodeServerServes(kept.procId);
  if (!((v1 || v2) && startedAt && (known || port !== undefined))) {
    return;
  }
  const password = launchEnv(read.env, PASSWORD_ENV);
  if (v2 && !password) {
    return;
  }
  return {
    dataHome: launchEnv(read.env, "XDG_DATA_HOME"),
    identity: {
      stray: true,
      epoch: kept?.epoch ?? "",
      pid,
      procId:
        kept?.procId ??
        // @limit measured: 12 hex characters are 48 bits of SHA-256; the stray server process ids one machine holds, so two collide after about 2^24 names
        `${OPENCODE_SERVER_PROC_ID}-stray-${pid}-${createHash("sha256").update(startedAt).digest("hex").slice(0, 12)}`,
      startedAt,
      url: port === undefined ? "" : `http://127.0.0.1:${port}`,
      ...(password ? { password } : {}),
      ...(v2 ? {} : { v1: true as const }),
    },
  };
};

/**
 * How old an unrecorded server's process is before it is taken for one
 * nobody will record: another agent on this keeper (one an update is
 * replacing, one that lost its hub link) may be starting it. Ours: a start is
 * waited on while its server works, seconds on an idle machine, and two
 * minutes outlast one on a loaded machine many times over.
 */
const STRAY_AGE_MS = 2 * 60_000;
/** The least time to the next look at a stray passed over: each look lists every process on the machine. Ours. */
const STRAY_LOOK_MS = 30_000;

/**
 * CawCo's OpenCode servers that run and no record in this home names, by pid
 * and start. A server is written into its record once it has announced
 * itself, and no session is opened on one before, so an agent that ends in
 * between leaves one its keeper goes on holding, which the next agent would
 * never hear of: before this read the keepers' children too, every stop of
 * an OpenCode session on that machine failed for as long as it ran. One is
 * left as well by a keeper that was killed under it: before 732741b8 its
 * record was dropped, and six of those still ran on the Mac on 13 Oct, 5 to
 * 6 days old.
 *
 * `starting` names the servers this agent has a keeper starting now. One
 * younger than {@link STRAY_AGE_MS} is passed over, and so is one a keeper
 * holds whose process can't be read now; `againAt` says when to look for
 * those again.
 */
export const unrecordedServers = async (
  cawcoMcp: string,
  held: () => Promise<HeldProc[]>,
  starting: () => ReadonlySet<string>
): Promise<{ strays: StrayServer[]; againAt: number | undefined }> => {
  const serving = (await commandLines()).filter(
    ({ pid, command }) =>
      pid !== process.pid &&
      command.includes(" serve") &&
      command.includes("--port=")
  );
  // In this order: a keeper lists a child as it spawns it, and a server this
  // agent starts leaves `starting` only once its record is written. So one
  // started before the processes were read is in one of the three.
  const kept = new Map(
    (await held()).flatMap((proc) =>
      proc.alive && parseProcId(proc.procId).kind === "opencode-server"
        ? [[proc.pid, proc]]
        : []
    )
  );
  const startingNow = starting();
  const recorded = await recordedServers();
  const strays: StrayServer[] = [];
  let againAt: number | undefined;
  for (const { pid } of serving) {
    const keeping = kept.get(pid);
    const born = await processStartMs(pid);
    if (
      born === undefined ||
      (keeping && startingNow.has(keeping.procId)) ||
      recorded.has(`${pid}/${await processStart(pid)}`)
    ) {
      continue;
    }
    const stray = await strayServer(pid, cawcoMcp, keeping);
    const ofAge = born + STRAY_AGE_MS;
    if (stray && Date.now() >= ofAge) {
      strays.push(stray);
    } else if (stray || keeping) {
      againAt = Math.max(againAt ?? 0, ofAge, Date.now() + STRAY_LOOK_MS);
    }
  }
  return { strays, againAt };
};

/** This keeper's server records in `~/.cawco` that `pattern` matches: its stem first, then what names the server. */
const recordsLike = async (pattern: RegExp): Promise<RegExpMatchArray[]> => {
  const stem = recordStem();
  const files = await readdir(join(homedir(), ".cawco")).catch(
    (): string[] => []
  );
  return files.flatMap((file) => {
    const match = file.match(pattern);
    return match?.[1] === stem && match[2] ? [match] : [];
  });
};

/**
 * The only launcher/adopter of one OpenCode server: the machine's own
 * (`account` undefined), one account's, or one a workspace's Linux view runs
 * (`view`), for its sessions on an account or none. Publish a replacement before
 * retiring its predecessor.
 */
export class OpencodeServerOwner {
  /** The views whose servers this keeper has a record of, each with its account, for an agent that starts up. */
  static async recordedViews(): Promise<
    { account: string | undefined; workspace: string }[]
  > {
    return (await recordsLike(VIEW_RECORD)).map((match) => ({
      workspace: match[2],
      account: match[3],
    }));
  }

  /** The accounts whose servers this keeper has a record of, for an agent that starts up. */
  static async recordedAccounts(): Promise<string[]> {
    return (await recordsLike(ACCOUNT_RECORD)).map((match) => match[2]);
  }

  /** The account whose server this owner keeps; undefined for the machine's own. */
  readonly account: string | undefined;
  /** The workspace whose Linux view this owner's server runs in; undefined for one on the host. */
  readonly view: string | undefined;
  readonly #enter: (spec: ProcSpec) => ProcSpec;
  /** This server in words ({@link serverWords}). */
  readonly #words: { name: string; whose: string };
  readonly #path: string;
  /** The current keeper: where a server starts. */
  readonly #sessiond: () => Promise<SessiondClient>;
  /** The keeper with this boot epoch, current or retiring, while it answers: where a server it started is read and ended. */
  readonly #keeperOf: (epoch: string) => Promise<SessiondClient | undefined>;
  readonly #attach: Attach;
  readonly #mayManage: () => Promise<boolean>;
  /** Why a generation is not idle now, in words for the log; undefined when it is. */
  readonly #whyNotIdle: (
    identity: ServerIdentity
  ) => Promise<string | undefined>;
  #record: OpencodeServerRecord | null = null;
  #transition: Promise<ServerIdentity> | null = null;
  #candidateProcId: string | null = null;
  #launching: string | null = null;
  readonly #writes = makeLock();
  /** Each retired generation being ended, by procId: one end at a time each, an end asked meanwhile sharing it. */
  readonly #retiring = makeJoin<string, void, Rejected>();
  readonly #retryAt = new Map<string, number>();
  /** Why each replaced generation's end was last put off, said once per reason: a command a session waits on there may run for hours. */
  readonly #putOff = new Map<string, string>();
  /**
   * The last start of this server that failed, and what it was started
   * from (`ServerStart.inputs`). A start refused on those inputs answers
   * with this failure at once and starts nothing: it is asked again only
   * once one of them changes, or when a session is started or sent a
   * message (`attempt`). Never on a timer: a platform that refuses a
   * capability does not start it (an OpenCode whose server never announced
   * itself cost every catalog read and fleet sync a new process and 30s).
   * A server found running, or one started, clears it.
   */
  #refused: { error: Error; inputs: string } | null = null;

  constructor(
    sessiond: () => Promise<SessiondClient>,
    keeperOf: (epoch: string) => Promise<SessiondClient | undefined>,
    attach: Attach,
    mayManage: () => Promise<boolean>,
    whyNotIdle: (identity: ServerIdentity) => Promise<string | undefined>,
    account?: string,
    view?: ViewServer
  ) {
    if (account !== undefined && !ACCOUNT_ID.test(account)) {
      throw new Error(`"${account}" cannot name an OpenCode server's record.`);
    }
    if (view && !VIEW_ID.test(view.workspace)) {
      throw new Error(
        `"${view.workspace}" cannot name an OpenCode server's record.`
      );
    }
    this.account = account;
    this.view = view?.workspace;
    this.#enter = view?.enter ?? ((spec) => spec);
    this.#words = serverWords(account, view?.workspace);
    let suffix = account === undefined ? "" : `-account-${account}`;
    if (view) {
      suffix = `-view-${view.workspace}${account === undefined ? "" : `.${account}`}`;
    }
    this.#path = join(homedir(), ".cawco", `${recordStem()}${suffix}.json`);
    this.#sessiond = sessiond;
    this.#keeperOf = keeperOf;
    this.#attach = attach;
    this.#mayManage = mayManage;
    this.#whyNotIdle = whyNotIdle;
  }

  get active(): ServerIdentity | null {
    return this.#record?.active ?? null;
  }

  /** Whether its record names no generation, active or retired: nothing of this slot runs or is still to be ended. */
  get holdsNone(): boolean {
    const record = this.#record;
    return (
      !this.#transition &&
      (!record || (record.active === null && record.retired.length === 0))
    );
  }

  /** The server a keeper is starting for this slot, by procId: until the start is over, its record written, no record names it. */
  get launching(): string | null {
    return this.#launching;
  }

  /** Why this server would not start, while that stands; null when it has not refused. */
  get refusal(): string | null {
    return this.#refused?.error.message ?? null;
  }

  get generations(): ServerIdentity[] {
    const record = this.#record;
    if (!record) {
      return [];
    }
    // One that never announced is no session's, so no reading looks in it:
    // recovery asked it on every try, and its activity was never known.
    return [
      ...(record.active ? [record.active] : []),
      ...record.retired.filter(
        (identity) =>
          identity.procId !== this.#candidateProcId && !neverAnnounced(identity)
      ),
    ];
  }

  /** The recorded generations whose process is gone, by their OS identity: ended while nobody heard, as in a reboot. */
  async deadGenerations(): Promise<ServerIdentity[]> {
    const identities = this.generations;
    const runs = await Promise.all(identities.map(serverRuns));
    return identities.filter((_identity, index) => !runs[index]);
  }

  /**
   * The recorded generations still running, by their OS identity
   * ({@link #runs}), whether a keeper still holds them or not: a turn runs on
   * in a server whose keeper was killed under it, and recovery after an
   * agent restart reattaches the session there. Read through keeper custody,
   * such a generation was not looked in, and its session was opened afresh
   * on another server while its turn ran on unseen.
   */
  async liveGenerations(): Promise<ServerIdentity[]> {
    await this.#load();
    const identities = this.generations;
    const live = await Promise.all(
      identities.map(async (identity) =>
        (await serverRuns(identity)) ? identity : null
      )
    );
    return live.filter(
      (identity): identity is ServerIdentity => identity !== null
    );
  }

  /**
   * Wall-clock birth is read from the same captured OS identity, never agent
   * uptime: its pid with the start the OS gave it ({@link #runs}), held by a
   * keeper or not. Read through keeper custody, a generation whose keeper is
   * gone had no birth, so its activity was never known and its retirement
   * was deferred on every try for as long as it ran (two on the Mac,
   * 575 tries each in one agent's log, 13 Oct).
   */
  async startedAtMs(identity: ServerIdentity): Promise<number> {
    if (!(await serverRuns(identity))) {
      throw new Error(
        "OpenCode generation identity changed before birth read."
      );
    }
    const birth = await processStartMs(identity.pid);
    if (birth === undefined || !(await serverRuns(identity))) {
      throw new Error("OpenCode generation process birth is unavailable.");
    }
    return birth;
  }

  async #load(): Promise<OpencodeServerRecord> {
    if (!this.#record) {
      const stored = await readJson(this.#path, serverRecordOf);
      if ((await Bun.file(this.#path).exists()) && !stored) {
        throw new Error("OpenCode active-generation record is unreadable.");
      }
      this.#record = stored ?? { active: null, retired: [] };
    }
    return this.#record;
  }

  #save(): Promise<void> {
    const record = this.#record;
    return this.#writes.run(() => writeRecord(this.#path, record));
  }

  /**
   * This server's record taken away once it names no generation (after
   * {@link endAll}): a view's whose workspace is gone. One that still names
   * a generation stays, for the sweep to end it.
   */
  async forget(): Promise<void> {
    const record = await this.#load();
    if (record.active || record.retired.length > 0) {
      return;
    }
    // In the writes' turn: after every write asked for before it, never inside one.
    await this.#writes.run(() => rm(this.#path, { force: true }));
    this.#record = null;
  }

  /**
   * The same process still runs under the keeper that started it, current
   * or retiring: its procId, pid and start, under that keeper's boot.
   */
  async #matches(identity: ServerIdentity): Promise<boolean> {
    const client = await this.#keeperOf(identity.epoch);
    if (!client) {
      return false;
    }
    const listed = await client.list();
    const proc = listed.procs.find((row) => row.procId === identity.procId);
    return Boolean(
      listed.epoch === identity.epoch &&
      proc?.alive &&
      proc.pid === identity.pid &&
      (await processStart(identity.pid)) === identity.startedAt
    );
  }

  /**
   * Whether the active server runs under a keeper other than the current
   * one: a keeper handover left it there, and it is replaced at rest like one
   * on another config, its sessions moving over as each comes to rest.
   */
  async onRetiringKeeper(): Promise<boolean> {
    await this.#load();
    const active = this.#record?.active;
    if (!active || active.epoch === (await this.#sessiond()).epoch) {
      return false;
    }
    return this.#matches(active);
  }

  /**
   * Whether the active generation is one no keeper holds any more, the
   * current keeper answering: its keeper was killed or restarted under it, or
   * it exited. The next {@link ensure} retires it and starts one on the
   * current keeper.
   */
  async activeKeeperGone(): Promise<boolean> {
    const active = this.#record?.active;
    if (!active || this.#transition) {
      return false;
    }
    await this.#sessiond();
    return !(await this.#matches(active));
  }

  /**
   * One generation started under the keeper: on `--port=0`, so the kernel
   * picks a free port and the server says which on stdout, with a password
   * of its own in its environment, and with none of the keeper's `CAWCO_*`
   * (`inherit: "server"`).
   */
  async #launch(
    launch: ServerLaunch,
    signal?: AbortSignal
  ): Promise<ServerIdentity> {
    const client = await this.#sessiond();
    const procId = opencodeServerProcId({
      account: this.account,
      workspace: this.view,
    });
    const password = randomBytes(24).toString("base64url");
    signal?.throwIfAborted();
    this.#launching = procId;
    try {
      // A view's server is entered into the view as it starts (`#enter`).
      const url = await this.#attach(
        client,
        procId,
        this.#enter({
          ...launch.spec,
          args: [
            ...launch.spec.args.filter((arg) => !arg.startsWith("--port=")),
            "--port=0",
          ],
          env: { ...launch.spec.env, [PASSWORD_ENV]: password },
          inherit: "server",
        }),
        signal
      );
      const identity = {
        ...(await identify(client, procId, url, password)),
        launch: launchOf(launch),
      };
      signal?.throwIfAborted();
      return identity;
    } catch (error) {
      // A timed-out announcement may leave a real candidate. Capture it for
      // retirement, with no URL ({@link neverAnnounced}): it is ended without
      // a wait on an activity no read can reach. Never reuse that procId or
      // signal the active generation.
      const orphan = await identify(client, procId, "", password).catch(
        () => null
      );
      if (orphan && this.#record) {
        this.#record = {
          ...this.#record,
          retired: [...this.#record.retired, orphan],
        };
        await this.#save();
        this.maintain();
      }
      throw error;
    }
  }

  /**
   * The cutover, when the machine's binary moved to 2.0: every OpenCode 1.x
   * generation this owner has a record of is retired, as any replaced
   * generation is, ended once it runs nothing ({@link #retire}, read with
   * 1.x's own API). Answers the 1.x generations still to end: the caller
   * starts no 2.0 server before none is left, because what a 1.x server
   * writes after 2.0 converts its database never reaches 2.0 (settled #10).
   */
  async retireV1(): Promise<ServerIdentity[]> {
    if (!(await this.#mayManage())) {
      return [];
    }
    const record = await this.#load();
    if (record.active && isV1(record.active)) {
      this.#record = {
        active: null,
        retired: [...record.retired, record.active],
      };
      await this.#save();
    }
    this.maintain();
    return (this.#record?.retired ?? []).filter(isV1);
  }

  ensure(launch: ServerLaunch, start: ServerStart): Promise<ServerIdentity> {
    if (this.#transition) {
      return this.#transition;
    }
    this.#transition = (async () => {
      const manages = await this.#mayManage();
      if (!manages) {
        this.#record = null;
      }
      const record = await this.#load();
      if (
        record.active &&
        !isV1(record.active) &&
        (await this.#matches(record.active))
      ) {
        this.#refused = null;
        if (manages) {
          this.maintain();
        }
        return record.active;
      }
      if (!manages) {
        throw new Error(
          "The machine's OpenCode lifecycle owner must start its server."
        );
      }
      // An active generation the keeper no longer holds is one whose keeper
      // was restarted or killed under it: the process may well still run,
      // under init, serving nothing anyone asks. It was dropped from the
      // record here, so nothing ever ended it, and every keeper restart left
      // one more behind (26 on the Mac on 8 Oct). It is retired instead, the
      // same way a replaced generation is, once it is idle.
      const stale = record.active;
      if (!start.attempt && this.#refused?.inputs === start.inputs) {
        throw this.#refused.error;
      }
      // Its announce is waited on while the new server writes or works
      // (opencode.ts `serverAnnounced`), and its exit ends the wait.
      let identity: ServerIdentity;
      try {
        identity = await this.#launch(launch);
      } catch (error) {
        this.#refused = {
          error: startRefused(error, this.#words.whose),
          inputs: start.inputs,
        };
        throw this.#refused.error;
      }
      this.#refused = null;
      const current = await this.#load();
      this.#record = {
        active: identity,
        retired: stale
          ? [
              ...current.retired.filter((row) => row.procId !== stale.procId),
              stale,
            ]
          : current.retired,
      };
      await this.#save();
      this.maintain();
      return identity;
    })().finally(() => {
      this.#transition = null;
      this.#launching = null;
    });
    return this.#transition;
  }

  replace(
    launch: ServerLaunch,
    verify: (identity: ServerIdentity, signal: AbortSignal) => Promise<void>,
    activate: (identity: ServerIdentity) => void
  ): Promise<ServerIdentity> {
    if (this.#transition) {
      throw new Error("OpenCode lifecycle transition already in progress.");
    }
    this.#transition = (async () => {
      if (!(await this.#mayManage())) {
        throw new Error(
          "Only the machine agent may replace its OpenCode generation."
        );
      }
      const record = await this.#load();
      const old = record.active;
      // The candidate's announce is waited on while it writes or works
      // (opencode.ts `serverAnnounced`); its verification while it writes,
      // works or answers, and its exit ends either.
      const candidate = await this.#launch(launch);
      this.#candidateProcId = candidate.procId;
      try {
        // An unselected candidate is durable cleanup work if the agent crashes.
        const preparing = await this.#load();
        this.#record = {
          ...preparing,
          retired: [...preparing.retired, candidate],
        };
        await this.#save();
        const keeper = await this.#keeperOf(candidate.epoch);
        const verified = await readOpencodeWhile(
          keeper
            ? serverLife(keeper, candidate.procId, candidate.pid, true)
            : undefined,
          ({ signal }) => verify(candidate, signal)
        );
        switch (verified.kind) {
          case "answered":
            break;
          case "unanswered":
            throw startUnanswered(
              "its verification",
              verified.after,
              this.#words.whose
            );
          default:
            unhandled("read", verified);
        }
        const retired = this.#record.retired.filter(
          (row) => row.procId !== candidate.procId
        );
        if (old) {
          retired.push(old);
        }
        this.#record = { active: candidate, retired };
        await this.#save();
        this.#refused = null;
        activate(candidate);
        console.info(
          `[opencode] candidate→active ${old?.procId ?? "none"}/${old?.pid ?? "none"} → ${candidate.procId}/${candidate.pid}`
        );
        const [was, now] = [old?.launch, candidate.launch].map(launchGateForm);
        if (old && was !== now) {
          console.info(
            `[opencode] gate: ${this.#words.name} server relaunched from gate form ${was} onto ${now}; its sessions move over as each comes to rest`
          );
        }
        return candidate;
      } catch (error) {
        const current = await this.#load();
        this.#record = { ...current, active: old };
        await this.#save();
        throw error;
      } finally {
        this.#candidateProcId = null;
        this.maintain();
      }
    })().finally(() => {
      this.#transition = null;
      this.#launching = null;
    });
    return this.#transition;
  }

  /**
   * `identity`'s process ended: the record names it no more, active or
   * retired, and its keeper lets go of the end it said. The next
   * {@link ensure} starts one.
   */
  async ended(identity: ServerIdentity): Promise<void> {
    const record = this.#record;
    if (!record) {
      return;
    }
    const { active, retired } = record;
    this.#record = {
      active: active?.procId === identity.procId ? null : active,
      retired: retired.filter((row) => row.procId !== identity.procId),
    };
    await this.#save();
    (await this.#keeperOf(identity.epoch).catch(() => undefined))?.release(
      identity.procId,
      identity.pid
    );
  }

  /**
   * The active server is no longer wanted: it is retired like a replaced
   * one, ended once it is idle ({@link #retire}), and the next {@link ensure}
   * starts a new one.
   */
  async retireActive(): Promise<void> {
    if (this.#transition) {
      return;
    }
    const record = await this.#load();
    const { active } = record;
    if (!active) {
      return;
    }
    this.#record = { active: null, retired: [...record.retired, active] };
    await this.#save();
    console.info(
      `[opencode] ${this.#words.name} server ${active.procId}/${active.pid}: retiring`
    );
    this.maintain();
  }

  /**
   * Every generation of this slot ended now, the active one retired first:
   * each is ended once it runs nothing, as any retired generation is
   * ({@link #retire}). One that still runs something stays retired, for the
   * sweep to end once idle, and this throws naming it.
   */
  async endAll(): Promise<void> {
    if (this.#transition) {
      throw new Error("Its server is being replaced; try again.");
    }
    const record = await this.#load();
    if (record.active) {
      this.#record = {
        active: null,
        retired: [...record.retired, record.active],
      };
      await this.#save();
    }
    const left: string[] = [];
    for (const identity of this.#record?.retired ?? []) {
      try {
        await this.#retiring.runPromise(identity.procId, () =>
          this.#retire(identity)
        );
      } catch (error) {
        left.push(`${identity.procId}/${identity.pid}: ${String(error)}`);
      }
    }
    const still = (await this.#load()).retired.filter(
      (identity) => !left.some((line) => line.startsWith(`${identity.procId}/`))
    );
    if (left.length > 0 || still.length > 0) {
      throw new Error(
        `${this.#words.whose} did not end: ${[...left, ...still.map((identity) => `${identity.procId}/${identity.pid} is still running`)].join("; ")}`
      );
    }
  }

  /**
   * A server of this slot's that no record names ({@link unrecordedServers})
   * taken into its record as retired: known from here on, asked what it runs
   * like any other, and ended once it runs nothing ({@link #retire}).
   */
  async takeIn(stray: ServerIdentity): Promise<void> {
    const record = await this.#load();
    if (
      [record.active, ...record.retired].some(
        (row) => row?.procId === stray.procId
      )
    ) {
      return;
    }
    this.#record = { ...record, retired: [...record.retired, stray] };
    await this.#save();
    console.info(
      `[opencode] ${this.#words.name} stray server ${stray.procId}/${stray.pid} at ${stray.url || "no address yet"} (started ${stray.startedAt}): no record names it; retiring`
    );
    this.maintain();
  }

  maintain(): void {
    for (const identity of this.#record?.retired ?? []) {
      if (
        identity.procId === this.#candidateProcId ||
        this.#retiring.isRunning(identity.procId) ||
        Date.now() < (this.#retryAt.get(identity.procId) ?? 0)
      ) {
        continue;
      }
      // Let go: the next maintain after its retry time ends it again.
      runFork(
        this.#retiring.run(
          identity.procId,
          fromPromise(() => this.#retire(identity)).pipe(
            Effect.catch((error) =>
              Effect.suspend(() => {
                const { procId } = identity;
                this.#retryAt.set(procId, Date.now() + 5000);
                const why = String(error.cause);
                if (this.#putOff.get(procId) === why) {
                  return Effect.void;
                }
                this.#putOff.set(procId, why);
                return Effect.logWarning(
                  `[opencode] retired generation ${procId}: ${why}; looked at again every 5 s`
                );
              })
            )
          )
        )
      );
    }
  }

  async #retire(identity: ServerIdentity): Promise<void> {
    if (this.active?.procId === identity.procId) {
      throw new Error("Refusing to retire the active OpenCode generation.");
    }
    if ((await this.#matches(identity)) || (await serverRuns(identity))) {
      // One that never announced serves nobody: no read reaches it, and
      // nothing it runs is anyone's to wait on.
      let why = isV1(identity) ? "an idle 1.x server" : "idle";
      if (neverAnnounced(identity)) {
        why = "it never announced where it listens";
      } else {
        const busy = await this.#whyNotIdle(identity);
        if (busy !== undefined) {
          throw new Error(`OpenCode retirement deferred: ${busy}.`);
        }
      }
      if (this.active?.procId === identity.procId) {
        return;
      }
      await this.#end(identity, why);
    }
    // Its keeper may list it dead still: its end is read here. A keeper not
    // reached now keeps it, as one that does not speak `release` does.
    (await this.#keeperOf(identity.epoch).catch(() => undefined))?.release(
      identity.procId,
      identity.pid
    );
    if (this.#record) {
      this.#record = {
        ...this.#record,
        retired: this.#record.retired.filter(
          (row) => row.procId !== identity.procId
        ),
      };
      await this.#save();
      console.info(
        `[opencode] retired ${identity.procId}/${identity.pid}: exit confirmed`
      );
    }
  }

  /**
   * Ends one generation that is not the active one. Held by a keeper (current
   * or retiring), it is ended through that keeper, which signals all it
   * started. Held by none, its keeper is gone and it runs on under init: it
   * is ended directly, with its own process group, which it leads (the
   * keeper starts every child detached) and which holds its MCP servers.
   */
  async #end(identity: ServerIdentity, why: string): Promise<void> {
    const { held, present, send } = await this.#reach(identity);
    if (this.active?.procId === identity.procId || !(await present())) {
      return;
    }
    const whose = held ? "" : " (its keeper is gone)";
    console.info(
      `[opencode] retire ${identity.procId}/${identity.pid} start=${identity.startedAt}${whose}, ${why}: SIGTERM`
    );
    // The promise edge of processEnd.
    await runPromise(
      processEnd({
        present: fromPromise(present),
        send: (sig) => fromPromise(() => send(sig)),
        // dd1e4ca1 protects active work and live procId reuse. This
        // generation is retired, has no bound sessions, and its unique
        // procId is never reused: only while it is not the active one may
        // it be killed.
        mayKill: () => this.active?.procId !== identity.procId,
        killed: () =>
          console.info(
            `[opencode] retire ${identity.procId}/${identity.pid}${whose}: retired-only SIGKILL after grace`
          ),
      })
    );
  }

  /**
   * Ends a generation that answers nobody, the active one too, outright: its
   * own way out runs on the loop that doesn't answer. Its record goes as any
   * server's that has died. Fails while the kernel holds it.
   */
  async kill(identity: ServerIdentity): Promise<void> {
    const { present, send } = await this.#reach(identity);
    await send("SIGKILL");
    const gone = await runPromise(
      lookUntil(
        { ...KILL_GRACE, until: (there: boolean) => !there },
        fromPromise(present)
      )
    );
    if (gone.kind === "deadline") {
      throw new Error(
        `OpenCode server ${identity.procId}/${identity.pid} is still there after SIGKILL.`
      );
    }
  }

  /** How a generation is signalled, and whether it is still there: through the keeper that holds it, else directly. */
  async #reach(identity: ServerIdentity): Promise<{
    held: boolean;
    present: () => Promise<boolean>;
    send: (sig: NodeJS.Signals) => Promise<void>;
  }> {
    const held = await this.#matches(identity);
    const client = held ? await this.#keeperOf(identity.epoch) : undefined;
    const present = () =>
      held ? this.#matches(identity) : serverRuns(identity);
    const send = async (sig: NodeJS.Signals): Promise<void> => {
      if (client) {
        await client.signal(identity.procId, sig);
        return;
      }
      // Its pid only while the process is still the one recorded: one that
      // has ended, or whose pid is another's now, leaves nothing to signal.
      const pid = await identifiedPid({
        pid: identity.pid,
        procStart: identity.startedAt,
      });
      if (pid === undefined) {
        return;
      }
      signalGroup(pid, sig);
      signalPid(pid, sig);
    };
    return { held, present, send };
  }
}

/** How long a retired server is given to end after SIGTERM, and how often it is looked at meanwhile. Ours. */
const TERM_GRACE = { deadlineMs: 15_000, every: 200 } as const;
/** How long a retired server is given to end after SIGKILL, and how often it is looked at meanwhile. Ours. */
const KILL_GRACE = { deadlineMs: 5000, every: 100 } as const;

/**
 * A process ended: SIGTERM, {@link TERM_GRACE} for it to go, then, while
 * `mayKill` holds, SIGKILL and {@link KILL_GRACE} more. One still there
 * after that fails the end.
 */
const processEnd = Effect.fnUntraced(function* (end: {
  /** Signals the process. */
  readonly send: (sig: NodeJS.Signals) => Effect.Effect<void, unknown>;
  /** Whether the process is still there. */
  readonly present: Effect.Effect<boolean, unknown>;
  /** Whether it may be killed, read once its grace is over. */
  readonly mayKill: () => boolean;
  /** Said once it was sent SIGKILL. */
  readonly killed: () => void;
}) {
  const gone = (present: boolean) => !present;
  yield* end.send("SIGTERM");
  const termed = yield* lookUntil({ ...TERM_GRACE, until: gone }, end.present);
  if (termed.kind === "found" || !end.mayKill()) {
    return;
  }
  yield* end.send("SIGKILL");
  end.killed();
  const killed = yield* lookUntil({ ...KILL_GRACE, until: gone }, end.present);
  if (killed.kind === "deadline") {
    return yield* Effect.fail(
      new Error("Retired generation remained alive after SIGKILL.")
    );
  }
});

/**
 * The same process still runs, whoever holds it: its pid, with the start the
 * OS gave it when it was recorded, as a reboot hands old pids out again.
 * Unlike {@link #matches} this outlives the keeper that started it. A start
 * that can't be read says nothing: only a pid nobody has is then gone.
 */
async function serverRuns(identity: ServerIdentity): Promise<boolean> {
  const start = await osProcessStart(identity.pid);
  return start === undefined
    ? isAlive(listedPid(identity.pid))
    : start === identity.startedAt;
}

async function identify(
  client: SessiondClient,
  procId: string,
  url: string,
  password?: string
): Promise<ServerIdentity> {
  const listed = await client.list();
  const proc = listed.procs.find((row) => row.procId === procId && row.alive);
  const startedAt = proc ? await processStart(proc.pid) : "";
  if (!(proc && startedAt)) {
    throw new Error(`OpenCode generation ${procId} exited before adoption.`);
  }
  return {
    procId,
    pid: proc.pid,
    epoch: listed.epoch,
    startedAt,
    url,
    ...(password ? { password } : {}),
  };
}
