/**
 * The preview server: `cawco preview`, a process and a service of its own
 * (cli service.ts), apart from the hub's. It holds every preview origin
 * (listeners.ts) and answers each request on them (serve.ts) from what it
 * reads itself: the hub's database on a read-only connection of its own
 * (store.ts), the pages' files, and what the hub says on its link (link.ts).
 * So a preview opens at the speed of its own content: nothing the hub's
 * thread does stands between a frame and its page, and a hub restart leaves
 * every origin standing. Its unit doesn't restart with the hub's.
 *
 * At its start it stands every listener the rows name before the hub is
 * reached; each time the hub's link opens the hub has it stand them again,
 * and it says which origins a page stands on, which a hub just started
 * doesn't know. That hub knows no dashboard either until each one's socket is
 * back, so what may frame a preview is never fewer than it was.
 */

import { SQLiteError } from "bun:sqlite";
import { dirname } from "node:path";
import { CAWCO_ENV, readEnv } from "@cawco/core/cawco-env";
import { failureOf } from "@cawco/core/detach";
import { makeFolder } from "@cawco/core/folders";
import { previewServerSocket } from "@cawco/core/paths/hub";
import { serveSoleSocket } from "@cawco/core/sole-socket";
import { unhandled } from "@cawco/core/unhandled";
import {
  Cause,
  Effect,
  Exit,
  FiberSet,
  Runtime,
  Schedule,
  Schema,
} from "effect";
import { dataOf, reached, refusalText, succeeded } from "../client";
import { LOCAL_DASHBOARD_PORT } from "../config";
import { dashboardsAt } from "../preview-dashboards";
import { labelOf, originFor } from "../preview-hosts";
import { createStaleTabs } from "../preview-stale";
import { createTailnetDoors } from "../tailnet-doors";
import { openHubLink } from "./link";
import { createListeners } from "./listeners";
import { createServe, createUpstreams } from "./serve";
import { makeStanding } from "./standing";
import { openPreviewStore } from "./store";
import { type HubSays, KNOCK_PATH } from "./wire";

/** How often an origin's use and a pass's use are said to the hub at most, ms: a minute (hub preview.ts `USE_WRITE_MS`, preview-access.ts `TOUCH_EVERY_MS`). */
const SAID_EVERY_MS = 60_000;

/** How long before the hub's link was seen to drop a page's socket may have closed for the same reason, the hub gone, ms: all close at once, in any order. Our call. */
const GONE_WITH_HUB_MS = 1000;
/** How long a page whose socket went with the hub has to open it again once the hub is back, ms: past y-websocket's longest wait between two tries (2.5 s) and one that failed. Our call. */
const BACK_WITHIN_MS = 10_000;

/**
 * The process's main fiber: `program` run as the preview server's whole
 * life, its scope the server's. SIGTERM and SIGINT interrupt it, so every
 * finalizer of its scope runs (the listeners stopped, the link and the store
 * closed), and the process then exits 0, as a stop always did; a failure is
 * said and exits 1. Effect's own `Runtime.makeRunMain`, which the platform
 * runners (`NodeRuntime.runMain`) are made of. The hub's lifetime is the
 * hub's: the preview server holds none of the hub's state
 * (scripts/import-rules-check.ts `preview-reaches-hub`).
 */
const runMain = Runtime.makeRunMain(({ fiber }) => {
  const stop = (): void => {
    fiber.interruptUnsafe();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  fiber.addObserver((exit) => {
    process.removeListener("SIGTERM", stop);
    process.removeListener("SIGINT", stop);
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
      console.error(
        `[preview] the preview server failed: ${Cause.pretty(exit.cause)}`
      );
      process.exit(1);
    }
    process.exit(0);
  });
});

/** The hub's database not there yet, or not yet holding its tables: a first start, where this unit starts beside the hub's. */
class NotMadeYet extends Schema.TaggedError<NotMadeYet>()("NotMadeYet", {
  said: Schema.String,
}) {}

/** How often the hub's database is looked for while it isn't made: our call, a person waiting on an install notices nothing under a second. */
const MADE_WAIT = Schedule.spaced("500 millis");

/**
 * The hub's database, read-only (store.ts), once the hub has made it and its
 * tables: the store is opened and the rows the listeners stand on read, and
 * a database not there yet or without its tables is waited for, said once.
 */
const madeStore = Effect.suspend(() => {
  let told = false;
  return Effect.try({
    try: () => {
      const store = openPreviewStore();
      try {
        store.ports();
        store.settings();
        return store;
      } catch (error) {
        store.close();
        throw error;
      }
    },
    catch: (error) => error,
  }).pipe(
    Effect.mapError((error) =>
      error instanceof SQLiteError &&
      (error.code === "SQLITE_CANTOPEN" ||
        error.message.startsWith("no such table"))
        ? new NotMadeYet({ said: error.message })
        : error
    ),
    Effect.tapError((error) =>
      error instanceof NotMadeYet && !told
        ? Effect.sync(() => {
            told = true;
            console.log(
              `[preview] waiting for the hub to make its database (${error.said})`
            );
          })
        : Effect.void
    ),
    Effect.retry({
      schedule: MADE_WAIT,
      while: (error) => error instanceof NotMadeYet,
    })
  );
});

