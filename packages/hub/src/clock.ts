/**
 * The poll loop (provider spec §2.5): one clock over every watch the poll
 * reads, each read through its watch's connection on its provider's
 * interval, over its provider's streams, and what it reads handed to the
 * door (intake.ts `take`).
 *
 * - **GitHub** (providers github/ingest.ts): a project's repositories are
 *   read together every 60 s, each stream with its ETag and its mark, the
 *   first read of a stream a baseline. A repository the project no longer
 *   links keeps its watch and its cursors, unread, and says so. After its
 *   repositories, the project's linked items due a read are read
 *   (links.ts `readLinks`), and what they say goes through the door too.
 *   A project follows GitHub through a connection that reads GitHub's API
 *   (core `connectionApi`) from the moment it names the project
 *   ({@link Clock.followConnection}).
 * - **Links where no repository is watched.** A project's items on a forge
 *   it watches no repository on (an item its session owns, a plan step's
 *   or a task's link) are read there every 60 s all the same, through the
 *   connection it follows that forge by, else the fleet's first by name
 *   that reads the forge's API; no watch is made for them.
 *   A watch the project's tracker syncs is read whether or not the project
 *   links its repository, with its board stream after the rest, and what
 *   it reads reaches the tracker sync through the door (sync.ts).
 * - **Linear** (providers linear/ingest.ts): a synced team's issues and
 *   comments every 60 s, through its watch's connection.
 * - **Connector polls** (providers connection/ingest.ts): a connection's
 *   read-only tool on its own interval, 60 s or more.
 * - **The cursor after the store.** A stream's cursor is kept only once
 *   `take` returned, so a stopped hub reads again what it had not stored
 *   ("a State should only ever be passed to a Source in the next run if it
 *   was both emitted from the Source and the Destination", Airbyte
 *   protocol). A read during which its watch moved in what it reads by (a
 *   connector poll edited, a repository moved to another connection) is
 *   dropped, and nothing is written.
 * - **Stopped and resumed.** A stream the service refuses stops its
 *   watch's read there, its words the watch's reason and its rate limit the
 *   watch's resume time; a request not answered in time leaves the watch as
 *   it was and says so in the log.
 * - **Written in Effect.** The loop is one fork of the hub's lifetime
 *   repeating its look on `Schedule.spaced`, and each due poll a fork of
 *   its own, one per project's GitHub or per watch, a second ask joining
 *   the first (core effect/join.ts); the hub's close interrupts them all.
 *   Providers' reads and the door are Effects, and the link reads
 *   (links.ts) stay promise code. The routes and the sync reach it through
 *   its promise edges, run on the lifetime.
 */

import { makeJoin } from "@cawco/core/effect/join";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { configurePage } from "@cawco/core/words/configure";
import { externalItemWords } from "@cawco/core/words/external-items";
import { CONNECTOR_MIN_S } from "@cawco/providers/connection/descriptor";
import {
  type ConnectorCursor,
  connectionIngest,
  type ToolCaller,
} from "@cawco/providers/connection/ingest";
import type { GiteaClient } from "@cawco/providers/gitea/client";
import {
  type GiteaStreamCursor,
  giteaIngest,
} from "@cawco/providers/gitea/ingest";
import { giteaItems } from "@cawco/providers/gitea/items";
import { BOARD_STREAM } from "@cawco/providers/github/board";
import {
  type GitHubClient,
  type GitHubStreamCursor,
  githubIngest,
} from "@cawco/providers/github/ingest";
import { githubItems } from "@cawco/providers/github/items";
import type { GitLabClient } from "@cawco/providers/gitlab/client";
import {
  type GitLabStreamCursor,
  gitlabIngest,
} from "@cawco/providers/gitlab/ingest";
import { gitlabItems } from "@cawco/providers/gitlab/items";
import type { LinearClientFor } from "@cawco/providers/linear/client";
import {
  type LinearStreamCursor,
  linearIngest,
} from "@cawco/providers/linear/ingest";
import type {
  ForgeId,
  Ingest,
  ItemRef,
  ItemRevision,
  Items,
  SourceEvent,
  WatchView,
} from "@cawco/providers/provider";
import { Cause, Effect, type Fiber, Result, Schedule } from "effect";
import { problem } from "elysia";
import type { Connections } from "./connections";
import type { DbShape } from "./db";
import type { ItemRow } from "./db/external-items";
import type { InboundVia, WatchCursor } from "./db/stored-types";
import {
  forgeReposOf,
  GITHUB,
  githubReposOf,
  type PolledWatch,
  type Rehomed,
  type StreamCursor,
} from "./db/watches";
import {
  type Forge,
  forgeOf,
  learnHost,
  nameConnectionHosts,
  sameForge,
  servedAddress,
  servedByServer,
  unlearned,
} from "./forge-hosts";
import type { ForgePollView, IngressView } from "./ingress-views";
import type { Intake } from "./intake";
import type { HubLifetimeShape } from "./lifetime";
import type { Links, ReadBy } from "./links";

/** What the poll says of a project that links no repository on a forge's host. */
const noLinkOn = (host: string): string =>
  `Not polling. No linked repository on ${host}.`;

