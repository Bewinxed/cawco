/**
 * Tune's stamp on a preview: the project's own dev command, which CawCo
 * runs with `PORT` (stage.ts) and adds nothing to the build of, gets each
 * element stamped with its own place where its toolchain reads a hook from
 * the environment. Next 16 and later read `NEXT_ADAPTER_PATH` as the
 * default of their `adapterPath`, and call the adapter's `modifyConfig` in
 * the dev server's phase (Tune plan v3 §4.2, Phase 0 check C5), so a Next
 * preview is given CawCo's adapter (next-stamp/adapter.cjs), which adds
 * CawCo's loader to the config Next loaded. Next 15 calls it only at build
 * and start: its elements are placed at run time (preview overlay
 * react-place.ts).
 *
 * The two files ship in CawCo's install (stage-host build.ts
 * `nextStampFiles`) and are written into the workspace's read-only dir,
 * which its boundary reads and the project never sees.
 */
import { existsSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { workspaceReadOnlyDir } from "@cawco/core/paths/workspace";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { z } from "zod";
import { nextStampFiles } from "./stage-host/build";

/** The first Next major that calls an adapter's `modifyConfig` for `next dev`. */
const NEXT_DEV_ADAPTER_MAJOR = 16;

/** A package's manifest, as far as its version. */
const PackageVersionSchema = z.object({ version: z.string() });

/** The major of the Next the project in `dir` has installed, as its own resolution finds it; null where it has none. */
async function nextMajor(dir: string): Promise<number | null> {
  let manifest: string;
  try {
    manifest = createRequire(join(dir, "package.json")).resolve(
      "next/package.json"
    );
  } catch {
    return null;
  }
  const version = (await readRecord(manifest, PackageVersionSchema))?.version;
  const major =
    version === undefined ? Number.NaN : Number.parseInt(version, 10);
  return Number.isNaN(major) ? null : major;
}

/**
 * The environment a preview's command in `dir` runs with for Tune's stamp,
 * inside the boundary of workspace `boundary`: `NEXT_ADAPTER_PATH` where the
 * project runs Next 16 or later, the stamp's files written first under
 * their content's hash (one build's files beside another's never mix, and
 * a build's own are left in place for the server running on them); none
 * elsewhere.
 */
export async function previewStampEnv(
  dir: string,
  boundary: string
): Promise<Record<string, string>> {
  const major = await nextMajor(dir);
  if (major === null || major < NEXT_DEV_ADAPTER_MAJOR) {
    return {};
  }
  const files = await nextStampFiles();
  const home = join(workspaceReadOnlyDir(boundary), "next-stamp");
  const hash = Bun.hash(files["adapter.cjs"] + files["loader.cjs"]).toString(
    36
  );
  const here = join(home, hash);
  const adapter = join(here, "adapter.cjs");
  if (!existsSync(adapter)) {
    // A server started by an earlier build ended with the daemon that ran it
    // (stage.ts `serveScript`), so no other build's files are in use.
    for (const other of await readdir(home).catch(() => [])) {
      await rm(join(home, other), { recursive: true, force: true });
    }
    // Each whole or not at all, the adapter last: it says the two are there.
    await writeStateFile(join(here, "loader.cjs"), files["loader.cjs"]);
    await writeStateFile(adapter, files["adapter.cjs"]);
  }
  return { NEXT_ADAPTER_PATH: adapter };
}
