/**
 * What a work item made, read now (core linked.ts): the artifacts its
 * report named, whether its landing put a commit whose diff is drawn in
 * place, and each linked result with its live state, where it lives and its
 * kind's acts: what `GET /api/work-items/:id/made` answers, and its diff,
 * what `GET /api/work-items/:id/diff` does.
 *
 * - **A commit** is its landing's (`landed_sha`), read by git in the
 *   checkout its workspace was cut from on its machine: whether origin's
 *   base branch holds it (on main), else whether any of origin's refs does
 *   (pushed), else only its machine has it; on its base, the oldest of
 *   origin's tags at or after it there is the release it shipped in. The
 *   base's fetch and origin's tags are one read for every commit of the
 *   checkout ({@link originShell}): a fetch each would race for the one ref.
 *   Its page is its forge's, read from origin's URL ({@link repoPages}): a
 *   forge the hub knows by its host (github.com, gitlab.com, gitea.com, or a
 *   host a connection names), else the forge its machine's sign-in says the
 *   host is (agent forges/forge.ts `forgeRead`).
 * - **A pull or merge request, an issue** are the hub's mirror's
 *   (external_items) where a project reads them: one a session opened or a
 *   task links is followed there (links.ts), its checks and review with it.
 *   Any other is read from its forge with the sign-in of the machine the
 *   work ran on (`forgeRead`). What the report said stands in while neither
 *   has answered. A landing's pull request (`pr_url`) is one too.
 * - **A message, a release or a deploy** are as the report said them.
 *
 * **Kept current, pushed.** Each item a page read is watched until all it
 * made is settled ({@link settled}): read again on a landing or any change
 * of its item ({@link Linked.changed}), when the mirror moved
 * ({@link Linked.mirrorMoved}), and each minute (`refresh`), and whenever
 * what it made reads otherwise than the page was last told, the page is
 * told again (`made.changed`, server.ts). With no page connected nothing is
 * watched: a page reads again as its socket comes back.
 */
import type { ForgeReadVerdict } from "@cawco/core/forge-read";
import {
  commitPage,
  isLinkedState,
  type LinkedAct,
  type LinkedState,
  type LinkedView,
  type MadeView,
  type NamedLink,
  placeOf,
  reviewPage,
} from "@cawco/core/linked";
import { isOneOf } from "@cawco/core/one-of";
import { artifactLink, commitLink, markdownLink } from "@cawco/core/references";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import { linkedWords } from "@cawco/core/words/linked";
import {
  FORGE_IDS,
  type ForgeId,
  type ItemRef,
  type MirrorState,
} from "@cawco/providers/provider";
import {
  itemOfUrl,
  itemOfUrlOn,
  providerOfHost,
  repoPages,
} from "@cawco/providers/registry";
import { Cache, Duration, Effect, Exit } from "effect";
import type { ItemRow } from "./db/external-items";
import type { WorkItemRow, WorkspaceRow } from "./db/project-work";
import type { ItemMark } from "./db/session-items";
import {
  type LandedFile,
  landedDiff,
  lastSaid,
  numstatOf,
  originRef,
  type RunOn,
} from "./landed-diff";
import type { HubLifetimeShape } from "./lifetime";
import { landingBranch } from "./workspaces";

export interface LinkedDeps {
  /** What made changed for item `item`: every page is told (`made.changed`). */
  readonly changed: (item: string, made: MadeView) => void;
  /** A read on `machineId` with its own forge sign-in (agent `forgeRead`); undefined when the machine did not answer. */
  readonly forgeRead: (
    machineId: string,
    url: string
  ) => Effect.Effect<ForgeReadVerdict | undefined>;
  /** The hub's lifetime: each read runs on it. */
  readonly lifetime: Pick<HubLifetimeShape, "run">;
  /** Whether a work item is still live: its made things may yet change. */
  readonly live: (item: WorkItemRow) => boolean;
  /** Where the follow of the mirror's item `itemId` stands, its checks and review with it (db session-items.ts `markOf`). */
  readonly markOf: (itemId: string) => ItemMark | undefined;
  /** What the mirror holds of an item (db task-links.ts `mirrored`). */
  readonly mirrored: (ref: ItemRef) => ItemRow | undefined;
  readonly online: (machineId: string) => boolean;
  /** The pull and merge requests session `instanceId` owns, by URL (db session-items.ts `ofSessions`). */
  readonly ownedPulls: (instanceId: string) => string[];
  readonly run: RunOn;
  /** Whether any page is connected to be told. */
  readonly watching: () => boolean;
  readonly workItem: (id: string) => WorkItemRow | undefined;
  readonly workspace: (id: string) => WorkspaceRow | undefined;
}

