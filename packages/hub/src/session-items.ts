/**
 * Who owns a pull request, a merge request or an issue (core
 * session-items.ts): the session that opened it, or took it over once no
 * open session answered for it (take-over.ts). Recorded on that session
 * (db session-items.ts) whichever way it came to it, under the project its
 * records live in (records-project.ts), so that project's poll of the forge
 * follows it. What a session opens is read here:
 *
 * - `git_post` (session-calls.ts), what the machine answered it made;
 * - a connection's tool that opens one (connections.ts `wrote`, core
 *   `toolOpens`), the one item its answer says it made;
 * - a forge's CLI in the session's shell (core `shellOpens`), read off
 *   the session's stream as fleet watch reads it: the call is kept until its
 *   result comes, and each item the result names is the session's.
 *
 * A comment the session writes from its shell (core `shellComments`) is
 * read off the same stream and recorded as its write (writes.ts), as
 * `git_post`'s and a connection's are, so it never comes back to it.
 *
 * An item no session opened or took over is nobody's, and nothing
 * follows it for them. The requests opened before the hub recorded this are
 * recorded once from each machine's transcripts, each by the call that
 * opened it, any of the three ways (pull-owners-backfill.ts).
 */

import { isRecord } from "@cawco/core/is-record";
import { isOneOf } from "@cawco/core/one-of";
import type { InstanceRow } from "@cawco/core/protocol";
import {
  backgroundRunOf,
  commentUrlsIn,
  OPENED_KINDS,
  type OpenedKind,
  type OpenedVia,
  type OwnedVia,
  openedByTool,
  openedUrlsIn,
  shellComments,
  shellOpens,
  toolOpens,
} from "@cawco/core/session-items";
import {
  callsSaid,
  type NeutralMessage,
  type NeutralToolUse,
} from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import { itemOfUrl } from "@cawco/providers/registry";
import type { DbShape } from "./db";
import { recordsProjectOf } from "./records-project";

export interface SessionItemsDeps {
  /** A comment the session wrote from its shell, at `url`: recorded as its write (writes.ts). */
  readonly commented: (row: InstanceRow, url: string) => void;
  readonly db: Pick<DbShape, "getInstancesByIds" | "sessionItems" | "workItem">;
}

/** A tool result's text parts, whatever shape the harness gave them. */
const resultParts = (content: unknown): string[] => {
  if (typeof content === "string") {
    return [content];
  }
  return Array.isArray(content)
    ? content.map((part: unknown) =>
        part && typeof part === "object" && "text" in part
          ? String(part.text)
          : ""
      )
    : [];
};

/** A tool result's words, its parts joined. */
export const resultText = (content: unknown): string =>
  resultParts(content).join("\n");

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
 * Every name CawCo's tool that opens one has had, oldest first. The ownership
 * backfill reads transcripts recorded before the rename to `git_post`, and
 * their calls still say `forge_post`, so the reader recognises both. A
 * harness prefixes an MCP server's tool (`mcp__cawco__git_post`,
 * `cawco_git_post`).
 */
const GIT_POST_NAMES = ["forge_post", "git_post"] as const;
const GIT_POST = new RegExp(`(?:^|_)(?:${GIT_POST_NAMES.join("|")})$`, "u");

/** A call read for what it writes: when it was made, ms (null when its harness did not say), what it was called with (a shell's command, a tool's input), the way, the kinds it opens, and whether it writes a comment. */
interface WritingCall {
  at: number | null;
  comments: boolean;
  given: unknown;
  opens: readonly OpenedKind[];
  via: OpenedVia;
}

/** What a call's result says the session did: opened an item, or commented on one, at `url`, by a call made at `at`, ms (null when its harness did not say). */
export interface SessionWrote {
  act: "commented" | "opened";
  at: number | null;
  url: string;
  via: OpenedVia;
}

