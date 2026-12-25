/**
 * A SESSION'S CAWCO TOOL CALL OUTLIVES THE AGENT THAT RELAYS IT. Each
 * `tools/call` a harness posts to CawCo's own server on the gateway
 * (`/mcp/cawco`, mcp-oauth.ts) is kept on disk before anything else happens
 * to it, and answered as a stream whose first event names the call
 * (`id: <token>`) and how soon to come back for it (`retry:`). That is MCP's
 * own resumption: "the server SHOULD immediately send an SSE event consisting
 * of an event ID and an empty data field in order to prime the client to
 * reconnect", and a client that loses the stream before its answer comes back
 * with `GET` and `Last-Event-ID`
 * (modelcontextprotocol.io/specification/2025-11-25/basic/transports,
 * "Resumability and Redelivery"; the TypeScript SDK's client does it from
 * 1.23.0, `hasPrimingEvent`). So when this process ends with the call in its
 * hands, held behind a restart's fence or relayed to the hub, the harness asks
 * the next agent for it, and that agent sends it to the hub again under the
 * call's own key: the hub runs a key once and answers it again from its first
 * byte (hub tool-call-keys.ts), so the call runs once and its one answer
 * reaches the session.
 *
 * Measured against Claude Code 2.1.345 and an HTTP MCP server (2026-12-17),
 * the 503 and the primed stream again on 2.1.358:
 * a 503 with `Retry-After` and a connection dropped before the answer each
 * fail the call at once; a stream primed this way and dropped is asked for
 * again after `retry` ms and answered, a reconnect waited on for 20 s
 * included; a reconnect refused fails the call at once. The last is why the
 * gateway's port is held by the service manager across the restart
 * (gateway-socket.ts): the reconnect waits in its backlog for the next agent.
 */
