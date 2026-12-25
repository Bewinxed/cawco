/**
 * What each session's process was started with that its harness reads only
 * then (all but Claude Code, which is handed its rules as it runs): the
 * tools the fleet denies, and pi's extensions, whose handlers decide calls
 * as hooks do. One file a session in CawCo's data dir, kept while its process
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
import { configAt, readFleetHarnessSet } from "./fleet-harness-set";
import { placeSetAt } from "./fleet-place-set";

const StartedWithSchema = z.object({
  cwd: z.string(),
  denied: z.array(z.string()),
  extensions: z.array(z.string()),
});
export type StartedWith = z.infer<typeof StartedWithSchema>;

const startedDir = (): string => join(cawcoDataDir(), "started-with");

const EXT = ".json";

const fileOf = (instanceId: string): string =>
  join(startedDir(), `${instanceId}${EXT}`);

/** What a session in `cwd` would be started with now. */
export const startsWith = async (cwd: string): Promise<StartedWith> => ({
  cwd,
  denied: [...(await fleetDeniedTools())],
  extensions: configAt(
    await readFleetHarnessSet(),
    await placeSetAt(cwd),
    "piExtensions"
  ).map(({ name }) => name),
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
      .filter((name) => !carried(name.slice(0, -EXT.length)))
      .map((name) => rm(join(startedDir(), name), { force: true }))
  );
};

/** What `instanceId`'s session says of what it was started with and no longer would be, pi's extensions for one that `loadsExtensions`; nothing for one started before that was kept. */
export const startedOtherwise = async (
  instanceId: string,
  loadsExtensions: boolean
): Promise<{ uuid: string; words: string } | undefined> => {
  const started = await readRecord(fileOf(instanceId), StartedWithSchema);
  if (!started) {
    return;
  }
  const now = await startsWith(started.cwd);
  const moved = {
    allowed: started.denied.filter((tool) => !now.denied.includes(tool)),
    denied: now.denied.filter((tool) => !started.denied.includes(tool)),
    removed: loadsExtensions
      ? started.extensions.filter((name) => !now.extensions.includes(name))
      : [],
  };
  return moved.allowed.length + moved.denied.length + moved.removed.length > 0
    ? {
        uuid: `started-otherwise-${instanceId}-${Bun.hash(JSON.stringify(moved))}`,
        words: sessionRulesWords.startedOtherwise(moved),
      }
    : undefined;
};
