/**
 * What the tools of gitea-mcp and forgejo-mcp that write commits (core
 * forge-tools.ts) put on a branch, by their arguments
 * (gitea.com/gitea/gitea-mcp and codeberg.org/goern/forgejo-mcp, operation/),
 * under the names each release of them has them by.
 */
import type { CommittingTool } from "@cawco/core/forge-tools";
import { Effect } from "effect";
import {
  type Edit,
  type Fields,
  fieldsIn,
  inBase64,
  isOwnPull,
  listIn,
  maybeTextIn,
  mergesNow,
  mergesOwnLater,
  numberIn,
  putEdits,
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

/** A field by the names it has had: a server's own in this release, then those of others. */
const oneOf = (fields: Fields, names: readonly string[]): unknown =>
  names
    .map((name) => fields[name])
    .find((value) => value !== undefined && value !== null && value !== "");

/** What a file then holds, in Base64; what the call doesn't say, where it edits or moves one. */
const contentOf = ({ content, content_base64: encoded }: Fields): string => {
  if (typeof encoded === "string") {
    return encoded;
  }
  return typeof content === "string" ? inBase64(content) : UNGIVEN;
};

/** What one file of a call becomes. */
const fileEdits = Effect.fnUntraced(function* (file: Fields, isGone: boolean) {
  const path = treePath(
    yield* textIn({ path: oneOf(file, ["path", "filePath"]) }, "path")
  );
  const from = yield* maybeTextIn(file, "from_path");
  const gone: Edit[] = from === undefined ? [] : [{ path: treePath(from) }];
  return [
    ...gone,
    isGone || file.delete === true || file.operation === "delete"
      ? { path }
      : { content: contentOf(file), path },
  ];
});

/** A commit of one file, or several, on a branch, or on a new one that begins there; `isGone`, that takes its file away. */
const writesFiles =
  (isGone = false): ToolPuts =>
  (fields) =>
    Effect.gen(function* () {
      const files = listIn(fields.files);
      const edits: Edit[] = [];
      for (const file of oneOf(fields, ["path", "filePath"])
        ? [fields, ...files]
        : files) {
        edits.push(...(yield* fileEdits(file, isGone)));
      }
      return yield* putEdits(
        yield* repoOf(fields),
        yield* textIn(fields, "branch_name"),
        edits
      );
    });

/** The commit or branch that the field of one of `names` names put on a branch or a tag, the default branch's where it names none. */
const putsNamed =
  (...names: readonly string[]): ToolPuts =>
  (fields) =>
    Effect.gen(function* () {
      const at = yield* maybeTextIn({ at: oneOf(fields, names) }, "at");
      return [{ at, repo: yield* repoOf(fields) }];
    });

/** The field that holds a merge to a commit. */
const HEAD = "head_commit_id";

/** A pull request merged or put in the merge queue, held to its head, and later only where it is the repository's own; its branch brought up to the one it goes to is Gitea's to make. */
const pullPuts: ToolPuts = Effect.fnUntraced(function* (fields, origin, takes) {
  const number = yield* numberIn(
    { pull_number: oneOf(fields, ["pull_number", "index"]) },
    "pull_number"
  );
  if (fields.method === "update_branch") {
    return yield* new Untold({
      why: "Gitea makes the commit that updates a pull request's branch itself",
    });
  }
  const repo = yield* repoOf(fields);
  if (fields.method === "enqueue" || fields.merge_when_checks_succeed) {
    yield* mergesOwnLater(
      "gitea",
      origin,
      repo,
      number,
      "a merge without `merge_when_checks_succeed`"
    );
  }
  return yield* mergesNow(
    fields,
    repo,
    `refs/pull/${number}/head`,
    // forgejo-mcp and early gitea-mcp releases take none.
    takes.has(HEAD) ? HEAD : undefined,
    isOwnPull("gitea", origin, repo, number)
  );
});

/** The branch that a change of a repository's settings makes the default one, if it does. */
const putsDefault: ToolPuts = (fields, origin, takes) =>
  putsNamed("default_branch")(
    { ...fields, ...fieldsIn(fields.options) },
    origin,
    takes
  );

// A release's tag is made at its target where it isn't there yet.
const putsRelease = putsNamed("target", "target_commitish");

/** What each puts there. */
export const GITEA_TOOLS: Readonly<Record<CommittingTool<"gitea">, ToolPuts>> =
  {
    branch_write: (fields, origin, takes) =>
      putsNamed(fields.method === "rename" ? "branch" : "old_branch")(
        fields,
        origin,
        takes
      ),
    change_files: writesFiles(),
    create_branch: putsNamed("old_branch"),
    create_file: writesFiles(),
    create_or_update_file: writesFiles(),
    create_release: putsRelease,
    create_tag: putsNamed("target"),
    delete_file: writesFiles(true),
    edit_release: putsRelease,
    edit_repo: putsDefault,
    merge_pull_request: pullPuts,
    pull_request_write: pullPuts,
    release_write: putsRelease,
    rename_branch: putsNamed("branch"),
    repo_write: putsDefault,
    tag_write: putsNamed("target"),
    update_file: writesFiles(),
  };
