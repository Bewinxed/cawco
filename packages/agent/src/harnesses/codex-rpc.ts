/**
 * Codex's app-server, spoken to: JSON-RPC 2.0, one JSON object a line, in
 * the types its pinned release generates (`./codex-protocol`, `bun
 * scripts/codex-protocol.ts`). {@link CodexPeer} is the protocol alone, over
 * whatever carries its lines: a session's app-server held by the keeper
 * (codex-session.ts), or one this agent starts for a single read
 * ({@link withAppServer}).
 */
import { type ChildProcessByStdio, spawn } from "node:child_process";
import { createInterface, type Interface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { boundedRead, Unanswered } from "@cawco/core/effect/bounded";
import { lastOutput } from "@cawco/core/output-tail";
import { shortId } from "@cawco/core/short-id";
import { Deferred, Effect, Exit, Schema } from "effect";
import { runPromise } from "../daemon-runtime";
import { fromPromise } from "../rejected";
import type {
  ClientRequest,
  InitializeResponse,
  ServerNotification,
  ServerRequest,
} from "./codex-protocol/root.gen";
import type * as V2 from "./codex-protocol/v2.gen";

/** The client CawCo initializes as: what `userAgent` names (`cawco/<codex version> …`). */
const CODEX_CLIENT = {
  name: "cawco",
  title: "CawCo",
  version: "1",
} as const;

/** Each request the adapter sends, by method, with what it answers. */
interface Results {
  "account/login/cancel": V2.CancelLoginAccountResponse;
  "account/login/start": V2.LoginAccountResponse;
  "account/logout": V2.LogoutAccountResponse;
  "account/rateLimits/read": V2.GetAccountRateLimitsResponse;
  "account/read": V2.GetAccountResponse;
  "environment/status": V2.EnvironmentStatusResponse;
  initialize: InitializeResponse;
  "mcpServerStatus/list": V2.ListMcpServerStatusResponse;
  "model/list": V2.ModelListResponse;
  "skills/list": V2.SkillsListResponse;
  "thread/attachment/add": V2.ThreadAttachmentAddResponse;
  "thread/backgroundTerminals/clean": V2.ThreadBackgroundTerminalsCleanResponse;
  "thread/backgroundTerminals/list": V2.ThreadBackgroundTerminalsListResponse;
  "thread/compact/start": V2.ThreadCompactStartResponse;
  "thread/delete": V2.ThreadDeleteResponse;
  "thread/environment/attach": V2.ThreadEnvironmentAttachResponse;
  "thread/fork": V2.ThreadForkResponse;
  "thread/inject_items": V2.ThreadInjectItemsResponse;
  "thread/list": V2.ThreadListResponse;
  "thread/loaded/list": V2.ThreadLoadedListResponse;
  "thread/name/set": V2.ThreadSetNameResponse;
  "thread/read": V2.ThreadReadResponse;
  "thread/resume": V2.ThreadResumeResponse;
  "thread/revert": V2.ThreadRevertResponse;
  "thread/start": V2.ThreadStartResponse;
  "thread/turns/list": V2.ThreadTurnsListResponse;
  "thread/unsubscribe": V2.ThreadUnsubscribeResponse;
  "turn/interrupt": V2.TurnInterruptResponse;
  "turn/settings/update": V2.TurnSettingsUpdateResponse;
  "turn/start": V2.TurnStartResponse;
  "turn/steer": V2.TurnSteerResponse;
}

export type CodexMethod = keyof Results & ClientRequest["method"];
export type ParamsOf<M extends CodexMethod> = Extract<
  ClientRequest,
  { method: M }
>["params"];
export type ResultOf<M extends CodexMethod> = Results[M];

/** A notification Codex sends, by method. */
export type CodexNotification = ServerNotification;
/** A request Codex sends the client and waits on: an ask. */
export type CodexServerRequest = ServerRequest;

/** A JSON-RPC error Codex answered a request with. */
class CodexRpcError extends Schema.TaggedError<CodexRpcError>()(
  "CodexRpcError",
  { code: Schema.Number, message: Schema.String }
) {
  constructor(method: string, code: number, message: string) {
    super({ code, message: `Codex refused ${method}: ${message}` });
  }
}

/**
 * The send a request carries, named in the request's id so whoever reads
 * its answer knows it, an agent that follows the one that asked included:
 * one that is a turn's (`turn`: Codex says it read it as an item of its own)
 * or one Codex keeps and runs nothing on (`kept`: the answer is its read).
 */
export interface CarriedSend {
  readonly as: "kept" | "turn";
  readonly uuid: string;
}

/** An answer to a request an agent before this one sent. */
export interface EarlierAnswer {
  readonly error?: Error;
  readonly result: unknown;
  /** The send it carried; none for a request that carried none, or an agent of a build before sends were named. */
  readonly send?: CarriedSend;
}

const CARRIED = /^[^:]*:(kept|turn):(.+)$/u;

/** The send request `id` names ({@link CarriedSend}). */
const carriedBy = (id: string): CarriedSend | undefined => {
  const [, as, uuid] = CARRIED.exec(id) ?? [];
  return uuid && (as === "kept" || as === "turn") ? { as, uuid } : undefined;
};

/** What a peer does with what Codex says on its own. */
export interface CodexHandlers {
  /** An answer to another peer's request on the same connection: an agent's before a restart. */
  earlier?: (answer: EarlierAnswer) => void;
  /** A notification. */
  notification: (message: CodexNotification) => void;
  /** An ask Codex waits on: answered later with {@link CodexPeer.answer}. */
  request: (message: CodexServerRequest) => void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A line Codex wrote with a `method` and no `id`: one of its notifications,
 * whose shape its generated protocol types.
 */
const isNotification = (
  message: Record<string, unknown>
): message is Record<string, unknown> & CodexNotification =>
  typeof message.method === "string" && message.id === undefined;

/** A line Codex wrote with a `method` and an `id`: an ask it waits on. */
const isServerRequest = (
  message: Record<string, unknown>
): message is Record<string, unknown> & CodexServerRequest =>
  typeof message.method === "string" &&
  (typeof message.id === "string" || typeof message.id === "number");

/**
 * The answer to a request of `method`, as Codex sent it: its result's shape
 * is the one its generated protocol gives the method. A result is always
 * some JSON value, `{}` at the least.
 */
const isResultOf = <M extends CodexMethod>(
  value: unknown,
  _method: M
): value is ResultOf<M> => value !== undefined;

/**
 * One connection's JSON-RPC: requests out with ids of its own, their answers
 * matched back, and Codex's notifications and asks handed on. Ids carry a
 * prefix of this peer's own, so an answer to a request an earlier agent sent
 * on the same connection (read again off the keeper's ring after a restart)
 * settles nothing here: it is handed on as that ({@link EarlierAnswer}).
 */
export class CodexPeer {
  readonly #write: (line: string) => Promise<void>;
  readonly #handlers: CodexHandlers;
  readonly #prefix = `cawco-${shortId(crypto.randomUUID())}-`;
  #sent = 0;
  /** Each request still waiting, by id: its method, the answer it waits on, and what reads it in the line's order. */
  readonly #pending = new Map<
    string,
    {
      answer: Deferred.Deferred<unknown, Error>;
      inOrder: (result: unknown) => void;
      method: string;
    }
  >();
  #closed: Error | undefined;

  constructor(write: (line: string) => Promise<void>, handlers: CodexHandlers) {
    this.#write = write;
    this.#handlers = handlers;
  }

  /** Requests waiting on an answer: the agent's memory line counts them. */
  get waiting(): number {
    return this.#pending.size;
  }

  /**
   * `method` asked of Codex, and its answer. `send` is the send it carries;
   * `inOrder` reads the answer in the connection's own order, before any
   * later line of Codex's.
   */
  async request<M extends CodexMethod>(
    method: M,
    params: ParamsOf<M>,
    options: {
      inOrder?: (result: ResultOf<M>) => void;
      send?: CarriedSend;
    } = {}
  ): Promise<ResultOf<M>> {
    if (this.#closed) {
      throw this.#closed;
    }
    this.#sent += 1;
    const { inOrder, send } = options;
    const id = `${this.#prefix}${this.#sent}${send ? `:${send.as}:${send.uuid}` : ""}`;
    const answer = Deferred.makeUnsafe<unknown, Error>();
    this.#pending.set(id, {
      method,
      answer,
      inOrder: (answered) => {
        if (isResultOf(answered, method)) {
          inOrder?.(answered);
        }
      },
    });
    try {
      await this.#write(`${JSON.stringify({ id, method, params })}\n`);
    } catch (error) {
      this.#pending.delete(id);
      throw error;
    }
    // The promise edge of the request's answer.
    const result = await runPromise(Deferred.await(answer));
    if (!isResultOf(result, method)) {
      throw new Error(`Codex answered ${method} with no result`);
    }
    return result;
  }

  /** A notification to Codex (`initialized`). */
  async notify(method: "initialized"): Promise<void> {
    await this.#write(`${JSON.stringify({ method })}\n`);
  }

  /** The answer to Codex's ask `id`. */
  async answer(id: string | number, result: unknown): Promise<void> {
    await this.#write(`${JSON.stringify({ id, result })}\n`);
  }

  /** Codex's ask `id` refused as a JSON-RPC error. */
  async refuse(id: string | number, message: string): Promise<void> {
    await this.#write(
      `${JSON.stringify({ id, error: { code: -32_000, message } })}\n`
    );
  }

  /** One line Codex wrote. A line that is no JSON object (a log line) is dropped. */
  receive(line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (!isRecord(message)) {
      return;
    }
    if (isNotification(message)) {
      this.#handlers.notification(message);
      return;
    }
    if (isServerRequest(message)) {
      this.#handlers.request(message);
      return;
    }
    const { id } = message;
    if (typeof id !== "string") {
      return;
    }
    const pending = this.#pending.get(id);
    this.#pending.delete(id);
    const { error, result } = message;
    const refused = isRecord(error)
      ? new CodexRpcError(
          pending?.method ?? "a request",
          typeof error.code === "number" ? error.code : 0,
          typeof error.message === "string" ? error.message : String(error)
        )
      : undefined;
    if (!pending) {
      this.#handlers.earlier?.({
        result,
        send: carriedBy(id),
        ...(refused ? { error: refused } : {}),
      });
      return;
    }
    if (!refused) {
      pending.inOrder(result);
    }
    Deferred.doneUnsafe(
      pending.answer,
      refused ? Exit.fail(refused) : Exit.succeed(result)
    );
  }

  /** The connection ended: every request still waiting fails with `why`. */
  close(why: Error): void {
    this.#closed = why;
    for (const pending of this.#pending.values()) {
      Deferred.doneUnsafe(pending.answer, Exit.fail(why));
    }
    this.#pending.clear();
  }

  /** `initialize` as CawCo, then `initialized`: the handshake every connection opens with. */
  async handshake(): Promise<InitializeResponse> {
    const answer = await this.request("initialize", {
      clientInfo: CODEX_CLIENT,
      // The experimental API carries a thread's environments and its
      // background terminals (Codex audit 2026-11-17, C-a3, C-bg).
      capabilities: { experimentalApi: true, requestAttestation: false },
    });
    await this.notify("initialized");
    return answer;
  }
}

