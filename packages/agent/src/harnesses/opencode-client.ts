/**
 * One OpenCode 2.0 server as CawCo talks to it: the `@opencode/client`
 * Promise client (pinned with the CLI at core `OPENCODE_VERSION`), its HTTP Basic
 * authentication, how its errors read, and the two checks a server must pass
 * before a session runs in a location there: CawCo's plugin loaded (the gate
 * fails closed), and CawCo's MCP server connected with every other server
 * settled.
 *
 * 2.0.28's auth: user `opencode`, the password the server was launched with
 * (`OPENCODE_SERVER_PASSWORD`); an unauthenticated call answers 401
 * `{"_tag":"UnauthorizedError"}`. The client throws a declared error as an
 * `Error` named by the server's `_tag` (`SessionNotFoundError`,
 * `FormAlreadySettledError`, …), and a request that never reached the server
 * as a `ClientError` with reason `Transport`.
 */

import {
  type Bounded,
  Gone as GoneThrown,
  heardStream,
  readWhileLive,
} from "@cawco/core/bounded";
import {
  boundedRead,
  boundedWhileLive,
  Gone,
  Unanswered as UnansweredRead,
} from "@cawco/core/effect/bounded";
import { lookUntil } from "@cawco/core/effect/poll";
import { isRecord } from "@cawco/core/is-record";
import type { SlashCommand } from "@cawco/core/session-messages";
import { secondsOf } from "@cawco/core/time";
import { type ToolSpec, toolSpec } from "@cawco/core/tools";
import { unhandled } from "@cawco/core/unhandled";
import { pluginNotLoadedSentence } from "@cawco/core/words/opencode-waits";
import { type CommandsEnd, workWords } from "@cawco/core/words/work";
import {
  ClientError,
  OpenCode,
  type OpenCodeClient,
  type PluginListOutput,
  type SessionInfo,
} from "@opencode/client";
import { Effect, Schedule } from "effect";
import { runPromise } from "../daemon-runtime";
import { asThrown, fromPromise } from "../rejected";
import { toolBinary } from "../tools";
import { runAbortable } from "./opencode-effect";

export type OpencodeClient = OpenCodeClient;

/** A read that was given its time and not answered in it. */
export type Unanswered = Extract<Bounded<unknown>, { kind: "unanswered" }>;

/** An OpenCode read not answered, in the harness's words: `what` names what was asked, as "the session list". */
export const notAnswered = (what: string, unanswered: Unanswered): string =>
  unanswered.reason === "dead"
    ? `OpenCode ended before it answered ${what}.`
    : `OpenCode did not answer ${what} within ${secondsOf(unanswered.after)} s.`;

/** A read's answer; one not answered is said to the caller as its own error ({@link notAnswered}), never a value. */
export const answerOf = <T>(read: Bounded<T>, what: string): T => {
  switch (read.kind) {
    case "answered":
      return read.value;
    case "unanswered":
      throw new Error(notAnswered(what, read));
    default:
      unhandled("read", read);
  }
};

const OPENCODE_TOOL = toolSpec("opencode");
if (!OPENCODE_TOOL) {
  throw new Error("The tool catalog names no OpenCode");
}

/**
 * The OpenCode binary CawCo runs and the one version of it: the tool
 * catalog's (`opencode2`, a name only 2.0's package has; core
 * `OPENCODE_VERSION`, the release `@opencode/client` here is pinned to).
 */
export const OPENCODE_BIN = OPENCODE_TOOL.bin;

/**
 * This machine's OpenCode, found where the tool probe finds it (tools.ts
 * `toolBinary`): `opencode2` on the PATH, a well-known path (Homebrew's
 * 2.0 is only `opencode`, under its formula's own link), or npm's global bin.
 */
export const opencodeBinary = (): Promise<string | undefined> =>
  toolBinary(OPENCODE_TOOL);

/** OpenCode's catalog entry, which its version gate reads (tools.ts `toolGate`). */
export const OPENCODE_SPEC: ToolSpec = OPENCODE_TOOL;

/** Where one server listens and the password it was launched with. */
export interface ServerAddress {
  password: string;
  url: string;
}

/** The id CawCo's v2 plugin registers under (`Plugin.define({ id })`). */
export const CAWCO_PLUGIN_ID = "cawco.context";

