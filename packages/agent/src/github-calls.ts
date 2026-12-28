/**
 * Which commits a call to GitHub puts on a branch, as a push would: every call
 * GitHub documents that moves a branch or a tag, makes a commit on one, merges
 * into one or makes another branch the default one, in REST
 * (github.com/github/rest-api-description), in GraphQL
 * (docs.github.com/public/fpt/schema.docs.graphql) and by the tools of its MCP
 * server (core forge-tools.ts); and which writes put none there: a commit or a
 * tree made by itself is on no branch until one of these names it. A write in
 * neither is {@link Unrecognized}.
 */
import type { CommittingTool } from "@cawco/core/forge-tools";
import { Effect, Predicate } from "effect";
import {
  type DocumentNode,
  type FieldNode,
  Kind,
  type ObjectFieldNode,
  type OperationDefinitionNode,
  OperationTypeNode,
  parse,
  print,
  type SelectionSetNode,
  type ValueNode,
  valueFromASTUntyped,
  visit,
} from "graphql";
import {
  type Call,
  type Edit,
  type Fields,
  fieldsIn,
  inBase64,
  listIn,
  MergesLater,
  maybeTextIn,
  mergesNow,
  numberIn,
  oneOf,
  type Put,
  type Puts,
  pathsIn,
  putAt,
  putEdits,
  type ToolPuts,
  textIn,
  treePath,
  Unrecognized,
  Untold,
} from "./forge-calls";
import { QUIET_MUTATIONS } from "./github-quiet-mutations";
import { type GitHubReads, type Pull, repoPath } from "./github-reads";

/** A merge of `pull`, which field `heldBy` of the call holds to a head, where it takes one. */
const mergeOf = (
  { head, isOwn, repo }: Pull,
  fields: Fields,
  heldBy: string | undefined
): Puts => mergesNow(fields, repo, head, heldBy, Effect.succeed(isOwn));

/** {@link mergeOf} for a merge that GitHub makes later, once `pull` may merge: only of a branch of the repository itself, whose every push is judged. `now` is the call that merges it at once. */
const laterMergeOf = (
  pull: Pull,
  fields: Fields,
  heldBy: string | undefined,
  now: string
): Puts =>
  pull.isOwn
    ? mergeOf(pull, fields, heldBy)
    : Effect.fail(new MergesLater({ now }));

/** What a REST call on `repo` puts there, by its fields. */
type RestPuts = (reads: GitHubReads, repo: string, fields: Fields) => Puts;

/** A file of a repository written, or with `isGone` taken away. */
const writesFile =
  (path: string, isGone: boolean): RestPuts =>
  (_reads, repo, fields) =>
    Effect.gen(function* () {
      const at = yield* maybeTextIn(fields, "branch");
      const { content } = fields;
      if (!isGone && typeof content !== "string") {
        return yield* new Untold({ why: "it names no content" });
      }
      return [
        {
          at,
          edits: [
            {
              path: treePath(path),
              ...(isGone ? {} : { content: String(content) }),
            },
          ],
          repo,
        },
      ];
    });

/** The commit or branch that field `name` names put there. */
const putsNamed =
  (name: string): RestPuts =>
  (_reads, repo, fields) =>
    putAt(repo, textIn(fields, name));

/** {@link putsNamed} for a call that may leave the field out, and then puts nothing. */
const putsAnyNamed =
  (name: string): RestPuts =>
  (_reads, repo, fields) =>
    maybeTextIn(fields, name).pipe(
      Effect.map((at) => (at === undefined ? [] : [{ at, repo }]))
    );

/** A fork's branch brought up to the one of its name in the repository it is a fork of. */
const syncsFork: RestPuts = (reads, repo, fields) =>
  Effect.gen(function* () {
    const { parent } = yield* reads.repoAt(repo);
    if (!parent) {
      return yield* new Untold({ why: "the repository is no fork" });
    }
    return yield* putAt(repoPath(parent.full_name), textIn(fields, "branch"));
  });

