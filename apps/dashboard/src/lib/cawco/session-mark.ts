/**
 * What a session's mark (ui/agent-mark) plays for its status: pure
 * mappings, read by marks on pages that hold no fleet (an artifact's own
 * tab draws SessionMark), so nothing here reaches a store.
 */
import type { CawStatus } from "@cawco/core/project-conversation";
import type { AgentMarkState } from "#lib/components/ui/agent-mark/index.js";
import type { MarkStatus } from "./TreeMark.svelte";

/** What a session's AgentMark plays for its status. */
const AGENT_STATE: Record<MarkStatus, AgentMarkState> = {
  live: "working",
  attn: "needs",
  done: "done",
  fail: "failed",
  idle: "idle",
  away: "away",
};

/** The state a session's AgentMark plays for its status. */
export const agentState = (status: MarkStatus): AgentMarkState =>
  AGENT_STATE[status];

/** What Caw's AgentMark plays for a project conversation's status (session-status.ts `cawOf`). */
const CAW_STATE: Record<CawStatus, AgentMarkState> = {
  ready: "idle",
  working: "working",
  "needs-you": "needs",
  idle: "idle",
  done: "done",
  trying: "working",
  loading: "idle",
  reconnecting: "away",
  sleeping: "idle",
  compacted: "idle",
};

/** The state Caw's AgentMark plays for a project conversation's status. */
export const cawState = (status: CawStatus): AgentMarkState =>
  CAW_STATE[status];
