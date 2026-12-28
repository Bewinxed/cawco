/**
 * What GitHub holds, read through its API with the host's own sign-in: which
 * commit a name is, and, for a repository this host has no pool of, what a
 * commit brings to it. A call that puts commits on a branch is judged by it
 * (forge-judge.ts). Each read is a round trip, so those that need nothing of
 * each other go at once; the commits of a workspace's own origin are read
 * here on disk instead (repo-commits.ts).
 */
import { OLD_HISTORY } from "@cawco/core/rewritten-history";
import { gitDoorWords } from "@cawco/core/words/git-door";
import { answerOf } from "@cawco/providers/github/answer";
import {
  type GitHubClient,
  githubApiOf,
  githubTokenClient,
} from "@cawco/providers/github/client";
import { Effect, Predicate, Schema } from "effect";
import { EMPTY, LINK, type Standing, type Tree } from "./default-branch";
import { Untold } from "./forge-calls";
import { fromPromise, type Rejected } from "./rejected";

/** A pull request: its repository, the commit at its head, and the branch it goes to. */
export interface Pull {
  base: string;
  head: string;
  /** Whether its head is a branch of the repository itself, not of another; one whose repository is gone is not. */
  isOwn: boolean;
  repo: string;
}

/** What a GraphQL id names, by its repository. */
interface Named {
  pull?: Pull;
  repo: string;
}

/** A repository as its API path, `repos/<owner>/<name>`. */
export const repoPath = (nameWithOwner: string): string =>
  `repos/${nameWithOwner.split("/").map(encodeURIComponent).join("/")}`;

const Repo = Schema.Struct({
  full_name: Schema.String,
  node_id: Schema.String,
  parent: Schema.optional(Schema.Struct({ full_name: Schema.String })),
});
const TagObject = Schema.Struct({
  object: Schema.Struct({ sha: Schema.String }),
});
const Compared = Schema.Struct({
  ahead_by: Schema.Number,
  merge_base_commit: Schema.Struct({ sha: Schema.String }),
});
const Listed = Schema.Struct({
  tree: Schema.Array(
    Schema.Struct({
      mode: Schema.String,
      path: Schema.String,
      sha: Schema.NullOr(Schema.String),
      type: Schema.String,
    })
  ),
  truncated: Schema.Boolean,
});
const PullRead = Schema.Struct({
  base: Schema.Struct({
    ref: Schema.String,
    repo: Schema.Struct({ id: Schema.Number }),
  }),
  head: Schema.Struct({
    repo: Schema.NullOr(Schema.Struct({ id: Schema.Number })),
    sha: Schema.String,
  }),
});
const InRepo = Schema.Struct({ nameWithOwner: Schema.String });
const NodeRead = Schema.Struct({
  node: Schema.NullOr(
    Schema.Struct({
      baseRefName: Schema.optional(Schema.String),
      headRefOid: Schema.optional(Schema.String),
      isCrossRepository: Schema.optional(Schema.Boolean),
      nameWithOwner: Schema.optional(Schema.String),
      repository: Schema.optional(InRepo),
    })
  ),
});
const LinkTexts = Schema.Struct({
  node: Schema.Record(
    Schema.String,
    Schema.NullOr(Schema.Struct({ text: Schema.NullOr(Schema.String) }))
  ),
});

const NODE = `query ($id: ID!) {
  node(id: $id) {
    ... on Repository { nameWithOwner }
    ... on Ref { repository { nameWithOwner } }
    ... on Issue { repository { nameWithOwner } }
    ... on PullRequest { baseRefName headRefOid isCrossRepository repository { nameWithOwner } }
  }
}`;

/** A commit's id, or a tag's own. */
export const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/iu;
const FULL_REF = /^refs\//u;

/** What GitHub answers for a name it has no commit by: no such repository or commit, one in a repository that holds none yet, a name that is none. */
const NO_COMMIT: ReadonlySet<number | undefined> = new Set([404, 409, 422]);

/** How many links' texts one query asks for. */
const LINKS_AT_ONCE = 100;

