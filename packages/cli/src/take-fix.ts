/**
 * THE BUILD THAT FIXES A HUB THAT CAN'T STAY UP, taken without that hub. A
 * machine learns of a build from its hub and downloads it there (agent
 * binary-update.ts), which a hub that keeps ending can't give it. So on that
 * hub's own machine, where nothing could go back (binary-apply.ts
 * `answerCrash`), the update helper asks the release host itself and stages
 * what it finds, as the hub's policy says: the fleet's channel, and only where
 * it updates by itself.
 */
import { join } from "node:path";
import {
  artifactOf,
  stageArchive,
  stagedWhole,
  thisTarget,
} from "@cawco/agent/staged-build";
import {
  archiveFor,
  discoverRelease,
  type LocatedRelease,
} from "@cawco/core/binary-distribution";
import {
  type BinaryInstallation,
  binaryRoot,
  hubReleasesDir,
  readRunningManifest,
  writeJsonAtomic,
} from "@cawco/core/binary-installation";
import { hubUpdatePolicyPath } from "@cawco/core/paths/hub";
import { readRecord } from "@cawco/core/state-file";
import { BinaryUpdatePolicySchema } from "@cawco/core/stored-shapes";
import { MINUTE_MS } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { z } from "zod";

/** How long one look at the release host stands before another is made, as a hub's own does (hub binary-updates.ts `RELEASE_TTL_MS`). */
const LOOK_MS = 15 * MINUTE_MS;
const lookPath = (): string => join(binaryRoot(), "fix-look.json");

/** Whether the release host may be looked at again ({@link LOOK_MS}). */
export const lookDue = async (): Promise<boolean> => {
  const last = await readRecord(lookPath(), z.object({ at: z.number() })).catch(
    () => undefined
  );
  return last === undefined || Date.now() - last.at >= LOOK_MS;
};

/** `release`'s archive for this machine, fetched into the hub's own cache. */
const archiveOf = async (
  release: LocatedRelease,
  say: (line: string) => void
): Promise<string> => {
  for (;;) {
    const archive = await archiveFor(
      release,
      thisTarget(),
      hubReleasesDir(),
      say
    );
    switch (archive.kind) {
      case "held":
        return archive.path;
      case "failed":
        throw new Error(archive.error);
      case "fetching":
        await Bun.sleep(1000);
        break;
      default:
        unhandled("archive", archive);
    }
  }
};

/** The version of the newest build of the fleet's channel, staged here, when it is newer than the one that runs and the fleet updates by itself; undefined when there is nothing to take. */
export const stageFix = async (
  installed: BinaryInstallation,
  say: (line: string) => void
): Promise<string | undefined> => {
  const policy = await readRecord(
    hubUpdatePolicyPath(),
    BinaryUpdatePolicySchema
  );
  if (!policy?.autoUpdate) {
    return undefined;
  }
  await writeJsonAtomic(lookPath(), { at: Date.now() });
  const release = await discoverRelease(policy.channel, installed.releaseHost);
  const running = await readRunningManifest();
  if (release.manifest.sequence <= running.sequence) {
    return undefined;
  }
  if (!(await stagedWhole(release))) {
    artifactOf(release);
    await stageArchive(release, await archiveOf(release, say));
  }
  return release.manifest.version;
};
