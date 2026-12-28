/**
 * Which commits a call to GitHub's API puts on a branch, as a push would:
 * every call GitHub documents that moves a branch or a tag, makes a commit on
 * one, merges into one or makes another branch the default one, in REST
 * (github.com/github/rest-api-description) and in GraphQL
 * (docs.github.com/public/fpt/schema.docs.graphql), and by the tools of its MCP
 * server (core github-calls.ts `COMMITTING_TOOLS`). Any other call puts none
 * there: a commit or a tree made by itself is on no branch until one of these
 * names it.
 */
import { posix } from "node:path";
import type { CommittingTool } from "@cawco/core/github-calls";
import { Effect, Predicate } from "effect";
import {
  type DocumentNode,
  Kind,
  type ObjectFieldNode,
  type OperationDefinitionNode,
  OperationTypeNode,
  parse,
  print,
  type ValueNode,
  valueFromASTUntyped,
  visit,
} from "graphql";
import { type GitHubReads, type Pull, repoPath, Untold } from "./github-reads";

type Fields = Record<string, unknown>;

/** A file a call writes into the commit it makes, its content in Base64; one with none is taken away. */
export interface Edit {
  content?: string;
  /** Its mode where the call sets it; else it keeps the one it has. */
  mode?: string;
  path: string;
}

/** Commits a call puts on a branch of `repo`, an API path. */
export interface Put {
  /** The commit, by its id or a branch's name; the default branch's where the call names none. */
  at?: string;
  /** What the call changes on top of it. */
  edits?: readonly Edit[];
  /** The field that holds the call to the commit that was judged, where it left it out. */
  heldBy?: string;
  repo: string;
}

/** What a call puts on branches; none, or why it can't be told. */
type Puts = Effect.Effect<readonly Put[], Untold>;

/** Field `name` of a call as the text it must be. */
const textIn = (
  fields: Fields,
  name: string
): Effect.Effect<string, Untold> => {
  const value = fields[name];
  return typeof value === "string" && value !== ""
    ? Effect.succeed(value)
    : Effect.fail(new Untold({ why: `it names no ${name}` }));
};

/** Field `name` of a call where it has one; an empty one is none, as GitHub reads it. */
const maybeTextIn = (
  fields: Fields,
  name: string
): Effect.Effect<string | undefined, Untold> =>
  fields[name] === undefined || fields[name] === null || fields[name] === ""
    ? Effect.succeed(undefined)
    : textIn(fields, name);

const LEADING_SLASHES = /^\/+/u;

/** A path of a repository as its tree names it. */
const treePath = (path: string): string =>
  posix.normalize(path).replace(LEADING_SLASHES, "");

/** The one put of `at` in `repo`. */
const putAt = (repo: string, at: Effect.Effect<string, Untold>): Puts =>
  at.pipe(Effect.map((rev) => [{ at: rev, repo }]));

/** A merge of `pull`, which field `name` holds to a head. */
const mergeOf = (pull: Pull, fields: Fields, name: string): Puts =>
  maybeTextIn(fields, name).pipe(
    Effect.map((given) => [
      given === undefined
        ? { at: pull.head, heldBy: name, repo: pull.repo }
        : { at: given, repo: pull.repo },
    ])
  );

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
    case "merge":
    case "merge-async":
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

/**
 * What a REST write puts on a branch, `rest` being its path under its
 * repository's; undefined for one that puts nothing there, whatever its
 * fields. By its path more than its method: GitHub takes a `POST` for a
 * `PATCH`.
 */
export const restCall = (
  method: string,
  rest: readonly string[]
): RestPuts | undefined => {
  const [first = "", second = "", ...more] = rest;
  const last = (more.at(-1) ?? "").toLowerCase();
  const isGone = method === "DELETE";
  if (first.toLowerCase() === "contents") {
    return writesFile(rest.slice(1).join("/"), isGone);
  }
  if (isGone) {
    return;
  }
  switch (first.toLowerCase()) {
    case "":
      return putsAnyNamed("default_branch");
    case "git":
      return second.toLowerCase() === "refs" ? putsNamed("sha") : undefined;
    case "merges":
      return putsNamed("head");
    case "merge-upstream":
      return syncsFork;
    case "branches":
      return last === "rename"
        ? (_reads, repo) =>
            Effect.succeed([
              { at: [second, ...more.slice(0, -1)].join("/"), repo },
            ])
        : undefined;
    case "releases":
      return more.length === 0 && second !== "generate-notes"
        ? putsAnyNamed("target_commitish")
        : undefined;
    case "pulls":
      return more.length === 1 ? pullPuts(second, last) : undefined;
    default:
      return;
  }
};

/** `value` as the fields of an input object; none for anything else. */
const fieldsIn = (value: unknown): Fields =>
  Predicate.isObject(value) ? { ...value } : {};

