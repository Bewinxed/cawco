/**
 * What a work item made, read now (core linked.ts): the artifacts its
 * report named, whether its landing put a commit whose diff is drawn in
 * place, and each linked result with its live state, where it lives and
 * its kind's acts: what `GET /api/work-items/:id/made` answers, and what
 * the result chips draw (the dashboard's ThingReference).
 *
 * - **A commit** is its landing's (`landed_sha`), read by git in the
 *   checkout its workspace was cut from on its machine, as landed.ts reads
 *   a landing's diff: origin's base branch and the commit's branch fetched
 *   into their remote-tracking refs (nothing the person works on moves),
 *   then whether origin's base holds it (on main), else whether any of
 *   origin's refs does (pushed), else only its machine has it; on its base,
 *   the first of origin's tags holding it is the release it shipped in
 *   (`ls-remote`, nothing fetched). Its page is its forge's, read from
 *   origin's URL ({@link repoPages}): a forge the hub knows by its host
 *   (github.com, gitlab.com, gitea.com, or a host a connection names),
 *   else the forge its machine's sign-in says the host is (agent
 *   forges/forge.ts `forgeRead`: gh, glab or tea). A read is kept a
 *   minute; a shipped commit's for good.
 * - **A pull or merge request, an issue** are the hub's mirror's
 *   (external_items) when a project's link named it: the state and title
 *   its connection's poll or webhook last read. Any other is read from its
 *   forge with the sign-in of the machine the work ran on (`forgeRead`),
 *   the way its landing opened its pull request; the mirror's reads run
 *   only inside a project's watch poll, and a machine's sign-in is there
 *   for every user who works on a forge. What the report said stands in
 *   only while neither has answered. A landing's pull request (`pr_url`)
 *   is one too.
 * - **A message, a release or a deploy** are as the report said them.
 *
 * **Kept current, pushed.** Each item a page read is watched until all it
 * made is settled (its item ended, every commit shipped, every pull request
 * merged or closed, every issue closed): read again on a landing or any
 * change of its item ({@link Linked.changed}), when the mirror moved
 * ({@link Linked.mirrorMoved}), and each minute (`refresh`, its reads
 * kept that long), and whenever what it made reads otherwise than the page
 * was last told, the page is told again (`made.changed`, server.ts). A hub
 * that starts again watches nothing until a page reads again, which every
 * page does as its socket comes back.
 */
import type { CommandResult } from "@cawco/core/commands/controls";
import type { ExternalState } from "@cawco/core/external-items";
import type { ForgeReadVerdict } from "@cawco/core/forge-post";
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
import {
  artifactLink,
  commitLink,
  linkedLink,
  referenceHref,
} from "@cawco/core/references";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import type { ForgeId } from "@cawco/providers/provider";
import { FORGE_IDS } from "@cawco/providers/provider";
import {
  itemOfUrl,
  providerOfHost,
  repoPages,
} from "@cawco/providers/registry";
import { Cache, Duration, Effect, Exit } from "effect";
import type { ItemRow } from "./db/external-items";
import type { WorkItemRow, WorkspaceRow } from "./db/project-work";
import { landingBranch } from "./landing-run";

export interface LinkedDeps {
  /** What made changed for item `item`: every page is told (`made.changed`). */
  readonly changed: (item: string, made: MadeView) => void;
  /** A read on `machineId` with its own forge sign-in (agent `forgeRead`); undefined when the machine did not answer. */
  readonly forgeRead: (
    machineId: string,
    url: string
  ) => Promise<ForgeReadVerdict | undefined>;
  /** Whether a work item is still live: its made things may yet change. */
  readonly live: (item: WorkItemRow) => boolean;
  /** What the mirror holds of the item at a URL (db task-links.ts `mirrored`). */
  readonly mirrored: (url: string) => ItemRow | undefined;
  readonly online: (machineId: string) => boolean;
  readonly run: (
    machineId: string,
    cwd: string,
    cmd: string,
    timeoutMs?: number
  ) => Promise<CommandResult>;
  readonly workItem: (id: string) => WorkItemRow | undefined;
  readonly workspace: (id: string) => WorkspaceRow | undefined;
}

