import { Database } from "bun:sqlite";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { $ } from "bun";
import { installedHubDbPath } from "../../../packages/cli/src/service";
import { discoverRelease } from "../../../packages/core/src/binary-distribution";
import { readInstallation } from "../../../packages/core/src/binary-installation";
import { shortSha } from "../../../packages/core/src/short-id";
import type { Runner } from "../binary-tests";
import { alone } from "./shared";

/**
 * How long the live database's check may run: it passes in about 3 s, and
 * one whose hub never answered sat at 100% CPU for 24 minutes, holding
 * the archives and promotion (nightly 0e08f76f8, 2026-11-04). Our call: far
 * past any real database's migrations, short enough that a hang fails the
 * release while its run is still watched.
 */
const LIVE_DATABASE_LIMIT_S = 180;

/**
 * The database this release will migrate: the one hub of the fleet, the
 * only database that holds migrations (a joined machine keeps none). The
 * hub this host's installation names is the hub the release announces to
 * and updates (release-announce.ts); a release runs on that hub's own
 * machine, since only there can its database be read. Its file is the one the hub's installed unit opens
 * (cli service.ts `installedHubDbPath`, from the unit's recorded
 * environment), never this process's own `hubDbPath`: the release runs in a
 * unit of its own with only PATH and HOME set (ship.sh). Anything else is
 * refused, with why.
 */
export const liveHubDatabase = async (): Promise<
  { path: string } | { refused: string }
> => {
  const installation = await readInstallation();
  if (!installation) {
    return {
      refused:
        "this host has no CawCo installation, so it names no hub whose database the release will migrate: release from the hub's machine",
    };
  }
  if (installation.role !== "hub") {
    return {
      refused: `this host is a machine joined to the hub at ${installation.hubUrl}, and the release migrates that hub's database, which is read only on its own machine: release from there`,
    };
  }
  const path = await installedHubDbPath();
  if (!path) {
    return {
      refused:
        "this host's installation is the hub's, but no hub unit is installed to name its database",
    };
  }
  if (!(await Bun.file(path).exists())) {
    return {
      refused: `the hub's installed unit opens ${path}, and there is no database there`,
    };
  }
  return { path };
};

/**
 * What a repair of the newest stable may change and still open and migrate a
 * database as that stable does: the agent, which the hub loads nothing of,
 * the hub's checks, which no build holds, the release's own steps and its
 * notes. Every other path is one the hub is
 * made of or may be (its packages, the providers, a dependency's version or
 * patch, the Bun it is compiled with).
 */
const APART_FROM_THE_DATABASE = [
  "docs/releases/",
  "packages/agent/",
  "packages/hub/scripts/",
  "scripts/release/",
];

/** What of the agent the update does load as it copies and swaps the database: it stops the hub with it first (cli binary-apply.ts `stopService`). */
const STOPS_THE_HUB = "packages/agent/src/service-manager/";

const CLI_IN_LOCK = /("name": "@cawco\/cli",\s+"version": )"[^"]+"/u;
const CLI_VERSION = /^( {2}"version": )"[^"]+"/mu;

/** The files that hold the build's own version, which every release changes: each as it reads without it. */
const VERSIONED: Readonly<Record<string, (text: string) => string>> = {
  "bun.lock": (text) => text.replace(CLI_IN_LOCK, "$1"),
  "packages/cli/package.json": (text) => text.replace(CLI_VERSION, "$1"),
};

/** The files between `stable` and the build at `checkout` that may bear on the database. */
const bearingOnTheDatabase = async (
  checkout: string,
  stable: string
): Promise<string[]> => {
  const changed = (
    await $`git -C ${checkout} diff --name-only --no-renames ${stable} HEAD`.text()
  )
    .split("\n")
    .filter(Boolean);
  const bearing: string[] = [];
  for (const path of changed) {
    if (
      !path.startsWith(STOPS_THE_HUB) &&
      APART_FROM_THE_DATABASE.some((folder) => path.startsWith(folder))
    ) {
      continue;
    }
    const unversioned = VERSIONED[path];
    if (
      unversioned &&
      unversioned(
        await $`git -C ${checkout} show ${`${stable}:${path}`}`.text()
      ) ===
        unversioned(await $`git -C ${checkout} show ${`HEAD:${path}`}`.text())
    ) {
      continue;
    }
    bearing.push(path);
  }
  return bearing;
};