/** The {@link GitHubReads} made with the host's `token`. */
export const readsOf = (token: string | undefined) => {
  /** Made when something is first asked: a call may need nothing of GitHub. */
  const signedIn = (): GitHubClient => {
    if (token === undefined) {
      throw new Error("this machine's gh is not signed in to GitHub");
    }
    return githubTokenClient({
      api: githubApiOf("github.com"),
      token,
      userAgent: "CawCo",
    });
  };
  const ask = (path: string, accept?: string) =>
    fromPromise(async (signal) =>
      signedIn().request(`GET /${path}`, {
        ...(accept === undefined ? {} : { headers: { accept } }),
        request: { signal },
      })
    ).pipe(Effect.map(({ data }): unknown => data));

  const untold =
    (what: string) =>
    (error: Rejected | Schema.SchemaError): Untold =>
      new Untold({
        why: `GitHub did not say ${what} (${error._tag === "Rejected" ? answerOf(error.cause).said : "an answer that can't be read"})`,
      });

  const read = <A, I>(
    path: string,
    what: string,
    schema: Schema.Codec<A, I>
  ): Effect.Effect<A, Untold> =>
    ask(path).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(schema)),
      Effect.mapError(untold(what))
    );

  const query = <A, I>(
    text: string,
    variables: Record<string, unknown>,
    what: string,
    schema: Schema.Codec<A, I>
  ): Effect.Effect<A, Untold> =>
    fromPromise(async (signal) =>
      signedIn().graphql(text, { ...variables, request: { signal } })
    ).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(schema)),
      Effect.mapError(untold(what))
    );

  /** `asked`, or undefined where GitHub has no commit by that name. */
  const ifThere = <A>(asked: Effect.Effect<A, Rejected>, what: string) =>
    asked.pipe(
      Effect.catch((error) =>
        NO_COMMIT.has(answerOf(error.cause).status)
          ? Effect.succeed(undefined)
          : Effect.fail(untold(what)(error))
      )
    );

  const repoAt = (repo: string) => read(repo, "which repository it is", Repo);

  /** The commit GitHub reads `name` as in `repo`. */
  const named = (repo: string, name: string) =>
    ifThere(
      ask(
        `${repo}/commits/${encodeURIComponent(name)}`,
        "application/vnd.github.sha"
      ),
      `which commit ${name} is`
    ).pipe(
      Effect.map((sha) => (typeof sha === "string" ? sha.trim() : undefined))
    );

  /**
   * The commit `rev` is in `repo`: by its id or that of a tag of it, else a
   * branch's name before a tag's, as every call here takes a name for a
   * branch. Undefined where there is none.
   */
  const commitAt: (
    repo: string,
    rev: string
  ) => Effect.Effect<string | undefined, Untold> = Effect.fnUntraced(
    function* (repo, rev) {
      if (FULL_REF.test(rev)) {
        return yield* named(repo, rev.replace(FULL_REF, ""));
      }
      if (!OBJECT_ID.test(rev)) {
        return (
          (yield* named(repo, `heads/${rev}`)) ?? (yield* named(repo, rev))
        );
      }
      const commit = yield* named(repo, rev);
      if (commit !== undefined) {
        return commit;
      }
      const tag = yield* ifThere(
        ask(`${repo}/git/tags/${rev}`),
        `what ${rev} is`
      );
      return tag === undefined
        ? undefined
        : yield* Schema.decodeUnknownEffect(TagObject)(tag).pipe(
            Effect.mapError(untold(`what the tag ${rev} is of`)),
            Effect.flatMap(({ object }) => commitAt(repo, object.sha))
          );
    }
  );

  /** Where the own commits of `commit` leave the history of `tip`: `isHeld` where it has none, no `base` where the two share nothing. */
  const leaves = Effect.fnUntraced(function* (
    repo: string,
    tip: string,
    commit: string
  ) {
    const what = `where ${commit} leaves the default branch`;
    const data = yield* ifThere(
      // The second page: the first carries every file the two differ in.
      ask(`${repo}/compare/${tip}...${commit}?per_page=1&page=2`),
      what
    );
    if (data === undefined) {
      return { isHeld: false };
    }
    const { ahead_by, merge_base_commit } = yield* Schema.decodeUnknownEffect(
      Compared
    )(data).pipe(Effect.mapError(untold(what)));
    return { base: merge_base_commit.sha, isHeld: ahead_by === 0 };
  });

  /** Where each of the links `oids` leads, as the link says it. */
  const linkTexts = Effect.fnUntraced(function* (
    repoId: string,
    oids: readonly string[]
  ) {
    const texts = new Map<string, string>();
    for (let at = 0; at < oids.length; at += LINKS_AT_ONCE) {
      const some = oids.slice(at, at + LINKS_AT_ONCE);
      const { node } = yield* query(
        `query ($id: ID!) { node(id: $id) { ... on Repository { ${some
          .map(
            (oid) => `o${oid}: object(oid: "${oid}") { ... on Blob { text } }`
          )
          .join(" ")} } } }`,
        { id: repoId },
        "where the links in a commit lead",
        LinkTexts
      );
      for (const oid of some) {
        const text = node[`o${oid}`]?.text;
        if (typeof text !== "string") {
          return yield* new Untold({
            why: `GitHub did not say where the link ${oid} leads`,
          });
        }
        texts.set(oid, text);
      }
    }
    return texts;
  });

  /** The tree of `commit` in `repo`, whose GraphQL id is `repoId`. */
  const treeAt = Effect.fnUntraced(function* (
    repo: string,
    repoId: string,
    commit: string
  ) {
    const { tree, truncated } = yield* read(
      `${repo}/git/trees/${commit}?recursive=1`,
      `which files ${commit} has`,
      Listed
    );
    if (truncated) {
      return yield* new Untold({
        why: `GitHub lists only some of the files of ${commit}, as it has too many`,
      });
    }
    const files = tree.filter(({ type }) => type !== "tree");
    const links = files.flatMap(({ mode, path, sha }) =>
      mode === LINK && sha ? [{ path, sha }] : []
    );
    const texts = yield* linkTexts(repoId, [
      ...new Set(links.map(({ sha }) => sha)),
    ]);
    return {
      entries: new Map(
        files.map(({ mode, path, sha }) => [path, { mode, oid: sha ?? "" }])
      ),
      links: new Map(
        links.map(({ path, sha }) => [path, texts.get(sha) ?? ""])
      ),
    } satisfies Tree;
  });

  /** `commit` in `repo`, or the default branch's own, and what it brings: asked too where `isChanged` on top of it. */
  const standing = Effect.fnUntraced(function* (
    repo: string,
    at: string | undefined,
    isChanged: boolean
  ): Effect.fn.Return<Standing, Untold> {
    const { found, tip, of } = yield* Effect.all(
      {
        found:
          at === undefined ? Effect.succeed(undefined) : commitAt(repo, at),
        of: repoAt(repo),
        tip: named(repo, "HEAD"),
      },
      { concurrency: "unbounded" }
    );
    const name = of.full_name;
    if (at !== undefined && found === undefined && !isChanged) {
      return yield* new Untold({ why: `${name} has no commit ${at}` });
    }
    // A branch that isn't there yet begins at the default one.
    const commit = found ?? tip;
    if (commit === undefined) {
      return { name, own: { tree: EMPTY, trusted: [] } };
    }
    const { base, isHeld }: { base?: string; isHeld: boolean } =
      tip === undefined || commit === tip
        ? { isHeld: commit === tip }
        : yield* leaves(repo, tip, commit);
    if (isHeld && !isChanged) {
      return { commit, name };
    }
    const treeOf = (one: string) => treeAt(repo, of.node_id, one);
    const { old, tree, trusted } = yield* Effect.all(
      {
        old: isHeld
          ? Effect.succeed({ base: undefined })
          : leaves(repo, OLD_HISTORY, commit),
        tree: treeOf(commit),
        trusted: Effect.forEach(
          [...new Set([tip, base])].filter(Predicate.isNotUndefined),
          treeOf,
          { concurrency: "unbounded" }
        ),
      },
      { concurrency: "unbounded" }
    );
    return {
      commit,
      name,
      own: {
        tree,
        trusted,
        ...(old.base === OLD_HISTORY
          ? { refused: gitDoorWords.oldHistory }
          : {}),
      },
    };
  });

  const pullAt = (repo: string, number: string): Effect.Effect<Pull, Untold> =>
    read(
      `${repo}/pulls/${encodeURIComponent(number)}`,
      `which commit pull request ${number} is at`,
      PullRead
    ).pipe(
      Effect.map(({ base, head }) => ({
        base: base.ref,
        head: head.sha,
        isOwn: head.repo?.id === base.repo.id,
        repo,
      }))
    );

  /** What the GraphQL id `id` names: a repository, or a branch, issue or pull request in one. */
  const nodeAt = Effect.fnUntraced(function* (id: string) {
    const { node } = yield* query(NODE, { id }, `what ${id} is`, NodeRead);
    const name = node?.nameWithOwner ?? node?.repository?.nameWithOwner;
    if (name === undefined) {
      return yield* new Untold({
        why: `GitHub knows no repository, branch, issue or pull request by the id ${id}`,
      });
    }
    const repo = repoPath(name);
    const {
      baseRefName: base,
      headRefOid: head,
      isCrossRepository,
    } = node ?? {};
    return {
      repo,
      ...(base === undefined || head === undefined
        ? {}
        : { pull: { base, head, isOwn: isCrossRepository === false, repo } }),
    } satisfies Named;
  });

  return { commitAt, nodeAt, pullAt, repoAt, standing };
};

/** What GitHub is asked before a call goes to it. */
export type GitHubReads = ReturnType<typeof readsOf>;