/** The kind a `git_post` opens, by its input's `kind` (delegation-tools.ts `forgeWriteOf`); none for a comment. */
const gitPostOpens = (input: unknown): OpenedKind[] => {
  const kind = isRecord(input) ? input.kind : undefined;
  if (kind === "pull_request") {
    return ["pr"];
  }
  return kind === "issue" ? ["issue"] : [];
};

/**
 * What a call writes and the way, by its name and input: a forge CLI's
 * create or comment in a shell, `git_post` asked for a pull request or an
 * issue, or a tool that opens one (core `toolOpens`); undefined for a call
 * that does none. A comment made any way but the shell's is recorded where
 * the hub makes or relays it.
 */
const writingOf = (
  name: string,
  input: unknown,
  at: number | null
): WritingCall | undefined => {
  const command = commandOf(input);
  const shell: WritingCall = {
    at,
    comments: shellComments(command),
    given: command,
    opens: shellOpens(command),
    via: "shell",
  };
  if (shell.comments || shell.opens.length > 0) {
    return shell;
  }
  const posts = GIT_POST.test(name);
  const opens = posts ? gitPostOpens(input) : toolOpens(name, input);
  return opens.length > 0
    ? {
        at,
        comments: false,
        given: input,
        opens,
        via: posts ? "git_post" : "connection",
      }
    : undefined;
};

/**
 * A reader of one session's frames, in the order it said them: a call that
 * opens an item or comments on one, by one of the `ways` it reads, is kept
 * by its id; its result names what the session wrote, each with the way: a
 * shell's even when the call failed after its create printed, any other
 * way's only when it did not fail. A shell call the harness ran in the
 * background answers with the run's id alone, and the later call that reads
 * the run's output (naming that id) is read as the opening call. Answers each frame's. The live stream reads a session's
 * shell with one ({@link createSessionPulls} `observe`; a `git_post` and a
 * connection's create are recorded where the hub makes or relays them), and
 * the backfill reads a stored transcript's every way with another
 * (pull-owners-backfill.ts), so both read a call alike.
 */
export const itemReader = (ways: ReadonlySet<OpenedVia>) => {
  /** The calls that write, by their tool_use id, until their result comes. */
  const writing = new Map<string, WritingCall>();
  /**
   * The writing calls the harness ran in the background, by the id it gave
   * the run: what the run printed comes back in the result of a later call
   * that names that id, read then as the writing call's own.
   */
  const background = new Map<string, WritingCall>();
  /** The call whose background run a call reads, when its input names one. */
  const readsBackground = (input: unknown): WritingCall | undefined => {
    if (background.size === 0) {
      return;
    }
    const words = String(JSON.stringify(input));
    for (const [run, call] of background) {
      if (words.includes(run)) {
        return call;
      }
    }
  };
  /** Each call a frame says that writes, or reads a kept background run's output, kept by its id; one a hook changed is read as changed. */
  const keepCalls = (
    calls: readonly NeutralToolUse[],
    at: number | null
  ): void => {
    for (const { id, input, name } of calls) {
      const writes = writingOf(name, input, at);
      const call =
        writes && ways.has(writes.via) ? writes : readsBackground(input);
      if (call) {
        writing.set(id, call);
      } else {
        writing.delete(id);
      }
    }
  };
  /** A result block of a kept call: what it says the session wrote, or none (a background run it started is kept). */
  const readResult = (block: unknown): SessionWrote[] => {
    const result = toolResultOf(block);
    const call = result ? writing.get(result.id) : undefined;
    if (!(result && call)) {
      return [];
    }
    writing.delete(result.id);
    const { at, via } = call;
    // A shell's failed result is read too: its create printed the item
    // before a later command in the call failed (core `openedUrlsIn`).
    // Any other way's failure opened nothing.
    if (result.error && via !== "shell") {
      return [];
    }
    const text = resultText(result.content);
    const run = backgroundRunOf(text);
    if (run) {
      background.set(run, call);
      return [];
    }
    if (via !== "shell") {
      const url = openedByTool(
        resultParts(result.content),
        call.given,
        call.opens
      );
      return url ? [{ act: "opened", at, url, via }] : [];
    }
    const command = String(call.given);
    return [
      ...openedUrlsIn(text, call.opens, command).map((url): SessionWrote => ({
        act: "opened",
        at,
        url,
        via,
      })),
      ...(call.comments ? commentUrlsIn(text, command) : []).map(
        (url): SessionWrote => ({ act: "commented", at, url, via })
      ),
    ];
  };
  const read = (message: NeutralMessage): SessionWrote[] => {
    const calls = callsSaid(message);
    if (calls.length > 0) {
      keepCalls(
        calls,
        frameAt("timestamp" in message ? message.timestamp : undefined)
      );
      return [];
    }
    return message.type === "user" &&
      writing.size > 0 &&
      Array.isArray(message.message.content)
      ? message.message.content.flatMap(readResult)
      : [];
  };
  return {
    read,
    /** Whether a call it kept still waits on its result, or a background run it kept on its output. */
    waiting: () => writing.size > 0 || background.size > 0,
  };
};