import { createHash } from "node:crypto";
import { readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { RESTART_HOLD_MS } from "@cawco/core/binary-updates";
import { makeFolder } from "@cawco/core/folders";
import { LONG_CALL_WALL_MS } from "@cawco/core/long-calls";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { writeStateFile } from "@cawco/core/state-file";
import { restartHoldWords } from "@cawco/core/words/restart-hold";
import { Duration, Effect, Schema } from "effect";
import { runFork } from "./daemon-runtime";

/**
 * How soon a harness that lost a call's stream asks for it again: the value
 * of the stream's `retry:` field, which the harness's own reconnect reads
 * (the SDK's `_serverRetryMs`); no wait of the gateway's. Ours: the reconnect waits in the held port's backlog
 * for the next agent (gateway-socket.ts), so it needs no slack of its own; a
 * second is little beside a restart.
 */
const RESUME_AFTER_MS = 1000;

/**
 * How long the hub keeps a call's key once answered (hub tool-call-keys.ts
 * `TOOL_CALL_KEY_KEPT_MS`). A call made longer ago may be running there
 * still, as a landing that waits its turn does, or be answered and
 * forgotten: it is asked for under its key and never run anew
 * ({@link mayRunAnew}).
 */
const KEY_KEPT_MS = 2 * RESTART_HOLD_MS;

/** What every token this gateway primes a stream with starts with. */
const TOKEN_PREFIX = "cawco-call";

const JsonRpcId = Schema.Union([Schema.String, Schema.Number]);
export type JsonRpcId = typeof JsonRpcId.Type;

/** A call as the gateway keeps it until its answer has gone out. */
const HeldCall = Schema.Struct({
  /** The key the hub runs it once under (core `TOOL_CALL_KEY_HEADER`). */
  key: Schema.String,
  /** Its path and query on the gateway: CawCo's server, bound to its session. */
  route: Schema.String,
  /** The `tools/call` message as the harness posted it. */
  body: Schema.String,
  /** Its caller: the credential it came with, hashed. Only that caller is answered it again. */
  caller: Schema.String,
  /** When it came (epoch ms). */
  at: Schema.Number,
});
export type HeldCall = typeof HeldCall.Type;

const decodeHeldCall = Schema.decodeUnknownOption(
  Schema.fromJsonString(HeldCall)
);
const decodeId = Schema.decodeUnknownOption(Schema.fromJsonString(JsonRpcId));

const folder = (): string => join(cawcoDataDir(), "held-calls");
const fileOf = (token: string): string =>
  join(folder(), `${createHash("sha256").update(token).digest("hex")}.json`);

/** A request's caller as a held call keeps it: its credential, hashed. */
export const callerOf = (headers: Headers): string =>
  createHash("sha256")
    .update(headers.get("authorization") ?? "")
    .digest("hex");

/**
 * A new call's token, its JSON-RPC id inside it: a stream is matched to the
 * request it answers by that id ("the server MUST send the response on the
 * stream it is resuming", and the SDK routes it by its id), so even a call
 * the next agent holds no record of is answered under its own id.
 */
export const callToken = (id: JsonRpcId): string =>
  `${TOKEN_PREFIX}.${crypto.randomUUID()}.${Buffer.from(JSON.stringify(id)).toString("base64url")}`;

/** The JSON-RPC id a token of this gateway's carries; undefined for any other `Last-Event-ID`. */
export const idOfToken = (token: string): JsonRpcId | undefined => {
  const [prefix, , id, ...rest] = token.split(".");
  if (prefix !== TOKEN_PREFIX || id === undefined || rest.length > 0) {
    return undefined;
  }
  const decoded = decodeId(Buffer.from(id, "base64url").toString());
  return decoded._tag === "Some" ? decoded.value : undefined;
};

/** Keeps `call` under `token`, on disk, before it is held or sent. */
export const keepCall = async (
  token: string,
  call: HeldCall
): Promise<void> => {
  await makeFolder(folder());
  await writeStateFile(fileOf(token), JSON.stringify(call), { mode: 0o600 });
};

/** The call kept under `token`; undefined when none is (answered, pruned, never kept, or damaged). */
export const keptCall = async (
  token: string
): Promise<HeldCall | undefined> => {
  const text = await readFile(fileOf(token), "utf8").catch(() => undefined);
  if (text === undefined) {
    return undefined;
  }
  const decoded = decodeHeldCall(text);
  return decoded._tag === "Some" ? decoded.value : undefined;
};

const forget = (token: string): Promise<void> =>
  rm(fileOf(token), { force: true });

/**
 * A call whose caller went away before its answer: kept for as long as it
 * could be asked for again, then let go. A process that ends first leaves
 * it to the next one's {@link pruneHeldCalls}.
 */
const forgetLater = (token: string): void => {
  runFork(
    Effect.sleep(Duration.millis(KEY_KEPT_MS)).pipe(
      Effect.andThen(Effect.promise(() => forget(token)))
    )
  );
};

/**
 * Every kept call past the wall clock of any CawCo call
 * ({@link LONG_CALL_WALL_MS}), removed: run as the gateway starts. A younger
 * one may be running at the hub, its harness about to ask for it.
 */
export const pruneHeldCalls = async (): Promise<void> => {
  const names = await readdir(folder()).catch(() => [] as string[]);
  const before = Date.now() - LONG_CALL_WALL_MS;
  await Promise.all(
    names.map(async (name) => {
      const path = join(folder(), name);
      const kept = await stat(path).catch(() => undefined);
      if (kept && kept.mtimeMs < before) {
        await rm(path, { force: true });
      }
    })
  );
};

/**
 * Whether `call` may run when the hub does not know its key: so soon after
 * it was made, a key the hub does not hold is one it never took
 * ({@link KEY_KEPT_MS}), and a hub that can't be sure of that answers so
 * itself (core `TOOL_CALL_SENT_HEADER`). Later, it may be one the hub
 * answered and forgot.
 */
export const mayRunAnew = (call: HeldCall): boolean =>
  Date.now() - call.at < KEY_KEPT_MS;

/** A JSON-RPC error answering `id` in `words`. */
const errorAnswer = (id: JsonRpcId, words: string) => ({
  jsonrpc: "2.0" as const,
  id,
  error: { code: -32_000, message: words },
});

const encoder = new TextEncoder();
const event = (message: unknown): Uint8Array =>
  encoder.encode(`event: message\ndata: ${JSON.stringify(message)}\n\n`);

const SSE_HEADERS = {
  "content-type": "text/event-stream",
  "cache-control": "no-cache",
};

/** A stream answering `id` at once with `words`: a call this gateway will not carry on. */
export const answeredNow = (id: JsonRpcId, words: string): Response =>
  new Response(event(errorAnswer(id, words)), { headers: SSE_HEADERS });

/**
 * The hub's answer to a carried call as this stream's events. An event
 * stream passes as it came, less any `id:` or `retry:` of its own: the
 * call's token is the one event id the harness may resume by. A JSON
 * message is one event; anything else (a refusal in another shape) is
 * answered as a JSON-RPC error under the call's id, in its own words.
 */
async function* eventsOf(
  answer: Response,
  id: JsonRpcId
): AsyncGenerator<Uint8Array> {
  const type = answer.headers.get("content-type") ?? "";
  if (type.startsWith("text/event-stream") && answer.body) {
    const decoder = new TextDecoder();
    let partial = "";
    for await (const chunk of answer.body) {
      const lines = (partial + decoder.decode(chunk, { stream: true })).split(
        "\n"
      );
      partial = lines.pop() ?? "";
      const kept = lines.filter(
        (line) => !(line.startsWith("id:") || line.startsWith("retry:"))
      );
      if (kept.length > 0) {
        yield encoder.encode(`${kept.join("\n")}\n`);
      }
    }
    if (partial) {
      yield encoder.encode(partial);
    }
    return;
  }
  const text = await answer.text();
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    message = undefined;
  }
  const messages = Array.isArray(message) ? message : [message];
  if (
    answer.ok &&
    messages.every(
      (one) => typeof one === "object" && one !== null && "jsonrpc" in one
    )
  ) {
    for (const one of messages) {
      yield event(one);
    }
    return;
  }
  yield event(errorAnswer(id, `HTTP ${answer.status}: ${text}`));
}

