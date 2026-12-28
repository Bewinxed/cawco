/**
 * What the tools of GitLab's MCP servers that write commits (core
 * forge-tools.ts) put on a branch, by their arguments: its own
 * (docs.gitlab.com/user/model_context_protocol/mcp_server_tools),
 * github.com/zereight/gitlab-mcp, and the archived
 * `@modelcontextprotocol/server-gitlab`.
 */
import type { CommittingTool } from "@cawco/core/forge-tools";
import { Effect } from "effect";
import { Kind, OperationTypeNode, parse } from "graphql";
import {
  type Edit,
  type Fields,
  inBase64,
  isOwnPull,
  listIn,
  maybeTextIn,
  mergesNow,
  mergesOwnLater,
  numberIn,
  pathsIn,
  pathsLeft,
  putEdits,
  type ToolPuts,
  textIn,
  UNGIVEN,
  Unrecognized,
  Untold,
  valuesIn,
} from "./forge-calls";
import { gitlabProjectPath } from "./forges/forge";

const DOT_GIT = /\.git$/u;
const SLASHES_AROUND = /^\/+|\/+$/gu;
/** Where a URL's project ends and what is in it begins. */
const PROJECT_END = /\/-\/|[?#]/u;
const SLASH_IN_URL = /%2f/giu;
const NUMBER = /^\d+$/u;

/** The project a call names, as `<group>/<name>`: by its URL or a URL of something in it, else by its path, which GitLab is asked for a project given by its number. */
const projectOf = Effect.fnUntraced(function* (fields: Fields, origin: string) {
  const url = yield* maybeTextIn(fields, "url");
  if (url === undefined) {
    const id = String(fields.project_id ?? "");
    if (!NUMBER.test(id)) {
      const named = yield* textIn(fields, "project_id");
      // GitLab takes it as it stands in a URL, too.
      return named.replace(SLASH_IN_URL, "/");
    }
    const path = yield* Effect.promise(() =>
      gitlabProjectPath(origin, id).catch(() => undefined)
    );
    return (
      path ??
      (yield* new Untold({
        why: `it names its project by the number ${id}, and ${origin} did not say which that is: name it by its path, like group/project`,
      }))
    );
  }
  if (!url.startsWith(`${origin}/`)) {
    return yield* new Untold({ why: `${url} is not on ${origin}` });
  }
  const [path = ""] = url.slice(origin.length).split(PROJECT_END);
  return path.replace(SLASHES_AROUND, "").replace(DOT_GIT, "");
});

/** What a commit does to one file, `action` saying which: written where that is not said. */
const fileEdits = Effect.fnUntraced(function* (file: Fields, action: unknown) {
  const paths = yield* pathsIn(file);
  const left = (yield* pathsLeft(file)).map((path): Edit => ({ path }));
  const given = typeof file.content === "string" ? file.content : undefined;
  const content =
    given === undefined || file.encoding === "base64"
      ? (given ?? UNGIVEN)
      : inBase64(given);
  switch (action) {
    case "create":
    case "update":
    case "move":
      return [...left, ...paths.map((path): Edit => ({ content, path }))];
    case "delete":
      // One given content is written, whatever else is said of it.
      return paths.map((path): Edit => ({ content: given && content, path }));
    case "chmod": {
      const mode = file.execute_filemode === true ? "100755" : "100644";
      return paths.map((path): Edit => ({ content: UNGIVEN, mode, path }));
    }
    default:
      return yield* new Untold({
        why: `"${String(action)}" is no change of a file it knows`,
      });
  }
});

/** A commit of `files` on a branch that begins at `at`. */
const commitsOf = Effect.fnUntraced(function* (
  repo: string,
  at: string,
  files: readonly Fields[]
) {
  const edits: Edit[] = [];
  for (const file of files) {
    edits.push(...(yield* fileEdits(file, file.action ?? "create")));
  }
  return yield* putEdits(repo, at, edits);
});

/** A commit of the one file a call names, whole or by a patch, which doesn't say what it then holds. */
const writesFile: ToolPuts = Effect.fnUntraced(function* (fields, origin) {
  const { content, encoding, file_path, filePath, path, previous_path } =
    fields;
  return yield* commitsOf(
    yield* projectOf(fields, origin),
    yield* textIn(fields, "branch"),
    [{ content, encoding, file_path, filePath, path, previous_path }]
  );
});

/** `push_files`: a commit of several. */
const pushesFiles: ToolPuts = Effect.fnUntraced(function* (fields, origin) {
  return yield* commitsOf(
    yield* projectOf(fields, origin),
    yield* textIn(fields, "branch"),
    listIn(fields.files)
  );
});

/** `add_commit`: a commit of its actions on a branch, or on a new one that begins where it says. */
const addsCommit: ToolPuts = Effect.fnUntraced(function* (fields, origin) {
  const from = yield* maybeTextIn(fields, "start_project");
  const repo = yield* projectOf(fields, origin);
  if (from !== undefined && from !== repo) {
    return yield* new Untold({ why: `it begins in another project, ${from}` });
  }
  const at =
    (yield* maybeTextIn(fields, "start_sha")) ??
    (yield* maybeTextIn(fields, "start_branch")) ??
    (yield* textIn(fields, "branch"));
  return yield* commitsOf(repo, at, listIn(fields.actions));
});

/** The commit or branch that field `name` names put on a branch or a tag, the default branch's where it names none. */
const putsNamed =
  (name: string): ToolPuts =>
  (fields, origin) =>
    Effect.gen(function* () {
      const at = yield* maybeTextIn(fields, name);
      return [{ at, repo: yield* projectOf(fields, origin) }];
    });

const MERGE_REQUEST = /\/merge_requests\/(\d+)/u;

/** The fields that leave a merge to GitLab for later. */
const LATER = ["auto_merge", "merge_when_pipeline_succeeds", "strategy"];
const NOT_SO: ReadonlySet<unknown> = new Set([false, "false", 0, "0"]);

/** A merge request merged: held to the head it names or is at; later only where it is of a branch of the project itself, whose every push is judged. */
const mergesRequest: ToolPuts = Effect.fnUntraced(
  function* (fields, origin, takes) {
    const repo = yield* projectOf(fields, origin);
    const number = yield* numberIn(
      {
        merge_request_iid:
          MERGE_REQUEST.exec(String(fields.url ?? ""))?.[1] ??
          fields.merge_request_iid,
      },
      "merge_request_iid"
    );
    if (valuesIn(fields, LATER).some((value) => !NOT_SO.has(value))) {
      yield* mergesOwnLater(
        "gitlab",
        origin,
        repo,
        number,
        "a merge that isn't left for later (no `strategy` or `auto_merge`)"
      );
    }
    return yield* mergesNow(
      fields,
      repo,
      `refs/merge-requests/${number}/head`,
      takes.has("sha") ? "sha" : undefined,
      isOwnPull("gitlab", origin, repo, number)
    );
  }
);

/** A commit that GitLab makes itself: `what` of. */
const madeThere =
  (what: string): ToolPuts =>
  () =>
    Effect.fail(
      new Untold({ why: `GitLab makes the commit of ${what} itself` })
    );

/** A GraphQL call: a query reads, and no table has what a mutation writes. */
const graphql: ToolPuts = ({ query }) => {
  try {
    const writes = parse(String(query)).definitions.some(
      (one) =>
        one.kind === Kind.OPERATION_DEFINITION &&
        one.operation !== OperationTypeNode.QUERY
    );
    return writes ? Effect.fail(new Unrecognized()) : Effect.succeed([]);
  } catch {
    return Effect.fail(new Untold({ why: "its query can't be read" }));
  }
};

/** What each puts there. */
export const GITLAB_TOOLS: Readonly<
  Record<CommittingTool<"gitlab">, ToolPuts>
> = {
  accept_merge_request: mergesRequest,
  add_branch: putsNamed("ref"),
  add_commit: addsCommit,
  apply_suggestion: madeThere("a suggestion"),
  create_branch: putsNamed("ref"),
  create_or_update_file: writesFile,
  // Its tag is made at `ref` where it isn't there yet.
  create_release: putsNamed("ref"),
  create_tag: putsNamed("ref"),
  execute_graphql: graphql,
  gitlab_api_request: () => Effect.fail(new Unrecognized()),
  merge_merge_request: mergesRequest,
  push_files: pushesFiles,
  rebase_merge_request: madeThere("a rebase"),
  update_default_branch: putsNamed("default_branch"),
  update_file_patch: writesFile,
  update_project: putsNamed("default_branch"),
};

/** A call whose text holds a quick action that merges, rebases or tags. */
export const quickAction: ToolPuts = () =>
  Effect.fail(
    new Untold({
      why: "a line of its text is a quick action (/merge, /rebase or /tag), which GitLab runs itself. Leave that line out, and merge with the tool that merges",
    })
  );
