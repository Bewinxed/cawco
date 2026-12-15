/**
 * The commits a session's shell made (core session-commits.ts), recorded on
 * the session as its stream says them, the way its pull requests are
 * (session-pulls.ts `observe`): a shell call that commits is kept by its id
 * until its result comes, and each commit git prints in the result is the
 * session's. One told to print nothing is known by its call, which fails
 * when there was nothing to commit. A push in the same way marks the
 * session's commits not pushed yet with the branch git says it updated. The
 * person's return tells them (return-recap.ts).
 */

import {
  commitsIn,
  commitsQuietly,
  pushedIn,
  quietSubject,
  shellCommits,
  shellPushes,
} from "@cawco/core/session-commits";
import type {
  NeutralAssistantMessage,
  NeutralMessage,
} from "@cawco/core/session-messages";
import type { DbShape } from "./db";
import { commandOf, resultText, toolResultOf } from "./session-pulls";

export interface SessionCommitsDeps {
  readonly db: Pick<DbShape, "returnRecap">;
}

export const createSessionCommits = ({ db }: SessionCommitsDeps) => {
  /** Each session's shell calls that commit or push, by their tool_use id, until their result comes. */
  const committing = new Map<string, Map<string, string>>();

  /** A result of a kept call: each commit it names is the session's. */
  const readResult = (instanceId: string, block: unknown): void => {
    const calls = committing.get(instanceId);
    const result = toolResultOf(block);
    const command = result ? calls?.get(result.id) : undefined;
    if (!(calls && result && command)) {
      return;
    }
    calls.delete(result.id);
    if (calls.size === 0) {
      committing.delete(instanceId);
    }
    // A failed call's result is read too: git printed the commit before a
    // later command in the call failed.
    const printed = commitsIn(resultText(result.content)).map((one) => ({
      commit: one.sha,
      subject: one.subject || null,
      files: one.stat?.files ?? null,
      added: one.stat?.added ?? null,
      removed: one.stat?.removed ?? null,
    }));
    const made =
      printed.length === 0 && !result.error && commitsQuietly(command)
        ? [
            {
              commit: result.id,
              subject: quietSubject(command),
              files: null,
              added: null,
              removed: null,
            },
          ]
        : printed;
    const at = new Date();
    for (const one of shellCommits(command) ? made : []) {
      db.returnRecap.noteCommit({ instanceId, ...one, at });
    }
    // A push git printed went where it says; one told to print nothing, or
    // that failed, says nothing the hub can read.
    for (const branch of shellPushes(command)
      ? pushedIn(resultText(result.content))
      : []) {
      db.returnRecap.notePush(instanceId, branch, at);
    }
  };

  /** An assistant frame's shell calls that commit, each kept by its id. */
  const keepCalls = (
    instanceId: string,
    message: NeutralAssistantMessage
  ): void => {
    for (const block of message.message.content) {
      const command = block.type === "tool_use" ? commandOf(block.input) : "";
      if (
        block.type === "tool_use" &&
        (shellCommits(command) || shellPushes(command))
      ) {
        const calls = committing.get(instanceId) ?? new Map<string, string>();
        calls.set(block.id, command);
        committing.set(instanceId, calls);
      }
    }
  };

  return {
    /** A frame of a session's stream (agent-socket turn-flow.ts `observers`). */
    observe(instanceId: string, message: NeutralMessage): void {
      if (message.type === "assistant") {
        keepCalls(instanceId, message);
        return;
      }
      const content = message.type === "user" ? message.message.content : null;
      if (committing.has(instanceId) && Array.isArray(content)) {
        for (const block of content) {
          readResult(instanceId, block);
        }
      }
    },
  };
};

export type SessionCommits = ReturnType<typeof createSessionCommits>;
