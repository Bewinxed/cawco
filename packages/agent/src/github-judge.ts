/**
 * What a workspace's call to GitHub is judged by before it goes: what its
 * pushes are judged by (own-config.ts, core rewritten-history.ts), for the
 * commits the call puts on a branch (github-calls.ts). A call goes through
 * the GitHub door (github-door.ts), or is a GitHub connection's tool, which
 * the hub makes and asks this machine about first (hub connection-judge.ts).
 *
 * A push is judged in the workspace's own repository. The commits of a call
 * are GitHub's: those of the workspace's origin are read in the pool this host
 * fetched from it (origin-commits.ts), and those of any other repository from
 * GitHub (github-reads.ts), each held against the default branch of the
 * repository it goes to. As with git, where a push is judged and a fetch is
 * not, a call that only reads goes as it is.
 */
import type {
  GithubToolCall,
  GithubToolVerdict,
} from "@cawco/core/github-calls";
import { wasTakenOut } from "@cawco/core/rewritten-history";
import { gitDoorWords } from "@cawco/core/words/git-door";
import { githubCallWords, ownConfigWords } from "@cawco/core/words/own-config";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { Effect, Predicate } from "effect";
import { runPromise } from "./daemon-runtime";
import { LINK, type Standing, type Tree } from "./default-branch";
import {
  type Asked,
  type Call,
  type Edit,
  graphqlAsked,
  type Put,
  restAsked,
  restCall,
  toolCall,
} from "./github-calls";
import { type GitHubReads, OBJECT_ID, readsOf, Untold } from "./github-reads";
import { hostGhToken } from "./host-gh";
import { type OriginCommits, originCommits } from "./origin-commits";
import { type ConfigRule, configRule, idOf } from "./own-config";
import { fromPromise } from "./rejected";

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

/** What the commits of a call are judged by. */
interface Judge {
  /** The workspace's own origin, where this host holds it. */
  origin: OriginCommits | undefined;
  reads: GitHubReads;
  rule: ConfigRule;
}

/** What `put` puts on a branch of the workspace's own `origin`, whose commits this host has or fetches. */
const standingOnOrigin = Effect.fnUntraced(function* (
  origin: OriginCommits,
  reads: GitHubReads,
  { at, edits = [], repo }: Put
) {
  const name = repo.slice("repos/".length);
  const isChanged = edits.length > 0;
  // An id is its commit's or its tag's here as there; a name only GitHub knows.
  const id =
    at === undefined || OBJECT_ID.test(at)
      ? at
      : yield* reads.commitAt(repo, at);
  const commit =
    id === undefined
      ? undefined
      : yield* fromPromise(() => origin.commitOf(id));
  if (
    commit === undefined &&
    (id !== undefined || !(at === undefined || isChanged))
  ) {
    return yield* new Untold({ why: `${name} gave no commit ${at}` });
  }
  return {
    name,
    ...(yield* fromPromise(() => origin.standing(commit, isChanged))),
  } satisfies Standing;
});

