/**
 * THE ONCE-PER-KEY RULE. A machine's gateway sends each tool call it relays
 * to the hub under one idempotency key, the same on every resend (agent
 * mcp-oauth.ts `relayMcp`), and sends it again whenever the link drops
 * before the answer is through (hub-away.ts). Here a key seen before is
 * never run again: one still running is answered that call's answer as it
 * comes, from its first byte; one answered is answered the same bytes; one
 * the hub's last process was running when it ended is answered that it was
 * not run again. The agent's record of what the hub asks of it is the same
 * shape the other way (agent request-record.ts).
 *
 * A key is the caller's: it is kept hashed with the caller's credential and
 * the route, so no other caller and no other route meets it (IETF
 * draft-ietf-httpapi-idempotency-key-header-07 §5: "a composite key MAY be
 * implemented by combining the idempotency key sent by the client with other
 * client specific attributes known only to the resource"). Where the draft
 * answers a key still running 409 (§2.6), here it is answered the call's own
 * answer, once there is one: the resend is the same caller still waiting.
 *
 * Kept in the hub's database (`tool_call_keys`), so a restart of the hub
 * still knows what it ran, whole answers included, and so does one an update
 * was undone to (db/trial-done.ts), for
 * {@link TOOL_CALL_KEY_KEPT_MS} past each key's answer; a key running is
 * kept as long as it runs.
 */

import { createHash } from "node:crypto";
import {
  RESTART_HOLD_MS,
  TOOL_CALL_AGAIN_HEADER,
  TOOL_CALL_KEY_HEADER,
  TOOL_CALL_SENT_HEADER,
  type ToolCallSent,
} from "@cawco/core/binary-updates";
import { joinedBytes } from "@cawco/core/bounded";
import { isRecord } from "@cawco/core/is-record";
import { nullBodyStatus } from "@cawco/core/null-body";
import { restartHoldWords } from "@cawco/core/words/restart-hold";
import { trialWords } from "@cawco/core/words/undone-trial";
import {
  type CallToolResult,
  CallToolResultSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { Context, Deferred, Effect, Layer } from "effect";
import { problem } from "elysia";
import { problemResponse } from "elysia/error";
import { z } from "zod";
import { Db } from "./db";
import type { ToolCallKeysDb } from "./db/tool-call-keys";
import type { HubLifetimeShape } from "./lifetime";
import { HubLifetime } from "./lifetime";

/**
 * How long an answered key is kept. A gateway sends a call again while the
 * hub is away, for at most 90 s from the drop (agent hub-away.ts
 * `HUB_AWAY_BOUND_MS`), and the next agent sends again a call its last
 * process held or relayed as it ended, at most {@link RESTART_HOLD_MS} after
 * the call was made (agent mcp-resume.ts). Twice the longer of the two, so a
 * key sent again is always one still kept: ten minutes, a hub restart's
 * outage (30.5 s measured on 2026-10-09) inside it. A call asked for longer
 * after it was made says so ({@link TOOL_CALL_AGAIN_HEADER}), and its key,
 * gone from here, is not taken anew.
 */
// @limit measured: past the 90 s a tool call waits while the hub is away (HUB_AWAY_BOUND_MS) and a hub restart's 30.5 s outage, measured 2026-10-09; twice the agent's restart hold (RESTART_HOLD_MS)
const TOOL_CALL_KEY_KEPT_MS = 2 * RESTART_HOLD_MS;
/** How often what is past {@link TOOL_CALL_KEY_KEPT_MS} goes. */
const PRUNE_EVERY_MS = 60_000;

/** What a key's caller is told when the hub's last process was running its call as it ended. */
export const INTERRUPTED_CALL =
  "The hub restarted while it was running this tool call, so it was not run again and whether it finished is not known; look at what it did before calling it again.";

/** A tool's result that says `words`, as the REST door answers a call. */
const toolResultRefused = (words: string): Response =>
  Response.json({ isError: true, content: [{ type: "text", text: words }] });

/** The same result as MCP answers it: under the id of the `tools/call` in `body`. */
export const mcpRefused = (body: unknown, words: string): Response => {
  const messages: unknown[] = Array.isArray(body) ? body : [body];
  const call = messages
    .filter(isRecord)
    .find((message) => message.method === "tools/call");
  return Response.json({
    jsonrpc: "2.0",
    id: call?.id ?? null,
    result: { isError: true, content: [{ type: "text", text: words }] },
  });
};

/** What `once` keeps of a call that failed: the 500 problem it answered with. */
const KEPT_FAILURE = z.object({ code: z.string(), detail: z.string() });

/** A call running in this process under its key: its answer so far, for every asker. */
interface Running {
  chunks: Uint8Array[];
  ended: boolean;
  /** Its answer's status and headers, once it has them. */
  head: Deferred.Deferred<{ headers: [string, string][]; status: number }>;
  /** Settles when a chunk comes or the answer ends; a new one waits for the next. */
  moved: Deferred.Deferred<void>;
}

const moved = (running: Running): void => {
  const was = running.moved;
  running.moved = Deferred.makeUnsafe();
  Deferred.doneUnsafe(was, Effect.void);
};

/** A running call's answer, from its first byte, as it comes. */
const follow = async (
  lifetime: HubLifetimeShape,
  running: Running
): Promise<Response> => {
  // The promise edges of the waits for its head and each next chunk: a Response's stream pulls with promises.
  const { status, headers } = await lifetime.run(Deferred.await(running.head));
  if (nullBodyStatus(status)) {
    return new Response(null, { status, headers });
  }
  let next = 0;
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        while (next >= running.chunks.length && !running.ended) {
          await lifetime.run(Deferred.await(running.moved));
        }
        const chunk = running.chunks[next];
        if (chunk) {
          next += 1;
          controller.enqueue(chunk);
        } else {
          controller.close();
        }
      },
    }),
    { status, headers }
  );
};