/** A fetch of origin's base and a read of the commit; past this the machine is not going to answer. */
const READ_MS = 30_000;
/** How long a state read stands before it is read again: what "live" means on a result chip. */
const FRESH = Duration.minutes(1);
/** How often what a page watches is read again (server.ts): as often as a read goes stale. */
export const MADE_REFRESH = FRESH;
const LINE = /^([a-z-]+)\t?(.*)$/u;
const DIGITS = /^\d+$/u;

/** A commit as git read it in its checkout. */
interface CommitRead {
  /** Its author's name and its author time, ms epoch. */
  at: number | null;
  author: string | null;
  /** What it changed, file by file, from where its landing started. */
  files: LinkedView["files"];
  problem: string | null;
  /** origin's URL; empty when it has none. */
  remote: string;
  state: LinkedState<"commit"> | null;
  subject: string | null;
  tag: string | null;
}

/**
 * The read of commit `s` in its checkout, one `key<TAB>value` line each:
 * origin's URL, whether its fetch failed, the commit's subject, then
 * `base`, `pushed` or `local`, and the first release tag holding it.
 */
const commitShell = (
  sha: string,
  base: string,
  branch: string | null,
  onto: string | null
) => {
  const refspecs = [base, ...(branch ? [branch] : [])]
    .map((ref) => shellQuote(`+refs/heads/${ref}:refs/remotes/origin/${ref}`))
    .join(" ");
  const onBase = shellQuote(`refs/remotes/origin/${base}`);
  return `${SAFE_GIT_SHELL}s=${shellQuote(sha)}
remote=$(git remote get-url origin 2>/dev/null) || remote=""
printf 'remote\\t%s\\n' "$remote"
if [ -n "$remote" ]; then git fetch --quiet --no-tags origin ${refspecs} 2>/dev/null || echo fetch-failed; fi
git cat-file -e "$s^{commit}" 2>/dev/null || { echo missing; exit 0; }
printf 'subject\\t%s\\n' "$(git log -1 --format=%s "$s")"
printf 'author\\t%s\\n' "$(git log -1 --format=%an "$s")"
printf 'at\\t%s\\n' "$(git log -1 --format=%at "$s")"
f=${onto ? shellQuote(onto) : `"$(git merge-base ${onBase} "$s" 2>/dev/null)"`}
[ -n "$f" ] && git diff --numstat -M "$f" "$s" -- 2>/dev/null | awk '{ print "file\\t" $0 }'
if git merge-base --is-ancestor "$s" ${onBase} 2>/dev/null; then
  echo base
  git ls-remote --tags origin 2>/dev/null | awk '{ n = $2; sub("^refs/tags/", "", n); p = sub("\\\\^\\\\{\\\\}$", "", n); if (p || !(n in t)) t[n] = $1 } END { for (n in t) print t[n] "\\t" n }' | {
    best=""; least=""
    while IFS="$(printf '\\t')" read -r t name; do
      git cat-file -e "$t^{commit}" 2>/dev/null || continue
      git merge-base --is-ancestor "$s" "$t" 2>/dev/null || continue
      n=$(git rev-list --count "$s..$t")
      if [ -z "$least" ] || [ "$n" -lt "$least" ]; then best=$name; least=$n; fi
    done
    [ -n "$best" ] && printf 'tag\\t%s\\n' "$best"
    true
  }
elif [ -n "$(git for-each-ref --contains "$s" --count=1 --format=x refs/remotes/origin)" ]; then
  echo pushed
else
  echo local
fi`;
};

/** A `git diff --numstat` line as a file's change; none for a line that names no file. */
const numstatOf = (line: string): LinkedView["files"] => {
  const [added = "", removed = "", path = ""] = line.split("\t");
  return path
    ? [
        {
          path,
          added: added === "-" ? null : Number(added),
          removed: removed === "-" ? null : Number(removed),
        },
      ]
    : [];
};

