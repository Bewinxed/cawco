/**
 * One `cawco` MCP server, a toolset per role (Projects spec §5.3, D7). The
 * credential a request carries names a session's row, and the row its role
 * ({@link roleOf}); only that role's tools are listed, and a call to any other
 * is refused by name. OpenCode's discovery is shared by every session of a
 * server, so it may list the superset; the call itself is where the role
 * holds. Within a role a session's own context still narrows what it gets
 * (a leaf gets no spawning tools, only a work item gets `finish_item`).
 *
 * - **worker**: a session you or another session started. Everything, fleet settings included
 *   (an `admin_*_write` is your ask, run once you approve it, asks.ts;
 *   in Full Send it runs at once).
 * - **delegate**: a delegated session or work item: the session tools, reads
 *   of its project's tasks, folder, its own task's to-dos and its words (its
 *   description and acceptance); filing tasks
 *   and changing fleet settings go to its parent through handoff. One that
 *   orchestrates ({@link orchestrates}, a coordinator among them) also
 *   changes, comments on and starts attempts at any of its project's tasks
 *   ({@link ORCHESTRATOR_TASKS}).
 * - **overseer**: fleet watch's run on a stuck session (fleet-watch.ts), a
 *   fresh session the trigger router starts (triggers.ts): it reads the
 *   fleet and the session's task, and decides once with `triage_decide`
 *   (steer the session with words, interrupt, stop, tell you, or leave it),
 *   which the hub carries out. Nothing else: no tool that messages a
 *   session; the hub's steer is the one word it sends.
 * - **web-facing**: a session that reads the outside world: it finishes its
 *   work and tells you, with no posting, spawning or admin tools.
 * - **trimmer**: a run of the unused skills and servers routine
 *   (unused-trim.ts): it reads the count (`calls_by_role`), puts the hub's
 *   trimmed sets to you once with `trim_propose`, and finishes. No edit,
 *   shell or web tools in its harness either (caw.ts `fencedSpawn`).
 *
 * A session's scope is its folder and, when its row has a `projectId`, its
 * project. A project's own tools ({@link PROJECT_TOOLS}: its views, its
 * folder on the hub, its Setup's steps and settings, a routine run's answer,
 * its rules) follow that scope, never the folder: a worker in a project
 * has them wherever it works. A role with a closed list (delegate, overseer,
 * web-facing, trimmer) has only its list. The session a project's events
 * reach is a worker like any other; the project's row points at it.
 *
 * Every session that works (the worker, the delegate) searches what was
 * said and made with `find` (find-tool.ts), the dashboard's Find.
 *
 * A session that talks with the person can end a turn with no reply
 * (`no_reply_needed`, {@link talksWithPerson}): the one way Claude Code takes
 * a turn with no text. A work item ends on finish_item instead, and triage
 * on its decision. Only such a session writes the person the note they read
 * on their return (`set_away_note`, away-notes.ts): a work item's news is its
 * report, which its parent says.
 *
 * Memory (§5.4): the worker and the delegate change one of the project's
 * rules at the person's word (`memory_rule`: remove, reword, add).
 */

import { AWAY_NOTE_TOOL } from "@cawco/core/away-note";
import {
  type SessionRole,
  SPAWNING_TOOLS,
  startsAny,
} from "@cawco/core/delegate-types";
import type { MemoryRole } from "@cawco/core/fleet";
import { NO_REPLY_TOOL } from "@cawco/core/no-reply";
import type { InstanceRow } from "@cawco/core/protocol";
import { ORCHESTRATE } from "@cawco/core/session-control";
import { ARTIFACT_TOOLS } from "./artifacts/tools";
import type { TASK_TOOL_NAMES } from "./task-tool-names";

/**
 * The role a session's row runs in: the one its spawn named, else derived
 * from what it is. Delegated work (a work item) is a delegate; a session another session started with `start_session` has a
 * parent and is still a worker, as one a person started is.
 */