/** A forge's poll's state in a sentence: polled, or why not; one template for every forge. */
const pollState = (
  forge: Pick<Forge, "host" | "provider">,
  repos: readonly string[],
  linked: readonly { container: string; reason: string | null }[],
  connection: string | null
): string => {
  const named = repos.join(", ");
  const reason = pollProblem(
    linked.map((watch) => ({ repo: watch.container, reason: watch.reason }))
  );
  if (repos.length === 0) {
    return noLinkOn(forge.host);
  }
  if (linked.length === 0) {
    return `Not polling ${named}. Grant the project a ${externalItemWords.source[forge.provider]} connection in ${configurePage("connections")}.`;
  }
  return reason
    ? `Polling ${named} with ${connection}. Last poll stopped: ${reason}`
    : `Polling ${named} every 60 s with ${connection}.`;
};

/** How often a project's links on a forge it watches no repository on are read: as often as a forge's watches are. */
const LINKS_EVERY_MS = CONNECTOR_MIN_S * 1000;

/** How often the loop looks for a watch that is due. Our choice. */
const LOOK_MS = 5000;
/** One request to a service. Our choice. */
const REQUEST_MS = 30_000;

/** The hub's deadline on one request a provider sends. */
const requestMs = REQUEST_MS;

const wordsOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** What a poll's repositories' problems come to, each named when there are several; null: none. */
const pollProblem = (
  polls: readonly { reason: string | null; repo: string }[]
): string | null => {
  const problems = polls.flatMap(({ repo, reason }) => {
    if (reason === null) {
      return [];
    }
    return [polls.length > 1 ? `${repo}: ${reason}` : reason];
  });
  return problems.length > 0 ? problems.join(" ") : null;
};

/** The project's watches of the github.com repositories it links, in its links' order. */
const linkedWatches = (
  links: readonly string[],
  followed: readonly PolledWatch[]
): PolledWatch[] => {
  const byRepo = new Map(
    followed.map((watch) => [watch.container.toLowerCase(), watch])
  );
  return [
    ...new Set(
      githubReposOf(links).flatMap(
        (repo) => byRepo.get(repo.toLowerCase()) ?? []
      )
    ),
  ];
};

/** The latest of a project's watches' times, ms; 0 when none has one. */
const latest = (
  followed: readonly PolledWatch[],
  key: "polledAt" | "resumeAt"
): number =>
  Math.max(0, ...followed.map((watch) => watch[key]?.getTime() ?? 0));

/** The providers the poll reads, by a watch's stored name. */
const POLLED: Readonly<Record<string, WatchView["provider"]>> = {
  github: "github",
  gitlab: "gitlab",
  gitea: "gitea",
  linear: "linear",
  connection: "connection",
};

/** gitlab.com and gitea.com: the forges whose repositories a project's links name with no connection saying so. */
const OWN_FORGES: readonly Pick<Forge, "host" | "provider">[] = [
  { provider: "gitlab", host: "gitlab.com" },
  { provider: "gitea", host: "gitea.com" },
];

/** A GitLab's or Gitea's watch: polled per project and forge, as GitHub is per project. */
const isForgeWatch = (
  watch: PolledWatch
): watch is PolledWatch & { provider: "gitlab" | "gitea" } =>
  watch.provider === "gitlab" || watch.provider === "gitea";

/** The key a project's poll of a forge runs one at a time by: `github:<project>`, a GitLab's or Gitea's `<provider>:<project>:<host>`. */
const pollKey = (
  projectId: string,
  forge: Pick<Forge, "host" | "provider">
): string =>
  forge.provider === "github"
    ? `github:${projectId}`
    : `${forge.provider}:${projectId}:${forge.host.toLowerCase()}`;

/** A watch as its provider reads it: read through the connection the poll reads it with. */
const viewOf = (watch: PolledWatch): WatchView => ({
  id: watch.id,
  projectId: watch.projectId,
  provider: POLLED[watch.provider] ?? "connection",
  host: watch.host,
  container: watch.container,
  containerName: watch.containerName,
  connection: watch.reads,
  settings: watch.settings,
  sync: watch.sync,
});

/** A GitHub stream's kept mark as its provider reads it. */
const githubCursorOf = (
  kept: StreamCursor | undefined
): GitHubStreamCursor | null =>
  kept && typeof kept.cursor.since === "number"
    ? {
        etag: kept.cursor.etag ?? null,
        since: kept.cursor.since,
        ...(kept.cursor.refusedAt === undefined
          ? {}
          : { refusedAt: kept.cursor.refusedAt }),
      }
    : null;

/** A Linear stream's kept mark as its provider reads it. */
const linearCursorOf = (
  kept: StreamCursor | undefined
): LinearStreamCursor | null =>
  kept && typeof kept.cursor.since === "number"
    ? { since: kept.cursor.since }
    : null;

/** A GitLab's or Gitea's stream's kept mark as its provider reads it. */
const sinceCursorOf = (
  kept: StreamCursor | undefined
): { since: number } | null =>
  kept && typeof kept.cursor.since === "number"
    ? { since: kept.cursor.since }
    : null;

/** A connector poll's kept mark: there once it has looked. */
const connectorCursorOf = (
  kept: StreamCursor | undefined
): ConnectorCursor | null => (kept ? {} : null);

/** One provider as the loop reads it: its ingest, how it opens a client, and how a kept mark reads. */
interface Reader<Client, Cursor> {
  client: (watch: PolledWatch) => Client | Promise<Client>;
  cursorOf: (kept: StreamCursor | undefined) => Cursor | null;
  ingest: Ingest<Client, Cursor>;
  /** A provider's mark as its watch keeps it. */
  keep: (cursor: Cursor) => WatchCursor;
  via: InboundVia;
}

