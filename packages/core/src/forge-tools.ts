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
import { FORGE_IDS, type ForgeId } from "@cawco/providers/provider";

/** What the methods of a tool that has several do. */
interface Methods {
  commits: readonly string[];
  nothing: readonly string[];
  /** The one a call that names none is of, where the tool has such. */
  unnamed?: string;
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
  /** github.com/github/github-mcp-server, its names before 1.0 among them, which are those of `@modelcontextprotocol/server-github`. */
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
  /**
   * GitLab's own (docs.gitlab.com/user/model_context_protocol/mcp_server_tools,
   * the aliases it names among them), github.com/zereight/gitlab-mcp, and
   * `@modelcontextprotocol/server-gitlab`, the archived one it grew from.
   */
  gitlab: {
    commits: {
      accept_merge_request: "always",
      add_branch: "always",
      add_commit: "always",
      apply_suggestion: "always",
      create_branch: "always",
      create_or_update_file: "always",
      create_release: "always",
      create_tag: "always",
      execute_graphql: "always",
      // GitLab's REST API at any path, read where it names no method.
      gitlab_api_request: { commits: [], nothing: ["GET"], unnamed: "GET" },
      merge_merge_request: "always",
      push_files: "always",
      rebase_merge_request: "always",
      update_default_branch: "always",
      update_file_patch: "always",
      update_project: "always",
    },
    nothing: [
      "add_spent_time",
      "approve_deployment",
      "approve_merge_request",
      "attach_scan_profile",
      "attach_security_scan_profile",
      "cancel_pipeline",
      "cancel_pipeline_job",
      "ci_linter",
      "confirm_vulnerability",
      "convert_work_item_type",
      "create_commit_status",
      "create_deployment",
      "create_group",
      "create_group_iteration",
      "create_group_iteration_cadence",
      "create_group_milestone",
      "create_group_variable",
      "create_group_wiki_page",
      "create_issue_emoji_reaction",
      "create_issue_link",
      "create_issue_note_emoji_reaction",
      "create_label",
      "create_merge_request_emoji_reaction",
      "create_merge_request_note_emoji_reaction",
      "create_milestone",
      "create_pipeline",
      "create_pipeline_schedule",
      "create_pipeline_schedule_variable",
      "create_pipeline_trigger",
      "create_project_variable",
      "create_release_evidence",
      "create_repository",
      "create_snippet",
      "create_timeline_event",
      "create_webhook",
      "create_wiki_page",
      "create_work_item_emoji_reaction",
      "create_work_item_note_emoji_reaction",
      "delete_branch",
      "delete_deployment",
      "delete_draft_note",
      "delete_environment",
      "delete_group_iteration",
      "delete_group_iteration_cadence",
      "delete_group_milestone",
      "delete_group_variable",
      "delete_group_wiki_page",
      "delete_issue",
      "delete_issue_emoji_reaction",
      "delete_issue_link",
      "delete_issue_note_emoji_reaction",
      "delete_label",
      "delete_merge_request_block",
      "delete_merge_request_discussion_note",
      "delete_merge_request_emoji_reaction",
      "delete_merge_request_note",
      "delete_merge_request_note_emoji_reaction",
      "delete_milestone",
      "delete_pipeline",
      "delete_pipeline_schedule",
      "delete_pipeline_schedule_variable",
      "delete_pipeline_trigger",
      "delete_project_memory",
      "delete_project_variable",
      "delete_release",
      "delete_review_app_environments",
      "delete_snippet",
      "delete_tag",
      "delete_webhook",
      "delete_wiki_page",
      "delete_work_item_emoji_reaction",
      "delete_work_item_note_emoji_reaction",
      "discover_tools",
      "dismiss_vulnerability",
      "download_attachment",
      "download_job_artifacts",
      "edit_group_milestone",
      "edit_milestone",
      "erase_pipeline_job",
      "fork_repository",
      "help",
      "link_work_items",
      "manage_pipeline",
      "mark_all_todos_done",
      "mark_todo_done",
      "move_work_item",
      "play_pipeline_job",
      "play_pipeline_jobs",
      "play_pipeline_schedule",
      "promote_milestone",
      "protect_branch",
      "protect_tag",
      "publish_draft_note",
      "purge_dependency_proxy_cache",
      "reorder_issue",
      "resolve_merge_request_thread",
      "retry_pipeline",
      "retry_pipeline_job",
      "save_pipeline",
      "save_pipeline_job",
      "save_project",
      "save_project_memory",
      "save_todo",
      "save_vulnerability",
      "save_work_item_saved_view",
      "send_duo_session_input",
      "set_time_estimate",
      "start_duo_session",
      "stop_environment",
      "stop_stale_environments",
      "take_ownership_pipeline_schedule",
      "trigger_pipeline",
      "unapprove_merge_request",
      "unprotect_branch",
      "unprotect_tag",
      "update_dependency_proxy_settings",
      "update_deployment",
      "update_environment",
      "update_group_iteration",
      "update_group_iteration_cadence",
      "update_group_variable",
      "update_group_wiki_page",
      "update_label",
      "update_pipeline_metadata",
      "update_pipeline_schedule",
      "update_pipeline_schedule_variable",
      "update_pipeline_trigger",
      "update_project_variable",
      "update_protected_branch",
      "update_release",
      "update_snippet",
      "update_webhook",
      "update_wiki_page",
      "upload_markdown",
      "validate_ci_file",
    ],
    text: [
      "bulk_publish_draft_notes",
      "create_draft_note",
      "create_issue",
      "create_issue_note",
      "create_merge_request",
      "create_merge_request_discussion_note",
      "create_merge_request_note",
      "create_merge_request_thread",
      "create_note",
      "create_work_item",
      "create_work_item_note",
      "create_workitem_note",
      "save_merge_request",
      "save_merge_request_review",
      "save_note",
      "save_work_item",
      "update_draft_note",
      "update_issue",
      "update_issue_description_patch",
      "update_issue_note",
      "update_merge_request",
      "update_merge_request_discussion_note",
      "update_merge_request_note",
      "update_work_item",
    ],
  },
  /**
   * gitea.com/gitea/gitea-mcp, the names of its every release, and
   * codeberg.org/goern/forgejo-mcp: a Forgejo speaks Gitea's API.
   */
  gitea: {
    commits: {
      branch_write: { commits: ["create", "rename"], nothing: ["delete"] },
      change_files: "always",
      create_branch: "always",
      create_file: "always",
      create_or_update_file: "always",
      create_release: "always",
      create_tag: "always",
      delete_file: "always",
      edit_release: "always",
      edit_repo: "always",
      merge_pull_request: "always",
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
      rename_branch: "always",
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
      update_file: "always",
    },
    nothing: [
      "actions_config_write",
      "actions_run_write",
      "add_issue_dependency",
      "add_issue_labels",
      "add_issue_time",
      "add_repo_topic",
      "add_team_member",
      "add_team_repo",
      "add_tracked_time",
      "cancel_issue_stopwatch",
      "cancel_repo_action_run",
      "cancel_workflow_run",
      "check_notifications",
      "check_org_membership",
      "clear_issue_labels",
      "commit_write",
      "compare_commits",
      "create_branch_protection",
      "create_comment_attachment",
      "create_commit_status",
      "create_issue",
      "create_issue_attachment",
      "create_issue_comment",
      "create_milestone",
      "create_or_update_org_action_secret",
      "create_or_update_repo_action_secret",
      "create_org",
      "create_org_action_variable",
      "create_org_label",
      "create_org_team",
      "create_organization",
      "create_pull_request",
      "create_pull_request_review",
      "create_pull_request_reviewer",
      "create_pull_review",
      "create_release_attachment",
      "create_repo",
      "create_repo_action_variable",
      "create_repo_hook",
      "create_repo_label",
      "create_review_requests",
      "create_wiki_page",
      "delete_branch",
      "delete_branch_protection",
      "delete_comment_attachment",
      "delete_issue_attachment",
      "delete_issue_comment",
      "delete_issue_time_entry",
      "delete_milestone",
      "delete_org",
      "delete_org_action_secret",
      "delete_org_action_variable",
      "delete_org_label",
      "delete_package",
      "delete_pull_request_review",
      "delete_pull_request_reviewer",
      "delete_pull_review",
      "delete_release",
      "delete_release_attachment",
      "delete_release_by_tag",
      "delete_repo_action_secret",
      "delete_repo_action_variable",
      "delete_repo_hook",
      "delete_repo_label",
      "delete_repo_topic",
      "delete_review_requests",
      "delete_stopwatch",
      "delete_tag",
      "delete_tracked_time",
      "delete_wiki_page",
      "delete_workflow_run",
      "dismiss_pull_request_review",
      "dismiss_pull_review",
      "dispatch_repo_action_workflow",
      "dispatch_workflow",
      "download_comment_attachment",
      "download_issue_attachment",
      "download_release_attachment",
      "download_repo_action_job_log",
      "edit_branch_protection",
      "edit_comment_attachment",
      "edit_issue",
      "edit_issue_attachment",
      "edit_issue_comment",
      "edit_milestone",
      "edit_org",
      "edit_org_label",
      "edit_pull_request",
      "edit_release_attachment",
      "edit_repo_hook",
      "edit_repo_label",
      "fork_repo",
      "issue_state_change",
      "issue_write",
      "label_write",
      "mark_all_notifications_read",
      "mark_notification_read",
      "mark_repo_notifications_read",
      "milestone_write",
      "notification_write",
      "package_write",
      "project_write",
      "pull_request_review_write",
      "remove_issue_dependency",
      "remove_issue_label",
      "remove_issue_labels",
      "remove_org_member",
      "remove_team_member",
      "remove_team_repo",
      "replace_issue_labels",
      "rerun_repo_action_run",
      "reset_issue_time",
      "set_repo_topics",
      "start_issue_stopwatch",
      "start_stopwatch",
      "stop_issue_stopwatch",
      "stop_stopwatch",
      "submit_pull_request_review",
      "submit_pull_review",
      "test_repo_hook",
      "timetracking_write",
      "update_issue",
      "update_org_action_variable",
      "update_pull_request",
      "update_repo_action_variable",
      "update_wiki_page",
      "upsert_org_action_secret",
      "upsert_repo_action_secret",
      "wiki_write",
    ],
    text: [],
  },
} as const satisfies Record<ForgeId, ForgeTools>;

