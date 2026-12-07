/**
 * Who owns a pull or merge request (core session-pulls.ts): the session
 * that opened it. Recorded on that session (db session-pulls.ts) whichever
 * way it was opened, under the project its records live in
 * (records-project.ts), so that project's poll of the forge follows it:
 *
 * - `forge_post`'s `change-request.open` (session-calls.ts), what the
 *   machine answered it made;
 * - a connection's tool whose name says it creates one (connections.ts
 *   `wrote`, core `createsPull`), each request its answer names;
 * - a forge's CLI in the session's shell (core `shellOpensPull`), read off
 *   the session's stream as fleet watch reads it: the call is kept until its
 *   result comes, and each request the result names is the session's.
 *
 * A request nobody opened through a session is nobody's, and nothing
 * follows it.
 */
import type { InstanceRow } from "@cawco/core/protocol";
import type { NeutralMessage } from "@cawco/core/session-messages";
import {
  type PullVia,
  pullUrlsIn,
  shellOpensPull,
} from "@cawco/core/session-pulls";
import { shortId } from "@cawco/core/short-id";
import { itemOfUrl } from "@cawco/providers/registry";
import type { DbShape } from "./db";
import { recordsProjectOf } from "./records-project";

export interface SessionPullsDeps {
  readonly db: Pick<DbShape, "getInstancesByIds" | "sessionPulls" | "workItem">;
}

/** A tool result's words, whatever shape the harness gave them. */
const resultText = (content: unknown): string => {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part: unknown) =>
        part && typeof part === "object" && "text" in part
          ? String(part.text)
          : ""
      )
      .join("\n");
  }
  return "";
};

/** A tool result block's call id, words and whether it failed; undefined for any other block. */
const toolResultOf = (
  block: unknown
): { content: unknown; error: boolean; id: string } | undefined => {
  if (!(block && typeof block === "object")) {
    return;
  }
  const type: unknown = Reflect.get(block, "type");
  const id: unknown = Reflect.get(block, "tool_use_id");
  return type === "tool_result" && typeof id === "string"
    ? {
        id,
        content: Reflect.get(block, "content"),
        error: Reflect.get(block, "is_error") === true,
      }
    : undefined;
};

/** A shell call's command, as each harness names its field; "" for any other call. */
const commandOf = (input: unknown): string => {
  if (!(input && typeof input === "object")) {
    return "";
  }
  for (const field of ["command", "cmd"]) {
    const value: unknown = Reflect.get(input, field);
    if (typeof value === "string") {
      return value;
    }
    if (Array.isArray(value)) {
      return value.filter((one) => typeof one === "string").join(" ");
    }
  }
  return "";
};

export const createSessionPulls = ({ db }: SessionPullsDeps) => {
  /** Each session's shell calls that open a request, by their tool_use id, until their result comes. */
  const opening = new Map<string, Set<string>>();

  /**
   * `instanceId` owns the request at `url`: recorded on it, under the
   * project its records live in. Answers the request's own URL and whether
   * it is new to the session; undefined for a URL that names no pull or
   * merge request, or no session.
   */
  const own = (
    instanceId: string,
    url: string,
    via: PullVia
  ): { made: boolean; url: string } | undefined => {
    const ref = itemOfUrl(url);
    const [row] = db.getInstancesByIds([instanceId]);
    if (!(ref?.kind === "pr" && row)) {
      return;
    }
    const made = db.sessionPulls.own({
      instanceId,
      projectId: recordsProjectOf(db, row),
      ref,
      via,
    });
    if (made) {
      console.log(
        `[session-pulls] ${shortId(instanceId)} owns ${ref.url} (${via})`
      );
    }
    return { made, url: ref.url };
  };

  /** Each request a text names, owned by `actor` (a connection's answer, a shell call's output). */
  const ownNamed = (
    actor: Pick<InstanceRow, "id">,
    text: string,
    via: PullVia
  ) => {
    for (const url of pullUrlsIn(text)) {
      own(actor.id, url, via);
    }
  };

  /** An assistant frame's shell calls that open a request, kept by their id. */
  const observeCalls = (
    instanceId: string,
    message: NeutralMessage & { type: "assistant" }
  ): void => {
    for (const block of message.message.content) {
      if (block.type === "tool_use" && shellOpensPull(commandOf(block.input))) {
        const calls = opening.get(instanceId) ?? new Set<string>();
        opening.set(instanceId, calls.add(block.id));
      }
    }
  };

  /** A user frame's results of kept calls: each that did not fail names requests the session now owns. */
  const observeResults = (
    instanceId: string,
    calls: Set<string>,
    content: readonly unknown[]
  ): void => {
    for (const block of content) {
      const result = toolResultOf(block);
      if (result && calls.delete(result.id) && !result.error) {
        ownNamed({ id: instanceId }, resultText(result.content), "shell");
      }
    }
    if (calls.size === 0) {
      opening.delete(instanceId);
    }
  };

  /**
   * A frame of a session's stream (agent-socket turn-flow.ts `observers`):
   * a shell call that opens a request is kept by its id; its result, when
   * it did not fail, names the requests the session now owns.
   */
  const observe = (instanceId: string, message: NeutralMessage): void => {
    if (message.type === "assistant") {
      observeCalls(instanceId, message);
      return;
    }
    const calls = opening.get(instanceId);
    if (
      message.type === "user" &&
      calls &&
      Array.isArray(message.message.content)
    ) {
      observeResults(instanceId, calls, message.message.content);
    }
  };

  return { observe, own, ownNamed };
};

export type SessionPulls = ReturnType<typeof createSessionPulls>;