/**
 * The prompt metadata key that marks a send as one that steers the session
 * (core `movesCommands`): CawCo's plugin moves the session's running shell commands
 * aside for it, so it is read at the turn's next step (opencode-plugin-module.ts).
 */
export const SEND_NOW_METADATA = "cawcoSendNow";

/**
 * The metadata key of the note that tells a session its commands were ended
 * for it ({@link endCommands}): CawCo's plugin, which alone runs the ones a
 * send moved aside, ends those as it hears the note, and tells no end of
 * theirs (opencode-plugin-module.ts).
 */
export const ENDS_COMMANDS_METADATA = "cawcoEndsCommands";

/** The `authorization` header a server launched on `password` takes. */
const basicAuth = (password: string): string =>
  `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;

/**
 * Each read in flight's `alive` ({@link readOpencode}), by the signal it hands
 * the client: the client passes a request's signal to its fetch as it was
 * given, so {@link heardFetch} finds the read a response belongs to.
 */
const hearers = new WeakMap<AbortSignal, () => void>();

/**
 * The fetch every OpenCode client sends with: a response to a read made
 * through {@link readOpencode} tells that read of its head and of each chunk
 * of its body as it is read, its signs of life.
 */
export const heardFetch = Object.assign(
  async (
    input: string | URL | Request,
    init?: RequestInit
  ): Promise<Response> => {
    const signal = input instanceof Request ? input.signal : init?.signal;
    const alive = signal ? hearers.get(signal) : undefined;
    const response = await fetch(input, init);
    if (!alive) {
      return response;
    }
    alive();
    return heardStream(response, alive);
  },
  { preconnect: fetch.preconnect }
);

/**
 * One read of an OpenCode server, waited on while its answer's bytes arrive
 * (core bounded.ts `readWhileLive`): `read` is handed the signal its client
 * call takes, and every byte of the answer to that call is a sign of life.
 * A server that took the request and went quiet is let go one quiet spell
 * after its last byte; one that is gone refuses the connection, which is
 * `read`'s own error. `signal` is its caller's.
 */
export const readOpencode = <T>(
  read: (options: { signal: AbortSignal }) => Promise<T>,
  signal?: AbortSignal
): Promise<Bounded<T>> => readOpencodeWhile(undefined, read, signal);

/**
 * {@link readOpencode}, the server's own signs of life (`life`) heard as
 * well, and its exit answering `unanswered` "dead".
 */
export const readOpencodeWhile = <T>(
  life: ServerLife | undefined,
  read: (options: { signal: AbortSignal }) => Promise<T>,
  signal?: AbortSignal
): Promise<Bounded<T>> =>
  readWhileLive(
    (within, alive) => {
      hearers.set(within, alive);
      const listening = new AbortController();
      const reads = [read({ signal: within })];
      if (life) {
        // The server's exit, heard as the read waits: the read is Gone.
        reads.push(
          runPromise(
            Effect.callback<never, GoneThrown>((resume, until) => {
              life(
                {
                  alive,
                  gone: () =>
                    resume(
                      Effect.fail(new GoneThrown("OpenCode's server exited"))
                    ),
                },
                until
              );
            }),
            { signal: listening.signal }
          )
        );
      }
      return Promise.race(reads).finally(() => {
        listening.abort();
        hearers.delete(within);
      });
    },
    signal ? { signal } : {}
  );

/** A client for one server; `fetch` lets the harness see a connection fail, and is {@link heardFetch} when none is given. */
export const opencodeClient = (
  address: ServerAddress,
  fetchImpl: typeof fetch = heardFetch
): OpencodeClient =>
  OpenCode.make({
    baseUrl: address.url,
    headers: { authorization: basicAuth(address.password) },
    fetch: fetchImpl,
  });

/**
 * A server's own signs of life as a wait on it hears them, until `signal`
 * aborts: `alive` at each, `gone` once it has exited. The wait on CawCo's
 * plugin hears the lines it writes; a wait that asks it nothing on a loop
 * hears its CPU time too.
 */
export type ServerLife = (
  hear: { alive: () => void; gone: () => void },
  signal: AbortSignal
) => void;

/** A query's `location`, as every location-scoped read takes it. */
/** What a call about a session names its folder by, where the call takes no location: a form filed under no session (OpenCode v2.6.7 packages/server/src/middleware/form-location.ts). */
export const inFolder = (
  directory: string
): { headers: { "x-opencode-directory": string } } => ({
  headers: { "x-opencode-directory": encodeURIComponent(directory) },
});

export const at = (directory: string): { location: { directory: string } } => ({
  location: { directory },
});

/**
 * A location's `/` menu: its commands and skills as the fleet's slash
 * commands, and `/mcp`. What a session there answers for
 * `supportedCommands` and what the machine answers for `folderCommands`
 * before one exists (core `CONTROL_FOLDER_COMMANDS`): one reading of the
 * same server's lists.
 */
export const opencodeSlashCommands = async (
  client: OpencodeClient,
  directory: string,
  life: ServerLife
): Promise<SlashCommand[]> => {
  // Commands and skills come from plugins, which a location just booted has
  // not loaded yet: their lists answer with what is loaded so far
  // (OpenCode 2.2.7, anomalyco/opencode#62796).
  await assertPluginLoaded(client, directory, life);
  const [commands, skills] = await Promise.all([
    client.command.list(at(directory)),
    client.skill.list(at(directory)),
  ]);
  return [
    ...commands.data.map((command): SlashCommand => ({
      name: command.name,
      description: command.description ?? "",
      argumentHint: "",
      kind: "custom",
    })),
    ...skills.data.map((skill): SlashCommand => ({
      name: skill.name,
      description: skill.description ?? "",
      argumentHint: "",
      kind: "skill",
    })),
    {
      name: "mcp",
      description: "Connect or disconnect an MCP server",
      argumentHint: "connect|disconnect <server>",
      kind: "builtin",
    },
  ];
};

/** The server's `_tag` for a declared error (`SessionNotFoundError`, …), or the client's reason. */
export const errorTag = (error: unknown): string | undefined => {
  if (error instanceof ClientError) {
    return error.reason;
  }
  return error instanceof Error ? error.name : undefined;
};

/** The session an event's data names (`data.sessionID`), when it names one. */
export const sessionIdOf = (data: unknown): string | undefined =>
  isRecord(data) && typeof data.sessionID === "string"
    ? data.sessionID
    : undefined;

/** The request never reached the server: refused, reset, timed out or aborted on the way. */
export const unreachable = (error: unknown): boolean =>
  errorTag(error) === "Transport";

/** The status a server answered outside what its route declares, if that is what this is. */
const unexpectedStatus = (error: unknown): number | undefined => {
  if (!(error instanceof ClientError && error.reason === "UnexpectedStatus")) {
    return;
  }
  const { cause } = error;
  return isRecord(cause) && typeof cause.status === "number"
    ? cause.status
    : undefined;
};

/** The server took nothing: the request never reached it, or it is shutting down, which it answers with 503 (2.6.7, from its SIGTERM on). */
export const notTaken = (error: unknown): boolean =>
  unreachable(error) || unexpectedStatus(error) === 503;

/** The server holds no such thing (a session, a message, a form, a location). */
export const notFound = (error: unknown): boolean =>
  (errorTag(error) ?? "").endsWith("NotFoundError") ||
  unexpectedStatus(error) === 404;

/** Session `sessionID` as its server holds it; undefined for one it holds no longer. */
export const heldSession = async (
  client: OpencodeClient,
  sessionID: string,
  options: { signal: AbortSignal }
): Promise<SessionInfo | undefined> => {
  try {
    return await client.session.get({ sessionID }, options);
  } catch (error) {
    if (notFound(error)) {
      return;
    }
    throw error;
  }
};

/** Whether the server holds shell command `id` of `directory`, running or ended. */
export const holdsCommand = async (
  client: OpencodeClient,
  id: string,
  directory: string,
  options: { signal: AbortSignal }
): Promise<boolean> => {
  try {
    await client.shell.get({ id, ...at(directory) }, options);
    return true;
  } catch (error) {
    if (notFound(error)) {
      return false;
    }
    throw error;
  }
};

/** The subagents of session `sessionID` that run now. */
export const subagentsRunning = async (
  client: OpencodeClient,
  sessionID: string,
  options: { signal: AbortSignal }
): Promise<SessionInfo[]> => {
  const active = await client.session.active(options);
  const held = await Promise.all(
    Object.keys(active).map((id) => heldSession(client, id, options))
  );
  return held.flatMap((one) => (one?.parentID === sessionID ? [one] : []));
};

/** Something a server runs in the background, outside any turn; `sessionID`, the session that left it, when one is named. */
export interface BackgroundRun {
  id: string;
  sessionID: string | undefined;
  /** The workspace whose session left it, of a command run through its executor, which names no session (opencode.ts `runsOn`). */
  workspace?: string;
}

/**
 * What `client`'s server says it runs in the background now, `bornMs` its
 * process's start. A command is asked of the server itself, whose `shell.list` names
 * what it runs in a folder: in each it has loaded, and in the folder of a
 * session whose command `job.list` calls running, for one that runs in
 * OpenCode's own daemon goes on once its folder is let go (2.6.7:
 * core/src/shell.ts `daemonNode`; each server has a daemon of its own).
 *
 * Asking in a folder that isn't loaded loads it, which starts its MCP
 * servers, and it stays loaded (seen on 2.6.7). So that is asked only for a
 * command started since this server was: CawCo hands no command from one
 * server to the next, so an earlier one is another's.
 *
 * `job.list` alone is no answer: it reads the database's rows, a neighbour's
 * on the same database too, and one whose server died under it stays
 * `running` for good, as only OpenCode's own managed server sweeps them
 * (core/src/job/list.ts, session/execution/restart.ts; seen with a server
 * killed under a `sleep`). It names each command's session, and what no other
 * call lists: an image or a video being made, a script. A subagent runs a
 * turn, which `session.active` says.
 *
 * A command of a workspace's session is not in it: CawCo's plugin runs those,
 * and OpenCode knows of none. opencode.ts `runsOn` adds them, and is what to
 * ask.
 */
export const backgroundRuns = async (
  client: OpencodeClient,
  bornMs: number,
  options: { signal: AbortSignal }
): Promise<BackgroundRun[]> => {
  const [loaded, jobs] = await Promise.all([
    client.debug.location.list(options),
    client.experimental.job.list({ status: "running" }, options),
  ]);
  const since = jobs.filter(({ time }) => time.started >= bornMs);
  const owners = new Set(
    since.flatMap(({ kind, sessionID }) =>
      kind === "shell" ? [sessionID] : []
    )
  );
  const homes = await Promise.all(
    [...owners].map((id) => heldSession(client, id, options))
  );
  const folders = new Set([
    ...loaded.map(({ directory }) => directory),
    ...homes.flatMap((session) =>
      session ? [session.location.directory] : []
    ),
  ]);
  const shells = await Promise.all(
    [...folders].map(async (directory) => {
      const listed = await client.shell.list(at(directory), options);
      return listed.data;
    })
  );
  const sessionOf = new Map(jobs.map((job) => [job.id, job.sessionID]));
  return [
    ...shells.flat().map(({ id }) => ({ id, sessionID: sessionOf.get(id) })),
    ...since.flatMap(({ id, kind, sessionID }) =>
      kind === "shell" || kind === "subagent" ? [] : [{ id, sessionID }]
    ),
  ];
};

/** Interrupts what session `sessionID` runs, and waits until it has ended: OpenCode answers an interrupt before the run it cuts is over. */
export const endRun = async (
  client: OpencodeClient,
  sessionID: string
): Promise<void> => {
  answerOf(
    await readOpencode(async (options) => {
      await client.session.interrupt({ sessionID }, options);
      await client.experimental.session.wait({ sessionID }, options);
    }),
    `the interrupt of ${sessionID}`
  );
};

/**
 * Ends what session `sessionID` left running in the background, a command as
 * a subagent, and what its subagents left: with no note of any end, so none
 * starts a turn, and waited for where it is a subagent's turn.
 */
export const endJobs = async (
  client: OpencodeClient,
  sessionID: string,
  options: { signal: AbortSignal }
): Promise<void> => {
  const jobs = await client.experimental.job.list(
    { descendants: true, sessionID, status: "running" },
    options
  );
  await Promise.all(
    jobs.map(({ id }) =>
      client.experimental.job.cancel({ id, quiet: true }, options)
    )
  );
  const subagents = await subagentsRunning(client, sessionID, options);
  await Promise.all(subagents.map(({ id }) => endRun(client, id)));
};

/**
 * Ends the commands session `sessionID` left running in the background, its
 * subagents' that are at rest among them; a subagent still at work keeps its
 * own. No end of theirs starts a turn: one note says it for all, `why`, which
 * the session reads with its next. `aside` are the ones a send moved aside:
 * the name the session was told each by, and OpenCode's id of it, if any.
 * `bornMs` is the server's start ({@link backgroundRuns}). Nothing on a server
 * that doesn't hold the session.
 */
export const endCommands = async (
  client: OpencodeClient,
  bornMs: number,
  sessionID: string,
  why: CommandsEnd,
  aside: readonly { id: string; shellID: string | undefined }[]
): Promise<void> => {
  const { here, running, working } = answerOf(
    await readOpencode(async (options) => {
      if (!(await heldSession(client, sessionID, options))) {
        return { here: [], running: [], working: [] };
      }
      const [runs, jobs, subagents] = await Promise.all([
        backgroundRuns(client, bornMs, options),
        client.experimental.job.list(
          { descendants: true, sessionID, status: "running" },
          options
        ),
        subagentsRunning(client, sessionID, options),
      ]);
      return { here: runs, running: jobs, working: subagents };
    }),
    "what it runs in the background"
  );
  const onServer = new Set(here.map(({ id }) => id));
  const atWork = new Set(working.map(({ id }) => id));
  const moved = new Set(aside.map(({ shellID }) => shellID));
  const jobs = running.filter(
    ({ id, sessionID: of }) =>
      onServer.has(id) && !atWork.has(of) && !moved.has(id)
  );
  if (jobs.length + aside.length === 0) {
    return;
  }
  answerOf(
    await readOpencode(async (options) => {
      await client.session.synthetic(
        {
          sessionID,
          text: workWords.commandsEnded(why, [
            ...aside.map(({ id }) => id),
            ...jobs.map(({ id, title }) => (title ? `${id}: ${title}` : id)),
          ]),
          description: "Its background commands were ended",
          metadata: { [ENDS_COMMANDS_METADATA]: true },
          resume: false,
        },
        options
      );
      await Promise.all(
        jobs.map(({ id }) =>
          client.experimental.job.cancel({ id, quiet: true }, options)
        )
      );
    }),
    "the end of its background commands"
  );
};

/**
 * Ends what session `sessionID` runs, its subagents' runs with it: what one
 * has asked waits on an answer nobody can give any more. Theirs end first, as
 * the end of a subagent's run wakes the session it works for (2.6.7: awake by
 * the time the wait on the subagent is answered).
 */
export const endRuns = async (
  client: OpencodeClient,
  sessionID: string
): Promise<void> => {
  const subagents = answerOf(
    await readOpencode((options) =>
      subagentsRunning(client, sessionID, options)
    ),
    "which subagents run"
  );
  await Promise.all(subagents.map(({ id }) => endRun(client, id)));
  // One its server doesn't hold is on another of the machine's servers.
  const active = answerOf(
    await readOpencode((options) => client.session.active(options)),
    "which sessions run"
  );
  if (sessionID in active) {
    await endRun(client, sessionID);
  }
};

/** A structured session error in its words (`type status: message`), or any other object as its JSON. */
const structuredText = (error: object): string => {
  const structured: Record<string, unknown> = isRecord(error) ? error : {};
  if (typeof structured.message !== "string") {
    return JSON.stringify(error);
  }
  const kind = typeof structured.type === "string" ? structured.type : "";
  const status =
    typeof structured.status === "number" ? ` ${structured.status}` : "";
  return `${kind}${status}${kind || status ? ": " : ""}${structured.message}`;
};

/**
 * An error in its own words, whole: a structured session error
 * (`{type, message, status?}`, `Session.StructuredError`) reads as
 * `type status: message`; anything thrown reads as `name: message`.
 */
export const errorText = (thrown: unknown): string => {
  // A promise's rejection that Effect code carried reads as that rejection.
  const error = asThrown(thrown);
  if (typeof error === "string") {
    return error;
  }
  if (error && typeof error === "object" && !(error instanceof Error)) {
    return structuredText(error);
  }
  if (!(error instanceof Error)) {
    return String(error);
  }
  const status = unexpectedStatus(error);
  const cause =
    error.cause && error.cause !== error && !status
      ? `; cause: ${errorText(error.cause)}`
      : "";
  return `${error.name}${status ? ` ${status}` : ""}: ${error.message}${cause}`;
};

/**
 * The gate, failing closed: a location whose plugin list does not carry
 * CawCo's plugin, active, takes no session. 2.0.28 answers a location's
 * first `GET /api/plugin` as soon as its built-in services are up, before a
 * configured plugin has loaded (observed: the list without CawCo's plugin,
 * then `loading plugin` in the server's log, then the plugin active ~0.2 s
 * later), so the list is read until the plugin is there: one that failed
 * to load refuses at once, and one still not there once the server has
 * shown no life for a quiet spell refuses then. Its life is each line it
 * writes (`life`) and each look whose list differs from the one before;
 * not its CPU time, which every look here spends. A v1 plugin is not
 * loaded at all by 2.0 ("Plugin must export a default definition with an
 * id and an effect or setup function", a warning only), so without this
 * every guard the plugin carries (the workspace judge, the credential
 * stamp, the bounded shell) would be gone while sessions ran on.
 */
export const assertPluginLoaded = (
  client: OpencodeClient,
  directory: string,
  life: ServerLife,
  signal?: AbortSignal
): Promise<void> =>
  // The promise edge of pluginLoaded.
  runAbortable(pluginLoaded(client, directory, life), signal);

/** CawCo's plugin in a location's plugin list; undefined when it is not there. */
const oursIn = ({ data }: PluginListOutput) =>
  data.find(({ id }) => id === CAWCO_PLUGIN_ID);

/** Why CawCo's plugin does not run at `directory` now, by its server's own list; undefined while it does. */
export const pluginGone = async (
  client: OpencodeClient,
  directory: string,
  options: { signal: AbortSignal }
): Promise<string | undefined> => {
  const ours = oursIn(await client.plugin.list(at(directory), options));
  if (ours?.state.status === "active") {
    return;
  }
  return ours?.state.error ?? "OpenCode lists it no longer";
};

/** How long a location's plugin list is let rest between two reads while CawCo's plugin is not in it yet. Ours: its load takes ~0.2 s. */
const PLUGIN_LOOK_MS = 250;

/** {@link assertPluginLoaded}: the list read until CawCo's plugin is in it, waited on while the server shows life. */
const pluginLoaded = Effect.fnUntraced(function* (
  client: OpencodeClient,
  directory: string,
  life: ServerLife
) {
  const lookWhile = (alive: () => void) => {
    let last: string | undefined;
    return fromPromise((within) =>
      client.plugin.list(at(directory), { signal: within })
    ).pipe(
      Effect.tap((listed) =>
        Effect.sync(() => {
          const said = JSON.stringify(listed.data);
          if (last !== undefined && said !== last) {
            alive();
          }
          last = said;
        })
      )
    );
  };
  const listening = (alive: () => void) =>
    Effect.callback<never, Gone>((resume, signal) => {
      life(
        {
          alive,
          gone: () =>
            resume(Effect.fail(new Gone({ what: "OpenCode's server exited" }))),
        },
        signal
      );
    });
  const looked = (alive: () => void) =>
    lookWhile(alive).pipe(
      Effect.flatMap((listed) => {
        const ours = oursIn(listed);
        if (ours?.state.status === "active") {
          return Effect.succeed(true);
        }
        if (ours) {
          return Effect.fail(
            new Error(
              `OpenCode at ${directory} failed to load CawCo's plugin (${CAWCO_PLUGIN_ID}), so it takes no session: ${ours.state.error}`
            )
          );
        }
        return Effect.succeed(undefined);
      })
    );
  yield* boundedWhileLive((alive) =>
    Effect.raceFirst(
      lookUntil({ every: PLUGIN_LOOK_MS }, looked(alive)),
      listening(alive)
    )
  ).pipe(
    Effect.catch((error) =>
      Effect.fail(
        error instanceof UnansweredRead
          ? new Error(
              pluginNotLoadedSentence(
                directory,
                CAWCO_PLUGIN_ID,
                secondsOf(error.after),
                error.reason === "dead"
              )
            )
          : error
      )
    )
  );
});