/** `value` as a list of input objects; GraphQL takes one for a list of one. */
const listIn = (value: unknown): Fields[] =>
  (Array.isArray(value) ? value : [value ?? []].flat()).map(fieldsIn);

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
  ["enablePullRequestAutoMerge", mergesPull],
  ["enqueuePullRequest", mergesPull],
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

/** A call to GitHub's API that puts commits on a branch. */
export interface Call {
  /** Sets the call's field `field`, which it left out or empty. */
  hold: (field: string, commit: string) => void;
  /** What a refusal names it by. */
  name: string;
  puts: (reads: GitHubReads) => Puts;
}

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

/**
 * The calls GraphQL request `body` makes, wherever in its document they
 * stand; undefined for one that can't be read.
 */
export const graphqlAsked = (body: Fields): Asked | undefined => {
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
  const calls: Call[] = [];
  visit(document, {
    Field: ({ arguments: args = [], name }) => {
      const puts = MUTATIONS.get(name.value);
      if (!puts) {
        return;
      }
      const input = args.find((one) => one.name.value === "input")?.value;
      const fields = fieldsIn(input && valueFromASTUntyped(input, variables));
      calls.push({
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
        name: `\`${name.value}\``,
        puts: (reads) => puts(reads, fields),
      });
    },
  });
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

/** The call a REST write on `repo` makes, `name` saying which and `puts` what it puts there by its `fields`. */
export const restAsked = (
  name: string,
  repo: string,
  puts: RestPuts,
  fields: Fields
): Asked => ({
  body: () => JSON.stringify(fields),
  calls: [
    {
      hold: (field, commit) => {
        fields[field] = commit;
      },
      name,
      puts: (reads) => puts(reads, repo, fields),
    },
  ],
});

const inBase64 = (text: string): string => Buffer.from(text).toString("base64");

/** The pull request that field `name` of a tool's call numbers. */
const numbered = (
  reads: GitHubReads,
  repo: string,
  fields: Fields,
  name: string
) => {
  const number = Number(fields[name]);
  return Number.isInteger(number)
    ? reads.pullAt(repo, String(number))
    : Effect.fail(new Untold({ why: `it names no ${name}` }));
};

/** `push_files`: a commit of ordinary files, on a branch that begins at the default one where it isn't there yet. */
const pushesFiles: RestPuts = Effect.fnUntraced(
  function* (_reads, repo, fields) {
    const edits: Edit[] = [];
    for (const one of listIn(fields.files)) {
      edits.push({
        content: inBase64(String(one.content)),
        mode: "100644",
        path: treePath(yield* textIn(one, "path")),
      });
    }
    return [{ at: yield* textIn(fields, "branch"), edits, repo }];
  }
);

/** What each tool of GitHub's MCP server that puts commits on a branch puts there, by its arguments. */
const TOOLS: Readonly<Record<CommittingTool, RestPuts>> = {
  create_branch: (_reads, repo, fields) =>
    maybeTextIn(fields, "from_branch").pipe(Effect.map((at) => [{ at, repo }])),
  create_or_update_file: (reads, repo, fields) =>
    Effect.gen(function* () {
      const content = inBase64(yield* textIn(fields, "content"));
      const path = yield* textIn(fields, "path");
      return yield* writesFile(path, false)(reads, repo, {
        ...fields,
        content,
      });
    }),
  delete_file: (reads, repo, fields) =>
    textIn(fields, "path").pipe(
      Effect.flatMap((path) => writesFile(path, true)(reads, repo, fields))
    ),
  enable_pull_request_auto_merge: (reads, repo, fields) =>
    numbered(reads, repo, fields, "pull_number").pipe(
      Effect.flatMap((pull) => mergeOf(pull, fields, "expected_head_sha"))
    ),
  merge_pull_request: (reads, repo, fields) =>
    numbered(reads, repo, fields, "pullNumber").pipe(
      Effect.flatMap((pull) => mergeOf(pull, fields, "expectedHeadSha"))
    ),
  push_files: pushesFiles,
  update_pull_request_branch: (reads, repo, fields) =>
    numbered(reads, repo, fields, "pullNumber").pipe(
      Effect.map(({ base }) => [{ at: base, repo }])
    ),
};

/** The call of `tool` with `input`, which sets the fields that hold it in `held`. */
export const toolCall = (
  tool: CommittingTool,
  input: Fields,
  held: Record<string, string>
): Call => ({
  hold: (field, commit) => {
    held[field] = commit;
  },
  name: `\`${tool}\``,
  puts: (reads) =>
    Effect.gen(function* () {
      const names = Object.keys(input).map((one) => one.toLowerCase());
      if (new Set(names).size < names.length) {
        return yield* new Untold({ why: "it names a field twice" });
      }
      const owner = yield* textIn(input, "owner");
      const repo = yield* textIn(input, "repo");
      return yield* TOOLS[tool](reads, repoPath(`${owner}/${repo}`), input);
    }),
});
