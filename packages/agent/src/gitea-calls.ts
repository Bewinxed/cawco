/**
 * What the tools of gitea-mcp that write commits (core forge-tools.ts) put on
 * a branch, by their arguments (gitea.com/gitea/gitea-mcp, operation/).
 */
import type { CommittingTool } from "@cawco/core/forge-tools";
import { Effect } from "effect";
import {
  type Edit,
  type Fields,
  fieldsIn,
  inBase64,
  listIn,
  maybeTextIn,
  mergesOwnLater,
  numberIn,
  type Put,
  type ToolPuts,
  textIn,
  treePath,
  UNGIVEN,
  Untold,
} from "./forge-calls";

/** The repository a call names, as `<owner>/<name>`. */
const repoOf = Effect.fnUntraced(function* (fields: Fields) {
  return `${yield* textIn(fields, "owner")}/${yield* textIn(fields, "repo")}`;
});

/** What one file of a `create_or_update_file` becomes: `edits` in it, or one moved, holds what the call doesn't say. */
const fileEdits = Effect.fnUntraced(function* (file: Fields) {
  const path = treePath(yield* textIn(file, "path"));
  const from = yield* maybeTextIn(file, "from_path");
  const gone: Edit[] = from === undefined ? [] : [{ path: treePath(from) }];
  return file.delete === true
    ? [...gone, { path }]
    : [
        ...gone,
        {
          content:
            typeof file.content === "string" ? inBase64(file.content) : UNGIVEN,
          path,
        },
      ];
});

/** `create_or_update_file`: a commit of one file, or several, on a branch, or on a new one that begins there. */
const writesFiles: ToolPuts = Effect.fnUntraced(function* (fields) {
  const edits: Edit[] = [];
  const files = listIn(fields.files);
  for (const file of fields.path ? [fields, ...files] : files) {
    edits.push(...(yield* fileEdits(file)));
  }
  return [
    {
      at: yield* textIn(fields, "branch_name"),
      edits,
      repo: yield* repoOf(fields),
    },
  ];
});

const deletesFile: ToolPuts = Effect.fnUntraced(function* (fields) {
  return [
    {
      at: yield* textIn(fields, "branch_name"),
      edits: [{ path: treePath(yield* textIn(fields, "path")) }],
      repo: yield* repoOf(fields),
    },
  ];
});

/** The commit or branch that field `name` of `of` names, the default branch's where it names none. */
const putsNamed = Effect.fnUntraced(function* (
  fields: Fields,
  name: string
): Effect.fn.Return<readonly Put[], Untold> {
  return [
    { at: yield* maybeTextIn(fields, name), repo: yield* repoOf(fields) },
  ];
});

/** A pull request merged or put in the merge queue, held to its head, and later only where it is the repository's own; its branch brought up to the one it goes to is Gitea's to make. */
const pullPuts: ToolPuts = Effect.fnUntraced(function* (fields, origin) {
  const number = yield* numberIn(fields, "pull_number");
  if (fields.method === "update_branch") {
    return yield* new Untold({
      why: "Gitea makes the commit that updates a pull request's branch itself",
    });
  }
  const given = yield* maybeTextIn(fields, "head_commit_id");
  const repo = yield* repoOf(fields);
  if (fields.method === "enqueue" || fields.merge_when_checks_succeed) {
    yield* mergesOwnLater(
      `${origin}/${repo}`,
      number,
      '`method: "merge"` without `merge_when_checks_succeed`'
    );
  }
  return [
    given === undefined
      ? { at: `refs/pull/${number}/head`, heldBy: "head_commit_id", repo }
      : { at: given, repo },
  ];
});

/** What each puts there. */
export const GITEA_TOOLS: Readonly<Record<CommittingTool<"gitea">, ToolPuts>> =
  {
    branch_write: (fields) =>
      putsNamed(fields, fields.method === "rename" ? "branch" : "old_branch"),
    create_or_update_file: writesFiles,
    delete_file: deletesFile,
    pull_request_write: pullPuts,
    // Its tag is made at `target` where it isn't there yet.
    release_write: (fields) => putsNamed(fields, "target"),
    // Its settings, the default branch among them.
    repo_write: Effect.fnUntraced(function* (fields) {
      const { default_branch } = fieldsIn(fields.options);
      return yield* putsNamed({ ...fields, default_branch }, "default_branch");
    }),
    tag_write: (fields) => putsNamed(fields, "target"),
  };