/** A pull or merge request an item's work may go through, as its forge says it now. */
export interface PullNow {
  /** The ref its forge keeps its head under, merged or not; null on a forge nothing names. */
  head: string | null;
  /** Why its state could not be read; null where it was, or where nothing answered. */
  problem: string | null;
  /** Null: not read. */
  state: "open" | "merged" | "closed" | null;
  url: string;
}

/** The ref forge `forge` keeps the head of the request at `url` under, as agent gitlab-calls.ts and gitea-calls.ts fetch it. */
const pullHead = (forge: ForgeId | null, url: string): string | null => {
  const key = forge && itemOfUrlOn(forge, url)?.key;
  if (!key) {
    return null;
  }
  return forge === "gitlab"
    ? `refs/merge-requests/${key}/head`
    : `refs/pull/${key}/head`;
};

/** Whether `url` is a pull or merge request of the repository `remote`. */
const pullOf = (remote: string, url: string): boolean => {
  const at = repoPages(remote);
  const ref = itemOfUrl(url);
  return (
    at !== undefined &&
    ref?.kind === "pr" &&
    ref.host.toLowerCase() === at.host &&
    ref.container.toLowerCase() === at.path.toLowerCase()
  );
};

/** A landing's diff as a report draws it (`GET /api/work-items/:id/diff`). */
export interface DrawnDiff {
  /** Whether the patch was longer than {@link DRAWN_PATCH_MAX}. */
  cut: boolean;
  files: LandedFile[];
  patch: string;
  range: string;
  /** Why it could not be read, the rest then empty; null when it was. */
  unread: string | null;
}

/** The most of a landing's patch drawn in place, in bytes; a longer one opens on its forge. Our choice. */
const DRAWN_PATCH_MAX = 1024 * 1024;
/** A fetch of origin's base and a read of the commit; past this the machine is not going to answer. */
const READ_MS = 30_000;
/** How long a git read stands before it is read again, and how often what a page watches is (server.ts). Our choice. */
export const MADE_REFRESH = Duration.minutes(1);
/** How long a forge's answer through a machine's sign-in stands: each read is up to four requests of the person's own rate limit (GitHub gives a person 5,000 an hour). Our choice. */
const FORGE_FRESH = Duration.minutes(5);
const LINE = /^([a-z-]+)(?:\t(.*))?$/u;
const DIGITS = /^\d+$/u;
const PEELED = /\^\{\}$/u;
const TAG_REF = /^([0-9a-f]+)\trefs\/tags\/(.+)$/u;
const SCHEME = /^[a-z]+:\/\//iu;

/** What every commit of one checkout is read against: origin's URL, its tags by the commit each names, and why its base was not fetched. */
interface OriginRead {
  problem: string | null;
  /** Empty when it has none. */
  remote: string;
  tags: ReadonlyMap<string, string>;
}

/** A commit as git read it in its checkout. */
interface CommitRead extends Pick<
  LinkedView,
  "at" | "author" | "files" | "problem" | "tag"
> {
  remote: string;
  state: LinkedState<"commit">;
  subject: string | null;
}

/** The read of a checkout's origin, one `key<TAB>value` line each: its URL, whether its base's fetch failed, and each of its tags. */
const originShell = (base: string): string =>
  `${SAFE_GIT_SHELL}remote=$(git remote get-url origin 2>/dev/null) || exit 0
printf 'remote\\t%s\\n' "$remote"
git fetch --quiet --no-tags origin ${originRef(base).spec} 2>/dev/null || echo fetch-failed
git ls-remote --tags origin 2>/dev/null | awk '{ print "tag\\t" $0 }'`;