const make = ({
  db,
  lifetime,
}: {
  db: ToolCallKeysDb;
  lifetime: HubLifetimeShape;
}) => {
  const cut = db.interrupt();
  if (cut > 0) {
    console.info(
      `[tool-call-keys] ${cut} tool call(s) the last hub process was running as it ended will be answered that they were not run again`
    );
  }
  const prune = () => db.prune(Date.now() - TOOL_CALL_KEY_KEPT_MS);
  prune();
  lifetime.every("tool call keys pruned", PRUNE_EVERY_MS, prune);

  const live = new Map<string, Running>();

  /**
   * The answer's every byte read as it comes, whoever asks or stops asking,
   * then kept with the key: the call's answer is read to its end even when
   * its first asker's link dropped.
   */
  const keep = async (
    id: string,
    running: Running,
    response: Response
  ): Promise<void> => {
    const headers = [...response.headers].filter(
      ([name]) => name.toLowerCase() !== "content-length"
    );
    Deferred.doneUnsafe(
      running.head,
      Effect.succeed({ status: response.status, headers })
    );
    try {
      if (response.body) {
        for await (const chunk of response.body) {
          running.chunks.push(chunk);
          moved(running);
        }
      }
    } catch (error) {
      console.warn(
        `[tool-call-keys] a keyed call's answer broke off at the hub: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    running.ended = true;
    moved(running);
    try {
      db.answer(
        id,
        { status: response.status, headers, body: joinedBytes(running.chunks) },
        Date.now()
      );
    } finally {
      live.delete(id);
    }
  };

  /**
   * The answer kept with key `id`, as it was first sent; undefined when it
   * has none (the hub's last process was running it as it ended).
   */
  const kept = (id: string, path: string): Response | undefined => {
    const row = db.get(id);
    if (row?.state !== "answered" || row.status === null) {
      return undefined;
    }
    console.info(
      `[tool-call-keys] ${path} sent again once answered: its first answer, not run again`
    );
    return new Response(
      nullBodyStatus(row.status) || !row.body ? null : new Uint8Array(row.body),
      { status: row.status, headers: row.headers ?? [] }
    );
  };

  /**
   * Why a call whose key is not here is not taken as a new one; undefined
   * when it is. It is asked for again past the time its key is kept, or an
   * update was undone and the keys its hub took are not all known: then only
   * a call that says it goes for the first time is new.
   */
  const notNew = (request: Request): string | undefined => {
    if (request.headers.has(TOOL_CALL_AGAIN_HEADER)) {
      return restartHoldWords.lost;
    }
    const first: ToolCallSent = "first";
    return db.lost() && request.headers.get(TOOL_CALL_SENT_HEADER) !== first
      ? trialWords.callUnknown
      : undefined;
  };

  /**
   * `run`'s answer to `request`, with `run` run once per key however often
   * the key comes ({@link TOOL_CALL_KEY_HEADER}); a request with no key, or
   * no POST, is simply run. `refused` is the route's answer, in its own
   * shape, when a key's call was cut by a hub restart, or its key is not
   * here and the call may not be new ({@link notNew}).
   */
  const once = async (
    request: Request,
    run: () => Promise<Response>,
    refused: (words: string) => Response
  ): Promise<Response> => {
    const key = request.headers.get(TOOL_CALL_KEY_HEADER);
    if (!key || request.method !== "POST") {
      return await run();
    }
    const url = new URL(request.url);
    const id = createHash("sha256")
      .update(
        [
          request.headers.get("authorization") ?? "",
          `${url.pathname}${url.search}`,
          key,
        ].join("\n")
      )
      .digest("hex");
    const already = live.get(id);
    if (already) {
      console.info(
        `[tool-call-keys] ${url.pathname} sent again while it runs: answered as it answers`
      );
      return await follow(lifetime, already);
    }
    const old = db.get(id) ? undefined : notNew(request);
    if (old !== undefined) {
      return refused(old);
    }
    if (!db.take(id, Date.now())) {
      return kept(id, url.pathname) ?? refused(INTERRUPTED_CALL);
    }
    const running: Running = {
      chunks: [],
      ended: false,
      head: Deferred.makeUnsafe(),
      moved: Deferred.makeUnsafe(),
    };
    live.set(id, running);
    let response: Response;
    try {
      response = await run();
    } catch (error) {
      response = problemResponse({
        status: 500,
        code: "refused",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
    lifetime.fork(
      "keyed tool call's answer kept",
      Effect.tryPromise(() => keep(id, running, response))
    );
    return await follow(lifetime, running);
  };

  /**
   * {@link once} for the REST door's tool call, answering the typed result.
   * A call run here answers its own result as it is. An answer kept with the
   * key (a replay, or a duplicate following the call still running) is data
   * entering: an ok one is read through the SDK's `CallToolResultSchema`,
   * and a kept failure is answered as the problem it was, its code and
   * words intact.
   */
  const onceResult = async (
    request: Request,
    run: () => Promise<CallToolResult>
  ) => {
    const ran: { result?: CallToolResult } = {};
    const response = await once(
      request,
      async () => {
        ran.result = await run();
        return Response.json(ran.result);
      },
      toolResultRefused
    );
    if (ran.result) {
      await response.body?.cancel();
      return ran.result;
    }
    const text = await response.text();
    if (response.ok) {
      return CallToolResultSchema.parse(JSON.parse(text));
    }
    const failure = KEPT_FAILURE.parse(JSON.parse(text));
    return problem(500, { code: failure.code, detail: failure.detail });
  };

  return { once, onceResult };
};

/**
 * What `make` makes, as one of the hub's services: built once, from its
 * layer, by `createServer` (hub-layer.ts).
 */
export class ToolCallKeys extends Context.Service<
  ToolCallKeys,
  ReturnType<typeof make>
>()("ToolCallKeys") {}

export const ToolCallKeysLayer = Layer.effect(ToolCallKeys)(
  Effect.gen(function* () {
    const db = yield* Db;
    return make({ db: db.toolCallKeys, lifetime: yield* HubLifetime });
  })
);
