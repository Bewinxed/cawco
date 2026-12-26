import {
  RESTART_HOLD_MS,
  TOOL_CALL_KEY_HEADER,
  TOOL_CALL_SENT_HEADER,
  type ToolCallSent,
} from "@cawco/core/binary-updates";
import { readWithin } from "@cawco/core/bounded";
import { CAWCO_ENV, readEnv } from "@cawco/core/cawco-env";
import { CAWCO_SERVER } from "@cawco/core/delegate-types";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { LONG_CALL_WALL_MS, runsLong } from "@cawco/core/long-calls";
import { END_TURN_META } from "@cawco/core/no-reply";
import { CAWCO_HUB_PORT, mcpGatewayPort } from "@cawco/core/ports";
import { unhandled } from "@cawco/core/unhandled";
import { harnessWords } from "@cawco/core/words/harness";
import { restartHoldWords } from "@cawco/core/words/restart-hold";
import { hubClient, refusalText, unwrap } from "@cawco/hub/client";
import { HUB_AWAY_BOUND_MS, hubAnswer, throughHubAway } from "./hub-away";
import { fieldOf } from "./json-field";

/** CawCo's own MCP server, by the one name every harness and the hub give it. */
export const MCP_SERVER_NAME = CAWCO_SERVER;
const WS_SCHEME = /^ws/u;
const WS_PATH = /\/ws$/u;
export const delegationHubUrl = () =>
  (readEnv(CAWCO_ENV.hubUrl) ?? `ws://localhost:${CAWCO_HUB_PORT}/ws`)
    .replace(WS_SCHEME, "http")
    .replace(WS_PATH, "");

/**
 * Every harness talks only to loopback: this agent's MCP gateway
 * ({@link mcpGatewayPort}), which relays to the hub, on the hub's own machine
 * too. The gateway signs what it relays with this machine's key once the
 * person admitted it (mcp-oauth.ts), so a hub that requires paired devices
 * takes its sessions' tool calls from the machine they run on.
 */
export const harnessMcpUrl = (path: string): string =>
  `http://127.0.0.1:${mcpGatewayPort()}${path}`;

export const delegationMcp = (instanceId: string, credential?: string) => ({
  type: "http" as const,
  url: harnessMcpUrl(`/mcp/cawco?instanceId=${encodeURIComponent(instanceId)}`),
  ...(credential ? { headers: { Authorization: `Bearer ${credential}` } } : {}),
  // No server-level `alwaysLoad`: the hub marks the few tools a session uses
  // every turn with its harness's `_meta` always-load key (hub
  // delegation-tools.ts `loadsUpfront`), and Claude Code defers the rest,
  // some 80 of them, behind ToolSearch. The server-level flag would load all
  // of them upfront in every session (code.claude.com/docs/en/mcp: "Use this
  // for a small number of tools that Claude needs on every turn"). Measured
  // before any of this: with delegate one deferred name among 133, sessions
  // ran work inline 79 times for each delegation, so delegate is one of the
  // marked few.
  // A hard wall clock on every call to this server, and the floor of its idle
  // limit: CawCo's one long-call wall clock. Claude's own default would cut
  // finish_item's landing and a delegate's workspace creation.
  timeout: LONG_CALL_WALL_MS,
});

/**
 * The CawCo tools a session lists. `lister: "pi"` says this is the session's
 * own listing (pi's host), which the hub remembers so it can tell the session
 * when its list changes; a listing for anyone else is just read. A pi host
 * lists them as it starts, so the hub away (a restart) is waited through
 * ({@link hubAnswer}) rather than failing the start.
 */
export async function delegationTools(instanceId?: string, lister?: "pi") {
  const answer = await hubClient(harnessMcpUrl(""), (url, init) =>
    hubAnswer(url, init, 5000, "Could not discover CawCo tools")
  ).api.delegation.tools.get({
    query: {
      ...(instanceId ? { instanceId } : {}),
      ...(lister ? { lister } : {}),
    },
  });
  return unwrap(
    answer,
    ({ status }) => new Error(`Could not discover CawCo tools: HTTP ${status}`)
  ).tools;
}

/**
 * A session's Open items section, word for word (hub open-items.ts): what
 * its `open_items` tool answers, which every harness lists after each of its
 * compactions (Claude Code, Codex and Antigravity through
 * {@link openItemsAfterCompaction}, pi-runtime.ts on `compaction_end`;
 * CawCo's OpenCode plugin reads the same call).
 */
export const openItemsText = async (
  instanceId: string,
  credential: string | undefined
): Promise<string> => {
  const answer = await callDelegationTool(
    instanceId,
    OPEN_ITEMS_TOOL,
    {},
    credential
  );
  return answer.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
};

/** How long a hook that lists a session's open items waits on the hub's read of its records. */
// @limit measured: one read of the hub's records answers in well under a second
export const OPEN_ITEMS_READ_MS = 12_000;

/**
 * What session `instanceId`'s model is given after a compaction, by a hook
 * it waits on: its open items ({@link openItemsText}). When the hub's
 * records can't be read in time, one sentence says so and names
 * `open_items`, and the log says why.
 */