/** A write on pull request `number`, by the last word of its path. */
const pullPuts = (number: string, word: string): RestPuts | undefined => {
  switch (word) {
    case "merge-async":
      // It goes to the merge queue unless it says that it merges directly.
      return (reads, repo, fields) =>
        reads
          .pullAt(repo, number)
          .pipe(
            Effect.flatMap((pull) =>
              fields.merge_action === "direct_merge"
                ? mergeOf(pull, fields, "sha")
                : laterMergeOf(
                    pull,
                    fields,
                    "sha",
                    '`merge_action: "direct_merge"`'
                  )
            )
          );
    case "merge":
      return (reads, repo, fields) =>
        reads
          .pullAt(repo, number)
          .pipe(Effect.flatMap((pull) => mergeOf(pull, fields, "sha")));
    case "update-branch":
      return (reads, repo) =>
        reads
          .pullAt(repo, number)
          .pipe(Effect.map(({ base }) => [{ at: base, repo }]));
    default:
      return;
  }
};

/** What of a repository GitHub's REST API writes with no commit, by the first word of its path there. A deployment merges the default branch alone. */
const QUIET_PARTS: ReadonlySet<string> = new Set([
  "actions",
  "agents",
  "attestations",
  "autolinks",
  "automated-security-fixes",
  "check-runs",
  "check-suites",
  "code-quality",
  "codespaces",
  "collaborators",
  "comments",
  "commits",
  "copilot",
  "dependabot",
  "dependency-graph",
  "deployments",
  "dispatches",
  "environments",
  "forks",
  "generate",
  "hooks",
  "immutable-releases",
  "interaction-limits",
  "invitations",
  "issues",
  "keys",
  "labels",
  "milestones",
  "notifications",
  "pages",
  "private-vulnerability-reporting",
  "properties",
  "rulesets",
  "secret-scanning",
  "security-advisories",
  "stacks",
  "statuses",
  "subscription",
  "topics",
  "transfer",
  "vulnerability-alerts",
]);

/** The writes with no commit of the parts that have some with one. */
const QUIET_CALLS =
  /^(?:git\/(?:blobs|commits|tags|trees)|branches\/.+\/protection(?:\/.+)?|code-scanning\/(?:agentic-autofixes|ai-scan|alerts\/[^/]+(?:\/autofix)?|codeql\/.+|default-setup|sarifs)|pulls(?:\/comments\/.+|\/[^/]+(?:\/(?:artifacts|codespaces|comments|copilot-code-review|requested_reviewers|reviews)(?:\/.+)?)?)?|releases\/(?:assets\/[^/]+|generate-notes|[^/]+\/(?:assets|reactions)))$/iu;

/** What else GitHub's REST API writes, by the first word of its path: none of it is a repository's branch. */
const QUIET_ROOTS: ReadonlySet<string> = new Set([
  "agents",
  "app",
  "app-manifests",
  "applications",
  "credentials",
  "enterprises",
  "gists",
  "installation",
  "markdown",
  "notifications",
  "organizations",
  "orgs",
  "teams",
  "user",
  "users",
]);

const commitsAutofix: RestPuts = () =>
  Effect.fail(
    new Untold({ why: "GitHub makes the commit of an autofix itself" })
  );

const UNRECOGNIZED: Puts = Effect.fail(new Unrecognized());

/** A REST write as its path says it: in a repository, by its path in the API and what it `puts` there by its fields. */
interface RestCall {
  puts: RestPuts;
  repo: string;
}

/** A repository's writes that are the whole of their part's path, and put commits on a branch. */
const WHOLE_PARTS: ReadonlyMap<string, RestPuts> = new Map([
  ["", putsAnyNamed("default_branch")],
  ["merge-upstream", syncsFork],
  ["merges", putsNamed("head")],
]);

