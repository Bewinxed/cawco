/**
 * What the tools of GitLab's MCP server that write commits (core
 * forge-tools.ts) put on a branch, by their arguments
 * (docs.gitlab.com/user/model_context_protocol/mcp_server_tools).
 */
import type { CommittingTool } from "@cawco/core/forge-tools";
import { Effect } from "effect";
import {
  type Edit,
  type Fields,
  inBase64,
  listIn,
  maybeTextIn,
  mergesOwnLater,
  numberIn,
  putAt,
  putEdits,
  type ToolPuts,
  textIn,
  treePath,
  UNGIVEN,
  Untold,
} from "./forge-calls";
import { gitlabProjectPath } from "./forges/forge";

const DOT_GIT = /\.git$/u;
const SLASHES_AROUND = /^\/+|\/+$/gu;
/** Where a URL's project ends and what is in it begins. */
const PROJECT_END = /\/-\/|[?#]/u;
const NUMBER = /^\d+$/u;

/** The project a call names, as `<group>/<name>`: by its URL or a URL of something in it, else by its path, which GitLab is asked for a project given by its number. */
const projectOf = Effect.fnUntraced(function* (fields: Fields, origin: string) {
  const url = yield* maybeTextIn(fields, "url");
  if (url === undefined) {
    const id = String(fields.project_id ?? "");
    if (!NUMBER.test(id)) {
      return yield* textIn(fields, "project_id");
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

/** What one of `add_commit`'s actions changes. */
const actionEdits = Effect.fnUntraced(function* (action: Fields) {
  const path = treePath(yield* textIn(action, "file_path"));
  const given = typeof action.content === "string" ? action.content : undefined;
  const content =
    given === undefined || action.encoding === "base64"
      ? (given ?? UNGIVEN)
      : inBase64(given);
  switch (action.action) {
    case "create":
    case "update":
      return [{ content, path }];
    case "delete":
      return [{ path }];
    case "move":
      return [
        { path: treePath(yield* textIn(action, "previous_path")) },
        { content, path },
      ];
    case "chmod":
      return [
        {
          content: UNGIVEN,
          mode: action.execute_filemode === true ? "100755" : "100644",
          path,
        },
      ];
    default:
      return yield* new Untold({
        why: `"${String(action.action)}" is no change of a file it knows`,
      });
  }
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
  const edits: Edit[] = [];
  for (const action of listIn(fields.actions)) {
    edits.push(...(yield* actionEdits(action)));
  }
  return yield* putEdits(repo, at, edits);
});

/** The commit or branch that field `name` names put on a branch. */
const putsNamed =
  (name: string): ToolPuts =>
  (fields, origin) =>
    projectOf(fields, origin).pipe(
      Effect.flatMap((repo) => putAt(repo, textIn(fields, name)))
    );

const MERGE_REQUEST = /\/merge_requests\/(\d+)/u;

/** `accept_merge_request`: it merges only the head it names, or nothing; later, with a `strategy`, only a branch of the project itself, whose every push is judged. */
const mergesRequest: ToolPuts = Effect.fnUntraced(function* (fields, origin) {
  const repo = yield* projectOf(fields, origin);
  if (yield* maybeTextIn(fields, "strategy")) {
    const number = yield* numberIn(
      {
        merge_request_iid:
          MERGE_REQUEST.exec(String(fields.url ?? ""))?.[1] ??
          fields.merge_request_iid,
      },
      "merge_request_iid"
    );
    yield* mergesOwnLater(
      "gitlab",
      origin,
      repo,
      number,
      "`accept_merge_request` without `strategy`"
    );
  }
  return yield* putAt(repo, textIn(fields, "sha"));
});

/** What each puts there. */
export const GITLAB_TOOLS: Readonly<
  Record<CommittingTool<"gitlab">, ToolPuts>
> = {
  accept_merge_request: mergesRequest,
  add_branch: putsNamed("ref"),
  add_commit: addsCommit,
  apply_suggestion: () =>
    Effect.fail(
      new Untold({ why: "GitLab makes the commit of a suggestion itself" })
    ),
  create_branch: putsNamed("ref"),
};

/** A call whose text holds a quick action that merges, rebases or tags. */
export const quickAction: ToolPuts = () =>
  Effect.fail(
    new Untold({
      why: "a line of its text is a quick action (/merge, /rebase or /tag), which GitLab runs itself. Leave that line out, and merge with accept_merge_request",
    })
  );