/**
 * Why the check is not run on `live`, for a build it can say nothing of: the
 * database holds more migrations than the build carries, so the build could
 * never open it, and the build is a repair of the newest published stable
 * that touches nothing the database meets ({@link bearingOnTheDatabase}).
 * None for every other build, which is checked, and refused by the check's
 * own words when the database is newer.
 *
 * A stable's repair comes off an older line than the nightly this hub runs
 * (one was prepared on 2026-12-26). The stable is the one people install,
 * read from the release host with its signature checked, never a tag, which
 * stands before its release does and may stand without one.
 */
const notRunFor = async (
  live: string,
  checkout: string
): Promise<string | undefined> => {
  const database = new Database(live, { readonly: true });
  let held: number;
  try {
    held =
      database
        .query<{ n: number }, []>(
          "SELECT count(*) AS n FROM __drizzle_migrations"
        )
        .get()?.n ?? 0;
  } finally {
    database.close();
  }
  const journal: { entries: unknown[] } = await Bun.file(
    join(checkout, "packages/hub/drizzle/meta/_journal.json")
  ).json();
  const carried = journal.entries.length;
  if (held <= carried) {
    return;
  }
  const { manifest: stable } = await discoverRelease("stable");
  const bearing = await bearingOnTheDatabase(checkout, stable.commit);
  if (stable.schemaVersion !== carried || bearing.length > 0) {
    return;
  }
  const build = (await $`git -C ${checkout} rev-parse HEAD`.text()).trim();
  return `this hub's database holds ${held} migrations and the build ${shortSha(build)} carries ${carried}, so it can't open it. The build differs from the published stable ${stable.version} (${shortSha(stable.commit)}), which carries the same ${carried}, in nothing the database meets`;
};

/**
 * The hub's own database, migrated by this build before it ships: a copy of
 * the live one ({@link liveHubDatabase}, `VACUUM INTO`, a consistent
 * snapshot, as the update helper takes it, cli binary-apply.ts), checked by
 * `migrations:check --db` (hub migrations-check.ts), which never writes the
 * copy it is given. A host that is not the hub's fails the step, saying why;
 * release.ts refuses such a run before anything is built. A repair of an older
 * line than the database is of is not checked, and the log says so
 * ({@link notRunFor}).
 */
export const liveDatabase = async (
  run: Runner,
  checkout: string,
  staging: string
): Promise<void> => {
  const live = await liveHubDatabase();
  if ("refused" in live) {
    throw new Error(`The live database's migration check: ${live.refused}`);
  }
  const notRun = await notRunFor(live.path, checkout);
  if (notRun) {
    console.log(`[release] live database: NOT RUN, because ${notRun}`);
    return;
  }
  await mkdir(staging, { recursive: true });
  const copy = join(staging, "live-database.sqlite");
  await rm(copy, { force: true });
  const handle = new Database(live.path, { readonly: true });
  try {
    handle.run(`VACUUM INTO '${copy.replaceAll("'", "''")}'`);
  } finally {
    handle.close();
  }
  try {
    await run(
      [process.execPath, "run", "migrations:check", "--db", copy],
      join(checkout, "packages/hub"),
      false,
      {},
      {
        seconds: LIVE_DATABASE_LIMIT_S,
        why: "The check's hub started on a copy of the live database and never answered: run the same check on a copy (`bun run migrations:check --db <copy>` in packages/hub) and read where it spins.",
      }
    );
  } finally {
    await rm(copy, { force: true });
  }
};

await alone(
  import.meta,
  "bun scripts/release/steps/live-database.ts --commit SHA [--staging DIR] [--checkout DIR]\n  The hub's database copied and migrated by this build's migrations:check.",
  ({ run, trees, staging }) => liveDatabase(run, trees.build, staging)
);