/**
 * How long a location's MCP servers may take to connect before its first
 * prompt. Ours: OpenCode's own startup timeout per server is 30 s
 * (opencode.ai/v2/docs/mcp-servers "Timeouts", `startup` default), and the
 * servers connect in parallel; one more 30 s covers a cold machine.
 */
const MCP_CONNECT_TIMEOUT_MS = 60_000;

/** CawCo's own MCP server, as every server's launch config names it (`mcp.servers.cawco`). */
export const CAWCO_MCP_SERVER = "cawco";

/**
 * How long a location's first prompt waits once its MCP servers are seen
 * connected there. OpenCode takes a connected server's tools into its Code
 * Mode catalog on a debounce ("its catalog update waited in the 100ms
 * debounce", anomalyco/opencode#54942, the fix for #54794, unmerged at
 * 2.0.32), and a step before then runs on a catalog without them: Caw's
 * first step in a fresh location was answered "Unknown tool
 * 'cawco.project_setup'" by OpenCode itself, its catalog taking CawCo's tools
 * 195 ms after the server connected (setup-on-ask r78). OpenCode says when
 * the catalog changes in no event or route, so the debounce is waited out.
 * Ours: the debounce ten times over.
 */
const CATALOG_SETTLE_MS = 1000;

/** The locations each server's catalog has had its settle in ({@link CATALOG_SETTLE_MS}). */
const catalogSettled = new WeakMap<OpencodeClient, Set<string>>();