/** Why `put` does not go, by what it stands on; undefined where it may. */
const refusedOn = (
  { rule }: Judge,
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
const judgedPut = Effect.fnUntraced(function* (judge: Judge, put: Put) {
  const { origin, reads } = judge;
  if (origin?.repo !== put.repo.toLowerCase()) {
    const standing = yield* reads.standing(
      put.repo,
      put.at,
      (put.edits ?? []).length > 0
    );
    return {
      commit: standing.commit,
      refused: refusedOn(judge, put, standing),
    };
  }
  const look = standingOnOrigin(origin, reads, put);
  let standing = yield* look;
  let refused = refusedOn(judge, put, standing);
  if (refused?.isConfig) {
    // Asked once more of origin before anything is found, as a push is.
    yield* fromPromise(origin.refresh);
    standing = yield* look;
    refused = refusedOn(judge, put, standing);
  }
  return { commit: standing.commit, refused };
});

/** Why `call` does not go; undefined where it may, held then to the commits it was judged by. */
const refusedCall = Effect.fnUntraced(function* (judge: Judge, call: Call) {
  for (const put of yield* call.puts(judge.reads)) {
    const { commit, refused } = yield* judgedPut(judge, put);
    if (refused) {
      return refused.why;
    }
    if (put.heldBy !== undefined && commit !== undefined) {
      call.hold(put.heldBy, commit);
    }
  }
});

/** Why one of `calls` of `workspace` does not go by `rule`, in the words its session reads; undefined where all may, held then to the commits they were judged by. GitHub is asked with the host's `token`. */
const refusalOf = Effect.fnUntraced(function* (
  workspace: WorkspaceRef,
  rule: ConfigRule,
  token: string | undefined,
  calls: readonly Call[]
) {
  if (calls.length === 0) {
    return;
  }
  const judge: Judge = {
    origin: yield* fromPromise(() => originCommits(workspace)),
    reads: readsOf(token),
    rule,
  };
  for (const call of calls) {
    const why = yield* refusedCall(judge, call).pipe(
      Effect.catchTag("Untold", ({ why: untold }) =>
        Effect.succeed(githubCallWords.unknown(untold))
      ),
      Effect.catchTag("Rejected", ({ message }) =>
        Effect.succeed(githubCallWords.unknown(message))
      )
    );
    if (why !== undefined) {
      return githubCallWords.refused(call.name, why);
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

/** What `write` asks, where it may put commits on a branch: undefined where its path says that it puts none. */
const askedOf = ({ method, text, url }: Write) => {
  const [root = "", ...under] = decodeURIComponent(url.pathname)
    .split("/")
    .filter(Boolean);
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
  if (root.toLowerCase() === "graphql") {
    return read(graphqlAsked);
  }
  // A repository by its name, or by its id, as GitHub redirects a renamed one.
  const parts = { repos: 2, repositories: 1 }[root.toLowerCase()];
  if (parts === undefined || under.length < parts) {
    return;
  }
  const puts = restCall(method, under.slice(parts));
  const repo = [root, ...under.slice(0, parts)]
    .map(encodeURIComponent)
    .join("/");
  return (
    puts &&
    read((fields) =>
      restAsked(`\`${method} ${url.pathname}\``, repo, puts, fields)
    )
  );
};

/** What the door does with a write: `sent` as it came, or with this body and nothing in its query; or `refused`, in the words its session reads. */
type Judged =
  { body?: string; kind: "sent" } | { kind: "refused"; why: string };

const AS_IT_CAME: Judged = { kind: "sent" };

/** `write` of `workspace`, judged with the host's `token`. */
export const judgedWrite = Effect.fnUntraced(function* (
  workspace: WorkspaceRef,
  token: string,
  write: Write
) {
  const asking = askedOf(write);
  const rule = asking && (yield* fromPromise(() => configRule(workspace)));
  if (!(asking && rule)) {
    return AS_IT_CAME;
  }
  const asked = yield* asking;
  if (!asked) {
    return {
      kind: "refused",
      why: githubCallWords.refused(
        `\`${write.method} ${write.url.pathname}\``,
        githubCallWords.unknown("its body can't be read")
      ),
    } satisfies Judged;
  }
  const why = yield* refusalOf(workspace, rule, token, asked.calls);
  return why === undefined
    ? ({ body: asked.body(), kind: "sent" } satisfies Judged)
    : ({ kind: "refused", why } satisfies Judged);
});

/** A call of a GitHub connection's tool by a session of `workspace`, judged before the hub makes it. */
export const judgedTool = (
  workspace: WorkspaceRef,
  { input, tool }: GithubToolCall
): Promise<GithubToolVerdict> =>
  runPromise(
    Effect.gen(function* () {
      const held: Record<string, string> = {};
      const rule = yield* fromPromise(() => configRule(workspace));
      const why =
        rule &&
        (yield* refusalOf(workspace, rule, yield* fromPromise(hostGhToken), [
          toolCall(tool, input, held),
        ]));
      return why === undefined
        ? { held, kind: "sent" as const }
        : { kind: "refused" as const, why };
    })
  );
