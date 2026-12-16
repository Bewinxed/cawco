/**
 * Tune's stamp on a preview: how a preview's server starts so each element
 * it serves carries its own place (Tune plan v3 §3.3, §4.2). The owner's
 * decision (ask_b841c028, "CawCo starts it"): where the project's own dev
 * command takes no stamp from its environment, CawCo starts the project's
 * dev toolchain itself, with the stamp added in memory, as that command
 * would have started it (preview-start.ts reads the command, the preview
 * host starts it, preview-host/host.ts). The project's files are never
 * touched.
 *
 * - Next runs its own command, which takes the stamp from its
 *   environment: Next 16 and later read `NEXT_ADAPTER_PATH` as the default
 *   of their `adapterPath` and call the adapter's `modifyConfig` in the dev
 *   server's phase (Phase 0 check C5), and Next 15, which calls it only at
 *   build and start, loads a preload that wraps its config load
 *   (`NODE_OPTIONS=--require`, Feega's launcher's way). Either keeps every
 *   part of the person's own script, its wrappers and flags among them.
 *   Next 14 and before have neither hook: their elements are placed at run
 *   time (preview overlay react-place.ts).
 * - A Vite, Astro, Nuxt or Rsbuild project whose command does nothing but
 *   run its toolchain is started by CawCo. One whose command does more is
 *   run as written, unstamped, and the reason is said
 *   ({@link PreviewLaunch.start}).
 * - A Svelte project's own command: Svelte's compiler places each element
 *   itself (`__svelte_meta`).
 *
 * The stamp's files (Next's adapter and preload, the stamp, its loader, the
 * preview host and its Nuxt layer) ship in CawCo's install (stage-host build.ts
 * `previewStampFiles`) and are written into the workspace's read-only dir,
 * which its boundary reads and the project never sees.
 */
import { existsSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { workspaceReadOnlyDir } from "@cawco/core/paths/workspace";
import { hostEnvironment } from "@cawco/core/session-env";
import { shellQuote } from "@cawco/core/shell-quote";
import type { ServerStart } from "@cawco/core/stage";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import {
  previewStartWords,
  type Unstamped,
} from "@cawco/core/words/preview-start";
import { z } from "zod";
import { PREVIEW_PLAN_ENV, type PreviewPlan } from "./preview-host/plan";
import {
  dependsOn,
  followCommand,
  TOOLCHAIN_NAMES,
  type Toolchain,
  toolchainPlan,
} from "./preview-start";
import { previewStampFiles } from "./stage-host/build";
import { userBun } from "./user-bun";

/** The first Next major that calls an adapter's `modifyConfig` for `next dev`. */
const NEXT_DEV_ADAPTER_MAJOR = 16;
/** The Next major the preload's wrap of its config load was run on. */
const NEXT_PRELOAD_MAJOR = 15;
/** Where a CawCo-started preview listens: the boundary's loopback, which the preview bridge reaches, as a stage's host does. */
const LOOPBACK = "127.0.0.1";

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
 * The stamp's files written into the read-only dir of workspace
 * `boundary`, under their content's hash (one build's files beside
 * another's never mix, and a build's own are left in place for the server
 * running on them): the folder they are in.
 */
async function stampFolder(boundary: string): Promise<string> {
  const files = await previewStampFiles();
  const names = Object.keys(files).sort();
  const home = join(workspaceReadOnlyDir(boundary), "preview-stamp");
  const here = join(
    home,
    Bun.hash(
      names.map((name) => `${name}\0${files[name]}`).join("\0")
    ).toString(36)
  );
  // The preview host is written last: it says the others are there.
  const last = "preview.mjs";
  if (!existsSync(join(here, last))) {
    // A server started by an earlier build ended with the daemon that ran it
    // (stage.ts `serveScript`), so no other build's files are in use.
    for (const other of await readdir(home).catch(() => [])) {
      await rm(join(home, other), { recursive: true, force: true });
    }
    for (const name of [...names.filter((one) => one !== last), last]) {
      await writeStateFile(join(here, name), files[name] ?? "");
    }
  }
  return here;
}

/** How a preview's server starts: the command the executor runs, its environment past the host's, how it was started, in words, and, where it goes unstamped, why, as Tune's panel says it. */
export interface PreviewLaunch {
  command: string;
  env: Record<string, string>;
  start: ServerStart;
  unstamped?: string;
}