/** The tools of `F` that put commits on a branch. */
export type CommittingTool<F extends ForgeId> =
  keyof (typeof FORGE_TOOLS)[F]["commits"] & string;

/** How many of a server's tools have to be those that write commits or text on one forge to say that it speaks that one's API: any two of them are a Bitbucket's too. */
const FAMILY = 3;

/** The forge whose API a server speaks by the tools it lists: of those it may be, the one whose table has the most of them, since servers of several name a file's write alike. `other` where two have as many; undefined where they are no forge's. */
export const forgeSpoken = (
  tools: readonly string[]
): ForgeId | "other" | undefined => {
  const [most, next] = FORGE_IDS.flatMap((forge) => {
    const { commits, nothing, text }: ForgeTools = FORGE_TOOLS[forge];
    const family = tools.filter(
      (tool) => Object.hasOwn(commits, tool) || text.includes(tool)
    ).length;
    return family < FAMILY
      ? []
      : [
          {
            count:
              family + tools.filter((tool) => nothing.includes(tool)).length,
            forge,
          },
        ];
  }).sort((one, other) => other.count - one.count);
  return most && most.count === next?.count ? "other" : most?.forge;
};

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
  const method = input.method ?? does.unnamed;
  if (typeof method !== "string") {
    return "unknown";
  }
  if (does.commits.includes(method)) {
    return "commits";
  }
  return does.nothing.includes(method) ? "nothing" : "unknown";
};

/** The forges' own public hosts. */
const PUBLIC: Readonly<Record<string, string>> = {
  "gitea.com": "Gitea",
  "github.com": "GitHub",
  "gitlab.com": "GitLab",
};

/** The forge at `origin` as a sentence names it: a public one by its name, any other by its host. */
export const forgeName = (origin: string): string => {
  const { host } = new URL(origin);
  return PUBLIC[host] ?? host;
};

/** A session's call of a connection's tool, on the forge that answers at `origin` (`https://gitlab.example.com`). */
export interface ForgeToolCall {
  forge: ForgeId;
  input: Record<string, unknown>;
  origin: string;
  /** The fields the tool takes, as its server lists it: any other in `input` is nothing to it. */
  takes: string[];
  tool: string;
}

/** Whether it goes: then with `held`, the fields that hold it to the commits it was judged by; or why not, in the words its session reads. */
export type ForgeToolVerdict =
  | { held: Record<string, string>; kind: "sent" }
  | { kind: "refused"; why: string };

/** The machine control that judges one: args `[WorkspaceRef, ForgeToolCall]`; answers {@link ForgeToolVerdict}. */
export const CONTROL_JUDGE_FORGE_TOOL = "judgeForgeTool";
