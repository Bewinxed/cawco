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

/** Each kind as the services' MCP servers name it in a tool's own name. */
const KIND_NAMES: Record<OpenedKind, string> = {
  pr: "(?:pull_?request|merge_?request|pr|mr)",
  issue: "(?:issue|work_?item)",
};

/** A tool's own name that ends with `verb` and `kind`, whatever its server or harness puts before it. */
const named = (before: string, kind: OpenedKind, after: string): RegExp =>
  new RegExp(`${before}${KIND_NAMES[kind]}${after}`, "iu");

/**
 * The three ways the services' MCP servers name a tool that opens an item:
 *
 * - `creates`: it does nothing else (GitHub's `create_pull_request`,
 *   GitLab's and Linear's `create_issue`).
 * - `writes`: its `method` says what it does (GitHub's and Gitea's
 *   `issue_write`, Gitea's `pull_request_write`).
 * - `saves`: it changes the item the call names, and creates one when it
 *   names none (GitLab's `save_merge_request` and `save_work_item`, Linear's
 *   `save_issue`).
 *
 * Any other write tool's answer may name an item it only touched (a comment
 * on it, a review, a label).
 */
const OPENERS = {
  creates: {
    pr: named("create_?", "pr", "\\b"),
    issue: named("create_?", "issue", "\\b"),
  },
  writes: {
    pr: named("(?:^|_)", "pr", "_write$"),
    issue: named("(?:^|_)", "issue", "_write$"),
  },
  saves: {
    pr: named("(?:^|_)save_", "pr", "$"),
    issue: named("(?:^|_)save_", "issue", "$"),
  },
} satisfies Record<string, Record<OpenedKind, RegExp>>;

/** A field of a `save` call that names the item it changes: Linear's `id`, GitLab's `merge_request_iid` and `work_item_iid`. */
const NAMES_ITEM = /^(?:id|(?:\w+_)?(?:iid|number))$/u;

/** Whether a `save` call names an item to change: by its number, or by its URL (GitLab's `url` may be the project's instead). */
const namesItem = (input: Record<string, unknown>): boolean =>
  Object.entries(input).some(
    ([field, value]) =>
      (NAMES_ITEM.test(field) &&
        value !== null &&
        value !== undefined &&
        value !== "") ||
      (field === "url" &&
        typeof value === "string" &&
        itemOfUrl(value) !== undefined)
  );

/** The kinds a connection's tool opens, called with `input`; none for a tool that opens neither. */
export const toolOpens = (tool: string, input: unknown): OpenedKind[] =>
  OPENED_KINDS.filter(
    (kind) =>
      OPENERS.creates[kind].test(tool) ||
      (isRecord(input) &&
        ((OPENERS.writes[kind].test(tool) && input.method === "create") ||
          (OPENERS.saves[kind].test(tool) && !namesItem(input))))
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