/** What a write of `part` of a repository, that may put commits on a branch, puts there; undefined for one that isn't known. */
const partPuts = (
  part: string,
  [second = "", ...more]: readonly string[]
): RestPuts | undefined => {
  const last = (more.at(-1) ?? "").toLowerCase();
  switch (part) {
    case "git":
      return second.toLowerCase() === "refs" ? putsNamed("sha") : undefined;
    case "branches": {
      const at = [second, ...more.slice(0, -1)].join("/");
      return last === "rename"
        ? (_reads, repo) => Effect.succeed([{ at, repo }])
        : undefined;
    }
    case "releases":
      return more.length === 0 ? putsAnyNamed("target_commitish") : undefined;
    case "pulls":
      return more.length === 1 ? pullPuts(second, last) : undefined;
    case "code-scanning":
      return last === "commits" ? commitsAutofix : undefined;
    default:
      return second === "" ? WHOLE_PARTS.get(part) : undefined;
  }
};

/** What a REST write puts on a branch, `rest` being its path under its repository's. */
const restPuts = (
  method: string,
  rest: readonly string[]
): RestPuts | "nothing" => {
  const [first = "", ...under] = rest;
  const part = first.toLowerCase();
  const isGone = method === "DELETE";
  if (part === "contents") {
    return writesFile(under.join("/"), isGone);
  }
  // What is taken away but a file puts no commit anywhere.
  return isGone || QUIET_PARTS.has(part) || QUIET_CALLS.test(rest.join("/"))
    ? "nothing"
    : (partPuts(part, under) ?? (() => UNRECOGNIZED));
};

/**
 * What the REST write of `method` at `path`, its words in order, puts on a
 * branch; `nothing` where its path says that it puts none, whatever its
 * fields. By its path more than its method: GitHub takes a `POST` for a
 * `PATCH`.
 */
export const restCall = (
  method: string,
  path: readonly string[]
): RestCall | "nothing" => {
  const [first = "", ...under] = path;
  const root = first.toLowerCase();
  // A repository by its name, or by its id, as GitHub redirects a renamed one.
  const parts = { repos: 2, repositories: 1 }[root];
  if (parts === undefined || under.length < parts) {
    return QUIET_ROOTS.has(root)
      ? "nothing"
      : { puts: () => UNRECOGNIZED, repo: "" };
  }
  const puts = restPuts(method, under.slice(parts));
  return puts === "nothing"
    ? "nothing"
    : {
        puts,
        repo: [root, ...under.slice(0, parts)]
          .map(encodeURIComponent)
          .join("/"),
      };
};

/** `fileChanges` of a `createCommitOnBranch`. */
const editsIn = Effect.fnUntraced(function* (changes: unknown) {
  const { additions, deletions } = fieldsIn(changes);
  const edits: Edit[] = [];
  for (const one of listIn(deletions)) {
    edits.push({ path: treePath(yield* textIn(one, "path")) });
  }
  for (const one of listIn(additions)) {
    edits.push({
      content: String(one.contents),
      path: treePath(yield* textIn(one, "path")),
    });
  }
  return edits;
});

/** The repository of a `createCommitOnBranch`'s branch, named by the branch's id or by the repository's name. */
const branchRepo = (reads: GitHubReads, branch: Fields) => {
  const { id, repositoryNameWithOwner: name } = branch;
  if (typeof name === "string" && (id === undefined || id === null)) {
    return Effect.succeed(repoPath(name));
  }
  return name === undefined || name === null
    ? repoOf(reads, branch, "id")
    : Effect.fail(new Untold({ why: "it names its branch in two ways" }));
};

/** The repository that the id in field `name` is of. */
const repoOf = (reads: GitHubReads, fields: Fields, name: string) =>
  textIn(fields, name).pipe(
    Effect.flatMap(reads.nodeAt),
    Effect.map(({ repo }) => repo)
  );