/** Waits out a location's catalog refresh, once per location on each server. */
const settleCatalog = Effect.fnUntraced(function* (
  client: OpencodeClient,
  directory: string
) {
  const settled = catalogSettled.get(client) ?? new Set<string>();
  catalogSettled.set(client, settled);
  if (settled.has(directory)) {
    return;
  }
  yield* Effect.sleep(CATALOG_SETTLE_MS);
  settled.add(directory);
});

/** An MCP server that had not connected when a location took its first prompt, and why. */
export interface McpNotConnected {
  name: string;
  why: string;
}

/**
 * Waits until none of the location's MCP servers is still connecting, and
 * answers the ones that did not connect. A prompt sent while a server is
 * connecting loses its tools: Code Mode's catalog drops them for the turn
 * ("The following tools are no longer available…", anomalyco/opencode#54794
 * and #51812, both open at 2.0.28). So a `pending` server is waited for, up
 * to the deadline.
 *
 * A server that `failed` or `needs_auth` is settled: it is not waited for,
 * and the session runs without its tools, as a Claude session does; so is
 * one still `pending` at the deadline. Each is answered with why, for the
 * session to say. A `disabled` server is nobody's concern.
 *
 * CawCo's own server is the one that must connect: the session's hub tools
 * come through it. One that needs sign-in or is disabled refuses at once;
 * one that failed is dialled again until the deadline, and one not connected
 * at the deadline refuses then, as Claude's harness refuses a launch whose
 * CawCo slot never connects (claude.ts `#connectedCawcoSnapshot`).
 *
 * The whole wait is one read given `timeoutMs`; when it is not answered in
 * that time, the last list the server gave decides, as the deadline did:
 * CawCo's server connected settles with the others still `pending` said as
 * still connecting, anything else refuses.
 *
 * Connected is not yet in the catalog: the location's first wait on each
 * server then waits {@link CATALOG_SETTLE_MS} more, for OpenCode's catalog
 * to take the servers' tools.
 */
