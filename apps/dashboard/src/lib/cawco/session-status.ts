/**
 * A session's status in the fleet's terms: the one a session's mark draws
 * (SessionMark, its harness's AgentMark playing it: `agentState`) and the
 * word its row is named by. Apart from the mark, which reads no fleet: a
 * page without the fleet store (an artifact's own tab, whose pin card asks
 * in place) draws marks too.
 */

import type { CawStatus } from "@cawco/core/project-conversation";
import { commonWords } from "@cawco/core/words/common";
import { sessionStatusWords } from "@cawco/core/words/session-status";
import type { AgentMarkState } from "#lib/components/ui/agent-mark/index.js";
import { STOPPED_LABEL, STOPPING_LABEL } from "./activity";
import { liveMarkState } from "./find/find-rows";
import type { BoardRow } from "./links";
import { agentState, cawState } from "./session-mark";
import { sessionAnswer, sessionHarness } from "./session-names.svelte";
import { asksStore } from "./stores/asks.svelte";
import { boardStore, isFailed, isStale } from "./stores/board.svelte";
import { projectsStore } from "./stores/projects.svelte";
import type { MarkStatus } from "./TreeMark.svelte";

const STATUS_WORD: Record<MarkStatus, string> = {
  live: sessionStatusWords.live,
  attn: commonWords.needsYou,
  done: sessionStatusWords.done,
  fail: sessionStatusWords.fail,
  idle: sessionStatusWords.idle,
  away: sessionStatusWords.away,
};

/**
 * A session's status word, for its row's accessible name: colour is never
 * the only signal. A session the operator stopped says so, and says
 * "Stopping…" until its machine confirms the process gone; its mark is an
 * ended session's (no dot, no echo), so the word is where it differs.
 */
export function statusWord(
  instance: BoardRow | null | undefined,
  status: MarkStatus
): string {
  if (instance?.status === "stopping") {
    return STOPPING_LABEL;
  }
  if (instance?.stalled) {
    return STALLED_LABEL;
  }
  return instance?.status === "stopped" ? STOPPED_LABEL : STATUS_WORD[status];
}

/** A session stopped at its account's limit, in one status word. */
export const STALLED_LABEL = sessionStatusWords.stalled;

/**
 * A session's status, one rule for every row that draws its mark. `done`:
 * the row is listed as finished, so a session at rest there is done rather
 * than idle.
 */
export function sessionStatus(
  instance: BoardRow | null | undefined,
  done = false
): MarkStatus {
  if (!instance) {
    return "idle";
  }
  if (isFailed(instance)) {
    return "fail";
  }
  // Stopped at its account's limit: no failure, a wait the person can end by
  // moving it, whatever its process is doing.
  if (instance.stalled) {
    return "attn";
  }
  // Its machine is not reporting: whatever it last said is not current.
  if (isStale(instance)) {
    return "away";
  }
  // Something of its conversation waits on you: a top at rest still holds
  // what its delegates put to you (core `shownNeedingYou`).
  const activity = asksStore.activityOf(instance.id);
  if (activity === "blocked") {
    return "attn";
  }
  // At rest with no process: a session put to sleep, or one that stopped
  // (or is stopping: ended, its word says the rest). Listed as finished, it
  // is done.
  if (
    instance.status === "sleeping" ||
    instance.status === "stopping" ||
    instance.status === "stopped"
  ) {
    return done ? "done" : "idle";
  }
  if (activity === "working") {
    return "live";
  }
  return done ? "done" : "idle";
}

/**
 * A project's conversation's mark is Caw at what it is doing: the session
 * its project's row names (`conversationInstanceId`), which the project's
 * events reach. Null for any other session, which is never named Caw.
 */
export const cawOf = (id: string): CawStatus | null => {
  const projectId = boardStore.rowOf(id)?.projectId;
  if (
    !projectId ||
    projectsStore.project(projectId)?.conversationInstanceId !== id
  ) {
    return null;
  }
  const activity = asksStore.activityOf(id);
  if (activity === "blocked") {
    return "needs-you";
  }
  return activity === "working" ? "working" : "ready";
};

/**
 * What a session's mark (SessionMark) draws, read from the fleet by its id:
 * its harness, its status (`sessionStatus`; `done` as there) and, for a
 * project conversation, Caw at what he is doing.
 */
export const sessionMarkOf = (
  id: string,
  done = false
): { agent: string | null; status: MarkStatus; caw: CawStatus | null } => ({
  agent: sessionHarness(id),
  status: sessionStatus(boardStore.instanceIndex.byId.get(id), done),
  caw: cawOf(id),
});

/**
 * A session's live mark, read from the fleet by its id: its harness and
 * what its mark plays; Caw at what he is doing for a project conversation;
 * for a session the board does not hold, the hub's answer for it.
 */
export function sessionAgentMark(id: string): {
  agent: string | null;
  state: AgentMarkState;
} {
  const caw = cawOf(id);
  if (caw) {
    return { agent: "caw", state: cawState(caw) };
  }
  const row = boardStore.instanceIndex.byId.get(id);
  const answer = row ? undefined : sessionAnswer(id);
  if (answer) {
    return { agent: answer.harness, state: liveMarkState(answer.state) };
  }
  return { agent: sessionHarness(id), state: agentState(sessionStatus(row)) };
}