/** The pull request a mutation names. */
const pullOf = Effect.fnUntraced(function* (
  reads: GitHubReads,
  fields: Fields
) {
  const id = yield* textIn(fields, "pullRequestId");
  const { pull } = yield* reads.nodeAt(id);
  return pull ?? (yield* new Untold({ why: `${id} is no pull request` }));
});

/** An id of nothing: where a ref is to be deleted. */
const NO_OBJECT = /^0+$/u;

/** What a mutation puts on a branch, by the fields of its `input`. */
type MutationPuts = (reads: GitHubReads, fields: Fields) => Puts;

const mergesPull: MutationPuts = (reads, fields) =>
  pullOf(reads, fields).pipe(
    Effect.flatMap((pull) => mergeOf(pull, fields, "expectedHeadOid"))
  );

/** A pull request that merges by itself, or from the queue, later. */
const mergesPullLater: MutationPuts = (reads, fields) =>
  pullOf(reads, fields).pipe(
    Effect.flatMap((pull) =>
      laterMergeOf(
        pull,
        fields,
        "expectedHeadOid",
        "`mergePullRequest` (`gh pr merge` without `--auto`)"
      )
    )
  );

/** Puts the commit that field `oid` names in the repository that field `by` names. */
const movesTo =
  (by: string, oid: string): MutationPuts =>
  (reads, fields) =>
    repoOf(reads, fields, by).pipe(
      Effect.flatMap((repo) => putAt(repo, textIn(fields, oid)))
    );

/** `updateRefs`: several refs of one repository moved, or deleted. */
const movesSeveral: MutationPuts = Effect.fnUntraced(function* (reads, fields) {
  const repo = yield* repoOf(reads, fields, "repositoryId");
  const puts: Put[] = [];
  for (const update of listIn(fields.refUpdates)) {
    const at = yield* textIn(update, "afterOid");
    if (!NO_OBJECT.test(at)) {
      puts.push({ at, repo });
    }
  }
  return puts;
});

/** `createCommitOnBranch`: a commit of its file changes on top of the one it names. */
const commitsFiles: MutationPuts = Effect.fnUntraced(function* (reads, fields) {
  return [
    {
      at: yield* textIn(fields, "expectedHeadOid"),
      edits: yield* editsIn(fields.fileChanges),
      repo: yield* branchRepo(reads, fieldsIn(fields.branch)),
    },
  ];
});

/** `updatePullRequestBranch`: the branch a pull request goes to merged into its own. */
const updatesPull: MutationPuts = (reads, fields) =>
  pullOf(reads, fields).pipe(
    Effect.map(({ base, repo }) => [{ at: base, repo }])
  );

/** `revertPullRequest`: a commit that nothing says anything of before GitHub has made it. */
const revertsPull: MutationPuts = () =>
  Effect.fail(
    new Untold({ why: "GitHub makes the commit that takes it back itself" })
  );

/** Every mutation that puts commits on a branch. */
const MUTATIONS: ReadonlyMap<string, MutationPuts> = new Map([
  ["createCommitOnBranch", commitsFiles],
  [
    "createLinkedBranch",
    // Of its issue's repository where it names none.
    (reads, fields) =>
      movesTo(fields.repositoryId ? "repositoryId" : "issueId", "oid")(
        reads,
        fields
      ),
  ],
  ["createRef", movesTo("repositoryId", "oid")],
  ["enablePullRequestAutoMerge", mergesPullLater],
  ["enqueuePullRequest", mergesPullLater],
  ["mergeBranch", movesTo("repositoryId", "head")],
  ["mergePullRequest", mergesPull],
  ["revertPullRequest", revertsPull],
  ["updatePullRequestBranch", updatesPull],
  ["updateRef", movesTo("refId", "oid")],
  ["updateRefs", movesSeveral],
]);

