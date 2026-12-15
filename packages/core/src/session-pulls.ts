/**
 * The pull and merge requests a session opened (hub session-pulls.ts): each
 * is recorded on the session that opened it, which owns it. The hub watches
 * an owned request alone, and each real update on it (a person's comment or
 * review, a merge or close, its checks ending) goes to its owner and to no
 * one else.
 *
 * A session opens one three ways, and each is read here or in the hub:
 * `git_post`'s `change-request.open`, a connection's tool that creates
 * one ({@link createsPull}), and a forge's CLI in its shell
 * ({@link shellOpensPull}), whose printed URL names it.
 */
import type { ChecksState, ReviewDecision } from "@cawco/providers/provider";
import { itemOfUrl } from "@cawco/providers/registry";

/** How a session opened a request it owns. */
export const PULL_VIA = ["git_post", "connection", "shell"] as const;
export type PullVia = (typeof PULL_VIA)[number];

/** A request's checks on its head commit, as the last read found them. */
export const CHECKS_STATES = [
  "pending",
  "green",
  "red",
] as const satisfies readonly ChecksState[];

/** A request's review decision, as the follow keeps it (providers `ReviewDecision`). */
export const REVIEW_DECISIONS = [
  "none",
  "required",
  "changes",
  "approved",
] as const satisfies readonly ReviewDecision[];

/** One request a session owns, as its row on the board carries it. */
export interface SessionPull {
  /** Its checks on its head commit; null before they were read, or when it has none. */
  checks: ChecksState | null;
  /** Its head commit, whole, as its follow last read it; null before one did. */
  head: string | null;
  /** When its follow last found it changed (its state, checks or review), ms; null before it did. */
  movedAt: number | null;
  /** When the session opened it, ms. */
  ownedAt: number;
  /** Why the hub could not read it, in the forge's words; null when it could. */
  problem: string | null;
  /** `#12` on GitHub and Gitea, `!7` on GitLab. */
  ref: string;
  /** `owner/repo` as its forge names it. */
  repo: string;
  /** Its review decision; null before it was read, or on a forge whose decision the hub does not read. */
  review: ReviewDecision | null;
  /** Null until the hub has read it. */
  state: "open" | "draft" | "merged" | "closed" | null;
  /** Empty until the hub has read it. */
  title: string;
  url: string;
}

/**
 * Where an open request stands, as its chip says it in one word, the first
 * that holds: not read yet (`reading`), or the hub could not (`unread`); a
 * reviewer asked for changes; its checks failed; a draft; checks running;
 * approved; else it waits for review. A merged or closed one has ended.
 */
export const OPEN_STANDINGS = [
  "reading",
  "unread",
  "changes",
  "failed",
  "draft",
  "checks",
  "approved",
  "review",
] as const;
export type PullStanding =
  (typeof OPEN_STANDINGS)[number] | "merged" | "closed";

/** Where a request stands ({@link OPEN_STANDINGS}). */
export const pullStanding = (
  pull: Pick<SessionPull, "checks" | "problem" | "review" | "state">
): PullStanding => {
  if (pull.state === null) {
    return pull.problem === null ? "reading" : "unread";
  }
  if (pull.state === "merged" || pull.state === "closed") {
    return pull.state;
  }
  if (pull.review === "changes") {
    return "changes";
  }
  if (pull.checks === "red") {
    return "failed";
  }
  if (pull.state === "draft") {
    return "draft";
  }
  if (pull.checks === "pending") {
    return "checks";
  }
  return pull.review === "approved" ? "approved" : "review";
};

/**
 * A forge CLI's command that opens a pull or merge request: GitHub's `gh pr
 * create`, GitLab's `glab mr create`, Gitea's `tea pulls create` (or `tea
 * pr create`). Read anywhere in a shell call's command, so a chained or
 * piped one counts.
 */
const OPENS =
  /\b(?:gh\s+pr\s+create|glab\s+mr\s+create|tea\s+(?:pr|pulls?)\s+create)\b/u;

/** Whether a shell call's command opens a pull or merge request. */
export const shellOpensPull = (command: string): boolean => OPENS.test(command);

/**
 * A connection's tool whose name says it creates a pull or merge request
 * (GitHub's MCP server's `create_pull_request`, GitLab's
 * `create_merge_request`): what its answer names is a request the session
 * opened. Any other write tool's answer may name one it only touched.
 */
const CREATES = /create_?(?:pull_?request|merge_?request|pr|mr)\b/iu;

/** Whether a connection tool's own name says it creates a pull or merge request. */
export const createsPull = (tool: string): boolean => CREATES.test(tool);

/** A connection's tool whose name says it creates an issue (GitHub's and GitLab's `create_issue`, Linear's `create_issue`). */
const CREATES_ISSUE = /create_?issue\b/iu;

/**
 * Whether a connection tool's own name says it creates an item of `kind`:
 * what its answer names of that kind it opened. Any other write tool's
 * answer names an item it only touched (a comment on it, a review, a
 * label), whose opening was not its own.
 */
export const createsItem = (tool: string, kind: "issue" | "pr"): boolean =>
  kind === "pr" ? createsPull(tool) : CREATES_ISSUE.test(tool);

const URLS = /https?:\/\/[^\s"'<>)\]}]+/gu;

/** The pull and merge requests a text names by URL, each once, as the forges' own URLs say them. */
export const pullUrlsIn = (text: string): string[] => [
  ...new Set(
    (text.match(URLS) ?? []).flatMap((url) => {
      const item = itemOfUrl(url);
      return item?.kind === "pr" ? [item.url] : [];
    })
  ),
];

/**
 * A forge CLI's words for a request it did not open because one stands
 * already: gh's `a pull request for branch "x" into branch "main" already
 * exists:` with the URL on the next line, glab's and tea's alike.
 */
const ALREADY = /already exists/iu;

/**
 * The requests a shell call's printed words say it opened: each request a
 * line names, but one a line, or the line before it, says already stood.
 * Read whether or not the call failed: a create chained before a command
 * that exits non-zero (`gh pr create … && gh pr checks`, which exits 8
 * while checks run) printed the request it opened all the same.
 */
export const openedPullUrlsIn = (text: string): string[] => {
  const lines = text.split("\n");
  return [
    ...new Set(
      lines.flatMap((line, at) =>
        ALREADY.test(line) || ALREADY.test(lines[at - 1] ?? "")
          ? []
          : pullUrlsIn(line)
      )
    ),
  ];
};

/**
 * The id a harness gives a shell call it runs in the background, from the
 * call's result (Claude Code's `Command running in background with ID:
 * b4jbzvxnb.`): what it prints is read later by another call, which names
 * that id (`cat …/tasks/b4jbzvxnb.output`, `BashOutput`'s `bash_id`).
 */
const BACKGROUND = /running in background with ID: ([\w-]+)/u;

/** The id of the background run a shell call's result says it started; undefined for one that ran in the foreground. */
export const backgroundRunOf = (text: string): string | undefined =>
  BACKGROUND.exec(text)?.[1];
