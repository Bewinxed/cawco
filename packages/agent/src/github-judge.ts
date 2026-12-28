/**
 * What a workspace's call to GitHub's API is judged by, before the GitHub
 * door (github-door.ts) sends it: what its pushes are judged by
 * (own-config.ts, core rewritten-history.ts), for the commits the call puts
 * on a branch (github-calls.ts). A push is judged in the workspace's own
 * repository; these commits are read from GitHub (github-reads.ts), each held
 * against the default branch of the repository it goes to. As with git, where
 * a push is judged and a fetch is not, a call that only reads goes as it is.
 */
import { OLD_HISTORY, wasTakenOut } from "@cawco/core/rewritten-history";
import { gitDoorWords } from "@cawco/core/words/git-door";
import { ownConfigWords } from "@cawco/core/words/own-config";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { githubApiOf, githubTokenClient } from "@cawco/providers/github/client";
import { Effect, Predicate } from "effect";
import { LINK, type Tree } from "./default-branch";
import {
  type Asked,
  type Call,
  type Edit,
  graphqlAsked,
  type Put,
  restAsked,
  restCall,
} from "./github-calls";
import { type GitHubReads, readsOf, Untold } from "./github-reads";
import { type ConfigRule, configRule, idOf } from "./own-config";
import { fromPromise } from "./rejected";

const EMPTY: Tree = { entries: new Map(), links: new Map() };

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
  for (const { content, path } of edits) {
    if (content === undefined) {
      for (const name of [...entries.keys()]) {
        if (name === path || name.startsWith(`${path}/`)) {
          entries.delete(name);
          links.delete(name);
        }
      }
    } else {
      const mode = entries.get(path)?.mode ?? "100644";
      entries.set(path, { mode, oid: givenId(content, like) });
      if (mode === LINK) {
        links.set(path, Buffer.from(content, "base64").toString());
      }
    }
  }
  return { entries, links };
};

/** Why `put`, of the call `name`, does not go, undefined where it may; and the commit it was judged at. */
const judgedPut = Effect.fnUntraced(function* (
  reads: GitHubReads,
  rule: ConfigRule,
  name: string,
  { at, edits = [], repo }: Put
) {
  const { default_branch, full_name, node_id } = yield* reads.repoAt(repo);
  const tip = yield* reads.commitAt(repo, `refs/heads/${default_branch}`);
  const commit = at === undefined ? tip : yield* reads.commitAt(repo, at);
  if (commit === undefined && edits.length === 0) {
    return yield* new Untold({ why: `${full_name} has no commit ${at}` });
  }
  const { base, isHeld }: { base?: string; isHeld: boolean } =
    tip === undefined || commit === undefined || commit === tip
      ? { isHeld: commit === tip }
      : yield* reads.leaves(repo, tip, commit);
  if (isHeld && edits.length === 0) {
    return { commit };
  }
  const treeAt = (one: string) => reads.treeAt(repo, node_id, one);
  const trusted = [...new Set([tip, base])].filter(Predicate.isNotUndefined);
  const { held, old, tree } = yield* Effect.all(
    {
      held: Effect.forEach(trusted, treeAt, { concurrency: "unbounded" }),
      old:
        isHeld || commit === undefined
          ? Effect.succeed({ base: undefined })
          : reads.leaves(repo, OLD_HISTORY, commit),
      tree: commit === undefined ? Effect.succeed(EMPTY) : treeAt(commit),
    },
    { concurrency: "unbounded" }
  );
  if (old.base === OLD_HISTORY) {
    return { commit, why: gitDoorWords.oldHistoryCall(name) };
  }
  const made = withEdits(tree, edits, commit ?? "0".repeat(40));
  if ([...made.entries.values()].some(({ oid }) => wasTakenOut(oid))) {
    return { commit, why: gitDoorWords.takenOutCall(name) };
  }
  const paths = rule(made, held);
  return paths.length > 0
    ? { commit, why: ownConfigWords.refusedCall(name, full_name, paths) }
    : { commit };
});

/** Why `call` does not go; undefined for one that may, held then to the commits it was judged by. */
const refusalOf = Effect.fnUntraced(
  function* (reads: GitHubReads, rule: ConfigRule, call: Call) {
    for (const put of yield* call.puts(reads)) {
      const { commit, why } = yield* judgedPut(reads, rule, call.name, put);
      if (why !== undefined) {
        return why;
      }
      if (put.heldBy !== undefined && commit !== undefined) {
        call.hold(put.heldBy, commit);
      }
    }
  },
  (judging, _reads, _rule, call) =>
    judging.pipe(
      Effect.catchTag("Untold", ({ why }) =>
        Effect.succeed(ownConfigWords.unknownCall(call.name, why))
      )
    )
);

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
      why: ownConfigWords.unknownCall(
        `\`${write.method} ${write.url.pathname}\``,
        "its body can't be read"
      ),
    } satisfies Judged;
  }
  const reads = readsOf(
    githubTokenClient({
      api: githubApiOf("github.com"),
      token,
      userAgent: "CawCo",
    })
  );
  for (const call of asked.calls) {
    const why = yield* refusalOf(reads, rule, call);
    if (why !== undefined) {
      return { kind: "refused", why } satisfies Judged;
    }
  }
  return { body: asked.body(), kind: "sent" } satisfies Judged;
});