/** How long a one-off app-server may take for its whole read. */
const ONE_OFF_MS = 30_000;

/** A one-off app-server: its child, the peer on its stdio, and its exit. */
interface AppServer {
  readonly child: ChildProcessByStdio<Writable, Readable, Readable>;
  /** Fails, with its stderr's end, once the child exits. */
  readonly exited: Deferred.Deferred<never, Error>;
  readonly lines: Interface;
  readonly peer: CodexPeer;
}

/** Starts `bin app-server` with `env` in `cwd`, its peer on its stdio; nothing is asked of it yet. */
const openAppServer = (
  bin: string,
  env: Record<string, string>,
  options: {
    cwd?: string;
    notification?: (message: CodexNotification) => void;
  }
): AppServer => {
  const child = spawn(bin, ["app-server"], {
    cwd: options.cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr = lastOutput(`${stderr}${chunk.toString()}`);
  });
  const peer: CodexPeer = new CodexPeer(
    (line) =>
      // The promise edge of one line written to the child's stdin.
      runPromise(
        Effect.callback<void, Error>((resume) => {
          child.stdin.write(line, (error) =>
            resume(error ? Effect.fail(error) : Effect.void)
          );
        })
      ),
    {
      notification: (message) => options.notification?.(message),
      request: (message) => {
        peer
          .refuse(message.id, "CawCo's read asks nothing")
          .catch(() => undefined);
      },
    }
  );
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => peer.receive(line));
  const exited = Deferred.makeUnsafe<never, Error>();
  child.once("exit", (code, signal) =>
    Deferred.doneUnsafe(
      exited,
      Exit.fail(
        new Error(
          `codex app-server exited (${code ?? signal}) before the read ended: ${stderr.trim() || "no output"}`
        )
      )
    )
  );
  child.once("error", (error) => peer.close(error));
  return { child, exited, lines, peer };
};

