/**
 * What a session opens on a forge or a tracker (hub session-items.ts): a
 * pull or merge request, or an issue. Each is recorded on the session that
 * opened it, or that took it over once no open session answered for it (hub
 * take-over.ts), which owns it: the hub follows it while it is open, and each
 * real update on it (a person's comment, its close; a request's review,
 * merge and checks too) goes to its owner and to no one else.
 *
 * A session opens one three ways, and each is read here or in the hub:
 * `git_post`, a connection's tool that creates one ({@link toolOpens}),
 * and a forge's CLI in its shell ({@link shellOpens}), whose printed URL
 * names it. Only what the call made is its: an answer also carries the
 * item's description, and what that links to is someone else's. A comment it writes from its shell ({@link shellComments}) is
 * read the same way, so its own words never come back to it.
 */
import { commentOfUrl, itemOfUrl } from "@cawco/providers/registry";
import { isRecord } from "./is-record";
import { isOneOf } from "./one-of";

/** What a session opens or takes over, and owns: a pull or merge request, or an issue. */
export const OPENED_KINDS = ["pr", "issue"] as const;
export type OpenedKind = (typeof OPENED_KINDS)[number];

/** How a session opened an item it owns. */
export const OPENED_VIA = ["git_post", "connection", "shell"] as const;
export type OpenedVia = (typeof OPENED_VIA)[number];

/** How a session came to own an item it did not open: it took it over (hub take-over.ts). */
export const TAKEN_OVER = "taken_over";

/** Every way a session comes to own an item. */
export const OWNED_VIA = [...OPENED_VIA, TAKEN_OVER] as const;
export type OwnedVia = (typeof OWNED_VIA)[number];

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

/** What a page names, as one word: its item, and its comment when it is one's. Undefined for a page that names no item. */
const pageKey = (url: string): string | undefined => {
  const item = itemOfUrl(url);
  return item && `${item.url}#${commentOfUrl(url) ?? ""}`;
};

/** Every string a call was given, at any depth. */
const stringsIn = (value: unknown): string[] => {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(stringsIn);
  }
  return isRecord(value) ? Object.values(value).flatMap(stringsIn) : [];
};

/** The pages a call was given (its description's links among them): what it made was not there yet to be named, so none of them is it. */
const givenPages = (input: unknown): ReadonlySet<string> =>
  new Set(
    stringsIn(input).flatMap((text) =>
      (text.match(URLS) ?? []).flatMap((url) => pageKey(url) ?? [])
    )
  );

/**
 * A forge CLI's words for a request it did not open because one stands
 * already: gh's `a pull request for branch "x" into branch "main" already
 * exists:` with the URL on the next line, glab's and tea's alike.
 */
const ALREADY = /already exists/iu;

/** A text's lines but each one that says an item already stood, and the line after it. */
const linesOfNew = (text: string): string[] =>
  text
    .split("\n")
    .filter(
      (line, at, lines) =>
        !(ALREADY.test(line) || ALREADY.test(lines[at - 1] ?? ""))
    );

/**
 * The fields an answer names its own page in: `html_url` (GitHub's REST
 * API, gitea-mcp's whole item), `web_url` (GitLab's REST API), `webUrl`
 * (GitLab's GraphQL, its `save_work_item`), and `url` (GitHub's MCP server,
 * gitea-mcp's short answer, GitLab's note, Linear).
 */
const PAGE_FIELDS = ["html_url", "web_url", "webUrl", "url"] as const;

/** The page an object says is its own, of those `reads` takes. */
const ownPage = (
  value: unknown,
  reads: (url: string) => boolean
): string | undefined => {
  if (!isRecord(value)) {
    return;
  }
  for (const field of PAGE_FIELDS) {
    const url = value[field];
    if (typeof url === "string" && reads(url)) {
      return url;
    }
  }
};

/** An answer's part as the JSON object it is; none for words, or for an object that says nothing (GitLab's structured content beside words alone). */
const objectsIn = (part: string): Record<string, unknown>[] => {
  try {
    const read: unknown = JSON.parse(part);
    return isRecord(read) && Object.keys(read).length > 0 ? [read] : [];
  } catch {
    // Words, no JSON.
    return [];
  }
};

/** The one value of `all`; undefined for none or several. */
const theOne = (all: readonly string[]): string | undefined => {
  const [first, ...rest] = new Set(all);
  return rest.length === 0 ? first : undefined;
};

/**
 * The page of what a tool's call made or changed, read from where its
 * answer names it: its object's own field, or that of the one object a
 * level down that has one (GitLab's `{ workItem: { webUrl } }`). Any other
 * page in the answer is one its item's words link to. An answer that is
 * words alone is read only where they name one page the call was not given;
 * where they name several, which it is can't be told, and it is none.
 * `answer` is its parts, `reads` what pages are looked for.
 */