export const waitForMcp = (
  client: OpencodeClient,
  directory: string,
  signal: AbortSignal,
  timeoutMs = MCP_CONNECT_TIMEOUT_MS
): Promise<McpNotConnected[]> =>
  // The promise edge of mcpSettled.
  runAbortable(mcpSettled(client, directory, timeoutMs), signal);

/** How long a location's MCP list is let rest between two reads while a server there is still connecting. Ours. */
const MCP_LOOK_MS = 250;
/** How long CawCo's own server is given after it is dialled again, before the list is read again. Ours. */
const MCP_REDIAL_MS = 1000;

type McpListed = Awaited<ReturnType<OpencodeClient["mcp"]["list"]>>["data"];

/** One read of a location's MCP list: settled with who did not connect, CawCo's server dialled again, or still connecting. */
type McpLook =
  | { readonly kind: "settled"; readonly unconnected: McpNotConnected[] }
  | { readonly kind: "redialled" }
  | { readonly kind: "connecting" };

/** {@link waitForMcp}: the list read until nothing there is connecting, the whole wait one bounded read. */
const mcpSettled = Effect.fnUntraced(function* (
  client: OpencodeClient,
  directory: string,
  timeoutMs: number
) {
  const notConnected = (listed: McpListed): McpNotConnected[] =>
    listed.flatMap((server): McpNotConnected[] => {
      const { status } = server;
      switch (status.status) {
        case "failed":
        case "needs_auth":
          return [{ name: server.name, why: status.error }];
        case "pending":
          return [
            {
              name: server.name,
              why: `still connecting after ${timeoutMs / 1000} s`,
            },
          ];
        case "connected":
        case "disabled":
          break;
      }
      return [];
    });
  const cawcoOf = (listed: McpListed) =>
    listed.find((server) => server.name === CAWCO_MCP_SERVER)?.status;
  let last: McpListed | undefined;
  const look = Effect.gen(function* () {
    const response = yield* fromPromise((within) =>
      client.mcp.list(at(directory), { signal: within })
    );
    const listed = response.data;
    last = listed;
    const cawco = cawcoOf(listed);
    if (cawco?.status === "needs_auth" || cawco?.status === "disabled") {
      return yield* Effect.fail(
        new Error(
          `CawCo's MCP server at ${directory} is not connected (${cawco.status}${"error" in cawco ? `: ${cawco.error}` : ""}).`
        )
      );
    }
    // The hub away (a restart) or slow to answer is no refusal: CawCo's
    // server is dialled again until the deadline, as Claude's launch gate
    // dials its slot (claude.ts `#readCawcoSlot`).
    if (cawco?.status === "failed") {
      yield* fromPromise((within) =>
        client.experimental.mcp.connect(
          { server: CAWCO_MCP_SERVER, ...at(directory) },
          { signal: within }
        )
      ).pipe(Effect.ignore);
      return { kind: "redialled" } satisfies McpLook;
    }
    const connecting = listed.some(
      (server) => server.status.status === "pending"
    );
    if (cawco?.status === "connected" && !connecting) {
      return {
        kind: "settled",
        unconnected: notConnected(listed),
      } satisfies McpLook;
    }
    return { kind: "connecting" } satisfies McpLook;
  });
  // Read at once, then again MCP_LOOK_MS after each read, or MCP_REDIAL_MS
  // after CawCo's server was dialled again.
  const settled = yield* boundedRead(
    timeoutMs,
    look.pipe(
      Effect.repeat(
        Schedule.spaced(MCP_LOOK_MS).pipe(
          Schedule.setInputType<McpLook>(),
          Schedule.passthrough,
          Schedule.while(({ input }) => input.kind !== "settled"),
          Schedule.modifyDelay(({ input, duration }) =>
            Effect.succeed(
              input.kind === "redialled" ? MCP_REDIAL_MS : duration
            )
          )
        )
      )
    )
  ).pipe(
    Effect.map((answer): McpNotConnected[] | undefined =>
      answer.kind === "settled" ? answer.unconnected : undefined
    ),
    Effect.catch((error) =>
      error instanceof UnansweredRead
        ? Effect.succeed(undefined)
        : Effect.fail(error)
    )
  );
  if (settled) {
    yield* settleCatalog(client, directory);
    return settled;
  }
  // Not answered in time: the last list the server gave decides.
  const cawco = last ? cawcoOf(last) : undefined;
  if (last && cawco?.status === "connected") {
    yield* settleCatalog(client, directory);
    return notConnected(last);
  }
  return yield* Effect.fail(
    new Error(
      cawco?.status === "failed"
        ? `CawCo's MCP server at ${directory} did not connect within ${timeoutMs / 1000} seconds (failed: ${cawco.error}).`
        : `CawCo's MCP server at ${directory} did not connect within ${timeoutMs / 1000} seconds.`
    )
  );
});