const originOf = (out: string): OriginRead => {
  const tags = new Map<string, string>();
  let remote = "";
  let problem: string | null = null;
  for (const line of out.split("\n")) {
    const [, key, value = ""] = LINE.exec(line) ?? [];
    if (key === "remote") {
      remote = value.trim();
    } else if (key === "fetch-failed") {
      problem = linkedWords.remoteSilent;
    } else if (key === "tag") {
      // An annotated tag is said twice: its own object, then the commit it peels to.
      const [, sha = "", name = ""] = TAG_REF.exec(value) ?? [];
      tags.set(sha, name.replace(PEELED, ""));
    }
  }
  return { problem, remote, tags };
};

/**
 * The read of commit `sha` in its checkout, one `key<TAB>value` line each:
 * its subject, author and time, each file it changed since where its
 * landing started, then `base`, `pushed` or `local`; on its base and with
 * `tagged`, each commit from it to the base's head, oldest first, for the
 * first a tag names. A branch of its own is fetched first; one gone from
 * origin (merged, deleted) leaves what was fetched before.
 */
const commitShell = (at: {
  base: string;
  branch: string | null;
  onto: string | null;
  sha: string;
  tagged: boolean;
}): string => {
  const base = originRef(at.base).at;
  return `${SAFE_GIT_SHELL}s=${shellQuote(at.sha)}
${at.branch ? `git fetch --quiet --no-tags origin ${originRef(at.branch).spec} 2>/dev/null` : ":"}
git cat-file -e "$s^{commit}" 2>/dev/null || { echo missing; exit 0; }
git log -1 --format='subject%x09%s%nauthor%x09%an%nat%x09%at' "$s"
f=${at.onto ? shellQuote(at.onto) : `"$(git merge-base ${base} "$s" 2>/dev/null)"`}
[ -n "$f" ] && git diff --numstat -M "$f" "$s" -- 2>/dev/null | awk '{ print "file\\t" $0 }'
if git merge-base --is-ancestor "$s" ${base} 2>/dev/null; then
  echo base
  ${at.tagged ? `printf 'on\\t%s\\n' "$s"; git rev-list --topo-order --reverse --ancestry-path "$s"..${base} | awk '{ print "on\\t" $0 }'` : ":"}
elif [ -n "$(git for-each-ref --contains "$s" --count=1 --format=x refs/remotes/origin)" ]; then
  echo pushed
else
  echo local
fi`;
};

/** What git's lines say of the commit; `fallback` its state when they say none. */
const commitOf = (
  out: string,
  origin: OriginRead,
  fallback: CommitRead["state"]
): CommitRead => {
  const read: CommitRead = {
    at: null,
    author: null,
    files: [],
    problem: origin.problem,
    remote: origin.remote,
    state: fallback,
    subject: null,
    tag: null,
  };
  for (const line of out.split("\n")) {
    const [, key, value = ""] = LINE.exec(line) ?? [];
    switch (key) {
      case "subject":
      case "author":
        read[key] = value.trim() || null;
        break;
      case "at":
        read.at = DIGITS.test(value) ? Number(value) * 1000 : null;
        break;
      case "file":
        read.files.push(...[numstatOf(value) ?? []].flat());
        break;
      case "base":
      case "pushed":
      case "local":
        read.state = key;
        break;
      case "on":
        read.tag ??= origin.tags.get(value) ?? null;
        break;
      case "missing":
        read.problem = linkedWords.commitMissing;
        break;
      default:
        break;
    }
  }
  return read.tag ? { ...read, state: "shipped" } : read;
};

/** A commit's state as its landing recorded it, before git says: on its base, else pushed to its own branch. */
const landedState = (item: WorkItemRow): CommitRead["state"] =>
  item.landedOnto ? "base" : "pushed";