/** What a preview's launch is read from: its command, where it runs, its workspace's boundary and its port, and the root Tune's places are from. */
interface PreviewAt {
  boundary: string;
  command: string;
  dir: string;
  port: number;
  stampRoot: string;
}

/** The preview's own command, as written, with `env` and how it is stamped, in words. */
const own = (
  at: PreviewAt,
  words: string,
  env: Record<string, string> = {}
): PreviewLaunch => ({
  command: at.command,
  env,
  start: { by: "own", words },
});

/** The preview's own command, as written, with no stamp, and why. */
const unstamped = (at: PreviewAt, why: Unstamped): PreviewLaunch => ({
  ...own(at, previewStartWords.ownUnstamped(why)),
  unstamped: why.shown,
});

/** A Next project's own command, with the hook its major takes the stamp by. */
async function nextLaunch(
  at: PreviewAt,
  major: number
): Promise<PreviewLaunch> {
  if (major < NEXT_PRELOAD_MAJOR) {
    return unstamped(at, previewStartWords.nextWithoutHook(major));
  }
  const folder = await stampFolder(at.boundary);
  if (major >= NEXT_DEV_ADAPTER_MAJOR) {
    return own(
      at,
      previewStartWords.ownStampedByNext(major, "its adapter hook"),
      { NEXT_ADAPTER_PATH: join(folder, "adapter.cjs") }
    );
  }
  const theirs = hostEnvironment().NODE_OPTIONS;
  const preload = `--require ${JSON.stringify(join(folder, "preload.cjs"))}`;
  return own(
    at,
    previewStartWords.ownStampedByNext(major, "a preload of CawCo's"),
    { NODE_OPTIONS: theirs ? `${theirs} ${preload}` : preload }
  );
}

/** The runtime the command would have run its toolchain on: bun where `--bun` asked for it, else node, else bun, which stands in for node where a machine has none (as `bun run` does). */
const runtimeOf = (bun: boolean): string | undefined =>
  (bun ? undefined : (Bun.which("node") ?? undefined)) ?? userBun();

/**
 * How the preview `at` starts: CawCo's start of its toolchain, or its own
 * command, with why where that command goes unstamped. A command CawCo
 * can't read is run as written: reading it never fails a start.
 */
export async function previewLaunch(at: PreviewAt): Promise<PreviewLaunch> {
  const next = await nextMajor(at.dir);
  if (next !== null) {
    return await nextLaunch(at, next);
  }
  let toolchain: Toolchain;
  let launch: {
    cwd: string;
    env: Record<string, string>;
    plan: PreviewPlan;
    runtime: string;
  };
  try {
    const followed = followCommand(at.command, at.dir);
    if (!followed.ok) {
      return unstamped(at, followed.why);
    }
    const planned = toolchainPlan(followed.value);
    if (!planned.ok) {
      return unstamped(at, planned.why);
    }
    ({ toolchain } = planned.value);
    if (toolchain !== "astro" && dependsOn(followed.value.cwd, "svelte")) {
      return own(at, previewStartWords.ownSvelte);
    }
    const runtime = runtimeOf(followed.value.bun);
    if (!runtime) {
      return unstamped(at, previewStartWords.noRuntime);
    }
    launch = {
      cwd: followed.value.cwd,
      env: followed.value.env,
      runtime,
      plan: {
        ...planned.value,
        host: LOOPBACK,
        port: at.port,
        stampRoot: at.stampRoot,
      },
    };
  } catch (error) {
    return unstamped(
      at,
      previewStartWords.unread(
        error instanceof Error ? error.message : String(error)
      )
    );
  }
  const folder = await stampFolder(at.boundary);
  return {
    command: `cd ${shellQuote(launch.cwd)} && exec ${shellQuote(launch.runtime)} ${shellQuote(join(folder, "preview.mjs"))}`,
    env: { ...launch.env, [PREVIEW_PLAN_ENV]: JSON.stringify(launch.plan) },
    start: {
      by: "cawco",
      words: previewStartWords.startedByCawco(
        TOOLCHAIN_NAMES[toolchain],
        at.command
      ),
    },
  };
}
