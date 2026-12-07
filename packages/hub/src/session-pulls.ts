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
 * follows it. Those opened before the hub recorded this are recorded once
 * from the write ledger (db pull-owners-ledger.ts) and from each machine's
 * transcripts (pull-owners-backfill.ts).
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

/**
 * A reader of one session's frames, in the order it said them: a shell call
 * that opens a request is kept by its id; its result, when it did not fail,
 * names the requests the session opened. Answers each frame's. The live
 * stream reads a session with one ({@link createSessionPulls} `observe`), and
 * the backfill reads a window of a stored transcript with another
 * (pull-owners-backfill.ts), so both read alike.
 */
export const pullReader = () => {
  /** The shell calls that open a request, by their tool_use id, until their result comes. */
  const opening = new Set<string>();
  const read = (message: NeutralMessage): string[] => {
    if (message.type === "assistant") {
      for (const block of message.message.content) {
        if (
          block.type === "tool_use" &&
          shellOpensPull(commandOf(block.input))
        ) {
          opening.add(block.id);
        }
      }
      return [];
    }
    if (!(
      message.type === "user" &&
      opening.size > 0 &&
      Array.isArray(message.message.content)
    )) {
      return [];
    }
    return message.message.content.flatMap((block: unknown) => {
      const result = toolResultOf(block);
      return result && opening.delete(result.id) && !result.error
        ? pullUrlsIn(resultText(result.content))
        : [];
    });
  };
  return {
    read,
    /** Whether a call it kept still waits on its result. */
    waiting: () => opening.size > 0,
  };
};

export const createSessionPulls = ({ db }: SessionPullsDeps) => {
  /** Each session's reader while a call it kept waits on its result. */
  const readers = new Map<string, ReturnType<typeof pullReader>>();

  /**
   * `instanceId` owns the request at `url`: recorded on it, under the
   * project its records live in. Answers whether it is new to the session;
   * a URL that names no pull or merge request, or no session, records
   * nothing.
   */
  const own = (instanceId: string, url: string, via: PullVia): boolean => {
    const ref = itemOfUrl(url);
    const [row] = db.getInstancesByIds([instanceId]);
    if (!(ref?.kind === "pr" && row)) {
      return false;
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
    return made;
  };

  /** Each request a text names, owned by `actor` (a connection's answer). */
  const ownNamed = (
    actor: Pick<InstanceRow, "id">,
    text: string,
    via: PullVia
  ) => {
    for (const url of pullUrlsIn(text)) {
      own(actor.id, url, via);
    }
  };

  /**
   * A frame of a session's stream (agent-socket turn-flow.ts `observers`),
   * read by the session's {@link pullReader}: each request it names the
   * session now owns.
   */
  const observe = (instanceId: string, message: NeutralMessage): void => {
    const reader = readers.get(instanceId) ?? pullReader();
    for (const url of reader.read(message)) {
      own(instanceId, url, "shell");
    }
    if (reader.waiting()) {
      readers.set(instanceId, reader);
    } else {
      readers.delete(instanceId);
    }
  };

  return { observe, own, ownNamed };
};

export type SessionPulls = ReturnType<typeof createSessionPulls>;