/** When a frame says it was written, ms; null when it does not say. */
const frameAt = (timestamp: string | undefined): number | null => {
  const at = Date.parse(timestamp ?? "");
  return Number.isNaN(at) ? null : at;
};

/** What the live stream reads: the shell's writes, which only its stream shows. */
const STREAM_WAYS: ReadonlySet<OpenedVia> = new Set(["shell"]);

export const createSessionItems = ({ commented, db }: SessionItemsDeps) => {
  /** Each session's reader while a call it kept waits on its result. */
  const readers = new Map<string, ReturnType<typeof itemReader>>();

  /**
   * `instanceId` owns the item at `url`: recorded on it, under the
   * project its records live in, its own since `at` (now, unless told): what happens on it
   * from then is told to it. Answers whether it is new to the session;
   * a URL that names no request or issue, or no session, records
   * nothing.
   */
  const own = (
    instanceId: string,
    url: string,
    via: OwnedVia,
    at = Date.now()
  ): boolean => {
    const ref = itemOfUrl(url);
    const [row] = db.getInstancesByIds([instanceId]);
    if (!(ref && isOneOf(OPENED_KINDS, ref.kind) && row)) {
      return false;
    }
    const made = db.sessionItems.own({
      // A machine whose clock runs ahead opened it no later than now.
      at: new Date(Math.min(at, Date.now())),
      instanceId,
      projectId: recordsProjectOf(db, row),
      ref,
      via,
    });
    if (made) {
      console.log(
        `[session-items] ${shortId(instanceId)} owns ${ref.url} (${via})`
      );
    }
    return made;
  };

  /** What a connection's `tool`, called with `input`, opened: the item its `answer`, by its parts, says it made is `actor`'s. */
  const ownAnswered = (
    actor: Pick<InstanceRow, "id">,
    {
      answer,
      input,
      tool,
    }: { answer: readonly string[]; input: unknown; tool: string }
  ): void => {
    const url = openedByTool(answer, input, toolOpens(tool, input));
    if (url) {
      own(actor.id, url, "connection");
    }
  };

  /**
   * A frame of a session's stream (agent-socket turn-flow.ts `observers`),
   * read by the session's {@link itemReader}: each item it says the session
   * opened the session now owns, and each comment it wrote is its write.
   */
  const observe = (instanceId: string, message: NeutralMessage): void => {
    const reader = readers.get(instanceId) ?? itemReader(STREAM_WAYS);
    for (const { act, at, url, via } of reader.read(message)) {
      if (act === "opened") {
        // The call's own time: its result can come long after it opened the
        // item (a command that waits on the checks, a hub that was down).
        own(instanceId, url, via, at ?? undefined);
        continue;
      }
      const [row] = db.getInstancesByIds([instanceId]);
      if (row) {
        commented(row, url);
      }
    }
    if (reader.waiting()) {
      readers.set(instanceId, reader);
    } else {
      readers.delete(instanceId);
    }
  };

  return { observe, own, ownAnswered };
};

export type SessionItems = ReturnType<typeof createSessionItems>;
