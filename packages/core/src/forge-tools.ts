/**
 * THE TABLE OF WHAT A FORGE'S TOOLS WRITE: every tool of GitHub's, GitLab's
 * and Gitea's MCP server that writes, by whether it puts commits on a branch
 * or a tag. A workspace's session's call of one that does is judged on its
 * machine, as its push is, before the hub makes it (hub connection-judge.ts,
 * agent forge-judge.ts): the hub holds the connection's credential, the
 * machine what a workspace's commits are judged by. A tool that writes and
 * isn't here is refused there, so a new one is added here, and one that
 * commits with what it puts there (agent github-calls.ts, gitlab-calls.ts,
 * gitea-calls.ts).
 *
 * What GitHub's API writes, which a workspace's `gh` calls, is beside what it
 * puts there (agent github-calls.ts): no other forge's API is reached from a
 * workspace.
 */
import type { ForgeId } from "@cawco/providers/provider";

/** What the methods of a tool that has several do. */
interface Methods {
  commits: readonly string[];
  nothing: readonly string[];
}

interface ForgeTools {
  /** Those that put commits on a branch, at every call or by its `method`. */
  commits: Readonly<Record<string, "always" | Methods>>;
  /** Those that put none there. */
  nothing: readonly string[];
  /** Those whose text the forge reads for commands: one that merges, rebases or tags puts commits there. */
  text: readonly string[];
}

export const FORGE_TOOLS = {
  /** github.com/github/github-mcp-server, its names before 1.0 among them. */
  github: {
    commits: {
      create_branch: "always",
      create_or_update_file: "always",
      delete_file: "always",
      enable_pull_request_auto_merge: "always",
      merge_pull_request: "always",
      push_files: "always",
      update_pull_request_branch: "always",
    },
    nothing: [
      "actions_run_trigger",
      "add_automation_to_group",
      "add_comment_to_pending_review",
      "add_issue_comment",
      "add_issue_comment_reaction",
      "add_issue_reaction",
      "add_project_item",
      "add_pull_request_review_comment",
      "add_pull_request_review_comment_reaction",
      "add_reply_to_pull_request_comment",
      "add_sub_issue",
      "assign_copilot_to_issue",
      "assign_copilot_to_issue_with_intent",
      "cancel_workflow_run",
      "create_and_submit_pull_request_review",
      "create_automation",
      "create_automation_group",
      "create_gist",
      "create_issue",
      "create_pending_pull_request_review",
      "create_pull_request",
      "create_pull_request_review",
      "create_pull_request_with_copilot",
      "create_repository",
      "create_repository_ruleset",
      "custom_properties_write",
      "delete_automation",
      "delete_pending_pull_request_review",
      "delete_project_item",
      "delete_repository",
      "delete_workflow_run_logs",
      "discussion_comment_write",
      "dismiss_notification",
      "fork_repository",
      "hide_issue_comment",
      "hide_pull_request_review",
      "hide_pull_request_review_comment",
      "issue_artifact_write",
      "issue_dependency_write",
      "issue_write",
      "label_write",
      "manage_notification_subscription",
      "manage_repository_notification_subscription",
      "mark_all_notifications_read",
      "projects_write",
      "pull_request_artifact_write",
      "pull_request_review_write",
      "remove_automation_from_group",
      "remove_issue_comment_reaction",
      "remove_issue_reaction",
      "remove_pull_request_review_comment_reaction",
      "remove_sub_issue",
      "reprioritize_sub_issue",
      "request_copilot_review",
      "request_pull_request_reviewers",
      "rerun_failed_jobs",
      "rerun_workflow_run",
      "resolve_review_thread",
      "run_automation",
      "run_workflow",
      "set_issue_fields",
      "star_repository",
      "sub_issue_write",
      "submit_pending_pull_request_review",
      "unhide_issue_comment",
      "unhide_pull_request_review",
      "unhide_pull_request_review_comment",
      "unresolve_review_thread",
      "unstar_repository",
      "update_automation",
      "update_code_scanning_alert",
      "update_dependabot_alert",
      "update_gist",
      "update_issue",
      "update_issue_assignees",
      "update_issue_body",
      "update_issue_comment",
      "update_issue_labels",
      "update_issue_milestone",
      "update_issue_state",
      "update_issue_status",
      "update_issue_title",
      "update_issue_type",
      "update_project_item",
      "update_pull_request",
      "update_pull_request_body",
      "update_pull_request_draft_state",
      "update_pull_request_state",
      "update_pull_request_title",
      "update_secret_scanning_alert",
    ],
    text: [],
  },
  /** docs.gitlab.com/user/model_context_protocol/mcp_server_tools, the aliases it names among them. */
  gitlab: {
    commits: {
      accept_merge_request: "always",
      add_branch: "always",
      add_commit: "always",
      apply_suggestion: "always",
      create_branch: "always",
    },
    nothing: [
      "attach_scan_profile",
      "attach_security_scan_profile",
      "ci_linter",
      "delete_pipeline",
      "delete_project_memory",
      "fork_repository",
      "link_work_items",
      "manage_pipeline",
      "save_pipeline",
      "save_pipeline_job",
      "save_project",
      "save_project_memory",
      "save_todo",
      "save_vulnerability",
      "save_work_item_saved_view",
      "send_duo_session_input",
      "start_duo_session",
      "validate_ci_file",
    ],
    text: [
      "create_issue",
      "create_merge_request",
      "create_merge_request_note",
      "create_work_item",
      "create_workitem_note",
      "save_merge_request",
      "save_merge_request_review",
      "save_note",
      "save_work_item",
      "update_merge_request",
      "update_work_item",
    ],
  },
  /** gitea.com/gitea/gitea-mcp. */
  gitea: {
    commits: {
      branch_write: { commits: ["create", "rename"], nothing: ["delete"] },
      create_or_update_file: "always",
      delete_file: "always",
      pull_request_write: {
        commits: ["enqueue", "merge", "update_branch"],
        nothing: [
          "add_reviewers",
          "close",
          "create",
          "dequeue",
          "remove_reviewers",
          "reopen",
          "update",
        ],
      },
      release_write: {
        commits: ["create", "update"],
        nothing: ["delete", "delete_asset", "upload_asset"],
      },
      repo_write: {
        commits: ["update"],
        nothing: [
          "create",
          "create_branch_protection",
          "delete_branch_protection",
          "fork",
          "generate",
          "update_branch_protection",
        ],
      },
      tag_write: { commits: ["create"], nothing: ["delete"] },
    },
    nothing: [
      "actions_config_write",
      "actions_run_write",
      "commit_write",
      "create_organization",
      "issue_write",
      "label_write",
      "milestone_write",
      "notification_write",
      "package_write",
      "project_write",
      "pull_request_review_write",
      "timetracking_write",
      "wiki_write",
    ],
    text: [],
  },
} as const satisfies Record<ForgeId, ForgeTools>;