export const answeredPage = (
  answer: readonly string[],
  input: unknown,
  reads: (url: string) => boolean
): string | undefined => {
  const objects = answer.flatMap(objectsIn);
  for (const object of objects) {
    const own =
      ownPage(object, reads) ??
      theOne(
        Object.values(object).flatMap((value) => ownPage(value, reads) ?? [])
      );
    if (own) {
      return own;
    }
  }
  if (objects.length > 0) {
    return;
  }
  const given = givenPages(input);
  const pages = new Map(
    answer
      .flatMap(linesOfNew)
      .flatMap((line) => line.match(URLS) ?? [])
      .flatMap((url): [string, string][] => {
        const key = pageKey(url);
        return key && !given.has(key) && reads(url) ? [[key, url]] : [];
      })
  );
  return theOne([...pages.values()]);
};

/** Whether a page is an item's own, of `kinds`, and no comment's. */
export const isItemOf =
  (kinds: readonly OpenedKind[]) =>
  (url: string): boolean => {
    const item = itemOfUrl(url);
    return (
      item !== undefined && isOneOf(kinds, item.kind) && !commentOfUrl(url)
    );
  };

/** The item of `kinds` a tool's call opened, by its page, from its answer's parts ({@link answeredPage}); undefined when the answer doesn't tell. */
export const openedByTool = (
  answer: readonly string[],
  input: unknown,
  kinds: readonly OpenedKind[]
): string | undefined => {
  const page =
    kinds.length > 0 ? answeredPage(answer, input, isItemOf(kinds)) : undefined;
  return page && itemOfUrl(page)?.url;
};

/** The heading tea prints an item under before its description and its page (`# #12 Title (open)`): its number. */
const TEA_HEADING = /^\s*#\s+#(\d+)\s/gmu;

/** How many times a command runs a CLI that opens one of `kinds`. */
const createsIn = (command: string, kinds: readonly OpenedKind[]): number =>
  kinds.reduce(
    (sum, kind) =>
      sum + [...command.matchAll(new RegExp(OPENS[kind], "gu"))].length,
    0
  );

/**
 * The items of `kinds` a shell call's printed words say its `command`
 * opened. Each forge's CLI prints the page of what it opened on a line of
 * its own, so those lines are read; where there is none (a script that
 * prints it among its words), the pages its words name, when they are no
 * more than the command opens. A page the command itself holds is one its
 * description links to, and so is one on a Gitea under another number's
 * heading: tea prints the description too. A page a line, or the line
 * before it, says already stood was not opened. Read whether or not the
 * call failed: a create chained before a command that exits non-zero (`gh
 * pr create … && gh pr checks`, which exits 8 while checks run) printed the
 * request it opened all the same.
 */
export const openedUrlsIn = (
  text: string,
  kinds: readonly OpenedKind[],
  command: string
): string[] => {
  const given = givenPages(command);
  const headed = new Set(
    [...text.matchAll(TEA_HEADING)].map(([, number]) => number)
  );
  const printed = linesOfNew(text).flatMap((line) =>
    (line.match(URLS) ?? []).flatMap((url) => {
      const item = itemOfUrl(url);
      const other =
        item?.provider === "gitea" && headed.size > 0 && !headed.has(item.key);
      return item &&
        isItemOf(kinds)(url) &&
        !(other || given.has(pageKey(url) ?? ""))
        ? [{ url: item.url, alone: line.trim() === url }]
        : [];
    })
  );
  const alone = printed.filter((each) => each.alone);
  const urls = [
    ...new Set((alone.length > 0 ? alone : printed).map((each) => each.url)),
  ];
  return alone.length > 0 || urls.length <= createsIn(command, kinds)
    ? urls
    : [];
};

/** A line that is one URL, as a forge's CLI prints the comment it wrote; or the URL field of an API's answer. */
const WRITTEN = /^\s*(https?:\/\/\S+)\s*$|"html_url"\s*:\s*"([^"\\]+)"/gmu;

/** The comments a comment call's printed words say its `command` wrote, by URL, each once. A URL among other words, or one the command itself holds, is one the comment quotes. */
export const commentUrlsIn = (text: string, command: string): string[] => {
  const given = givenPages(command);
  return [
    ...new Set(
      [...text.matchAll(WRITTEN)].flatMap(([, line, field]) => {
        const url = line ?? field ?? "";
        return commentOfUrl(url) && !given.has(pageKey(url) ?? "") ? [url] : [];
      })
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