/** Ends a one-off app-server: its requests still waiting fail, and the child is stopped. */
const closeAppServer = ({ child, lines, peer }: AppServer): void => {
  peer.close(new Error("the read ended"));
  lines.close();
  child.stdin.end();
  child.kill("SIGTERM");
};

/**
 * `work` run against an app-server this agent starts for it alone, with
 * `env` (its `CODEX_HOME`), in `cwd`: initialized, then stopped as `work`
 * ends. Its asks are refused: a read raises none. The child's exit ends the
 * read with its stderr's end; past `timeoutMs` it is let go.
 */
export const withAppServer = <T>(
  bin: string,
  env: Record<string, string>,
  work: (peer: CodexPeer) => Promise<T>,
  options: {
    cwd?: string;
    notification?: (message: CodexNotification) => void;
    timeoutMs?: number;
  } = {}
): Promise<T> =>
  // The promise edge of a one-off app-server's read.
  runPromise(
    Effect.acquireRelease(
      Effect.sync(() => openAppServer(bin, env, options)),
      (server) => Effect.sync(() => closeAppServer(server))
    ).pipe(
      Effect.flatMap(({ exited, peer }) =>
        boundedRead(
          options.timeoutMs ?? ONE_OFF_MS,
          Effect.raceFirst(
            fromPromise(async () => {
              await peer.handshake();
              return await work(peer);
            }),
            Deferred.await(exited)
          )
        )
      ),
      Effect.mapError((error) =>
        error instanceof Unanswered
          ? new Error(
              `codex app-server did not answer within ${error.after} ms (${error.reason})`
            )
          : error
      ),
      Effect.scoped
    )
  );