/** The variables `operation` runs with: those `given`, over the defaults it declares. */
const variablesOf = (
  { variableDefinitions = [] }: OperationDefinitionNode,
  given: Fields
): Fields => ({
  ...Object.fromEntries(
    variableDefinitions.flatMap(({ defaultValue, variable }) =>
      defaultValue
        ? [[variable.name.value, valueFromASTUntyped(defaultValue)]]
        : []
    )
  ),
  ...given,
});

/** The calls a request makes, and its body as they then stand: what was read is what goes. */
export interface Asked {
  body: () => string;
  calls: readonly Call[];
}

/** The document of a GraphQL request, and the operation of it that runs; undefined where either can't be told. */
const operationIn = (
  body: Fields
): { document: DocumentNode; runs: OperationDefinitionNode } | undefined => {
  let document: DocumentNode;
  try {
    document = parse(String(body.query));
  } catch {
    return;
  }
  const all = document.definitions.filter(
    (one) => one.kind === Kind.OPERATION_DEFINITION
  );
  const runs =
    all.length === 1
      ? all[0]
      : all.find((one) => one.name?.value === body.operationName);
  return runs && { document, runs };
};

/** The fields `selected` has at its root, through any fragment: a mutation's own calls. */
const rootFields = (
  document: DocumentNode,
  { selections }: SelectionSetNode,
  within: readonly string[] = []
): FieldNode[] =>
  selections.flatMap((one) => {
    if (one.kind === Kind.FIELD) {
      return [one];
    }
    if (one.kind === Kind.INLINE_FRAGMENT) {
      return rootFields(document, one.selectionSet, within);
    }
    const name = one.name.value;
    return within.includes(name)
      ? []
      : document.definitions.flatMap((definition) =>
          definition.kind === Kind.FRAGMENT_DEFINITION &&
          definition.name.value === name
            ? rootFields(document, definition.selectionSet, [...within, name])
            : []
        );
  });

/** The calls GraphQL request `body` makes, asking GitHub with `reads`; undefined for one that can't be read. */
export const graphqlAsked = (
  reads: GitHubReads,
  body: Fields
): Asked | undefined => {
  const given = body.variables ?? {};
  const read = operationIn(body);
  if (!(read && Predicate.isObject(given))) {
    return;
  }
  const { document, runs } = read;
  if (runs.operation !== OperationTypeNode.MUTATION) {
    return { body: () => JSON.stringify(body), calls: [] };
  }
  const variables = variablesOf(runs, { ...given });
  const held = new Map<ValueNode, ObjectFieldNode>();
  const calls = rootFields(document, runs.selectionSet).flatMap(
    ({ arguments: args = [], name: { value: name } }): Call[] => {
      if (name === "__typename" || QUIET_MUTATIONS.has(name)) {
        return [];
      }
      const input = args.find((one) => one.name.value === "input")?.value;
      const fields = fieldsIn(input && valueFromASTUntyped(input, variables));
      return [
        {
          hold: (field, commit) => {
            if (input?.kind === Kind.VARIABLE) {
              variables[input.name.value] = { ...fields, [field]: commit };
            } else if (input) {
              held.set(input, {
                kind: Kind.OBJECT_FIELD,
                name: { kind: Kind.NAME, value: field },
                value: { kind: Kind.STRING, value: commit },
              });
            }
          },
          name: `\`${name}\``,
          puts: MUTATIONS.get(name)?.(reads, fields) ?? UNRECOGNIZED,
        },
      ];
    }
  );
  return {
    body: () =>
      JSON.stringify({
        ...body,
        query: print(
          visit(document, {
            ObjectValue: (node) => {
              const field = held.get(node);
              return (
                field && {
                  ...node,
                  fields: [
                    ...node.fields.filter(
                      (one) => one.name.value !== field.name.value
                    ),
                    field,
                  ],
                }
              );
            },
          })
        ),
        variables,
      }),
    calls,
  };
};

