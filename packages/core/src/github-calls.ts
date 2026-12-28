/**
 * A call of a GitHub connection's tool, judged on its session's machine
 * before the hub makes it (hub connection-judge.ts): the hub holds the
 * connection's credential, the machine what a workspace's commits are judged
 * by (agent github-judge.ts).
 */

/** The tools of GitHub's MCP server (github.com/github/github-mcp-server) that put commits on a branch; no other of them does. */
export const COMMITTING_TOOLS = [
  "create_branch",
  "create_or_update_file",
  "delete_file",
  "enable_pull_request_auto_merge",
  "merge_pull_request",
  "push_files",
  "update_pull_request_branch",
] as const;
export type CommittingTool = (typeof COMMITTING_TOOLS)[number];

export const isCommittingTool = (tool: string): tool is CommittingTool =>
  COMMITTING_TOOLS.some((one) => one === tool);

/** A call of one, as its session made it. */
export interface GithubToolCall {
  input: Record<string, unknown>;
  tool: CommittingTool;
}

/** Whether it goes: then with `held`, the fields that hold it to the commits it was judged by; or why not, in the words its session reads. */
export type GithubToolVerdict =
  | { held: Record<string, string>; kind: "sent" }
  | { kind: "refused"; why: string };

/** The machine control that judges one: args `[WorkspaceRef, GithubToolCall]`; answers {@link GithubToolVerdict}. */
export const CONTROL_JUDGE_GITHUB_TOOL = "judgeGithubTool";