/** The tools of `F` that put commits on a branch. */
export type CommittingTool<F extends ForgeId> =
  keyof (typeof FORGE_TOOLS)[F]["commits"] & string;

/** A line that GitLab takes for a quick action that merges, rebases or tags (docs.gitlab.com/user/project/quick_actions). */
const QUICK_ACTION = /^\s*\/(?:merge|rebase|tag)\b/imu;

/** Every text in `value`, at any depth. */
const textsIn = (value: unknown): string[] => {
  if (typeof value === "string") {
    return [value];
  }
  return typeof value === "object" && value !== null
    ? Object.values(value).flatMap(textsIn)
    : [];
};

/** Whether a call of `forge`'s tool `tool` with `input` puts commits on a branch; `unknown` for a tool, or a method of one, that the table hasn't. */
export const toolWrites = (
  forge: ForgeId,
  tool: string,
  input: Readonly<Record<string, unknown>>
): "commits" | "nothing" | "unknown" => {
  const { commits, nothing, text }: ForgeTools = FORGE_TOOLS[forge];
  if (nothing.includes(tool)) {
    return "nothing";
  }
  if (text.includes(tool)) {
    return textsIn(input).some((one) => QUICK_ACTION.test(one))
      ? "commits"
      : "nothing";
  }
  const does = Object.hasOwn(commits, tool) ? commits[tool] : undefined;
  if (does === undefined || does === "always") {
    return does ? "commits" : "unknown";
  }
  const { method } = input;
  if (typeof method !== "string") {
    return "unknown";
  }
  if (does.commits.includes(method)) {
    return "commits";
  }
  return does.nothing.includes(method) ? "nothing" : "unknown";
};

/** A session's call of a connection's tool, on the forge that answers at `origin` (`https://gitlab.example.com`). */
export interface ForgeToolCall {
  forge: ForgeId;
  input: Record<string, unknown>;
  origin: string;
  tool: string;
}

/** Whether it goes: then with `held`, the fields that hold it to the commits it was judged by; or why not, in the words its session reads. */
export type ForgeToolVerdict =
  | { held: Record<string, string>; kind: "sent" }
  | { kind: "refused"; why: string };

/** The machine control that judges one: args `[WorkspaceRef, ForgeToolCall]`; answers {@link ForgeToolVerdict}. */
export const CONTROL_JUDGE_FORGE_TOOL = "judgeForgeTool";
