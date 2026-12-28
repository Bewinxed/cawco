/**
 * THE JUDGE of what a workspace's session puts on a branch through a forge's
 * API: what its pushes are judged by (own-config.ts, core
 * rewritten-history.ts), for the commits a call puts there. A call goes
 * through the GitHub door (github-door.ts), or is a connection's tool, which
 * the hub makes and asks this machine about first (hub connection-judge.ts).
 * What each forge's calls put on a branch is that forge's own file
 * (github-calls.ts, gitlab-calls.ts, gitea-calls.ts); the rule, and the words
 * of a refusal, are the same for all.
 *
 * A push is judged in the workspace's own repository. The commits of a call
 * are its forge's: they are read in a pool this host fetched from it
 * (repo-commits.ts), or, for a repository on GitHub that isn't the
 * workspace's origin, from GitHub's API (github-reads.ts); each held against
 * the default branch of the repository it goes to. As with git, where a push
 * is judged and a fetch is not, a call that only reads goes as it is.
 */
import {
  type CommittingTool,
  FORGE_TOOLS,
  type ForgeToolCall,
  type ForgeToolVerdict,
  forgeName,
  toolWrites,
} from "@cawco/core/forge-tools";
import { wasTakenOut } from "@cawco/core/rewritten-history";
import { externalItemWords } from "@cawco/core/words/external-items";
import { gitDoorWords } from "@cawco/core/words/git-door";
import { forgeCallWords, ownConfigWords } from "@cawco/core/words/own-config";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { githubApiOf } from "@cawco/providers/github/client";
import type { ForgeId } from "@cawco/providers/provider";
import { Effect, Predicate } from "effect";
import { runPromise } from "./daemon-runtime";
import { LINK, type Standing, type Tree } from "./default-branch";
import {
  type Call,
  type Edit,
  type Put,
  type ToolPuts,
  toolCall,
  Unrecognized,
  Untold,
} from "./forge-calls";
import { githubSignIn } from "./forges/forge";
import { GITEA_TOOLS } from "./gitea-calls";
import {
  type Asked,
  githubTool,
  graphqlAsked,
  restAsked,
  restCall,
} from "./github-calls";
import { type GitHubReads, OBJECT_ID, readsOf } from "./github-reads";
import { GITLAB_TOOLS, quickAction } from "./gitlab-calls";
import { type ConfigRule, configRule, idOf } from "./own-config";
import { fromPromise, type Rejected } from "./rejected";
import { originRepo, otherRepo, type RepoCommits } from "./repo-commits";

const LINE_BREAKS = /[\r\n]/gu;

/** The id of a file whose content a call gives as `content`, in the object format of the id `like`; none for what is no plain Base64, which GitHub may read otherwise than this does. */
const givenId = (content: string, like: string): string => {
  const plain = content.replace(LINE_BREAKS, "");
  const bytes = Buffer.from(plain, "base64");
  return bytes.toString("base64") === plain ? idOf(bytes, like) : "";
};

/** `tree` with `edits` made: a file keeps its mode, as GitHub has it, and a new one is an ordinary file. */
const withEdits = (tree: Tree, edits: readonly Edit[], like: string): Tree => {
  const entries = new Map(tree.entries);
  const links = new Map(tree.links);
  for (const { content, mode: given, path } of edits) {
    if (content === undefined) {
      for (const name of [...entries.keys()]) {
        if (name === path || name.startsWith(`${path}/`)) {
          entries.delete(name);
          links.delete(name);
        }
      }
    } else {
      const mode = given ?? entries.get(path)?.mode ?? "100644";
      entries.set(path, { mode, oid: givenId(content, like) });
      if (mode === LINK) {
        links.set(path, Buffer.from(content, "base64").toString());
      } else {
        links.delete(path);
      }
    }
  }
  return { entries, links };
};

/** What a put stands on, and how its repository's default branch is asked of again, where what was read may be behind it. */
interface Look {
  refresh?: () => Promise<void>;
  standing: Effect.Effect<Standing, Rejected | Untold>;
}

/** Where a forge's repositories are looked at. */
type Looks = (put: Put) => Effect.Effect<Look, Rejected | Untold>;

/** What `put` stands on in `commits`, the repository `name`'s; the commit a name is at is `named`'s to say. */
const standingIn = Effect.fnUntraced(function* (
  commits: RepoCommits,
  name: string,
  { at, edits = [] }: Put,
  named: (ref: string) => Effect.Effect<string | undefined, Rejected | Untold>
) {
  const isChanged = edits.length > 0;
  // An id is its commit's or its tag's here as there; a name only the forge knows.
  const id = at === undefined || OBJECT_ID.test(at) ? at : yield* named(at);
  const commit =
    id === undefined
      ? undefined
      : yield* fromPromise(() => commits.commitOf(id));
  if (
    commit === undefined &&
    (id !== undefined || !(at === undefined || isChanged))
  ) {
    return yield* new Untold({ why: `${name} gave no commit ${at}` });
  }
  return {
    name,
    ...(yield* fromPromise(() => commits.standing(commit, isChanged))),
  } satisfies Standing;
});

