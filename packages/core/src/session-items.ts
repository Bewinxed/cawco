/**
 * What a session opens on a forge or a tracker (hub session-items.ts): a
 * pull or merge request, or an issue. Each is recorded on the session that
 * opened it, which owns it: the hub follows it while it is open, and each
 * real update on it (a person's comment, its close; a request's review,
 * merge and checks too) goes to its owner and to no one else.
 *
 * A session opens one three ways, and each is read here or in the hub:
 * `git_post`, a connection's tool that creates one ({@link toolOpens}),
 * and a forge's CLI in its shell ({@link shellOpens}), whose printed URL
 * names it. A comment it writes from its shell ({@link shellComments}) is
 * read the same way, so its own words never come back to it.
 */
import { commentOfUrl, itemOfUrl } from "@cawco/providers/registry";
import { isRecord } from "./is-record";
import { isOneOf } from "./one-of";

/** What a session opens and owns: a pull or merge request, or an issue. */
export const OPENED_KINDS = ["pr", "issue"] as const;
export type OpenedKind = (typeof OPENED_KINDS)[number];

/** How a session opened an item it owns. */
export const OPENED_VIA = ["git_post", "connection", "shell"] as const;
export type OpenedVia = (typeof OPENED_VIA)[number];

/**
 * A forge CLI's command that opens each kind: GitHub's `gh pr create`,
 * GitLab's `glab mr create`, Gitea's `tea pulls create` (or `tea pr
 * create`), and each one's issue create. Read anywhere in a shell call's
 * command, so a chained or piped one counts.
 */
const OPENS: Record<OpenedKind, RegExp> = {
  pr: /\b(?:gh\s+pr\s+create|glab\s+mr\s+create|tea\s+(?:pr|pulls?)\s+create)\b/u,
  issue:
    /\b(?:gh\s+issue\s+create|glab\s+issue\s+create|tea\s+issues?\s+create)\b/u,
};

/** The kinds a shell call's command opens; none for any other command. */
export const shellOpens = (command: string): OpenedKind[] =>
  OPENED_KINDS.filter((kind) => OPENS[kind].test(command));

/** A forge CLI's command that writes a comment on an issue or a request. */
const COMMENTS =
  /\b(?:gh\s+(?:issue|pr)\s+comment|glab\s+(?:issue|mr)\s+(?:note|comment)|tea\s+comments?)\b/u;
/** A call of GitHub's API at a comments path, and the flags that make it a write (`gh api`: "adding request parameters will automatically switch the request method to POST"). */
const API_COMMENTS = /\bgh\s+api\b[\s\S]*\/comments\b/u;
const API_WRITES =
  /\s(?:-f|-F|--field|--raw-field|--input|-X\s*POST|--method[\s=]+POST)\b/u;
const API_READS = /\s(?:-X\s*GET|--method[\s=]+GET)\b/u;

/** Whether a shell call's command writes a comment on an issue or a request. */
export const shellComments = (command: string): boolean =>
  COMMENTS.test(command) ||
  (API_COMMENTS.test(command) &&
    API_WRITES.test(command) &&
    !API_READS.test(command));

/**
 * A connection's tool whose name says it creates each kind (GitHub's MCP
 * server's `create_pull_request`, GitLab's `create_merge_request`, GitLab's
 * and Linear's `create_issue`): what its answer names of that kind the
 * session opened. Any other write tool's answer may name one it only
 * touched (a comment on it, a review, a label).
 */
const CREATES: Record<OpenedKind, RegExp> = {
  pr: /create_?(?:pull_?request|merge_?request|pr|mr)\b/iu,
  issue: /create_?issue\b/iu,
};

/** Whether a connection tool's own name says it creates an item of `kind`. */
export const createsItem = (tool: string, kind: OpenedKind): boolean =>
  CREATES[kind].test(tool);

/** GitHub's MCP server's one tool that opens and changes an issue: its `method` says which. */
const WRITES_ISSUE = /(?:^|_)issue_write$/u;

/** The kinds a connection's tool opens, called with `input`; none for a tool that opens neither. */
export const toolOpens = (tool: string, input: unknown): OpenedKind[] =>
  OPENED_KINDS.filter(
    (kind) =>
      createsItem(tool, kind) ||
      (kind === "issue" &&
        WRITES_ISSUE.test(tool) &&
        isRecord(input) &&
        input.method === "create")
  );

const URLS = /https?:\/\/[^\s"'<>)\]}]+/gu;

/** The items of `kinds` a text names by URL, each once, as the forges' own URLs say them. */
export const itemUrlsIn = (
  text: string,
  kinds: readonly OpenedKind[]
): string[] => [
  ...new Set(
    (text.match(URLS) ?? []).flatMap((url) => {
      const item = itemOfUrl(url);
      return item && isOneOf(kinds, item.kind) ? [item.url] : [];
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
 * The items of `kinds` a call's printed words say it opened: each one a
 * line names, but one a line, or the line before it, says already stood.
 * Read whether or not the call failed: a create chained before a command
 * that exits non-zero (`gh pr create … && gh pr checks`, which exits 8
 * while checks run) printed the request it opened all the same.
 */
export const openedUrlsIn = (
  text: string,
  kinds: readonly OpenedKind[]
): string[] => {
  const lines = text.split("\n");
  return [
    ...new Set(
      lines.flatMap((line, at) =>
        ALREADY.test(line) || ALREADY.test(lines[at - 1] ?? "")
          ? []
          : itemUrlsIn(line, kinds)
      )
    ),
  ];
};

/** A line that is one URL, as a forge's CLI prints the comment it wrote; or the URL field of an API's answer. */
const WRITTEN = /^\s*(https?:\/\/\S+)\s*$|"html_url"\s*:\s*"([^"\\]+)"/gmu;

/** The comments a comment call's printed words say it wrote, by URL, each once. A URL among other words is one the comment quotes. */
export const commentUrlsIn = (text: string): string[] => [
  ...new Set(
    [...text.matchAll(WRITTEN)].flatMap(([, line, field]) => {
      const url = line ?? field ?? "";
      return commentOfUrl(url) ? [url] : [];
    })
  ),
];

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