/** The call a REST write makes, `name` saying which, with its `fields`, asking GitHub with `reads`. */
export const restAsked = (
  reads: GitHubReads,
  name: string,
  { puts, repo }: RestCall,
  fields: Fields
): Asked => ({
  body: () => JSON.stringify(fields),
  calls: [
    {
      hold: (field, commit) => {
        fields[field] = commit;
      },
      name,
      puts: puts(reads, repo, fields),
    },
  ],
});

/** The pull request that a tool's call numbers, by either name that field has. */
const numbered = (reads: GitHubReads, repo: string, fields: Fields) =>
  oneOf(fields, ["pullNumber", "pull_number"]).pipe(
    Effect.flatMap((named) => numberIn(named, "pullNumber")),
    Effect.flatMap((number) => reads.pullAt(repo, String(number)))
  );

/** The file a tool's call names, written with its content, or with `isGone` taken away. */
const writesNamed = Effect.fnUntraced(function* (
  repo: string,
  fields: Fields,
  isGone: boolean
) {
  const after = isGone
    ? {}
    : { content: inBase64(yield* textIn(fields, "content")) };
  const paths = yield* pathsIn(fields);
  return yield* putEdits(
    repo,
    yield* textIn(fields, "branch"),
    paths.map((path) => ({ ...after, path }))
  );
});

/** `push_files`: a commit of ordinary files, on a branch that begins at the default one where it isn't there yet. */
const pushesFiles: RestPuts = Effect.fnUntraced(
  function* (_reads, repo, fields) {
    const edits: Edit[] = [];
    for (const one of listIn(fields.files)) {
      const content = inBase64(String(one.content));
      for (const path of yield* pathsIn(one)) {
        edits.push({ content, mode: "100644", path });
      }
    }
    return yield* putEdits(repo, yield* textIn(fields, "branch"), edits);
  }
);

/** The field that holds a tool's merge to a commit, of those it `takes`; an older server's takes none. */
const heldIn = (takes: ReadonlySet<string>): string | undefined =>
  ["expectedHeadSha", "expected_head_sha"].find((name) => takes.has(name));

/** What each tool of GitHub's MCP server that puts commits on a branch puts there, by its arguments. */
const TOOLS: Readonly<
  Record<
    CommittingTool<"github">,
    (
      reads: GitHubReads,
      repo: string,
      fields: Fields,
      takes: ReadonlySet<string>
    ) => Puts
  >
> = {
  create_branch: (_reads, repo, fields) =>
    maybeTextIn(fields, "from_branch").pipe(Effect.map((at) => [{ at, repo }])),
  create_or_update_file: (_reads, repo, fields) =>
    writesNamed(repo, fields, false),
  delete_file: (_reads, repo, fields) => writesNamed(repo, fields, true),
  enable_pull_request_auto_merge: (reads, repo, fields, takes) =>
    numbered(reads, repo, fields).pipe(
      Effect.flatMap((pull) =>
        laterMergeOf(pull, fields, heldIn(takes), "`merge_pull_request`")
      )
    ),
  merge_pull_request: (reads, repo, fields, takes) =>
    numbered(reads, repo, fields).pipe(
      Effect.flatMap((pull) => mergeOf(pull, fields, heldIn(takes)))
    ),
  push_files: pushesFiles,
  update_pull_request_branch: (reads, repo, fields) =>
    numbered(reads, repo, fields).pipe(
      Effect.map(({ base }) => [{ at: base, repo }])
    ),
};

/** What `tool` puts there, asking GitHub with `reads`. */
export const githubTool =
  (reads: GitHubReads, tool: CommittingTool<"github">): ToolPuts =>
  (fields, _origin, takes) =>
    Effect.gen(function* () {
      const owner = yield* textIn(fields, "owner");
      const repo = yield* textIn(fields, "repo");
      return yield* TOOLS[tool](
        reads,
        repoPath(`${owner}/${repo}`),
        fields,
        takes
      );
    });
