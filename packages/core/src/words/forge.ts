/** What a forge calls a change request, and what a session is told of a write that may have been made. */

import type { ForgeId } from "@cawco/providers/provider";
import type { MachineWriteOp } from "../git-post";

/** What a pull request is called on each forge: GitLab's is a merge request. */
export const changeRequestWords = (forge: ForgeId): string =>
  forge === "gitlab" ? "merge request" : "pull request";

/** Where each forge lists a repository's issues and its change requests, under the repository's page. */
const LISTS: Record<ForgeId, Record<"issue" | "pr", string>> = {
  github: { issue: "issues", pr: "pulls" },
  gitlab: { issue: "-/issues", pr: "-/merge_requests" },
  gitea: { issue: "issues", pr: "pulls" },
};

/** An item's own page segment: GitHub's one pull request stands at `pull/12`, its list at `pulls`. */
const pageOf = (forge: ForgeId, kind: "issue" | "pr"): string =>
  forge === "github" && kind === "pr" ? "pull" : LISTS[forge][kind];

/**
 * What a write that may have been made is told as: what may be there, and
 * where to look before it is made again; `repo` is the repository's page.
 * Undefined for a write that only reads.
 */
export const mayBeMadeWords = (
  forge: ForgeId,
  repo: string,
  op: MachineWriteOp
): string | undefined => {
  switch (op.op) {
    case "change-request.open":
      return `The ${changeRequestWords(forge)} may have been opened. Look for one from ${op.head} into ${op.base} at ${repo}/${LISTS[forge].pr} before you open it again.`;
    case "issue.create":
      return `The issue may have been opened. Look for it at ${repo}/${LISTS[forge].issue} before you open it again.`;
    case "issue.update":
      return `The issue may have been changed. Look at ${repo}/${pageOf(forge, "issue")}/${op.key} before you change it again.`;
    case "comment.create":
      return `The comment may have been posted. Look at ${repo}/${pageOf(forge, op.on.kind === "pr" ? "pr" : "issue")}/${op.on.key} before you post it again.`;
    case "issue.find-marked":
      return;
  }
};