/**
 * The stream that answers the call kept under `token`: its priming event at
 * once, then `carry`'s answer as events ({@link eventsOf}). Once the answer
 * has gone out whole, the call is let go. A caller that goes away first may
 * ask for it again ({@link forgetLater}); a `carry` that fails is answered
 * in its words.
 */
export const carriedAnswer = (
  token: string,
  id: JsonRpcId,
  carry: () => Promise<Response>,
  stopped: AbortSignal
): Response => {
  let gone = false;
  /** The answer's events, then `true` once it went out whole; `false` when its caller went away first. */
  const answer = async (
    controller: ReadableStreamDefaultController<Uint8Array>
  ): Promise<boolean> => {
    try {
      for await (const chunk of eventsOf(await carry(), id)) {
        controller.enqueue(chunk);
      }
    } catch (error) {
      if (gone || stopped.aborted) {
        return false;
      }
      controller.enqueue(
        event(
          errorAnswer(
            id,
            error instanceof Error ? error.message : String(error)
          )
        )
      );
    }
    return !(gone || stopped.aborted);
  };
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(
        encoder.encode(`id: ${token}\nretry: ${RESUME_AFTER_MS}\ndata: \n\n`)
      );
      if (await answer(controller)) {
        controller.close();
        await forget(token);
      } else if (!gone) {
        forgetLater(token);
      }
    },
    cancel() {
      gone = true;
      forgetLater(token);
    },
  });
  return new Response(body, { headers: SSE_HEADERS });
};

/** Why the next agent does not carry on a call asked for by `token`: its words, or undefined when it does. */
export const notCarried = (
  call: HeldCall | undefined,
  headers: Headers
): string | undefined =>
  call && call.caller === callerOf(headers) ? undefined : restartHoldWords.lost;