export const roleOf = (row: InstanceRow): SessionRole => {
  if (row.role) {
    return row.role;
  }
  return row.workItemId || !startsAny(row.mayStart) ? "delegate" : "worker";
};

/**
 * What a session that only reads, reports and finishes always has: its open
 * items too, which every compaction lists after its summary (open-items.ts),
 * `ask`, its one way to ask the person a question (asks.ts), and
 * `reach_ask`, its one way to ask its parent for another agent's work.
 */
const CORE = [
  "handoff",
  "ask",
  // Its parent asked for reach into another agent's work (reach-calls.ts).
  "reach_ask",
  "set_title",
  "open_items",
] as const;

/**
 * Asking the person to take over the session's browser for a sign-in, a
 * code or a payment (browser-tools.ts): every role that drives a browser.
 */
const BROWSER = ["browser_ask"] as const;

/**
 * Asking the person to sign in to one of the fleet's MCP servers
 * (connect-asks.ts): every role that may need a service's tools.
 */
const CONNECT = ["connect_ask"] as const;

/** The task tools every role but the worker's is limited to. */
const TASK_READ = [
  "task_read",
  "todo_write",
  "task_comment",
] as const satisfies readonly (typeof TASK_TOOL_NAMES)[number][];

/**
 * The project's own tools caw.ts answers: its views and how one is
 * written, its folder on the hub, its Setup's steps and its first name.
 * caw.ts's `tools` lists no other (its `CawToolName`), and the hub routes
 * these names to it (delegation-mcp.ts `groups`).
 */
const CAW_PROJECT_TOOLS = [
  "view_draft",
  "view_query",
  "view_guide",
  "folder_read",
  "folder_write",
  "project_setup",
  "project_name",
] as const;

/** The tools caw.ts answers (its `tools`). */
export const CAW_TOOLS = CAW_PROJECT_TOOLS;

/** A tool caw.ts may list: one the hub routes to it and scopes to a project. */
export type CawToolName = (typeof CAW_TOOLS)[number];

/**
 * A project's own tools: caw.ts's and its settings (project-settings.ts).
 * Listed by scope ({@link allows}).
 */
const PROJECT_TOOLS: ReadonlySet<string> = new Set([
  ...CAW_PROJECT_TOOLS,
  "project_settings",
]);

/** Fleet watch's triage decision (fleet-watch.ts), the overseer's alone. */
export const TRIAGE_TOOLS = ["triage_decide"] as const;

/** A trim run's own (unused-trim.ts): never a worker's. */
const TRIMMER_OWN = ["trim_propose"] as const;

/**
 * The task tools a delegate lists only when it orchestrates
 * ({@link orchestrates}): it starts and retries attempts that report to it
 * (dispatch.ts `parentProblem`). With them its task_update, todo_write and
 * task_comment name any task ({@link changesAnyTask}).
 */
const ORCHESTRATOR_TASKS = [
  "task_start",
  "task_retry",
] as const satisfies readonly (typeof TASK_TOOL_NAMES)[number][];
const ORCHESTRATORS_ONLY: ReadonlySet<string> = new Set(ORCHESTRATOR_TASKS);

/** The session tools a delegate keeps from the worker's set. */
const DELEGATE_SESSION = [
  "generate_image",
  // An issue, a pull or merge request or a comment on any forge, as its
  // machine's sign-in there (writes.ts): what gh did inside a workspace.
  "git_post",
  // One no open session answers for, made its own (take-over.ts).
  "git_take_over",
  "list_delegate_types",
  "list_sessions",
  "finish_item",
  "show_image",
  // Every tool that starts, steers or ends another session but pausing a
  // machine, which stops every turn on it: an orchestrator's alone.
  ...[...SPAWNING_TOOLS].filter((tool) => tool !== "machine_pause"),
  ...ARTIFACT_TOOLS,
] as const;

/**
 * Each closed role's tools, by name; the worker's is every tool there is
 * but {@link NOT_THE_WORKERS} ({@link allows}).
 */
