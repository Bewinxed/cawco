/**
 * What each session's process was started with that its harness reads only
 * then: the tools the fleet denies (all but Claude Code, which is handed
 * them as it runs); pi's extensions, whose handlers decide calls as hooks do;
 * and the fleet's plugins, which Claude Code reads again when it is asked to
 * ({@link reloadedWith}), all but an MCP server one of them brings: that runs
 * on as it was started, and a reconnect starts the same again (Claude Code
 * 2.1.329, 2.1.358). One file a session in CawCo's data dir, kept while its process
 * runs, so an agent that takes the process back knows it too. A session it
 * is no longer true of says so and is started again at its next rest
 * (session.ts `#sweepIdle`).
 */
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { sessionRulesWords } from "@cawco/core/words/session-rules";
import { z } from "zod";
import { fleetDeniedTools } from "./denied-tools";
import { type FleetPluginVersion, fleetPluginVersions } from "./fleet";
import { configAt, readFleetHarnessSet } from "./fleet-harness-set";
import { placeSetAt } from "./fleet-place-set";

const StartedWithSchema = z.object({
  cwd: z.string(),
  denied: z.array(z.string()),
  extensions: z.array(z.string()),
  /** The hash of each fleet plugin it holds, by name; none in a record of a build before they were kept. */
  plugins: z.record(z.string(), z.string()).optional(),
  /** The plugins whose servers it runs as they were before an update. */
  stale: z.array(z.string()).optional(),
});
export type StartedWith = z.infer<typeof StartedWithSchema>;

const startedDir = (): string => join(cawcoDataDir(), "started-with");

const EXT = ".json";

const fileOf = (instanceId: string): string =>
  join(startedDir(), `${instanceId}${EXT}`);

const hashesOf = (
  plugins: Readonly<Record<string, FleetPluginVersion>>
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(plugins).map(([name, { hash }]) => [name, hash])
  );

/** What a session in `cwd` would be started with now; a `clean` one loads no plugin. */
export const startsWith = async (
  cwd: string,
  clean = false
): Promise<StartedWith> => ({
  cwd,
  denied: [...(await fleetDeniedTools())],
  extensions: configAt(
    await readFleetHarnessSet(),
    await placeSetAt(cwd),
    "piExtensions"
  ).map(({ name }) => name),
  plugins: clean ? {} : hashesOf(await fleetPluginVersions(cwd)),
});

/** `instanceId`'s process was started with `started`. */
export const keepStartedWith = (
  instanceId: string,
  started: StartedWith
): Promise<void> => writeStateFile(fileOf(instanceId), JSON.stringify(started));

/** Every record of a session that is not `carried`, whose process is gone, taken away. A session is carried before its record is written, so it is asked after the records are listed. */
export const dropStartedWith = async (
  carried: (instanceId: string) => boolean
): Promise<void> => {
  const names = await readdir(startedDir()).catch(unlessGone([]));
  await Promise.all(
    names
      .filter(
        (name) =>
          // One being written now is no record yet (state-file.ts).
          name.endsWith(EXT) && !carried(name.slice(0, -EXT.length))
      )
      .map((name) => rm(join(startedDir(), name), { force: true }))
  );
};

/** Which of what a process was started with its harness reads only then (harness.ts `HarnessSession`). */
export interface ReadAtStart {
  readonly denials: boolean;
  readonly extensions: boolean;
  /** Has it read its plugins again; none for a harness that loads none of the fleet's. */
  readonly reload?: () => Promise<unknown>;
}

/**
 * The plugins `started` holds that were removed or updated since, read again
 * by `reload`. One that brings a server stays stale until the process ends,
 * or until it is removed, which ends the server.
 */
const reloadedWith = async (
  instanceId: string,
  started: StartedWith,
  reload: () => Promise<unknown>
): Promise<readonly string[]> => {
  const { plugins = {}, stale = [] } = started;
  const now = await fleetPluginVersions(started.cwd);
  const moved = Object.keys(plugins).filter(
    (name) => now[name]?.hash !== plugins[name]
  );
  if (moved.length === 0) {
    return stale;
  }
  await reload();
  const held = Object.keys(plugins).filter((name) => name in now);
  const kept = [
    ...new Set([...stale, ...moved.filter((name) => now[name]?.servers)]),
  ].filter((name) => held.includes(name));
  await keepStartedWith(instanceId, {
    ...started,
    plugins: Object.fromEntries(
      held.map((name) => [name, now[name]?.hash ?? ""])
    ),
    stale: kept,
  });
  return kept;
};

/** What `instanceId`'s session says of what it was started with and no longer would be, of what its harness `reads` only then; nothing for one started before that was kept. */
export const startedOtherwise = async (
  instanceId: string,
  reads: ReadAtStart
): Promise<{ uuid: string; words: string } | undefined> => {
  const started = await readRecord(fileOf(instanceId), StartedWithSchema);
  if (!started) {
    return;
  }
  const now = await startsWith(started.cwd);
  const moved = {
    allowed: reads.denials
      ? started.denied.filter((tool) => !now.denied.includes(tool))
      : [],
    denied: reads.denials
      ? now.denied.filter((tool) => !started.denied.includes(tool))
      : [],
    removed: reads.extensions
      ? started.extensions.filter((name) => !now.extensions.includes(name))
      : [],
    updated: reads.reload
      ? await reloadedWith(instanceId, started, reads.reload)
      : [],
  };
  return Object.values(moved).some((names) => names.length > 0)
    ? {
        uuid: `started-otherwise-${instanceId}-${Bun.hash(JSON.stringify(moved))}`,
        words: sessionRulesWords.startedOtherwise(moved),
      }
    : undefined;
};
