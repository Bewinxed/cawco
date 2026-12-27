import "@cawco/core/no-huge-pages";
import "@cawco/core/runtime-dir";
import { rm } from "node:fs/promises";
import { readBuildInfo } from "@cawco/core/build-info";
import { DatabaseHeld, lockDatabase } from "@cawco/core/db-lock";
import { detach } from "@cawco/core/detach";
import { sayFetchCap } from "@cawco/core/fetch-cap";
import { keepFoldersPrivate } from "@cawco/core/folders";
import { hubKept, isLoopbackHost, keepListens } from "@cawco/core/hub-listens";
import { phase } from "@cawco/core/loop-watch";
import { unknownMigrations } from "@cawco/core/migration-state";
import { hubStoppedPath } from "@cawco/core/paths/hub";
import { writeStateFile } from "@cawco/core/state-file";
import { loopWords } from "@cawco/core/words/loop";
import { Effect, Layer } from "effect";
import {
  BIND_HOST,
  DB_PATH,
  HUB_LISTENS,
  HUB_PORT,
  HUB_VERSION,
} from "./config";
import { Db, DbLayer } from "./db";
import { loopRecord, watchHubLoop } from "./hub-loop";
import { HubLifetime, HubLifetimeLayer } from "./lifetime";
import { advertise } from "./mdns";
import { Pending, PendingLayer } from "./pending";
import { Registry, RegistryLayer } from "./registry";
import { createServer } from "./server";
import { backfillUsage } from "./usage-count";

/**
 * The hub's start, phase by phase: each named to its loop's watch as it
 * begins (core loop-watch.ts `phase`, which every hold it says carries), and
 * said in the journal as it ends, with how long it took. The hub listens as
 * soon as it is built; the work no request waits on begins after
 * (server.ts `startWork`), and the hub is `running` once all of it has.
 */
const startPhases = () => {
  let current: { at: number; name: string } | undefined;
  return (next: string): void => {
    const now = performance.now();
    if (current) {
      console.info(
        // `performance.now()` counts from the process's start (its time origin).
        loopWords.phaseEnded("hub", current.name, now - current.at, now)
      );
    }
    current = { at: now, name: next };
    phase(next);
  };
};
const startPhase = startPhases();

const main = Effect.gen(function* () {
  const registry = yield* Registry;
  const db = yield* Db;
  const pending = yield* Pending;
  const lifetime = yield* HubLifetime;
  startPhase("building");
  // `idleTimeout` past Bun's 10s default: a request that waits on a machine
  // (an adopt reads its skill with a 10s timeout of its own) is silent that
  // whole time. A download from the internet is none of these: a skill,
  // plugin or marketplace fetch answers its request with `fetching` at once,
  // and what came of it is a `fleet.fetch` frame; a build's archive, which
  // its route waits on, lifts the timer for its request (binary-updates.ts).
  // Before `listen`: every dashboard's first frame names this commit (see
  // `HubServices.build`), and two git calls are not worth a socket without it.
  // Read once, at boot: a running hub is whatever it started as.
  const build = yield* Effect.promise(() =>
    readBuildInfo(async () => HUB_VERSION)
  );
  const server = createServer({
    build,
    registry,
    db,
    pending,
    lifetime,
  });
  yield* Effect.promise(() => server.keyAtStart());
  server.listen({
    hostname: BIND_HOST,
    port: HUB_PORT,
    idleTimeout: 120,
    // A pack to the git remote and a large file to LFS stream through: the
    // most the option names, so the disk bounds a push and no cap of ours does.
    maxRequestBodySize: Number.MAX_SAFE_INTEGER,
  });
  // From here on, what the hub's connection reads is the control loop's:
  // each statement is explained once, and a whole read of a large table is
  // a broken law (db/statement-plans.ts).
  db.statementPlans.arm();
  server.previews.start();
  // HTTPS on the machine's tailnet name, once its preview listeners stand: a
  // tailnet is a network like any other, and a hub that answers here alone,
  // by its record or by its `HOST`, opens nothing on it.
  if (!isLoopbackHost(BIND_HOST)) {
    server.tailnet.start();
  }
  yield* Effect.log(`cawco hub ${HUB_VERSION} listening on :${HUB_PORT}`);
  startPhase("listening, its start's work beginning");
  // Its loop watched from here on: a hold that never ends ends the hub, and
  // its service starts it again; a run of holds profiles it (hub-loop.ts).
  lifetime.onClose(
    watchHubLoop(loopRecord(DB_PATH), {
      lifetime,
      profiler: server.profiler,
    })
  );
  advertise(HUB_PORT, lifetime);
  // What no request waits on, begun once it listens, a step a turn.
  detach(
    server.startWork().then(() => startPhase("running")),
    "the hub's start's work"
  );
  // Off the boot path: a month of transcripts is read once, then never again.
  detach(backfillUsage(db), "usage backfill");
});

/** Boots the hub: what running this file does, and what `cawco hub` calls. */
export const startHub = async (): Promise<void> => {
  // Started without the fetch cap (by hand): the streams it relays can hold
  // its other requests back, and it says so (core fetch-cap.ts).
  startPhase("opening its database");
  sayFetchCap("hub");
  // CawCo's own folders, the hub's data dir among them, are this user's
  // alone, an install made under a looser umask included (core folders.ts).
  keepFoldersPrivate((line) => console.info(line));
  // Before anything opens or moves the database: one hub to it (db-lock.ts).
  try {
    await lockDatabase(DB_PATH);
  } catch (error) {
    if (error instanceof DatabaseHeld) {
      console.error(`[hub] ${error.message}`);
      process.exit(1);
    }
    throw error;
  }
  // A database holding a migration this build does not have is not opened
  // (core migration-state.ts),
  // and why is kept beside it for `cawco status`; a start that opens it
  // removes that.
  const unknown = await unknownMigrations(DB_PATH);
  if (unknown) {
    await writeStateFile(hubStoppedPath(DB_PATH), `${unknown}\n`);
    console.error(`[hub] ${unknown}`);
    process.exit(1);
  }
  await rm(hubStoppedPath(DB_PATH), { force: true });
  // A hub made by this start answers on this computer alone, and keeps that
  // before it makes its database: a database with no record is an older hub's,
  // which answers where it always did (core hub-listens.ts).
  if (HUB_LISTENS === "here" && !hubKept()) {
    keepListens("here");
  }
  await Effect.runPromise(
    Effect.provide(
      main,
      // The parked asks a restarted hub still holds are read from its
      // database. Never closed here: SIGTERM stays the kernel's (lifetime.ts).
      PendingLayer.pipe(
        Layer.provideMerge(Layer.mergeAll(RegistryLayer, DbLayer)),
        Layer.provideMerge(HubLifetimeLayer)
      )
    )
  );
};

// A checkout's service spec (`packages/cli/src/service.ts`) and `bun --watch`
// run this file directly, where `import.meta.main` is true; the published
// package runs `cawco hub`, which imports it and calls `startHub`.
if (import.meta.main) {
  await startHub();
}