const TOOLS: Record<Exclude<SessionRole, "worker">, ReadonlySet<string>> = {
  delegate: new Set([
    ...CORE,
    ...BROWSER,
    ...CONNECT,
    ...DELEGATE_SESSION,
    ...TASK_READ,
    // An attempt at a task hands in its result (task-tools.ts).
    "task_result",
    // Its own task's description and acceptance; one that orchestrates, any task whole (task-tools.ts `ownTaskUpdate`).
    "task_update",
    ...ORCHESTRATOR_TASKS,
    // One of the project's rules changed at the person's word.
    "memory_rule",
    // Anything said or made, as the dashboard's Find finds it (find-tool.ts).
    "find",
    // Its own project's folder, read only (caw.ts): what an earlier delegate
    // handed in, from any machine.
    "folder_read",
    // The project's design system, the builder's one way to write it
    // (design-system.ts), and a check's verifier's verdict, refused to any
    // session that is not one (design-verify.ts, acceptance-check.ts).
    "design_write",
    "design_verdict",
    "acceptance_verdict",
    // A CawCo tool's trouble, reported to CawCo while the person allows it
    // (usability-feedback.ts). Not a web-facing session's: what it reads is
    // the web's, and the issue is public.
    "usability_feedback",
  ]),
  // Fleet watch's run reads the fleet and the project's folder; a missing
  // skill or MCP server it proposes is an admin write, the person's ask.
  overseer: new Set([
    ...TRIAGE_TOOLS,
    // Its name, once it knows what the stuck session is about.
    "set_title",
    "task_read",
    "list_sessions",
    "find",
    "folder_read",
    "admin_skills_write",
    "admin_mcp_servers_write",
  ]),
  "web-facing": new Set([
    ...CORE,
    ...BROWSER,
    ...CONNECT,
    ...TASK_READ,
    "finish_item",
    "generate_image",
    "show_image",
  ]),
  trimmer: new Set([
    "set_title",
    "finish_item",
    // The count its findings come from (capability-calls.ts).
    "calls_by_role",
    ...TRIMMER_OWN,
  ]),
};

/**
 * What a worker never has: the trim run's, triage's, and a design check's
 * verdict.
 */
const NOT_THE_WORKERS: ReadonlySet<string> = new Set([
  ...TRIMMER_OWN,
  ...TRIAGE_TOOLS,
  // A check's verifier's alone, which is a delegate (design-verify.ts,
  // acceptance-check.ts).
  "design_verdict",
  "acceptance_verdict",
]);

/** Whether a session in `role` lists `name` by its role alone. */
const listed = (role: SessionRole, name: string): boolean =>
  role === "worker" ? !NOT_THE_WORKERS.has(name) : TOOLS[role].has(name);

/**
 * Whether the session orchestrates: its role's toolset has `delegate` and
 * it may start any type (core `MayStart`). A worker does, and so does a
 * delegate briefed with `may_start: ["any"]` (a coordinator's attempt
 * among them); a leaf, one that may start a few named types included, does
 * not.
 */
export const orchestrates = (row: InstanceRow): boolean =>
  startsAny(row.mayStart) && listed(roleOf(row), "delegate");

/**
 * Whether the session talks with the person: it has no work item, which
 * answers its parent and ends on finish_item, and is no triage run, which
 * nobody reads. Only such a session hears of the person (server.ts
 * `presenced`) and can end a turn with no reply.
 */
export const talksWithPerson = (row: InstanceRow): boolean =>
  !row.workItemId && roleOf(row) !== "overseer";

/** Whether `role`'s toolset is a closed list, which a project's tools follow too. */
const closed = (role: SessionRole): boolean => role !== "worker";

/**
 * Whether the session may see and call the tool `name`. A project's own
 * tool ({@link PROJECT_TOOLS}) follows its scope: it is in a project. A
 * closed role has only its list.
 */