export const openItemsAfterCompaction = async (
  harness: HarnessKind,
  instanceId: string,
  credential: string | undefined
): Promise<string> => {
  try {
    const read = await readWithin(OPEN_ITEMS_READ_MS, () =>
      openItemsText(instanceId, credential)
    );
    if (read.kind === "answered") {
      return read.value;
    }
    console.warn(
      `[${harness}] ${instanceId}: its open items were not listed within ${read.after} ms after its compaction`
    );
  } catch (error) {
    console.warn(
      `[${harness}] ${instanceId}: its open items could not be listed after its compaction: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  return harnessWords.openItemsUnlisted;
};

/** The CawCo tool that answers a session's open items (hub delegation-tools.ts). */
export const OPEN_ITEMS_TOOL = "open_items";

/** A part of a result pi takes: words or a picture. */
type PiContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

/**
 * One call of pi's to the gateway's tool door, carried through this
 * machine's agent restarting under it: sent again whenever no answer came
 * (the agent ended with it in hand, or none was there yet), always under
 * `key`, so the hub runs it once and answers it again from its first run
 * (hub tool-call-keys.ts). The gateway holds a call while a restart's fence
 * stands (mcp-oauth.ts), and its port is held across the restart
 * (gateway-socket.ts), so the wait is the restart's. Any answer the gateway
 * gives is the call's: only none is sent again.
 */
const throughAgentRestart = async (
  url: string,
  init: RequestInit,
  key: string
): Promise<Response> => {
  const headers = new Headers(init.headers);
  headers.set(TOOL_CALL_KEY_HEADER, key);
  let sent: ToolCallSent = "first";
  const answer = await throughHubAway(
    () => {
      headers.set(TOOL_CALL_SENT_HEADER, sent);
      sent = "again";
      return fetch(url, { ...init, headers: new Headers(headers) });
    },
    init.signal ?? undefined,
    () => false
  );
  if ("away" in answer) {
    throw new Error(
      restartHoldWords.agentAway(HUB_AWAY_BOUND_MS / 1000, answer.away)
    );
  }
  return answer;
};

/**
 * Whether this machine's agent or the hub is restarting: the agent's fence
 * stands, a call it relays waits through the hub being away, or nothing
 * answers on its gateway.
 */
const agentRestarting = async (): Promise<boolean> => {
  const read = await readWithin(5000, async (signal) => {
    const said = await (
      await fetch(harnessMcpUrl("/restart"), { signal })
    ).json();
    return (
      fieldOf(said, "fenced") === true || fieldOf(said, "hubAway") === true
    );
  }).catch(() => undefined);
  return read?.kind !== "answered" || read.value;
};

export async function callDelegationTool(
  instanceId: string,
  name: string,
  args: unknown,
  credential?: string,
  /** The harness's own id for this call (pi's `toolCallId`): the hub runs a keyed tool once per id (hub call-keys.ts). */
  callId?: string
) {
  // A long call (workspace creation, continuation, checks, image generation)
  // may take minutes without a response byte: it runs to CawCo's one
  // long-call wall clock, as it does from Claude Code and OpenCode, with
  // Bun's idle fetch timeout off. Any other call is quick.
  const long = runsLong(name);
  const ms = long ? LONG_CALL_WALL_MS : 30_000;
  // The call's one key, however often it goes ({@link throughAgentRestart}).
  const key = crypto.randomUUID();
  const since = Date.now();
  const attempt = () =>
    readWithin(ms, async (signal) => {
      const result = unwrap(
        await hubClient(
          harnessMcpUrl(""),
          (url, init) =>
            throughAgentRestart(
              String(url),
              { ...init, signal, ...(long ? { timeout: false } : {}) },
              key
            ),
          credential
            ? { headers: { Authorization: `Bearer ${credential}` } }
            : {}
        )
          .api.delegation.call({ instanceId })
          .post({
            name,
            arguments: args,
            ...(callId ? { callKey: `pi:${callId}` } : {}),
          }),
        // A refusal says why in its body (a restarting agent: not started, retry), and the model reads it.
        (refusal) => {
          const why = refusalText(refusal);
          return new Error(
            `CawCo tool ${name}: HTTP ${refusal.status}${why ? `: ${why}` : ""}`
          );
        }
      );
      // The hub's answer is its content: words, and a picture beside them,
      // and the mark of a call that ends the turn (hub mcp-tool.ts).
      if (result.isError) {
        throw new Error(
          result.content
            .map((part) => (part.type === "text" ? part.text : ""))
            .join("\n")
        );
      }
      // pi ends the turn after a tool batch whose every result says
      // `terminate` (core no-reply.ts END_TURN_META).
      return {
        // pi takes words and pictures only.
        content: result.content.flatMap((part): PiContent[] => {
          if (part.type === "text") {
            return [{ type: "text" as const, text: part.text }];
          }
          if (part.type === "image") {
            return [
              {
                type: "image" as const,
                data: part.data,
                mimeType: part.mimeType,
              },
            ];
          }
          return [];
        }),
        details: {},
        ...(result._meta?.[END_TURN_META] === true ? { terminate: true } : {}),
      };
    });
  let read = await attempt();
  // A call the gateway held behind its agent's restart (mcp-oauth.ts) is not
  // the hub's slowness: while the agent is still restarting, it goes again
  // under its one key, which runs it once whether or not it had started.
  while (
    read.kind === "unanswered" &&
    Date.now() - since < RESTART_HOLD_MS &&
    (await agentRestarting())
  ) {
    read = await attempt();
  }
  switch (read.kind) {
    case "answered":
      return read.value;
    case "unanswered":
      throw new Error(
        `CawCo tool ${name}: the hub did not answer within ${ms / 1000} s`
      );
    default:
      unhandled("read", read);
  }
}