/** An item's state on its forge as a linked result's kind says it: an open request its reviewers approved is `reviewed`. */
const forgeState = (
  kind: "change-request" | "issue",
  state: MirrorState | null,
  review: LinkedView["review"]
): LinkedState<"change-request" | "issue"> | null => {
  switch (state) {
    case "draft":
      return kind === "issue" ? "open" : "draft";
    case "open":
      return kind === "change-request" && review === "approved"
        ? "reviewed"
        : "open";
    case "merged":
      return kind === "issue" ? "closed" : "merged";
    case "closed":
    case "canceled":
      return "closed";
    // A run's states, which no request or issue is in.
    case "running":
    case "green":
    case "red":
    case null:
      return null;
  }
};

const isForge = (id: string | undefined): id is ForgeId =>
  id !== undefined && isOneOf(FORGE_IDS, id);

/** A pull request's acts while it is open: merge once it is out of draft, and ask for changes where its review is; an issue's, open it. */
const forgeItemActs = (
  kind: "change-request" | "issue",
  state: LinkedState | null,
  review: string | null
): LinkedAct[] => {
  const open = state === "open" || state === "reviewed" || state === "draft";
  if (kind === "issue" || !open) {
    return ["open"];
  }
  return [
    "open",
    ...(state === "draft" ? [] : (["merge"] as const)),
    ...(review ? (["changes"] as const) : []),
  ];
};

/** A mirrored item's version as the time its forge last changed it, ms epoch. */
const versionAt = (version: string | null): number | null =>
  version !== null && DIGITS.test(version) ? Number(version) : null;

/** What a URL reads as when nothing names it: its host and path. */
const bareUrl = (url: string): string => url.replace(SCHEME, "");

/** A linked result with none of the fields that are some kinds' alone. */
const blank = {
  at: null,
  author: null,
  base: null,
  checks: null,
  files: [],
  forge: null,
  place: null,
  problem: null,
  pullUrl: null,
  ref: null,
  review: null,
  reviewUrl: null,
  sha: null,
  stateName: null,
  tag: null,
} satisfies Partial<LinkedView>;

type ForgeLink = NamedLink & { kind: "change-request" | "issue" };

/** What an item is on its forge now, whoever read it. */
type ForgeItemNow = Pick<
  LinkedView,
  "at" | "author" | "checks" | "forge" | "problem" | "review"
> & { state: MirrorState | null; stateName: string; title: string };

/** The links an item's report named, its landing's pull request first where the report did not name it. */
const linksNamed = (item: WorkItemRow): NamedLink[] => {
  const named = item.made?.links ?? [];
  return item.prUrl && !named.some((link) => link.url === item.prUrl)
    ? [{ kind: "change-request", url: item.prUrl }, ...named]
    : named;
};

/** What a link is called while nothing has read it: as the report said, else its number on its forge, else its address. */
const linkTitle = (link: NamedLink): string => {
  const ref = itemOfUrl(link.url);
  return (
    link.title || (ref ? `${ref.container} ${ref.ref}` : bareUrl(link.url))
  );
};

/** A message, a release or a deploy, as the report said it. */
const saidView = (
  link: NamedLink & { kind: "message" | "release" }
): LinkedView => ({
  ...blank,
  acts:
    link.kind === "message"
      ? ["open", ...(link.undo ? (["undo"] as const) : [])]
      : ["open", "rollback"],
  kind: link.kind,
  place: placeOf(link.url, null),
  state: isLinkedState(link.kind, link.state) ? link.state : null,
  title: linkTitle(link),
  url: link.url,
});