export const allows = (row: InstanceRow, name: string): boolean => {
  if (name === NO_REPLY_TOOL || name === AWAY_NOTE_TOOL) {
    return talksWithPerson(row);
  }
  const role = roleOf(row);
  // Directing sessions the person started is a session's that talks with
  // them, and that may start and steer others at all.
  if (name === ORCHESTRATE) {
    return talksWithPerson(row) && listed(role, "delegate");
  }
  if (PROJECT_TOOLS.has(name) && !closed(role)) {
    return !!row.projectId;
  }
  if (role === "delegate" && ORCHESTRATORS_ONLY.has(name)) {
    return orchestrates(row);
  }
  return listed(role, name);
};

/**
 * Whether the session makes the schedules that outlive it itself: a task
 * with a trigger (`task_create` with `on` or `target`, §5.5), as a worker
 * does. One that does not hands each to its parent, and its `task_create`
 * is refused a trigger. No session makes a schedule in its harness: those
 * tools are denied to every one (core delegate-types.ts
 * `SCHEDULES_DENIED`).
 */
export const makesRoutines = (row: InstanceRow): boolean =>
  roleOf(row) === "worker";

/**
 * Whether the session's task_update, todo_write and task_comment may name
 * any of its project's tasks, not only its own work item's: it runs tasks
 * (task_start), as a worker and an orchestrating delegate do.
 */
export const changesAnyTask = (row: InstanceRow): boolean =>
  allows(row, "task_start");

/**
 * Which role-scoped memory a session loads (core fleet.ts `MemoryRole`): an
 * orchestrator's when its role's toolset has `delegate` and it may start any
 * type (core `MayStart`); a leaf's otherwise, one that may start a few named
 * types included.
 */
export const memoryRoleOf = (row: InstanceRow): MemoryRole =>
  orchestrates(row) ? "orchestrator" : "leaf";

/**
 * Which of a granted connection's tools (connections.ts) a role gets: a
 * worker or a delegate every one; a web-facing session only those the
 * server marks read-only, since it has no posting tools; fleet-watch triage
 * none, its toolset being the fleet's.
 */
export const connectionToolsFor = (
  role: SessionRole
): "all" | "read-only" | "none" => {
  if (role === "worker" || role === "delegate") {
    return "all";
  }
  return role === "web-facing" ? "read-only" : "none";
};

/** What a session hears when it calls a tool it does not have ({@link allows}). */
export const refusal = (row: InstanceRow, name: string): string => {
  if (name === NO_REPLY_TOOL && row.workItemId) {
    return `${name} isn't available on a work item, which ends on finish_item.`;
  }
  if (name === AWAY_NOTE_TOOL && row.workItemId) {
    return `${name} isn't available on a work item: its report, which its parent reads, says what it did.`;
  }
  if (name === ORCHESTRATE && row.workItemId) {
    return `${name} isn't available on a work item: only a session that talks with the person takes charge of others.`;
  }
  const role = roleOf(row);
  if (PROJECT_TOOLS.has(name) && !closed(role)) {
    return `${name} is a project's own tool, and this session is in no project.`;
  }
  switch (role) {
    case "web-facing":
      return `${name} isn't available here: this session reads the outside world, so it has no posting, spawning or admin tools. Say what should happen in finish_item or with handoff.`;
    case "overseer":
      return `${name} isn't available to fleet-watch triage: it reads the fleet and decides once with triage_decide.`;
    case "delegate":
      return ORCHESTRATORS_ONLY.has(name)
        ? `${name} isn't available here: only a delegate that may start any type starts attempts, and this one is a leaf. Hand the change to the session that started it.`
        : `${name} isn't available here: a delegate or work item files no tasks and changes no fleet settings. Hand the change to the session that started it.`;
    case "trimmer":
      return `${name} isn't available to the unused skills and servers routine: it proposes with trim_propose, and finishes.`;
    case "worker":
      break;
  }
  if (TRIAGE_TOOLS.some((tool) => tool === name)) {
    return `${name} belongs to a fleet-watch triage run.`;
  }
  if (TRIMMER_OWN.some((tool) => tool === name)) {
    return `${name} belongs to a run of the unused skills and servers routine.`;
  }
  return `${name} belongs to a design check's verifier.`;
};