/** The preview server, for as long as its scope stands: what `cawco preview` runs. */
const previewServer = Effect.gen(function* () {
  const store = yield* Effect.acquireRelease(madeStore, (opened) =>
    Effect.sync(() => opened.close())
  );
  /** Work started here and let go, interrupted when the server stops. */
  const forked = yield* FiberSet.makeRuntime();
  /** `work` let go, named `what`: a failure is said as `detach` says one (core detach.ts). */
  const letGo = (what: string, work: Effect.Effect<unknown, unknown>): void => {
    forked(
      Effect.catchCause(work, (cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.void
          : Effect.sync(() => {
              console.warn(
                `[${what}] failed: ${failureOf(Cause.squash(cause))}`
              );
            })
      )
    );
  };
  const doors = createTailnetDoors(letGo);
  /** The dashboards that may frame a preview: the operator's own address and the loopback's until the hub says them all. */
  let parents = [
    ...(readEnv(CAWCO_ENV.dashboardUrl)
      ? [readEnv(CAWCO_ENV.dashboardUrl) ?? ""]
      : []),
    `http://localhost:${LOCAL_DASHBOARD_PORT}`,
  ];
  /** Each list before it, the last first: a page's scripts are asked for within moments of it. */
  const parentsBefore: string[][] = [];
  /** The origins a page that shows each origin was reached at: they may frame it too. */
  const ancestors = new Map<string, Set<string>>();
  /** Each origin's open sockets. */
  const viewers = new Map<string, number>();
  /** When the last socket of each origin with none now closed, `performance.now()`. */
  const left = new Map<string, number>();
  /** When each origin's use and each pass's use was last said. */
  const usedSaid = new Map<string, number>();
  const touchedSaid = new Map<string, number>();

  const due = (said: Map<string, number>, key: string, now: number) => {
    if (now - (said.get(key) ?? 0) < SAID_EVERY_MS) {
      return false;
    }
    said.set(key, now);
    return true;
  };

  /** The sockets and event streams open on a pass, each until it ends. */
  const standing = yield* makeStanding(store.passEnds);

  /** What the hub says. */
  const heard = (said: HubSays): void => {
    switch (said.type) {
      case "ports":
        letGo("preview listeners stood", stand);
        return;
      case "passes":
        standing.moved();
        return;
      case "serving":
        upstreams.serving(said.machineId, said.upstreams);
        return;
      case "parents":
        if (said.parents.some((one) => !parents.includes(one))) {
          parentsBefore.unshift(parents);
          parents = [...new Set([...parents, ...said.parents])];
        }
        return;
      case "tailnet":
        if (said.serving === null) {
          doors.close();
        } else if (!doors.same(said.serving)) {
          doors.serve(said.serving);
        }
        return;
      default:
        unhandled("what the hub said", said);
    }
  };
  const link = yield* openHubLink(heard);
  const upstreams = createUpstreams({ link });

  /**
   * The hub's link opened after `dropped`, when the last one closed: the
   * origins a page stands on are said again, and those whose socket went
   * with the hub ({@link GONE_WITH_HUB_MS}) as well, until their pages have
   * had time to open another.
   */
  const sayWatched = (dropped: number): void => {
    for (const key of viewers.keys()) {
      link.say({ type: "watched", key, on: true });
    }
    const cut = [...left].flatMap(([key, at]) =>
      at >= dropped - GONE_WITH_HUB_MS ? [key] : []
    );
    left.clear();
    if (cut.length === 0) {
      return;
    }
    for (const key of cut) {
      link.say({ type: "watched", key, on: true });
    }
    letGo(
      "pages gone with the hub said",
      Effect.sleep(BACK_WITHIN_MS).pipe(
        Effect.andThen(
          Effect.sync(() => {
            for (const key of cut) {
              if (!viewers.has(key)) {
                link.say({ type: "watched", key, on: false });
              }
            }
          })
        )
      )
    );
  };

  const watch = (key: string): (() => void) => {
    const now = (viewers.get(key) ?? 0) + 1;
    viewers.set(key, now);
    left.delete(key);
    if (now === 1) {
      link.say({ type: "watched", key, on: true });
    }
    return () => {
      const more = (viewers.get(key) ?? 1) - 1;
      if (more > 0) {
        viewers.set(key, more);
        return;
      }
      viewers.delete(key);
      const at = performance.now();
      if (link.say({ type: "watched", key, on: false })) {
        for (const [gone, since] of left) {
          if (since < at - GONE_WITH_HUB_MS) {
            left.delete(gone);
          }
        }
      }
      left.set(key, at);
    };
  };

  const passes = {
    live: store.live,
    person: store.person,
    touch: (id: string, at: Date) => {
      if (due(touchedSaid, id, at.getTime())) {
        link.say({ type: "touched", id, at: at.getTime() });
      }
    },
  };

  /** Host mode's pattern when `at` is a name of its; undefined for a preview reached at its port. */
  const namedAt = (at: URL) => {
    const pattern = listeners.hostPattern();
    return pattern &&
      (at.hostname === pattern.domain ||
        at.hostname.endsWith(`.${pattern.domain}`))
      ? pattern
      : undefined;
  };
  /** The dashboards a browser that reached a preview at `at` reaches (preview-dashboards.ts). */
  const dashboards = (at: URL): string[] =>
    dashboardsAt(at, parents, namedAt(at) === undefined);

  // Late-bound: the listeners answer through serve, which reads their ports.
  const env = {
    letGo,
    parents: () => parents,
    parentsBefore: () => parentsBefore,
    dashboards,
    allow: (key: string, origin: string) => {
      const held = ancestors.get(key) ?? new Set<string>();
      held.add(origin);
      ancestors.set(key, held);
    },
    ancestorsOf: (key: string | undefined) =>
      key === undefined ? [] : [...(ancestors.get(key) ?? [])],
    portOf: (key: string) => listeners.portOf(key),
    hostPattern: () => listeners.hostPattern(),
    watch,
    link,
    standing,
    store,
  };
  const serve = createServe(env, upstreams);
  const stale = createStaleTabs({
    dashboardAt: (at) => dashboards(at)[0],
    kindOf: (id) => store.artifact(id)?.kind,
    originOf: (id) => {
      const row = store.artifact(id);
      return row && store.originOf(row);
    },
    servedOn: store.servedOn,
    standsAt: async (key, at) => {
      let port = listeners.portOf(key);
      if (port === undefined) {
        const answer = await link.hub["__cawco-preview"]
          .open({ key })
          .post()
          .then(reached)
          .catch(() => null);
        if (!answer) {
          return { refused: "the hub opened no port for it" };
        }
        if (!succeeded(answer)) {
          return {
            refused: refusalText({
              status: answer.status,
              value: answer.error?.value,
            }),
          };
        }
        ({ port } = dataOf(answer));
      }
      const pattern = namedAt(at);
      return {
        origin: pattern
          ? originFor(pattern, pattern.key === "port" ? port : labelOf(key))
          : `${at.protocol}//${at.hostname}:${port}`,
      };
    },
  });
  const listeners = createListeners({
    letGo,
    answer: async (request, server, key, lock) =>
      (await stale.movedOn(request, lock, key)) ??
      serve.answer(request, server, key, lock),
    doors,
    passes,
    rows: store.portRows,
    used: (key) => {
      const now = Date.now();
      if (due(usedSaid, key, now)) {
        link.say({ type: "used", key, at: now });
      }
    },
  });

  yield* Effect.addFinalizer(() => listeners.stopAll);

  /** Every listener as the rows say now, and what didn't stand said to the hub. */
  const stand = Effect.suspend(() => listeners.stand(store.settings())).pipe(
    Effect.flatMap((stood) =>
      Effect.sync(() => {
        for (const { key, port, why } of stood.refused) {
          console.warn(`[preview] port ${port} didn't open for ${key}: ${why}`);
        }
        if (stood.host) {
          console.warn(`[preview] host mode didn't open: ${stood.host.why}`);
        }
        link.say({ type: "bound", ...stood });
      })
    )
  );

  link.onOpen(sayWatched);
  // What the passes did while the hub had no link to say it on.
  link.onOpen(standing.moved);
  yield* stand;
  // Its own socket, which says it stands (cli service.ts `probePreview`), and which a hub that listens knocks on.
  const own = previewServerSocket();
  yield* Effect.acquireRelease(
    Effect.promise(async () => {
      await makeFolder(dirname(own), { mode: 0o700 });
      return await serveSoleSocket(own, "preview server", (request) => {
        if (new URL(request.url).pathname !== KNOCK_PATH) {
          return new Response(null, { status: 405 });
        }
        link.knocked();
        return new Response(null, { status: 204 });
      });
    }),
    (release) => Effect.promise(release)
  );
  console.log("[preview] the preview server stands");
  return yield* Effect.never;
});

/**
 * Boots the preview server: what `cawco preview` runs, and then stays up.
 * The promise edge of {@link previewServer}: it is handed to the process's
 * main fiber ({@link runMain}), which holds it from then on, and a boot that
 * fails ends the process with its cause said.
 */
export const startPreviewServer = (): Promise<void> => {
  runMain(Effect.scoped(previewServer), { disableErrorReporting: true });
  return Promise.resolve();
};