/** What git's lines say of the commit; `fallback` its state when they say none. */
const commitOf = (out: string, fallback: LinkedState<"commit">): CommitRead => {
  const read: CommitRead = {
    at: null,
    author: null,
    files: [],
    remote: "",
    state: null,
    subject: null,
    tag: null,
    problem: null,
  };
  for (const line of out.split("\n")) {
    const [, key = "", value = ""] = LINE.exec(line) ?? [];
    switch (key) {
      case "remote":
        read.remote = value.trim();
        break;
      case "subject":
        read.subject = value.trim() || null;
        break;
      case "author":
        read.author = value.trim() || null;
        break;
      case "at":
        read.at = DIGITS.test(value.trim())
          ? Number(value.trim()) * 1000
          : null;
        break;
      case "file":
        read.files.push(...numstatOf(value));
        break;
      case "tag":
        read.tag = value.trim() || null;
        read.state = "shipped";
        break;
      case "base":
      case "pushed":
      case "local":
        read.state ??= key;
        break;
      case "missing":
        read.problem = "the commit is not in its checkout or on its remote";
        break;
      case "fetch-failed":
        read.problem = "its remote did not answer";
        break;
      default:
        break;
    }
  }
  read.state ??= fallback;
  return read;
};

/** A commit's state as its landing recorded it, before git says: on its base, else pushed to its own branch. */
const landedState = (item: WorkItemRow): LinkedState<"commit"> =>
  item.landedOnto ? "base" : "pushed";