export const createLinked = (deps: LinkedDeps) => {
  /** A shell run in `workspace`'s checkout: what it printed, or why it did not, in words. */
  const printed = (
    { machineId, repoRoot }: Pick<WorkspaceRow, "machineId" | "repoRoot">,
    shell: string
  ): Effect.Effect<string, string> =>
    deps.online(machineId)
      ? Effect.tryPromise({
          try: () => deps.run(machineId, repoRoot, shell, READ_MS),
          catch: (error) =>
            error instanceof Error ? error.message : String(error),
        }).pipe(
          Effect.flatMap((ran) =>
            ran.exitCode === 0
              ? Effect.succeed(ran.stdout)
              : Effect.fail(lastSaid(ran))
          )
        )
      : Effect.fail(linkedWords.machineAway);

  /** Each checkout's origin, by its workspace: one read for all its commits ({@link originKey}). */
  const origins = Effect.runSync(
    Cache.make({
      capacity: Number.POSITIVE_INFINITY,
      lookup: (key: string) => {
        const [machineId = "", base = "", repoRoot = ""] = key.split("\n");
        return printed(
          { machineId, repoRoot: repoRoot as WorkspaceRow["repoRoot"] },
          originShell(base)
        ).pipe(Effect.map(originOf));
      },
      timeToLive: MADE_REFRESH,
    })
  );
  const originKey = (workspace: WorkspaceRow): string =>
    [workspace.machineId, workspace.base, workspace.repoRoot].join("\n");

  /** Item `item`'s landed commit read by git in its checkout, or as its landing recorded it with why it could not be. */
  const readCommit = Effect.fnUntraced(
    function* (item: WorkItemRow, sha: string) {
      const workspace = deps.workspace(item.workspaceId);
      if (!workspace) {
        return yield* Effect.fail<string>(linkedWords.noWorkspace);
      }
      const origin = yield* Cache.get(origins, originKey(workspace));
      const out = yield* printed(
        workspace,
        commitShell({
          base: workspace.base,
          branch: item.landedOnto ? null : landingBranch(item),
          onto: item.landedOnto,
          sha,
          tagged: origin.tags.size > 0,
        })
      );
      return commitOf(out, origin, landedState(item));
    },
    (read, item) =>
      Effect.catch(read, (problem) =>
        Effect.succeed<CommitRead>({
          at: null,
          author: null,
          files: [],
          problem,
          remote: "",
          state: landedState(item),
          subject: null,
          tag: null,
        })
      )
  );

  /** Each item's landed commit, by `<item>/<sha>`; a shipped one's read stands for good. */
  const commits = Effect.runSync(
    Cache.makeWith(
      (key: string) => {
        const [id = "", sha = ""] = key.split("/");
        const item = deps.workItem(id);
        return item
          ? readCommit(item, sha).pipe(Effect.asSome)
          : Effect.succeedNone;
      },
      {
        capacity: Number.POSITIVE_INFINITY,
        timeToLive: (exit) =>
          Exit.isSuccess(exit) &&
          exit.value._tag === "Some" &&
          exit.value.value.state === "shipped"
            ? Duration.infinity
            : MADE_REFRESH,
      }
    )
  );

  /** A forge read through a machine's sign-in, by `<machine>\n<url>`; a merged or closed item's stands for good. */
  const forgeReads = Effect.runSync(
    Cache.makeWith(
      (key: string) => {
        const [machineId = "", url = ""] = key.split("\n");
        return deps.forgeRead(machineId, url);
      },
      {
        capacity: Number.POSITIVE_INFINITY,
        timeToLive: (exit) => {
          const state =
            Exit.isSuccess(exit) && exit.value?.kind === "read"
              ? exit.value.item?.state
              : undefined;
          return state === "merged" ||
            state === "closed" ||
            state === "canceled"
            ? Duration.infinity
            : FORGE_FRESH;
        },
      }
    )
  );

  /** The machine item `item` ran on. */
  const machineOf = (item: WorkItemRow): string | undefined =>
    deps.workspace(item.workspaceId)?.machineId;

  /** What `url` is on its forge, read with the sign-in of machine `machineId`; undefined when it could not be asked or did not answer. */
  const forgeRead = (
    machineId: string | undefined,
    url: string
  ): Effect.Effect<ForgeReadVerdict | undefined> =>
    machineId && deps.online(machineId)
      ? Cache.get(forgeReads, `${machineId}\n${url}`)
      : Effect.succeed(undefined);

  /** Where a repository's commit is on its forge, the forge known by its host or by its machine's sign-in; null for one neither names. */
  const commitAt = Effect.fnUntraced(function* (
    item: WorkItemRow,
    remote: string,
    sha: string
  ) {
    const pages = remote ? repoPages(remote) : undefined;
    if (!pages) {
      return { forge: null, url: null };
    }
    const provider = providerOfHost(pages.host);
    const read = isForge(provider)
      ? undefined
      : yield* forgeRead(machineOf(item), remote);
    const said = read?.kind === "read" ? read.forge : null;
    const forge = isForge(provider) ? provider : said;
    return {
      forge,
      url: forge ? commitPage(forge, pages.origin, pages.path, sha) : null,
    };
  });

  /** The commit item `item` landed. */
  const commitView = Effect.fnUntraced(function* (
    item: WorkItemRow,
    sha: string
  ) {
    const found = yield* Cache.get(commits, `${item.id}/${sha}`);
    const read = found._tag === "Some" ? found.value : undefined;
    const { forge, url } = yield* commitAt(item, read?.remote ?? "", sha);
    const view: LinkedView = {
      ...blank,
      acts: [
        ...(url ? (["open"] as const) : []),
        "copy",
        ...(item.prUrl ? (["pull"] as const) : []),
        "revert",
        "checkout",
      ],
      at: read?.at ?? null,
      author: read?.author ?? null,
      base: deps.workspace(item.workspaceId)?.base ?? null,
      files: read?.files ?? [],
      forge,
      kind: "commit",
      place: placeOf(url, forge),
      problem: read?.problem ?? null,
      pullUrl: item.prUrl,
      sha,
      state: read?.state ?? landedState(item),
      tag: read?.tag ?? null,
      title: read?.subject ?? item.title,
      url,
    };
    return view;
  });

  /** What the mirror's follow holds of an item; undefined while it has not read it, or could not. */
  const mirroredNow = (
    ref: ItemRef | undefined
  ): { now?: ForgeItemNow; problem: string | null } => {
    const row = ref && deps.mirrored(ref);
    if (!row || row.state === null || row.problem !== null) {
      return { problem: row?.problem ?? null };
    }
    const mark = deps.markOf(row.id);
    return {
      problem: null,
      now: {
        at: versionAt(row.version),
        author: row.author?.login ?? null,
        checks: mark?.checks ?? null,
        forge: isForge(row.provider) ? row.provider : null,
        problem: null,
        review: mark?.review ?? null,
        state: row.state,
        stateName: row.stateName,
        title: row.title,
      },
    };
  };

  /** A pull or merge request or an issue as its forge says it now: the mirror's where a project follows it, else a read with machine `machineId`'s sign-in. */
  const forgeItemNow = Effect.fnUntraced(function* (
    machineId: string | undefined,
    ref: ItemRef | undefined,
    url: string
  ) {
    const mirror = mirroredNow(ref);
    if (mirror.now) {
      return mirror.now;
    }
    const read = yield* forgeRead(machineId, url);
    const said = read?.kind === "read" ? read.item : null;
    const refused = read?.kind === "refused" ? read.why : null;
    const now: ForgeItemNow = {
      at: said?.changedAt ?? null,
      author: said?.author ?? null,
      checks: said?.pull?.checks ?? null,
      forge: read?.kind === "read" ? read.forge : null,
      problem: said ? null : (refused ?? mirror.problem),
      review: said?.pull?.review ?? null,
      state: said?.state ?? null,
      stateName: said?.stateName ?? "",
      title: said?.title ?? "",
    };
    return now;
  });

  /** A pull or merge request or an issue; as the report said it while nothing has read it. */
  const forgeItemView = Effect.fnUntraced(function* (
    machineId: string | undefined,
    link: ForgeLink
  ) {
    const ref = itemOfUrl(link.url);
    const url = ref?.url ?? link.url;
    const now = yield* forgeItemNow(machineId, ref, url);
    const forge = now.forge ?? (isForge(ref?.provider) ? ref.provider : null);
    const state =
      forgeState(link.kind, now.state, now.review) ??
      (isLinkedState(link.kind, link.state) ? link.state : null);
    const reviewUrl =
      link.kind === "change-request" && forge ? reviewPage(forge, url) : null;
    const view: LinkedView = {
      ...blank,
      acts: forgeItemActs(link.kind, state, reviewUrl),
      at: now.at,
      author: now.author,
      checks: now.checks,
      forge,
      kind: link.kind,
      place: placeOf(link.url, forge),
      problem: now.problem,
      ref: ref?.ref ?? null,
      review: now.review,
      reviewUrl,
      state,
      stateName: link.kind === "issue" && now.stateName ? now.stateName : null,
      title: now.title || linkTitle(link),
      url: link.url,
    };
    return view;
  });

  /** The pull or merge request at `url` as its forge says now, read with machine `machineId`'s sign-in where no project follows it. */
  const pullNow = (machineId: string, url: string) =>
    forgeItemView(machineId, { kind: "change-request", url }).pipe(
      Effect.map(({ forge, problem, state }): PullNow => {
        const over = state === "merged" || state === "closed";
        return {
          head: pullHead(forge, url),
          problem,
          state: over || state === null ? state : "open",
          url,
        };
      })
    );

  /** The pull and merge requests of the repository `remote` that item `item`'s work may go through: its landing's, those its report named and those its session opened; read with machine `machineId`'s sign-in where no project follows them. */
  const pullsNow = (
    item: WorkItemRow,
    { machineId, remote }: { machineId: string; remote: string }
  ) => {
    const urls = [
      ...linksNamed(item).flatMap((link) =>
        link.kind === "change-request" ? [link.url] : []
      ),
      ...deps.ownedPulls(item.instanceId),
    ].filter((url) => url === item.prUrl || pullOf(remote, url));
    return Effect.forEach([...new Set(urls)], (url) => pullNow(machineId, url));
  };

  /** One link a report named. */
  const linkView = (
    item: WorkItemRow,
    link: NamedLink
  ): Effect.Effect<LinkedView> => {
    switch (link.kind) {
      case "change-request":
      case "issue":
        return forgeItemView(machineOf(item), { ...link, kind: link.kind });
      case "message":
      case "release":
        return Effect.succeed(saidView({ ...link, kind: link.kind }));
      default:
        return link.kind satisfies never;
    }
  };

  /** What item `item` made, read now: its artifacts, then its landed commit, its landing's pull request and what its report named, each once. */
  const viewOf = Effect.fnUntraced(function* (item: WorkItemRow) {
    const made: MadeView = {
      artifacts: item.made?.artifacts ?? [],
      diff: item.landedSha !== null,
      links: yield* Effect.all(
        [
          ...(item.landedSha ? [commitView(item, item.landedSha)] : []),
          ...linksNamed(item).map((link) => linkView(item, link)),
        ],
        { concurrency: "unbounded" }
      ),
    };
    return made;
  });

  /**
   * Whether a page's next read is soon enough for all item `item` made: it
   * ended, and each of its links is merged, closed, said once by its report,
   * or a commit on its base. The release that commit ships in is told by
   * the page's next read: a watch for it would fetch every landed commit's
   * origin each minute until one is cut.
   */
  const settled = (item: WorkItemRow, made: MadeView): boolean =>
    !deps.live(item) &&
    made.links.every(
      (view) =>
        view.kind === "message" ||
        view.kind === "release" ||
        view.state === "shipped" ||
        view.state === "merged" ||
        view.state === "closed" ||
        (view.state === "base" && view.problem === null)
    );

  /** The items a page read and is told of, each with what it was told last. */
  const watched = new Map<string, string>();

  /** Item `id`'s made things read again: the pages told when they read otherwise than they were told; watched until settled. */
  const reread = Effect.fnUntraced(function* (id: string) {
    const item = deps.workItem(id);
    if (!item) {
      watched.delete(id);
      return;
    }
    const made = yield* viewOf(item);
    const said = JSON.stringify(made);
    const told = watched.get(id);
    if (told !== undefined && told !== said) {
      deps.changed(id, made);
    }
    if (settled(item, made)) {
      watched.delete(id);
    } else {
      watched.set(id, said);
    }
  });

  /** Each watched item read again, one after another. */
  const rereadAll = Effect.suspend(() =>
    Effect.forEach([...watched.keys()], reread, { discard: true })
  );

  return {
    /** What work item `id` made, read now, watched from now on; undefined for no such item. */
    made: (id: string): Promise<MadeView | undefined> =>
      deps.lifetime.run(
        Effect.gen(function* () {
          const item = deps.workItem(id);
          if (!item) {
            return;
          }
          const made = yield* viewOf(item);
          if (!settled(item, made)) {
            watched.set(id, JSON.stringify(made));
          }
          return made;
        })
      ),
    /** The diff work item `id`'s landing put on origin; undefined when it landed no commit. */
    diff: async (id: string): Promise<DrawnDiff | undefined> => {
      const item = deps.workItem(id);
      if (!item?.landedSha) {
        return;
      }
      const workspace = deps.workspace(item.workspaceId);
      const read = workspace
        ? await landedDiff(
            deps,
            {
              base: workspace.base,
              machineId: workspace.machineId,
              onto: item.landedOnto,
              root: workspace.repoRoot,
              sha: item.landedSha,
              ...(item.landedOnto ? {} : { branch: landingBranch(item) }),
            },
            DRAWN_PATCH_MAX
          )
        : { unread: linkedWords.noWorkspace };
      return "unread" in read
        ? { cut: false, files: [], patch: "", range: "", unread: read.unread }
        : {
            cut: Buffer.byteLength(read.patch) > DRAWN_PATCH_MAX,
            files: read.files,
            patch: read.patch.slice(0, DRAWN_PATCH_MAX),
            range: read.range,
            unread: null,
          };
    },
    /** Work item `id` changed (a landing, its end): what it made read again at once, when a page watches it. */
    changed: (id: string): Promise<void> =>
      deps.lifetime.run(
        Effect.gen(function* () {
          const item = deps.workItem(id);
          if (!(item && watched.has(id))) {
            return;
          }
          const workspace = deps.workspace(item.workspaceId);
          if (item.landedSha && workspace) {
            yield* Cache.invalidate(origins, originKey(workspace));
            yield* Cache.invalidate(commits, `${id}/${item.landedSha}`);
          }
          yield* reread(id);
        })
      ),
    /** The requests work item `id`'s work may go through in the repository `remote`, as their forge says now ({@link pullsNow}). */
    pulls: (
      id: string,
      at: { machineId: string; remote: string }
    ): Promise<PullNow[]> => {
      const item = deps.workItem(id);
      return item ? deps.lifetime.run(pullsNow(item, at)) : Promise.resolve([]);
    },
    /** The request at `url`, as its forge says now ({@link pullNow}). */
    pull: (url: string, machineId: string): Promise<PullNow> =>
      deps.lifetime.run(pullNow(machineId, url)),
    /** The mirror moved (a poll or a webhook): each watched item read again. */
    mirrorMoved: (): Promise<void> => deps.lifetime.run(rereadAll),
    /** The minute's pass (server.ts): each watched item read again; with no page connected, none is watched. */
    refresh: Effect.suspend(() => {
      if (deps.watching()) {
        return rereadAll;
      }
      watched.clear();
      return Effect.void;
    }),
    /**
     * What an item made, as its report names it to whoever reads it: each
     * artifact and its landed commit by its `cawco:` link, and each thing
     * made elsewhere by its own address; empty when it made none.
     */
    reportLines(
      item: WorkItemRow,
      artifactName: (id: string) => string
    ): string {
      const lines = [
        ...(item.made?.artifacts ?? []).map((artifact) =>
          artifactLink(artifact, artifactName(artifact))
        ),
        ...(item.landedSha
          ? [commitLink(item.id, item.landedSha, item.title)]
          : []),
        ...linksNamed(item).map((link) =>
          markdownLink(linkTitle(link), link.url)
        ),
      ];
      return lines.length > 0
        ? `\n\nMade:\n${lines.map((line) => `- ${line}`).join("\n")}`
        : "";
    },
  };
};

export type Linked = ReturnType<typeof createLinked>;