/** Those of the GitHub at `origin`: `workspace`'s own origin in its pool, any other through the API. */
const looksAtGitHub =
  (workspace: WorkspaceRef, reads: GitHubReads, origin: string): Looks =>
  (put) =>
    Effect.gen(function* () {
      const name = put.repo.slice("repos/".length);
      const own = yield* fromPromise(() =>
        originRepo(workspace, `${origin}/${name}`)
      );
      return own
        ? {
            refresh: own.refresh,
            standing: standingIn(own.commits, name, put, (ref) =>
              reads.commitAt(put.repo, ref)
            ),
          }
        : {
            standing: reads.standing(
              put.repo,
              put.at,
              (put.edits ?? []).length > 0
            ),
          };
    });

/** A repository as a forge's address has it: a name after a name, none of them a way up. */
const REPO_PATH = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[\w.-]+(?:\/[\w.-]+)+$/u;

/** Those of the forge at `origin`, all with git. */
const looksWithGit =
  (workspace: WorkspaceRef, origin: string): Looks =>
  (put) =>
    Effect.gen(function* () {
      if (!REPO_PATH.test(put.repo)) {
        return yield* new Untold({
          why: `"${put.repo}" is no path of a repository`,
        });
      }
      const url = `${origin}/${put.repo}.git`;
      const { commits, refresh } = yield* fromPromise(
        async () => (await originRepo(workspace, url)) ?? otherRepo(url)
      );
      return {
        refresh,
        standing: standingIn(commits, put.repo, put, (ref) =>
          fromPromise(() => commits.refAt(ref))
        ),
      };
    });

/** Why `put` does not go, by what it stands on; undefined where it may. */
const refusedOn = (
  rule: ConfigRule,
  { edits = [] }: Put,
  { commit, name, own }: Standing
): { isConfig: boolean; why: string } | undefined => {
  if (!own) {
    return;
  }
  if (own.refused !== undefined) {
    return { isConfig: false, why: own.refused };
  }
  const made = withEdits(own.tree, edits, commit ?? "0".repeat(40));
  if ([...made.entries.values()].some(({ oid }) => wasTakenOut(oid))) {
    return { isConfig: false, why: gitDoorWords.takenOut };
  }
  const paths = rule(made, own.trusted);
  return paths.length > 0
    ? { isConfig: true, why: ownConfigWords.refusedAt(name, paths) }
    : undefined;
};

/** Why `put` does not go, undefined where it may; and the commit it was judged at. */
const judgedPut = Effect.fnUntraced(function* (
  rule: ConfigRule,
  put: Put,
  { refresh, standing: look }: Look
) {
  let standing = yield* look;
  let refused = refusedOn(rule, put, standing);
  if (refused?.isConfig && refresh) {
    // Asked once more of origin before anything is found, as a push is.
    yield* fromPromise(refresh);
    standing = yield* look;
    refused = refusedOn(rule, put, standing);
  }
  return { commit: standing.commit, refused };
});

/** Why `call` does not go; undefined where it may, held then to the commits it was judged by. */
const refusedCall = Effect.fnUntraced(function* (
  rule: ConfigRule,
  looks: Looks,
  call: Call
) {
  for (const put of yield* call.puts) {
    const { commit, refused } = yield* judgedPut(rule, put, yield* looks(put));
    if (refused) {
      return refused.why;
    }
    if (put.heldBy !== undefined && commit !== undefined) {
      call.hold(put.heldBy, commit);
    }
  }
});

/** Why one of `calls` to the forge called `to` does not go by `rule`, in the words its session reads; undefined where all may, held then to the commits they were judged by. */
const refusalOf = Effect.fnUntraced(function* (
  to: string,
  rule: ConfigRule,
  looks: Looks,
  calls: readonly Call[]
) {
  for (const call of calls) {
    const why = yield* refusedCall(rule, looks, call).pipe(
      Effect.catchTags({
        MergesLater: ({ now }) =>
          Effect.succeed(forgeCallWords.mergesLater(now)),
        MergesUnheld: () => Effect.succeed(forgeCallWords.mergesUnheld),
        Rejected: ({ message }) =>
          Effect.succeed(forgeCallWords.unknown(message)),
        Unrecognized: () => Effect.succeed(forgeCallWords.unrecognized),
        Untold: ({ why: untold }) =>
          Effect.succeed(forgeCallWords.unknown(untold)),
      })
    );
    if (why !== undefined) {
      return forgeCallWords.refused(call.name, to, why);
    }
  }
});