/** A read of a forge's items, given its provider's reads and a client of one of its connections. */
type ForgeRead<A> = <Client>(
  items: Items<Client>,
  client: Client
) => Effect.Effect<A>;

/** What one watch's read came to. */
interface WatchPolled {
  /** The watch moved during the read: nothing was written. */
  dropped: boolean;
  landed: number;
  problem: { resumeAt: number | null; words: string } | null;
  /** A request not answered in time, after this long, ms; null when every one was. */
  unanswered: number | null;
}

export interface ClockDeps {
  readonly connections: Pick<
    Connections,
    | "callConnection"
    | "get"
    | "giteaClient"
    | "githubClient"
    | "gitlabClient"
    | "linearClient"
    | "list"
  >;
  readonly db: Pick<DbShape, "ingress" | "project">;
  readonly intake: Pick<Intake, "settled" | "take">;
  readonly lifetime: HubLifetimeShape;
  readonly links: Pick<Links, "forges" | "hasDue" | "readLinks" | "readNow">;
}

export const createClock = ({
  connections,
  db,
  intake,
  lifetime,
  links,
}: ClockDeps) => {
  const store = db.ingress;
  /** Polls under way, by `github:<project>` or `conn:<watch id>`: one at a time each, a second ask joining the first. */
  const running = makeJoin<string, void>();
  /** The loop's fiber, while the hub runs. */
  let looping: Fiber.Fiber<void> | undefined;
  /** When each unwatched forge's link reads last started, by its poll key; a restart reads them at once. */
  const linksPolledAt = new Map<string, number>();

  const github: Reader<GitHubClient, GitHubStreamCursor> = {
    ingest: githubIngest,
    cursorOf: githubCursorOf,
    keep: ({ etag, since, refusedAt }) =>
      refusedAt === undefined ? { etag, since } : { etag, since, refusedAt },
    client: (watch) => connections.githubClient(watch.reads),
    via: "poll",
  };
  const linear: Reader<LinearClientFor, LinearStreamCursor> = {
    ingest: linearIngest,
    cursorOf: linearCursorOf,
    keep: ({ since }) => ({ since }),
    client: (watch) => connections.linearClient(watch.reads),
    via: "poll",
  };
  const connector: Reader<ToolCaller, ConnectorCursor> = {
    ingest: connectionIngest,
    cursorOf: connectorCursorOf,
    keep: () => ({}),
    client: (watch) => (tool, args) =>
      connections.callConnection(watch.reads, tool, args),
    via: "connector",
  };
  const gitlab: Reader<GitLabClient, GitLabStreamCursor> = {
    ingest: gitlabIngest,
    cursorOf: sinceCursorOf,
    keep: ({ since }) => ({ since }),
    client: (watch) => connections.gitlabClient(watch.reads),
    via: "poll",
  };
  const gitea: Reader<GiteaClient, GiteaStreamCursor> = {
    ingest: giteaIngest,
    cursorOf: sinceCursorOf,
    keep: ({ since }) => ({ since }),
    client: (watch) => connections.giteaClient(watch.reads),
    via: "poll",
  };

  /**
   * One watch read: each of its provider's streams from its cursor, each
   * read handed to the door and its cursor kept after; the first stream
   * that stops ends the read. A watch that moved in what it reads by while
   * a read was out drops what it read, and nothing is written.
   */
  const readWatch = Effect.fnUntraced(function* <Client, Cursor>(
    watch: PolledWatch,
    reader: Reader<Client, Cursor>,
    client: Client
  ): Effect.fn.Return<WatchPolled> {
    const view = viewOf(watch);
    const shape = reader.ingest.readsBy(view);
    const out: WatchPolled = {
      dropped: false,
      landed: 0,
      problem: null,
      unanswered: null,
    };
    for (const stream of reader.ingest.streams(view)) {
      const outcome = yield* Effect.result(
        reader.ingest.poll({
          client,
          watch: view,
          stream,
          cursor: reader.cursorOf(watch.cursors.get(stream)),
          now: Date.now(),
          requestMs,
        })
      );
      const now = store.polledWatch(watch.id);
      if (!(now && Bun.deepEquals(reader.ingest.readsBy(viewOf(now)), shape))) {
        console.log(
          `[clock] ${watch.provider} watch ${watch.id} moved during its read of ${stream}: what it read is dropped`
        );
        return { ...out, dropped: true };
      }
      if (Result.isFailure(outcome)) {
        const { failure } = outcome;
        return failure._tag === "ProviderUnanswered"
          ? { ...out, unanswered: failure.after }
          : {
              ...out,
              problem: { words: failure.words, resumeAt: failure.resumeAt },
            };
      }
      const polled = outcome.success;
      if (polled.kind === "unchanged") {
        store.keepStream(watch.id, stream, { kind: "unchanged" });
        continue;
      }
      out.landed += yield* intake.take(
        {
          projectId: watch.projectId,
          provider: view.provider,
          watchId: watch.id,
        },
        polled.ingested,
        reader.via,
        polled.baseline
      );
      // After the store, never before: a stop between them reads it again.
      store.keepStream(watch.id, stream, {
        kind: "read",
        cursor: reader.keep(polled.cursor),
      });
    }
    return out;
  });

  /** A watch's read's outcome on its row: its problem and resume time, unless a request went unanswered, which leaves them as they were. */
  const keepRead = (
    watch: PolledWatch,
    polled: WatchPolled,
    polledAt: Date
  ): void => {
    if (polled.dropped) {
      return;
    }
    if (polled.unanswered !== null) {
      console.log(
        `[clock] ${watch.containerName}: the service did not answer within ${secondsOf(polled.unanswered)} s; the watch's state stands`
      );
      store.keepWatch(watch.id, { polledAt });
      return;
    }
    const reason = polled.problem?.words ?? null;
    const resumeAt = polled.problem?.resumeAt ?? null;
    store.keepWatch(watch.id, {
      polledAt,
      reason,
      resumeAt: resumeAt === null ? null : new Date(resumeAt),
    });
    if (polled.landed > 0 || (reason !== null && reason !== watch.reason)) {
      console.log(
        `[clock] ${watch.containerName}: ${polled.landed} new${reason ? `; ${reason}` : ""}`
      );
    }
  };

  /** A client for a watch, or why its connection could not sign in, in words. */
  const clientFor = <Client, Cursor>(
    watch: PolledWatch,
    reader: Reader<Client, Cursor>
  ): Effect.Effect<{ client: Client } | { words: string }> =>
    Effect.tryPromise({
      try: async () => ({ client: await reader.client(watch) }),
      catch: wordsOf,
    }).pipe(Effect.catch((words) => Effect.succeed({ words })));

  /** The revisions and events a project's link reads on `forge` found, through the door, each repository's with its watch there. */
  const storeReads = (
    projectId: string,
    forge: Pick<Forge, "host" | "provider">,
    followed: readonly PolledWatch[],
    revisions: ItemRevision[],
    events: SourceEvent[]
  ): void => {
    const byRepo = new Map(
      followed.map((watch) => [watch.container.toLowerCase(), watch.id])
    );
    const groups = new Map<
      string,
      { events: SourceEvent[]; revisions: ItemRevision[] }
    >();
    const groupOf = (repo: string) => {
      const group = groups.get(repo) ?? { events: [], revisions: [] };
      groups.set(repo, group);
      return group;
    };
    for (const revision of revisions) {
      groupOf(revision.item.container.toLowerCase()).revisions.push(revision);
    }
    for (const event of events) {
      if (event.item) {
        groupOf(event.item.container.toLowerCase()).events.push(event);
      }
    }
    for (const [repo, group] of groups) {
      // Called back from inside the link reads (promise code): the door's
      // store is synchronous, so the fork has stored it before it returns,
      // and its subscribers run on a fiber of their own.
      lifetime.fork(
        "clock link reads",
        intake.take(
          {
            projectId,
            provider: forge.provider,
            watchId: byRepo.get(repo) ?? null,
          },
          group,
          "poll",
          false
        )
      );
    }
  };

  /** `read` run with forge `forge`'s item reads and a client of connection `name`; fails when that connection cannot sign in. */
  const onForge = <A>(
    { provider }: Pick<Forge, "provider">,
    name: string,
    read: ForgeRead<A>
  ): Effect.Effect<A, unknown> => {
    switch (provider) {
      case "github":
        return Effect.try(() => connections.githubClient(name)).pipe(
          Effect.flatMap((client) => read(githubItems, client))
        );
      case "gitlab":
        return Effect.try(() => connections.gitlabClient(name)).pipe(
          Effect.flatMap((client) => read(gitlabItems, client))
        );
      case "gitea":
        return Effect.try(() => connections.giteaClient(name)).pipe(
          Effect.flatMap((client) => read(giteaItems, client))
        );
      default:
        return unhandled("forge", provider);
    }
  };

  /** How `items` are read with `client` for the project on `forge`: what they say goes through the door. */
  const readsBy = <Client>(
    projectId: string,
    forge: Pick<Forge, "host" | "provider">,
    items: Items<Client>,
    client: Client
  ): ReadBy<Client> => ({
    client,
    items,
    requestMs,
    store: (revisions, events) =>
      storeReads(
        projectId,
        forge,
        store.forgeWatches(projectId, forge),
        revisions,
        events
      ),
  });

  /** The project's linked items on `forge` due a read, read. */
  const readDue =
    (
      projectId: string,
      forge: Pick<Forge, "host" | "provider">
    ): ForgeRead<void> =>
    (items, client) =>
      Effect.promise(() =>
        links.readLinks(
          projectId,
          forge,
          readsBy(projectId, forge, items, client)
        )
      );

  /**
   * `read` run through the connection the project's watches on `forge` read
   * with; where it watches no repository there, through the one it follows
   * that forge by, else the first by name of the fleet's that reads its API,
   * the next tried when one cannot sign in. Why each did not, when none did.
   */
  const readThrough = Effect.fnUntraced(function* <A>(
    projectId: string,
    forge: Pick<Forge, "host" | "provider">,
    read: ForgeRead<A>
  ): Effect.fn.Return<{ found: A } | { refused: string[] }> {
    const watched = store.followedOn(projectId, forge);
    const fleet = connections
      .list()
      .filter((one) => {
        const reads = forgeOf(one);
        return reads !== undefined && sameForge(reads, forge);
      })
      .map((one) => one.name);
    const names =
      watched === undefined
        ? new Set([store.followerOn(projectId, forge) ?? [], fleet].flat())
        : [watched];
    const refused: string[] = [];
    for (const name of names) {
      const found = yield* Effect.result(onForge(forge, name, read));
      if (Result.isSuccess(found)) {
        return { found: found.success };
      }
      refused.push(`${name}: ${wordsOf(found.failure)}`);
    }
    return { refused };
  });

  /**
   * One poll of every GitHub repository the project links and watches,
   * each read through its watch's connection, then the project's linked
   * items due a read. A repository it no longer links keeps its watch and
   * cursors, unread. Every watch of the project is dated, so the project is
   * due again together.
   */
  const pollGitHub = Effect.fnUntraced(function* (
    projectId: string
  ): Effect.fn.Return<void> {
    const followed = store.githubWatches(projectId);
    const project = db.project(projectId);
    if (!(followed.length > 0 && project)) {
      return;
    }
    const polledAt = new Date();
    const linked = linkedWatches(project.links, followed);
    const synced = followed.filter(
      (watch) => watch.sync !== "off" && !linked.includes(watch)
    );
    for (const watch of followed) {
      if (!(linked.includes(watch) || synced.includes(watch))) {
        store.keepWatch(watch.id, { reason: noLinkOn(GITHUB.host), polledAt });
      }
    }
    for (const watch of [...linked, ...synced]) {
      const opened = yield* clientFor(watch, github);
      if ("words" in opened) {
        store.keepWatch(watch.id, { reason: opened.words, polledAt });
        continue;
      }
      keepRead(watch, yield* readWatch(watch, github, opened.client), polledAt);
    }
    const followedBy = store.followedBy(projectId);
    if (followedBy === undefined) {
      return;
    }
    // The connection could not sign in: its watches' reads said why, and
    // the links are read on the next poll.
    yield* onForge(GITHUB, followedBy, readDue(projectId, GITHUB)).pipe(
      Effect.ignore
    );
  });

  /**
   * One poll of a GitLab's or Gitea's repositories the project links and
   * watches, each through its watch's connection, then the project's
   * linked items on that forge due a read, as GitHub's are. A repository
   * it no longer links keeps its watch and cursors, unread.
   */
  const pollForge = Effect.fnUntraced(function* (
    projectId: string,
    forge: Pick<Forge, "host" | "provider">
  ): Effect.fn.Return<void> {
    const followed = store.forgeWatches(projectId, forge);
    const project = db.project(projectId);
    if (!(followed.length > 0 && project)) {
      return;
    }
    const polledAt = new Date();
    const repos = new Set(
      forgeReposOf(project.links, forge).map((repo) => repo.toLowerCase())
    );
    for (const watch of followed) {
      if (!repos.has(watch.container.toLowerCase())) {
        store.keepWatch(watch.id, {
          reason: `Not polling. This project no longer links ${watch.container} on ${watch.host}.`,
          polledAt,
        });
        continue;
      }
      if (forge.provider === "gitlab") {
        yield* pollWith(watch, gitlab, polledAt);
      } else {
        yield* pollWith(watch, gitea, polledAt);
      }
    }
    const by = store.followedOn(projectId, forge);
    if (by === undefined) {
      return;
    }
    // A connection that could not sign in: its watches' reads said why,
    // and the links are read on the next poll.
    yield* onForge(forge, by, readDue(projectId, forge)).pipe(
      Effect.catch((error) =>
        Effect.sync(() =>
          console.log(
            `[clock] project ${projectId}: its links on ${forge.host} wait for the next poll: ${wordsOf(error)}`
          )
        )
      )
    );
  });

  /**
   * The project's linked items on a forge it watches no repository on (an
   * item its session owns, a plan step's or a task's link there), due a
   * read ({@link readThrough}). No watch is made for it.
   */
  const pollLinks = Effect.fnUntraced(function* (
    projectId: string,
    forge: Pick<Forge, "host" | "provider">
  ): Effect.fn.Return<void> {
    if (!(db.project(projectId) && links.hasDue(projectId, forge))) {
      return;
    }
    const read = yield* readThrough(
      projectId,
      forge,
      readDue(projectId, forge)
    );
    if ("found" in read) {
      return;
    }
    const { refused } = read;
    console.log(
      `[clock] project ${projectId}: its links on ${forge.host} wait for a connection that reads it${refused.length > 0 ? ` (${refused.join("; ")})` : ""}`
    );
  });

  /**
   * The item `ref` names on a forge, read now as the project's poll there
   * reads it, whether or not it is due: its mirror row, or why no connection
   * reads it.
   */
  const readItem = (
    projectId: string,
    ref: ItemRef & { provider: ForgeId }
  ): Effect.Effect<{ found: ItemRow } | { refused: string[] }> =>
    readThrough(projectId, ref, (items, client) =>
      Effect.promise(() =>
        links.readNow(projectId, ref, readsBy(projectId, ref, items, client))
      )
    );

  /** One watch read through its reader, its outcome kept; false when its connection could not sign in. */
  const pollWith = Effect.fnUntraced(function* <Client, Cursor>(
    watch: PolledWatch,
    reader: Reader<Client, Cursor>,
    polledAt: Date
  ): Effect.fn.Return<boolean> {
    const opened = yield* clientFor(watch, reader);
    if ("words" in opened) {
      store.keepWatch(watch.id, { reason: opened.words, polledAt });
      return false;
    }
    keepRead(watch, yield* readWatch(watch, reader, opened.client), polledAt);
    return true;
  });

  /** One read of a Linear team's watch. */
  const pollLinear = Effect.fnUntraced(function* (
    id: string
  ): Effect.fn.Return<void> {
    const watch = store.polledWatch(id);
    if (watch?.provider !== "linear") {
      return;
    }
    const polledAt = new Date();
    const opened = yield* clientFor(watch, linear);
    if ("words" in opened) {
      store.keepWatch(watch.id, { reason: opened.words, polledAt });
      return;
    }
    keepRead(watch, yield* readWatch(watch, linear, opened.client), polledAt);
  });

  /** One call of a connector poll. */
  const pollConnector = Effect.fnUntraced(function* (
    id: string
  ): Effect.fn.Return<void> {
    const watch = store.polledWatch(id);
    if (watch?.provider !== "connection") {
      return;
    }
    const polledAt = new Date();
    const opened = yield* clientFor(watch, connector);
    if ("words" in opened) {
      store.keepWatch(watch.id, { reason: opened.words, polledAt });
      return;
    }
    keepRead(
      watch,
      yield* readWatch(watch, connector, opened.client),
      polledAt
    );
  });

  /**
   * Runs one poll at a time per key; asked while it runs, the ask joins it.
   * The poll yields first, so the look that let it go goes on before it
   * runs. A failure is logged, never lost.
   */
  const once = (key: string, poll: Effect.Effect<void>): Effect.Effect<void> =>
    running.run(
      key,
      Effect.yieldNow.pipe(
        Effect.andThen(poll),
        Effect.catchCause((cause) =>
          Effect.sync(() =>
            console.warn(
              `[clock] ${key} poll failed: ${wordsOf(Cause.squash(cause))}`
            )
          )
        )
      )
    );

  /** A Linear team's watch or a connector poll, read on its own when it is due. */
  const lookAlone = (watch: PolledWatch, now: number): void => {
    const linearWatch = watch.provider === "linear";
    const every = (linearWatch ? linear : connector).ingest.everyMs(
      viewOf(watch)
    );
    const due =
      (watch.polledAt?.getTime() ?? 0) + every <= now &&
      (watch.resumeAt?.getTime() ?? 0) <= now;
    if (!due) {
      return;
    }
    lifetime.fork(
      "clock poll",
      linearWatch
        ? once(`linear:${watch.id}`, pollLinear(watch.id))
        : once(`conn:${watch.id}`, pollConnector(watch.id))
    );
  };

  /** A forge's watches of one project, polled together. */
  interface ForgeGroup {
    followed: PolledWatch[];
    forge: Pick<Forge, "host" | "provider">;
    projectId: string;
  }

  /** The watches the poll reads, as their reads go: GitHub's by project, a GitLab's or Gitea's by project and forge, every other alone. */
  const grouped = () => {
    const byProject = new Map<string, PolledWatch[]>();
    const byForge = new Map<string, ForgeGroup>();
    const alone: PolledWatch[] = [];
    for (const watch of store.polledWatches()) {
      if (watch.provider === "github") {
        byProject.set(watch.projectId, [
          ...(byProject.get(watch.projectId) ?? []),
          watch,
        ]);
      } else if (isForgeWatch(watch)) {
        const key = pollKey(watch.projectId, watch);
        const group = byForge.get(key) ?? {
          forge: { provider: watch.provider, host: watch.host },
          followed: [],
          projectId: watch.projectId,
        };
        group.followed.push(watch);
        byForge.set(key, group);
      } else {
        alone.push(watch);
      }
    }
    return { byProject, byForge, alone };
  };

  /** Every watch that is due starts its read. */
  const look = (now: number = Date.now()): void => {
    const { byProject, byForge, alone } = grouped();
    for (const watch of alone) {
      lookAlone(watch, now);
    }
    const due = (followed: readonly PolledWatch[], every: number) =>
      latest(followed, "polledAt") + every <= now &&
      latest(followed, "resumeAt") <= now;
    for (const [projectId, followed] of byProject) {
      const every = Math.min(
        ...followed.map((watch) => github.ingest.everyMs(viewOf(watch)))
      );
      if (due(followed, every)) {
        lifetime.fork(
          "clock poll",
          once(`github:${projectId}`, pollGitHub(projectId))
        );
      }
    }
    for (const [key, { forge, followed, projectId }] of byForge) {
      const ingest = forge.provider === "gitlab" ? gitlab.ingest : gitea.ingest;
      const every = Math.min(
        ...followed.map((watch) => ingest.everyMs(viewOf(watch)))
      );
      if (due(followed, every)) {
        lifetime.fork("clock poll", once(key, pollForge(projectId, forge)));
      }
    }
    lookLinks(now, byProject, byForge);
  };

  /**
   * Each project's links on a forge it watches no repository on, read
   * every {@link LINKS_EVERY_MS} under the key its watches' poll there
   * would run by, so the two never read at once.
   */
  const lookLinks = (
    now: number,
    byProject: ReadonlyMap<string, unknown>,
    byForge: ReadonlyMap<string, unknown>
  ): void => {
    const seen = new Set<string>();
    for (const { projectId, ...forge } of links.forges()) {
      const key = pollKey(projectId, forge);
      seen.add(key);
      const watched =
        forge.provider === "github"
          ? byProject.has(projectId)
          : byForge.has(key);
      if (watched || (linksPolledAt.get(key) ?? 0) + LINKS_EVERY_MS > now) {
        continue;
      }
      linksPolledAt.set(key, now);
      lifetime.fork("clock poll", once(key, pollLinks(projectId, forge)));
    }
    for (const key of linksPolledAt.keys()) {
      if (!seen.has(key)) {
        linksPolledAt.delete(key);
      }
    }
  };

  /** The loop: a look now, then every {@link LOOK_MS}; a look that throws is logged, and the next goes on. */
  const loop = Effect.sync(() => look()).pipe(
    Effect.catchCause((cause) =>
      Effect.sync(() =>
        console.error(`[clock] a look failed: ${wordsOf(Cause.squash(cause))}`)
      )
    ),
    Effect.repeat(Schedule.spaced(LOOK_MS)),
    Effect.asVoid
  );

  /** Hub start: the watches are read from their kept cursors, on the loop's fiber until the hub closes. */
  const start = (): void => {
    if (lifetime.closed()) {
      return;
    }
    const known = connections.list();
    nameHosts();
    // A Gitea over HTTP is asked again which Gitea it serves, then followed.
    for (const one of known.filter(unlearned)) {
      followConnection(one.name, []);
    }
    const was = looping;
    looping = lifetime.fork("clock look", loop);
    was?.interruptUnsafe();
  };

  /** A project's GitHub poll as its ingress view says it. */
  const githubView = (projectId: string, remotes: readonly string[]) => {
    const repos = githubReposOf(remotes);
    const followed = store.githubWatches(projectId);
    const linked = linkedWatches(remotes, followed);
    const reading = [...new Set(linked.map((watch) => watch.reads))];
    const connection =
      reading.length > 0
        ? reading.join(", ")
        : (store.followedBy(projectId) ?? null);
    const state = pollState(GITHUB, repos, linked, connection);
    const polledAt = latest(followed, "polledAt");
    const resumeAt = latest(followed, "resumeAt");
    const seen: IngressView["github"] = {
      repos,
      connection,
      polled: linked.length > 0,
      state,
      polledAt: polledAt === 0 ? null : polledAt,
      resumeAt: resumeAt === 0 ? null : resumeAt,
    };
    return seen;
  };

  /** Every GitLab and Gitea the project has watches on, or links a repository on (gitlab.com, gitea.com, or the host a connection names). */
  const forgesOf = (
    projectId: string,
    remotes: readonly string[]
  ): Pick<Forge, "host" | "provider">[] => {
    const forges = new Map<string, Pick<Forge, "host" | "provider">>();
    const add = (forge: Pick<Forge, "host" | "provider">) => {
      forges.set(`${forge.provider}\0${forge.host.toLowerCase()}`, forge);
    };
    for (const watch of store.polledWatches()) {
      if (watch.projectId === projectId && isForgeWatch(watch)) {
        add({ provider: watch.provider, host: watch.host });
      }
    }
    const named = connections.list().flatMap((one) => forgeOf(one) ?? []);
    for (const forge of [...named, ...OWN_FORGES]) {
      if (
        forge.provider !== "github" &&
        forgeReposOf(remotes, forge).length > 0
      ) {
        add(forge);
      }
    }
    return [...forges.values()];
  };

  /** A project's GitLab and Gitea polls as its ingress view says them, one per forge, as {@link githubView} says GitHub's. */
  const forgeViews = (
    projectId: string,
    remotes: readonly string[]
  ): ForgePollView[] =>
    forgesOf(projectId, remotes).map((forge) => {
      const repos = forgeReposOf(remotes, forge);
      const linkedRepos = new Set(repos.map((repo) => repo.toLowerCase()));
      const followed = store.forgeWatches(projectId, forge);
      const linked = followed.filter((watch) =>
        linkedRepos.has(watch.container.toLowerCase())
      );
      const reading = [...new Set(linked.map((watch) => watch.reads))];
      const connection =
        reading.length > 0
          ? reading.join(", ")
          : (store.followedOn(projectId, forge) ?? null);
      const polledAt = latest(followed, "polledAt");
      const resumeAt = latest(followed, "resumeAt");
      return {
        provider: forge.provider === "gitlab" ? "gitlab" : "gitea",
        host: forge.host,
        repos,
        connection,
        polled: linked.length > 0,
        state: pollState(forge, repos, linked, connection),
        polledAt: polledAt === 0 ? null : polledAt,
        resumeAt: resumeAt === 0 ? null : resumeAt,
      };
    });

  /** Polls a project's repositories now, unless GitHub's rate limit holds it. */
  const pollGitHubNow = Effect.fnUntraced(function* (projectId: string) {
    const followed = store.githubWatches(projectId);
    if (followed.length === 0) {
      return problem(409, {
        code: "ingress-github-unpolled",
        detail: `Not polling the repository. Grant the project a GitHub connection in ${configurePage("connections")}.`,
      });
    }
    const resumeAt = latest(followed, "resumeAt");
    if (resumeAt > Date.now()) {
      return problem(409, {
        code: "ingress-github-rate-limited",
        detail: `GitHub rate-limited requests until ${new Date(resumeAt).toISOString()}.`,
      });
    }
    yield* once(`github:${projectId}`, pollGitHub(projectId));
  });

  /**
   * Reads the project's syncing watch now (the tracker's Sync now): a
   * board refused before asked again at once; resolves once the read is
   * stored and what it brought has run through the door.
   */
  const pollSyncNow = Effect.fnUntraced(function* (
    projectId: string
  ): Effect.fn.Return<void> {
    const watch = store
      .polledWatches()
      .find((one) => one.projectId === projectId && one.sync !== "off");
    if (!watch) {
      return;
    }
    store.dropStreams(watch.id, BOARD_STREAM);
    yield* watch.provider === "linear"
      ? once(`linear:${watch.id}`, pollLinear(watch.id))
      : once(`github:${projectId}`, pollGitHub(projectId));
    yield* intake.settled(projectId);
  });

  /** The promise edge of a connector poll now. */
  const pollConnectorNow = (id: string): Promise<void> =>
    lifetime.run(once(`conn:${id}`, pollConnector(id)));

  /** What moving watches off a connection did, one log line each. */
  const sayRehomed = (gone: string, moved: readonly Rehomed[]): void => {
    for (const { projectId, container, to } of moved.filter(
      (move) => move.field === "connection"
    )) {
      console.log(
        `[clock] project ${projectId}: ${container} ${to ? `polled with ${to}` : "no longer polled"}, in place of ${gone}`
      );
    }
  };

  /**
   * A connection's projects were written (connections.ts `writeProjects`):
   * while it reads a forge's API (GitHub, a GitLab, a Gitea: core
   * `connectionApi`), each project it names that follows that forge with no
   * connection follows it through this one from now, a watch of each
   * repository there it links (db/watches.ts `followForge`); a project
   * following another keeps that one. Each project it dropped, or every one
   * once it no longer reads that forge's API, has its watches that read
   * through it moved to the connection the project follows that forge by
   * from now, and stops following only where none is left (db/watches.ts
   * `rehome`). A Gitea over HTTP is asked which Gitea it serves first
   * ({@link learn}).
   */
  const followConnection = (
    connection: string,
    dropped: readonly string[]
  ): void => {
    const found = connections.get(connection);
    if (unlearned(found)) {
      lifetime.fork("clock learn gitea", learnThenFollow(connection, dropped));
      return;
    }
    nameHosts();
    const forge = forgeOf(found);
    if (!forge || dropped.length > 0) {
      sayRehomed(
        connection,
        store.rehome(connection, forge ? dropped : undefined)
      );
    }
    if (!forge) {
      return;
    }
    // Watches it reads on another forge than the one it names now (its
    // server moved) move off it.
    sayRehomed(connection, store.rehome(connection, undefined, forge));
    for (const projectId of found.projects) {
      if (store.followedOn(projectId, forge) === undefined) {
        const repos = store.followForge(projectId, connection, forge);
        console.log(
          repos.length > 0
            ? `[clock] project ${projectId}: polls ${repos.join(", ")} on ${forge.host} with ${connection}`
            : `[clock] project ${projectId}: links no repository on ${forge.host}; one it links is polled with ${connection}`
        );
      }
    }
  };

  /**
   * A connection answers signed in where it did not before (connections.ts
   * `signedIn`): a Gitea over HTTP is asked which Gitea it serves now, and
   * followed there ({@link followConnection}). Until it answers, what it
   * said before stands. Every other connection names its forge itself.
   */
  const connectionSignedIn = (connection: string): void => {
    if (!servedByServer(connections.get(connection))) {
      return;
    }
    lifetime.fork("clock learn gitea", learnThenFollow(connection, []));
  };

  /** The self-managed forges' hosts named (forge-hosts.ts), so their URLs read as their items. */
  const nameHosts = (): void =>
    nameConnectionHosts(connections.list(), store.polledWatches());

  /** The Gitea a connection serves asked of its server ({@link learn}), then followed once it is known. */
  const learnThenFollow = (
    connection: string,
    dropped: readonly string[]
  ): Effect.Effect<void> =>
    learn(connection).pipe(
      Effect.andThen(
        Effect.sync(() => {
          if (!unlearned(connections.get(connection))) {
            followConnection(connection, dropped);
          }
        })
      ),
      Effect.catchCause((cause) =>
        Effect.sync(() =>
          console.warn(`[clock] ${connection}: ${wordsOf(Cause.squash(cause))}`)
        )
      )
    );

  /** The Gitea a `gitea` connection over HTTP serves, as its server says (`get_me`'s `html_url`), learned (forge-hosts.ts). */
  const learn = (connection: string): Effect.Effect<void> =>
    Effect.tryPromise(() =>
      connections.callConnection(connection, "get_me", {})
    ).pipe(
      Effect.flatMap((answer) =>
        Effect.sync(() => {
          const address = answer.isError ? undefined : servedAddress(answer);
          const origin = address && URL.parse(address)?.origin;
          learnHost(connection, origin);
          console.log(
            origin
              ? `[clock] ${connection}: its gitea-mcp serves ${origin}`
              : `[clock] ${connection}: its gitea-mcp's get_me named no Gitea, so it follows none`
          );
        })
      ),
      Effect.catchCause((cause) =>
        Effect.sync(() =>
          console.warn(
            `[clock] ${connection}: its gitea-mcp was not asked which Gitea it serves: ${wordsOf(Cause.squash(cause))}`
          )
        )
      )
    );

  return {
    connectionSignedIn,
    followConnection,
    nameHosts,
    forgeViews,
    githubView,
    pollConnectorNow,
    /** The promise edge of a project's GitHub poll now: what its route answers. */
    pollGitHubNow: (projectId: string) =>
      lifetime.run(pollGitHubNow(projectId)),
    /** The promise edge of the tracker's Sync now (sync.ts). */
    pollSyncNow: (projectId: string) => lifetime.run(pollSyncNow(projectId)),
    readItem,
    start,
  };
};

export type Clock = ReturnType<typeof createClock>;
