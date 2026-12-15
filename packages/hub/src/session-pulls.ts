/**
 * Who owns a pull or merge request (core session-pulls.ts): the session
 * that opened it. Recorded on that session (db session-pulls.ts) whichever
 * way it was opened, under the project its records live in
 * (records-project.ts), so that project's poll of the forge follows it:
 *
 * - `git_post`'s `change-request.open` (session-calls.ts), what the
 *   machine answered it made;
 * - a connection's tool whose name says it creates one (connections.ts
 *   `wrote`, core `createsPull`), each request its answer names;
 * - a forge's CLI in the session's shell (core `shellOpensPull`), read off
 *   the session's stream as fleet watch reads it: the call is kept until its
 *   result comes, and each request the result names is the session's.
 *
 * A request nobody opened through a session is nobody's, and nothing
 * follows it. Those opened before the hub recorded this are recorded once
 * from each machine's transcripts, each by the call that opened it, any of
 * the three ways (pull-owners-backfill.ts).
 */

import { isRecord } from "@cawco/core/is-record";
import type { InstanceRow } from "@cawco/core/protocol";
import type {
  NeutralAssistantMessage,
  NeutralMessage,
} from "@cawco/core/session-messages";
import {
  backgroundRunOf,
  createsPull,
  openedPullUrlsIn,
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
export const resultText = (content: unknown): string => {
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
export const toolResultOf = (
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
export const commandOf = (input: unknown): string => {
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
 * Every name CawCo's pull-opening tool has had, oldest first. The ownership
 * backfill reads transcripts recorded before the rename to `git_post`, and
 * their calls still say `forge_post`, so the reader recognises both. A
 * harness prefixes an MCP server's tool (`mcp__cawco__git_post`,
 * `cawco_git_post`).
 */
const GIT_POST_NAMES = ["forge_post", "git_post"] as const;
const GIT_POST = new RegExp(`(?:^|_)(?:${GIT_POST_NAMES.join("|")})$`, "u");

/**
 * The way a call opens a pull or merge request, by its name and input:
 * a forge CLI's create in a shell, `git_post` asked for a pull request
 * (delegation-tools.ts `forgeWriteOf`), or a tool whose name says it
 * creates one (core `createsPull`); undefined for a call that opens none.
 */
const opensVia = (name: string, input: unknown): PullVia | undefined => {
  if (shellOpensPull(commandOf(input))) {
    return "shell";
  }
  if (GIT_POST.test(name)) {
    return isRecord(input) && input.kind === "pull_request"
      ? "git_post"
      : undefined;
  }
  return createsPull(name) ? "connection" : undefined;
};

/**
 * A reader of one session's frames, in the order it said them: a call that
 * opens a request, by one of the `ways` it reads, is kept by its id; its
 * result names the requests the session opened, each with the way: a
 * shell's even when the call failed after its create printed, any other
 * way's only when it did not fail. A shell call the harness ran in the
 * background answers with the run's id alone, and the later call that reads
 * the run's output (naming that id) is read as the opening call. Answers each frame's. The live stream reads a session's
 * shell with one ({@link createSessionPulls} `observe`; a `git_post` and a
 * connection's create are recorded where the hub makes or relays them), and
 * the backfill reads a stored transcript's every way with another
 * (pull-owners-backfill.ts), so both read a call alike.
 */
export const pullReader = (ways: ReadonlySet<PullVia>) => {
  /** The calls that open a request, by their tool_use id, until their result comes. */
  const opening = new Map<string, PullVia>();
  /**
   * The opening calls the harness ran in the background, by the id it gave
   * the run: what the run printed comes back in the result of a later call
   * that names that id, read then as the opening call's own.
   */
  const background = new Map<string, PullVia>();
  /** The way of the background run a call reads, when its input names one. */
  const readsBackground = (input: unknown): PullVia | undefined => {
    if (background.size === 0) {
      return;
    }
    const words = String(JSON.stringify(input));
    for (const [run, via] of background) {
      if (words.includes(run)) {
        return via;
      }
    }
  };
  /** An assistant frame's calls: each that opens a request, or reads a kept background run's output, kept by its id. */
  const keepCalls = (message: NeutralAssistantMessage): void => {
    for (const block of message.message.content) {
      if (block.type !== "tool_use") {
        continue;
      }
      const opens = opensVia(block.name, block.input);
      const via =
        opens && ways.has(opens) ? opens : readsBackground(block.input);
      if (via) {
        opening.set(block.id, via);
      }
    }
  };
  /** A result block of a kept call: the requests it names, or none (a background run it started is kept). */
  const readResult = (block: unknown): { url: string; via: PullVia }[] => {
    const result = toolResultOf(block);
    const via = result ? opening.get(result.id) : undefined;
    if (!(result && via)) {
      return [];
    }
    opening.delete(result.id);
    // A shell's failed result is read too: its create printed the request
    // before a later command in the call failed (core `openedPullUrlsIn`).
    // Any other way's failure opened nothing.
    if (result.error && via !== "shell") {
      return [];
    }
    const text = resultText(result.content);
    const run = backgroundRunOf(text);
    if (run) {
      background.set(run, via);
      return [];
    }
    return openedPullUrlsIn(text).map((url) => ({ url, via }));
  };
  const read = (message: NeutralMessage): { url: string; via: PullVia }[] => {
    if (message.type === "assistant") {
      keepCalls(message);
      return [];
    }
    return message.type === "user" &&
      opening.size > 0 &&
      Array.isArray(message.message.content)
      ? message.message.content.flatMap(readResult)
      : [];
  };
  return {
    read,
    /** Whether a call it kept still waits on its result, or a background run it kept on its output. */
    waiting: () => opening.size > 0 || background.size > 0,
  };
};

/** What the live stream reads: the shell's opens, which only its stream shows. */
const STREAM_WAYS: ReadonlySet<PullVia> = new Set(["shell"]);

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
    const reader = readers.get(instanceId) ?? pullReader(STREAM_WAYS);
    for (const { url, via } of reader.read(message)) {
      own(instanceId, url, via);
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
