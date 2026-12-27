/**
 * A release's build in its own folder of the binary install (core
 * binary-installation.ts `versionDirectory`), before anything runs it: put
 * there from its archive, and known again there. The agent stages the build
 * its hub offers so (binary-update.ts), and the update helper the one it takes
 * itself where the hub can't run (cli take-fix.ts).
 */
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { SignedRelease } from "@cawco/core/binary-distribution";
import {
  ARCHIVE_ENTRY,
  EXECUTABLE_IN_VERSION,
  inUnpackFolder,
  versionDirectory,
  versionExecutable,
  writeJsonAtomic,
} from "@cawco/core/binary-installation";
import { fileMatches } from "@cawco/core/resumable-download";
import { hostEnvironment } from "@cawco/core/session-env";
import { readRecord } from "@cawco/core/state-file";
import { z } from "zod";

/** The manifest target this machine runs: the row of a release that has a build for it. */
export const thisTarget = (): string => `${process.platform}-${process.arch}`;

/** This platform's build of `release`; a release that has none is refused. */
export const artifactOf = ({ manifest }: SignedRelease) => {
  const target = thisTarget();
  const artifact = manifest.artifacts.find((row) => row.target === target);
  if (!artifact) {
    throw new Error(`This release has no build for ${target}`);
  }
  return artifact;
};

/** Whether `release`'s folder here is that very build, put in place whole by {@link stageArchive}: under its own signature, its executable the one the release signed. */
export async function stagedWhole(release: SignedRelease): Promise<boolean> {
  const { version } = release.manifest;
  const signed = await readRecord(
    join(versionDirectory(version), "release.signature.json"),
    z.object({ signature: z.string() })
  ).catch(() => undefined);
  if (signed?.signature !== release.signature) {
    return false;
  }
  const { binarySha256, binarySize } = artifactOf(release);
  return await fileMatches(
    versionExecutable(version),
    binarySize,
    binarySha256
  );
}

/** `archive`, `release`'s own and verified against its manifest, extracted into an unpack folder of its own, its executable verified, then put in place whole. */
export async function stageArchive(
  release: SignedRelease,
  archive: string
): Promise<void> {
  const { manifest, signature } = release;
  const artifact = artifactOf(release);
  const directory = versionDirectory(manifest.version);
  await inUnpackFolder(manifest.version, async (work) => {
    // On macOS the signed CawCo Agent.app, exactly as the release signed it.
    await Bun.$`tar -xzf ${archive} -C ${work} ${ARCHIVE_ENTRY}`
      .env(hostEnvironment())
      .quiet();
    const binary = join(work, EXECUTABLE_IN_VERSION);
    const extracted = await Bun.file(binary).bytes();
    if (
      extracted.byteLength !== artifact.binarySize ||
      new Bun.CryptoHasher("sha256").update(extracted).digest("hex") !==
        artifact.binarySha256
    ) {
      throw new Error(
        "The extracted binary does not match the signed manifest"
      );
    }
    await Bun.$`chmod 700 ${binary}`.env(hostEnvironment()).quiet();
    await writeJsonAtomic(join(work, "release.json"), manifest);
    await writeJsonAtomic(join(work, "release.signature.json"), { signature });
    await rm(directory, { recursive: true, force: true });
    await rename(work, directory);
  });
}