/** A mirrored item's state as a linked result's kind says it. */
const mirrorState = (
  kind: "change-request" | "issue",
  state: ExternalState | string | null
): LinkedState<"change-request" | "issue"> | null => {
  switch (state) {
    case "draft":
      return kind === "issue" ? "open" : "draft";
    case "open":
      return "open";
    case "merged":
      return kind === "issue" ? "closed" : "merged";
    case "closed":
    case "canceled":
      return "closed";
    case null:
      return null;
    default:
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

/** A pull or merge request or an issue as its forge, the mirror or its report say it now. */
interface ForgeItemNow {
  at: number | null;
  author: string | null;
  checks: LinkedView["checks"];
  forge: ForgeId | null;
  problem: string | null;
  ref: string | null;
  reviewers: string[];
  state: ExternalState | string | null;
  stateName: string;
  title: string;
}

/** Why an item's state is not read now: the mirror's last problem, else the forge's refusal when nothing read it. */
const problemOf = (
  row: ItemRow | undefined,
  got: unknown,
  read: ForgeReadVerdict | undefined
): string | null => {
  if (row) {
    return row.problem;
  }
  return !got && read?.kind === "refused" ? read.why : null;
};

/** A mirrored item's version as the time its forge last changed it, ms epoch. */
const versionAt = (version: string | null): number | null =>
  version !== null && DIGITS.test(version) ? Number(version) : null;

/** A linked result whose fields are not its kind's: none of them. */
const blank = (): Omit<
  LinkedView,
  "acts" | "href" | "kind" | "state" | "title" | "url"
> => ({
  at: null,
  author: null,
  base: null,
  checks: null,
  files: [],
  place: null,
  ref: null,
  reviewers: [],
  forge: null,
  problem: null,
  pullUrl: null,
  reviewUrl: null,
  sha: null,
  stateName: null,
  tag: null,
});

/** What a URL reads as when nothing names it: its host and path. */
const SCHEME = /^[a-z]+:\/\//iu;
const bareUrl = (url: string): string => url.replace(SCHEME, "");

export const createLinked = (deps: LinkedDeps) => {
  /** A commit read by git in its checkout ({@link commitShell}), or why it could not be. */
  const readCommit = async (key: string): Promise<CommitRead> => {
    const slash = key.indexOf("/");
    const item = deps.workItem(key.slice(0, slash));
    const sha = key.slice(slash + 1);
    const fallback = item ? landedState(item) : "local";
    const workspace = item ? deps.workspace(item.workspaceId) : undefined;
    const unread = (problem: string): CommitRead => ({
      at: null,
      author: null,
      files: [],
      remote: "",
      state: fallback,
      subject: null,
      tag: null,
      problem,
    });
    if (!(item && workspace)) {
      return unread("its workspace is gone");
    }
    if (!deps.online(workspace.machineId)) {
      return unread("its machine is away");
    }
    const ran = await deps
      .run(
        workspace.machineId,
        workspace.repoRoot,
        commitShell(
          sha,
          workspace.base,
          item.landedOnto ? null : landingBranch(item),
          item.landedOnto
        ),
        READ_MS
      )
      .catch((error: unknown) => ({
        exitCode: -1,
        stdout: "",
        stderr: error instanceof Error ? error.message : String(error),
      }));
    if (ran.exitCode !== 0) {
      return unread(
        (ran.stderr || ran.stdout).trim().split("\n").at(-1) ||
          `git exited ${ran.exitCode}`
      );
    }
    return commitOf(ran.stdout, fallback);
  };

  /** Each commit's read, kept {@link FRESH} and a shipped one's for good. */
  const commits = Effect.runSync(
    Cache.makeWith((key: string) => Effect.promise(() => readCommit(key)), {
      capacity: Number.POSITIVE_INFINITY,
      timeToLive: (exit) =>
        Exit.isSuccess(exit) && exit.value.state === "shipped"
          ? Duration.infinity
          : FRESH,
    })
  );

  /** The machine the item's work ran on, when it is there to ask. */
  const machineOf = (item: WorkItemRow): string | undefined => {
    const machine = deps.workspace(item.workspaceId)?.machineId;
    return machine && deps.online(machine) ? machine : undefined;
  };

  /** A forge read on a machine, kept {@link FRESH}; a merged or closed item's for good. */
  const forgeReads = Effect.runSync(
    Cache.makeWith(
      (key: string) => {
        const cut = key.indexOf("\n");
        return Effect.promise(() =>
          deps.forgeRead(key.slice(0, cut), key.slice(cut + 1))
        );
      },
      {
        capacity: Number.POSITIVE_INFINITY,
        timeToLive: (exit) =>
          Exit.isSuccess(exit) &&
          exit.value?.kind === "read" &&
          (exit.value.item?.state === "merged" ||
            exit.value.item?.state === "closed" ||
            exit.value.item?.state === "canceled")
            ? Duration.infinity
            : FRESH,
      }
    )
  );

  /** What `url` is on its forge, read with the sign-in of the machine `item` ran on; undefined when none could be asked or answered. */
  const forgeRead = (
    item: WorkItemRow,
    url: string
  ): Promise<ForgeReadVerdict | undefined> => {
    const machine = machineOf(item);
    return machine
      ? Effect.runPromise(Cache.get(forgeReads, `${machine}\n${url}`))
      : Promise.resolve(undefined);
  };

  /**
   * The forge a commit's repository is on: the hub's own word for its host
   * (a known forge's or a connection's), else its machine's sign-in's.
   */
  const forgeOfRepo = async (
    item: WorkItemRow,
    remote: string,
    host: string
  ): Promise<ForgeId | null> => {
    const provider = providerOfHost(host);
    if (isForge(provider)) {
      return provider;
    }
    const read = await forgeRead(item, remote);
    return read?.kind === "read" ? read.forge : null;
  };

  /** The commit item `item` landed, as its chip reads it. */
  const commitView = async (
    item: WorkItemRow,
    sha: string
  ): Promise<LinkedView> => {
    const read = await Effect.runPromise(
      Cache.get(commits, `${item.id}/${sha}`)
    );
    const pages = read.remote ? repoPages(read.remote) : undefined;
    const forge = pages
      ? await forgeOfRepo(item, read.remote, pages.host)
      : null;
    const url =
      forge && pages ? commitPage(forge, pages.origin, pages.path, sha) : null;
    const workspace = deps.workspace(item.workspaceId);
    const acts: LinkedAct[] = [
      ...(url ? (["open"] as const) : []),
      "copy",
      ...(item.prUrl ? (["pull"] as const) : []),
      "revert",
      "checkout",
    ];
    return {
      ...blank(),
      href: referenceHref("commit", `${item.id}/${sha}`),
      kind: "commit",
      title: read.subject ?? item.title,
      state: read.state,
      url,
      forge,
      place: placeOf(url, forge),
      author: read.author,
      at: read.at,
      files: read.files,
      sha,
      base: workspace?.base ?? null,
      tag: read.tag,
      pullUrl: item.prUrl,
      problem: read.problem,
      acts,
    };
  };

  /**
   * A pull or merge request or an issue as its forge says it now: the
   * mirror's row when a project's link has the hub read it, else a read
   * with its machine's sign-in; what the report said while neither did.
   */
  const forgeItemSaid = async (
    item: WorkItemRow,
    link: NamedLink & { kind: "change-request" | "issue" },
    url: string
  ): Promise<ForgeItemNow> => {
    const named = itemOfUrl(url);
    const row = deps.mirrored(url);
    // Its card's facts (reviewers, checks, when) are the forge's own read,
    // the mirror holding none of them; its state the mirror's when it has it.
    const read = await forgeRead(item, url);
    const got = read?.kind === "read" ? read.item : null;
    const urlForge = isForge(named?.provider) ? named.provider : null;
    const reported = isLinkedState(link.kind, link.state) ? link.state : null;
    return {
      forge: read?.kind === "read" ? read.forge : urlForge,
      problem: problemOf(row, got, read),
      state: row?.state ?? got?.state ?? reported,
      stateName: row?.stateName || got?.stateName || "",
      title: row?.title || got?.title || "",
      author: row?.author?.login ?? got?.author ?? null,
      at: got?.changedAt ?? versionAt(row?.version ?? null),
      ref: got?.ref ?? named?.ref ?? null,
      reviewers: got?.pull?.reviewers ?? [],
      checks: got?.pull?.checks ?? null,
    };
  };

  /** A pull or merge request or an issue, as its chip reads it. */
  const forgeItemView = async (
    item: WorkItemRow,
    link: NamedLink & { kind: "change-request" | "issue" }
  ): Promise<LinkedView> => {
    const named = itemOfUrl(link.url);
    const url = named?.url ?? link.url;
    const said = await forgeItemSaid(item, link, url);
    const state =
      mirrorState(link.kind, said.state) ??
      (isLinkedState(link.kind, said.state) ? said.state : null);
    const review =
      link.kind === "change-request" && said.forge
        ? reviewPage(said.forge, url)
        : null;
    return {
      ...blank(),
      href: referenceHref(link.kind, `${item.id}/${link.url}`),
      kind: link.kind,
      title:
        said.title ||
        link.title ||
        (named ? `${named.container} ${named.ref}` : bareUrl(link.url)),
      state,
      stateName:
        link.kind === "issue" && said.stateName ? said.stateName : null,
      url: link.url,
      forge: said.forge,
      place: placeOf(link.url, said.forge),
      author: said.author,
      at: said.at,
      ref: said.ref,
      reviewers: said.reviewers,
      checks: said.checks,
      reviewUrl: review,
      problem: said.problem,
      acts: forgeItemActs(link.kind, state, review),
    };
  };

  /** A message, a release or a deploy, as the report said it. */
  const saidView = (
    item: WorkItemRow,
    link: NamedLink & { kind: "message" | "release" }
  ): LinkedView => {
    const state = isLinkedState(link.kind, link.state) ? link.state : null;
    const acts: LinkedAct[] =
      link.kind === "message"
        ? ["open", ...(link.undo ? (["undo"] as const) : [])]
        : ["open", "rollback"];
    return {
      ...blank(),
      href: referenceHref(link.kind, `${item.id}/${link.url}`),
      kind: link.kind,
      title: link.title || bareUrl(link.url),
      state,
      url: link.url,
      place: placeOf(link.url, null),
      acts,
    };
  };

  /** One link a report named, as its chip reads it. */
  const linkView = (
    item: WorkItemRow,
    link: NamedLink
  ): Promise<LinkedView> => {
    switch (link.kind) {
      case "change-request":
      case "issue":
        return forgeItemView(item, { ...link, kind: link.kind });
      case "message":
      case "release":
        return Promise.resolve(saidView(item, { ...link, kind: link.kind }));
      default:
        return link.kind satisfies never;
    }
  };

  /** Every linked result of item `item`: its landed commit, its landing's pull request, then what its report named, each once. */
  const linksOf = async (item: WorkItemRow): Promise<LinkedView[]> => {
    const named = item.made?.links ?? [];
    const landingPull =
      item.prUrl && !named.some((link) => link.url === item.prUrl)
        ? [{ kind: "change-request" as const, url: item.prUrl }]
        : [];
    return await Promise.all([
      ...(item.landedSha ? [commitView(item, item.landedSha)] : []),
      ...[...landingPull, ...named].map((link) => linkView(item, link)),
    ]);
  };

  /** What item `item` made, read now. */
  const viewOf = async (item: WorkItemRow): Promise<MadeView> => ({
    artifacts: item.made?.artifacts ?? [],
    diff: item.landedSha !== null,
    links: await linksOf(item),
  });

  /** Whether nothing item `item` made can change now: it ended, and each of its links is settled. */
  const settled = (item: WorkItemRow, made: MadeView): boolean =>
    !deps.live(item) &&
    made.links.every(
      (view) =>
        view.kind === "message" ||
        view.kind === "release" ||
        view.state === "shipped" ||
        view.state === "merged" ||
        view.state === "closed"
    );

  /** The items a page read and is told of, each with what it was told last. */
  const watched = new Map<string, string>();

  /** Item `id`'s made things read again: the pages told when they read otherwise than they were told; watched until settled. */
  const reread = async (id: string): Promise<void> => {
    const item = deps.workItem(id);
    if (!item) {
      watched.delete(id);
      return;
    }
    const made = await viewOf(item);
    const said = JSON.stringify(made);
    if (watched.has(id) && watched.get(id) !== said) {
      deps.changed(id, made);
    }
    if (settled(item, made)) {
      watched.delete(id);
    } else {
      watched.set(id, said);
    }
  };

  return {
    /** What work item `id` made, read now, watched from now on; undefined for no such item. */
    async made(id: string): Promise<MadeView | undefined> {
      const item = deps.workItem(id);
      if (!item) {
        return;
      }
      const made = await viewOf(item);
      if (!settled(item, made)) {
        watched.set(id, JSON.stringify(made));
      }
      return made;
    },
    /** Work item `id` changed (a landing, its end): what it made read again at once, when a page watches it. */
    changed(id: string): Promise<void> {
      if (!watched.has(id)) {
        return Promise.resolve();
      }
      const item = deps.workItem(id);
      if (item?.landedSha) {
        Effect.runSync(
          Cache.invalidate(commits, `${item.id}/${item.landedSha}`)
        );
      }
      return reread(id);
    },
    /** The mirror moved (a poll or a webhook): each watched item read again. */
    async mirrorMoved(): Promise<void> {
      await Promise.all([...watched.keys()].map(reread));
    },
    /** Each watched item read again, its reads kept a minute: what the minute's pass runs. */
    async refresh(): Promise<void> {
      await Promise.all([...watched.keys()].map(reread));
    },
    /**
     * What an item made, as its report names it to the session that reads
     * it: each artifact and each linked result by its `cawco:` link, so the
     * reader names them as their chips, and the dashboard draws each one.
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
        ...(item.prUrl &&
        !(item.made?.links ?? []).some((link) => link.url === item.prUrl)
          ? [linkedLink("change-request", item.id, item.prUrl, item.prUrl)]
          : []),
        ...(item.made?.links ?? []).map((link) =>
          linkedLink(link.kind, item.id, link.url, link.title || link.url)
        ),
      ];
      return lines.length > 0
        ? `\n\nMade:\n${lines.map((line) => `- ${line}`).join("\n")}`
        : "";
    },
  };
};

export type Linked = ReturnType<typeof createLinked>;