/** A body's fields; undefined for one that is no JSON object. */
const fieldsOf = (text: string): Record<string, unknown> | undefined => {
  if (text.trim() === "") {
    return {};
  }
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    read = undefined;
  }
  return Predicate.isObject(read) ? { ...read } : undefined;
};

/** A write to GitHub's API as the door has it. */
interface Write {
  method: string;
  /** Its body, read only where what the call does turns on it. */
  text: () => Promise<string>;
  url: URL;
}

/** What `write` asks, asking GitHub with `reads`; `nothing` where its path says that it puts no commit on a branch. */
const askedOf = (
  reads: GitHubReads,
  name: string,
  { method, text, url }: Write
) => {
  const read = (
    asked: (fields: Record<string, unknown>) => Asked | undefined
  ) =>
    fromPromise(text).pipe(
      Effect.map((body) => {
        const fields = fieldsOf(body);
        // GitHub takes a field from the query as well: each goes in the body.
        return (
          fields &&
          asked({ ...Object.fromEntries(url.searchParams), ...fields })
        );
      })
    );
  const path = decodeURIComponent(url.pathname).split("/").filter(Boolean);
  if (path[0]?.toLowerCase() === "graphql") {
    return read((fields) => graphqlAsked(reads, fields));
  }
  const call = restCall(method, path);
  return call === "nothing"
    ? call
    : read((fields) => restAsked(reads, name, call, fields));
};

/** What the door does with a write: `sent` as it came, or with this body and nothing in its query; or `refused`, in the words its session reads. */
type Judged =
  { body?: string; kind: "sent" } | { kind: "refused"; why: string };

const AS_IT_CAME: Judged = { kind: "sent" };

/** `write` of `workspace` to GitHub's API, judged with the host's `token`. */
export const judgedWrite = Effect.fnUntraced(function* (
  workspace: WorkspaceRef,
  token: string,
  write: Write
) {
  const name = `\`${write.method} ${write.url.pathname}\``;
  const reads = readsOf({ api: githubApiOf("github.com"), token });
  const asking = askedOf(reads, name, write);
  const rule =
    asking === "nothing"
      ? undefined
      : yield* fromPromise(() => configRule(workspace));
  if (asking === "nothing" || !rule) {
    return AS_IT_CAME;
  }
  const asked = yield* asking;
  if (!asked) {
    return {
      kind: "refused",
      why: forgeCallWords.refused(
        name,
        externalItemWords.source.github,
        forgeCallWords.unknown("its body can't be read")
      ),
    } satisfies Judged;
  }
  const why = yield* refusalOf(
    externalItemWords.source.github,
    rule,
    looksAtGitHub(workspace, reads, "https://github.com"),
    asked.calls
  );
  return why === undefined
    ? ({ body: asked.body(), kind: "sent" } satisfies Judged)
    : ({ kind: "refused", why } satisfies Judged);
});

const isToolOf = <F extends ForgeId>(
  forge: F,
  tool: string
): tool is CommittingTool<F> => Object.hasOwn(FORGE_TOOLS[forge].commits, tool);

/** What `forge`'s tool `tool` puts on a branch, asking GitHub with `reads`. */
const toolPuts = (
  forge: ForgeId,
  tool: string,
  reads: GitHubReads
): ToolPuts => {
  switch (forge) {
    case "github":
      return isToolOf(forge, tool) ? githubTool(reads, tool) : unrecognized;
    case "gitlab":
      return isToolOf(forge, tool) ? GITLAB_TOOLS[tool] : quickAction;
    case "gitea":
      return isToolOf(forge, tool) ? GITEA_TOOLS[tool] : unrecognized;
  }
};

const unrecognized: ToolPuts = () => Effect.fail(new Unrecognized());

/** A call of a connection's tool by a session of `workspace`, judged before the hub makes it. */
export const judgedTool = (
  workspace: WorkspaceRef,
  { forge, input, origin, takes, tool }: ForgeToolCall
): Promise<ForgeToolVerdict> =>
  runPromise(
    Effect.gen(function* () {
      const held: Record<string, string> = {};
      const rule = yield* fromPromise(() => configRule(workspace));
      const writes = toolWrites(forge, tool, input);
      if (!rule || writes === "nothing") {
        return { held, kind: "sent" as const };
      }
      const reads = readsOf(
        forge === "github"
          ? yield* fromPromise(() => githubSignIn(origin))
          : undefined
      );
      const puts =
        writes === "unknown" ? unrecognized : toolPuts(forge, tool, reads);
      const why = yield* refusalOf(
        forgeName(origin),
        rule,
        forge === "github"
          ? looksAtGitHub(workspace, reads, origin)
          : looksWithGit(workspace, origin),
        [
          toolCall(
            tool,
            input,
            takes,
            puts(input, origin, new Set(takes)),
            held
          ),
        ]
      );
      return why === undefined
        ? { held, kind: "sent" as const }
        : { kind: "refused" as const, why };
    })
  );
