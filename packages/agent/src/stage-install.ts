/**
 * A stage's project installed as its lockfile names it, before the stage
 * serves (stage.ts `start`): one path for every stage, a delegate's
 * workspace's sheet or server and a place's stage clone's sheet alike.
 *
 * On 2026-10-29 a workspace's `apps/dashboard` dev server, started after
 * its workspace was fast-forwarded to a main that added dependencies
 * (`@terrazzo/parser` among them), answered every page with Vite's "500
 * Internal Error" until `bun install --frozen-lockfile` ran there by hand:
 * the stage started on whatever `node_modules` held. So install is part of
 * a stage's readiness:
 *
 * - the project a stage's folder installs as ({@link installOf}) is found
 *   from it up: the `packageManager` a package.json names (Corepack's
 *   field), else the lockfile a folder holds;
 * - what it installs from (its manager's frozen install, its package.json,
 *   lockfiles and dependency patches, and the settings that lay it out, its
 *   own and the workspace's) is hashed at each install and kept with the workspace
 *   ({@link RECORD}); a start or wake whose hash differs, or whose folder
 *   has no `node_modules`, installs first ({@link installProject}), and a
 *   live stage whose hash moves, from the install it started on, is
 *   installed and started again ({@link installMoved}, read by stage.ts);
 * - the install runs inside the stage's boundary by that manager, its
 *   failure thrown with the installer's last lines, which the stage shows as
 *   its error;
 * - a design folder's project (core stage.ts `designOf`), which the agent
 *   wrote and no one committed, installs unfrozen ({@link ProjectAt}
 *   `design`): bun where its package.json names no manager, the lockfile
 *   written by the install, and its hash taken after it.
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { patchFiles } from "@cawco/core/dependency-patches";
import {
  INSTALL_SETTINGS,
  LOCKFILES,
  PACKAGE_MANAGERS,
  type PackageManager,
} from "@cawco/core/deps";
import { makeJoin } from "@cawco/core/effect/join";
import { BACKGROUND_SHELL } from "@cawco/core/heavy-slots";
import {
  workspaceScratchDir,
  workspaceStateDir,
} from "@cawco/core/paths/workspace";
import { shortId } from "@cawco/core/short-id";
import { STAGE_INSTALL_MS } from "@cawco/core/stage";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { unhandled } from "@cawco/core/unhandled";
import { lastLines } from "@cawco/core/words/helpers";
import { stageInstallWords } from "@cawco/core/words/stage-install";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { z } from "zod";
import { ensureBoundary } from "./boundary/ensure";
import { writeInstallSettings } from "./boundary/package-managers";
import { dependenciesIn } from "./boundary/packages-inside";
import { workspaceInstallSettings } from "./boundary-env";
import { fillFromFolder } from "./host-store-fill";
import { runHubCommand } from "./hub-command";
import { overlaySync } from "./layer";
import { pathInside, readOwn } from "./own-tree";

/** Each lockfile and the manager it names, in core move.ts `LOCKFILES` order. */
const LOCK_MANAGER: Record<(typeof LOCKFILES)[number], PackageManager> = {
  "bun.lock": "bun",
  "bun.lockb": "bun",
  "pnpm-lock.yaml": "pnpm",
  "package-lock.json": "npm",
  "yarn.lock": "yarn",
};

/** How a machine gets each manager, from its own install page. */
const HOW_TO_GET: Record<PackageManager, string> = {
  npm: "install Node.js, which brings npm (nodejs.org/en/download)",
  pnpm: "run `corepack enable pnpm` or `npm install -g pnpm` (pnpm.io/installation)",
  yarn: "run `corepack enable yarn` or `npm install -g yarn` (yarnpkg.com/getting-started/install)",
  bun: "run `curl -fsSL https://bun.com/install | bash` (bun.com/docs/installation)",
};

/** What a missing manager's check prints, for the daemon to read. */
const NO_MANAGER = "cawco-stage: no package manager";

/** How many of the installer's last lines a failed install says. Ours. */
const LAST_LINES = 5;

/** What an install leaves in its folder: `node_modules`, or Yarn Plug'n'Play's loader in its place. */
const INSTALLED = ["node_modules", ".pnp.cjs"];

/** What an install that exited 0 and left none of {@link INSTALLED} prints, for the daemon to read: only the view it ran in shows what it made. */
const NOTHING_INSTALLED = "cawco-stage: nothing installed";

/**
 * The files `install` reads, absolute, a change to any of which installs it
 * again: its manifest and lockfiles, each dependency patch it applies, whose
 * content no lockfile holds, and its manager's settings, the project's own
 * and workspace `id`'s, which decide how `node_modules` is laid out and move
 * no lockfile.
 */
const inputsIn = (id: string, { dir, manager }: Install): string[] => [
  ...["package.json", ...LOCKFILES, ...INSTALL_SETTINGS[manager]].map((name) =>
    join(dir, name)
  ),
  ...patchFiles(dir),
  ...workspaceInstallSettings(id)[manager],
];

/** The project a folder installs as: its folder, its manager and what named it. */
interface Install {
  dir: string;
  /** The major version its `packageManager` names, when it names one. */
  major?: number;
  manager: PackageManager;
  /** What named the manager, in words: `its packageManager pnpm@9.1.0`, `its yarn.lock`. */
  named: string;
}

/**
 * Where a stage's project is: the boundary it installs in, the folder it
 * runs from (absolute, in the boundary's tree), and how the person names the
 * boundary's root (a place's checkout, for its stage clone).
 */
export interface ProjectAt {
  readonly boundary: WorkspaceRef;
  /**
   * A design folder's (stage-design.ts): installed by its manager's plain
   * install, which writes its lockfile, by bun where nothing names one.
   */
  readonly design?: boolean;
  readonly from: string;
  /** For a build nobody waits on (stage.ts `inTurn`): its install runs behind the person's own work. */
  readonly quiet?: boolean;
  /** The person's own path for `boundary.path`. */
  readonly shownAs: string;
}

/** A folder of the boundary's tree as the person names it. */
const shown = (at: ProjectAt, dir: string): string =>
  join(at.shownAs, relative(at.boundary.path, dir));

/** The most a file an install reads holds: past any lockfile. */
const INPUT_MOST = 256 * 1024 * 1024;

/** What `file` in the tree at `root` holds, read as its own: the project's code writes there. A link to another file of the tree is followed. Undefined where it can't be, or leads out. */
const fileOf = async (
  root: string,
  file: string
): Promise<Buffer | undefined> => {
  const path = pathInside(root, relative(root, file));
  const read =
    path && (await readOwn(root, path, INPUT_MOST).catch(() => undefined));
  return read ? read.bytes : undefined;
};

/** A folder's package.json's `packageManager`, or nothing where it has no package.json or names none; one that does not parse is refused with why. */
const packageManagerIn = async (
  top: string,
  dir: string
): Promise<string | undefined> => {
  const file = join(dir, "package.json");
  const text = (await fileOf(top, file))?.toString("utf8");
  if (text === undefined) {
    return;
  }
  let field: unknown;
  try {
    field = z
      .object({ packageManager: z.unknown().optional() })
      .parse(JSON.parse(text)).packageManager;
  } catch (error) {
    throw new Error(
      `${file} does not parse as JSON (${error instanceof Error ? error.message : String(error)}), so the stage can't read which package manager installs it.`,
      { cause: error }
    );
  }
  return typeof field === "string" && field ? field : undefined;
};

/**
 * The project `at.from` installs as: the nearest folder from it up to the
 * boundary's root whose package.json names a `packageManager`
 * (nodejs.org/api/corepack.html: it "defines which package manager is
 * expected to be used"), else that holds a lockfile, which names it. Null
 * when none does: the stage never guesses a manager.
 */
const installOf = async (at: ProjectAt): Promise<Install | null> => {
  const top = at.boundary.path;
  for (let dir = at.from; ; dir = dirname(dir)) {
    const field = await packageManagerIn(top, dir);
    if (field) {
      const [name = "", version = ""] = field.split("@");
      const manager = PACKAGE_MANAGERS.find((one) => one === name);
      if (!manager) {
        throw new Error(
          `${shown(at, dir)}'s package.json names ${field} as its packageManager, and a stage installs with npm, pnpm, yarn or bun.`
        );
      }
      const major = Number.parseInt(version, 10);
      return {
        dir,
        manager,
        named: `its packageManager ${field}`,
        ...(Number.isNaN(major) ? {} : { major }),
      };
    }
    const lock = LOCKFILES.find((name) => existsSync(join(dir, name)));
    if (lock) {
      return { dir, manager: LOCK_MANAGER[lock], named: `its ${lock}` };
    }
    if (
      dir === top ||
      dirname(dir) === dir ||
      relative(top, dir).startsWith("..")
    ) {
      return at.design
        ? { dir: at.from, manager: "bun", named: "a design folder's own" }
        : null;
    }
  }
};

/**
 * pnpm's own yes to making `node_modules` again where the layout changed:
 * pnpm 10 asks for it, and with no terminal to ask on it refuses
 * (`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`).
 */
const PNPM_REMAKES = "--config.confirmModulesPurge=false";

/** A manager's frozen install: the lockfile as committed, never rewritten. */
const frozenInstall = (install: Install): string => {
  switch (install.manager) {
    case "npm":
      return "npm ci";
    case "pnpm":
      return `pnpm install --frozen-lockfile ${PNPM_REMAKES}`;
    case "bun":
      return "bun install --frozen-lockfile";
    case "yarn":
      // Yarn 2 on refuses `--frozen-lockfile` for `--immutable`; Yarn 1 has only the first.
      if (install.major === undefined) {
        return 'if [ "$(yarn --version | cut -d. -f1)" -ge 2 ]; then yarn install --immutable; else yarn install --frozen-lockfile; fi';
      }
      return install.major >= 2
        ? "yarn install --immutable"
        : "yarn install --frozen-lockfile";
    default:
      unhandled("manager", install.manager);
  }
};

/** A manager's plain install: a design folder's, whose lockfile the install writes. */
const plainInstall = (install: Install): string => {
  switch (install.manager) {
    case "npm":
      return "npm install";
    case "pnpm":
      return `pnpm install ${PNPM_REMAKES}`;
    case "bun":
      return "bun install";
    case "yarn":
      return "yarn install";
    default:
      unhandled("manager", install.manager);
  }
};

/** Each folder's last hash, by the size and change time of its inputs then: a live stage's look stats them, and hashes only when one moved. */
const hashed = new Map<string, { hash: string; stamp: string }>();

/** What `install` in workspace `id` installs from, hashed: its command and the files it reads ({@link inputsIn}). */
const inputsOf = async (
  { id, path }: WorkspaceRef,
  install: Install,
  command: string
): Promise<string> => {
  const files = inputsIn(id, install);
  const stats = await Promise.all(
    files.map((file) => stat(file).catch(() => undefined))
  );
  const stamp = `${command}\0${stats.map((one, at) => `${files[at]} ${one ? `${one.size}:${one.mtimeMs}` : "-"}`).join(" ")}`;
  const last = hashed.get(install.dir);
  if (last?.stamp === stamp) {
    return last.hash;
  }
  const hash = createHash("sha256").update(command);
  for (const file of files) {
    const isInTree = !relative(path, file).startsWith("..");
    const bytes = await fileOf(isInTree ? path : workspaceScratchDir(id), file);
    hash.update(`\0${relative(install.dir, file)}\0`);
    if (bytes) {
      hash.update(bytes);
    }
  }
  const digest = hash.digest("hex");
  hashed.set(install.dir, { hash: digest, stamp });
  return digest;
};

/** Where a workspace keeps what each of its folders was installed from, by folder from its root. */
const RECORD = "stage-installed.json";
const RecordSchema = z.record(z.string(), z.string());

const recordOf = (id: string) => join(workspaceStateDir(id), RECORD);

const readInstalled = async (id: string): Promise<Record<string, string>> =>
  (await readRecord(recordOf(id), RecordSchema).catch(() => undefined)) ?? {};

/** Forgets every install of workspace `id`: a stage clone cut again has none. */
export const forgetInstalls = async (id: string): Promise<void> => {
  await Promise.all(
    [recordOf(id), failuresOf(id)].map((path) => rm(path, { force: true }))
  );
};

/** Where a workspace keeps each folder's install that failed, by folder from its root: from which inputs, in which words, and how often in a row. */
const FAILURES = "stage-install-failed.json";
const FailuresSchema = z.record(
  z.string(),
  z.object({ inputs: z.string(), times: z.number(), why: z.string() })
);
type InstallFailures = z.infer<typeof FailuresSchema>;
const failuresOf = (id: string) => join(workspaceStateDir(id), FAILURES);
const readFailures = async (id: string): Promise<InstallFailures> =>
  (await readRecord(failuresOf(id), FailuresSchema).catch(() => undefined)) ??
  {};

/** How often an install fails in the same words from the same files before no build that nobody waits on runs it again: the first time may be the network's. Ours. */
const SAME_FAILURES = 2;

/** Folder `key`'s install from `inputs` in workspace `id` failed for `why`, or (null) didn't. */
const keepFailed = async (
  id: string,
  { inputs, key }: { inputs: string; key: string },
  why: string | null
): Promise<void> => {
  const { [key]: was, ...rest } = await readFailures(id);
  if (why === null && !was) {
    return;
  }
  const same = was?.inputs === inputs && was.why === why;
  await writeStateFile(
    failuresOf(id),
    `${JSON.stringify(why === null ? rest : { ...rest, [key]: { inputs, times: same ? was.times + 1 : 1, why } })}\n`
  );
};

/** The folder `install` of the project at `at` is kept by in {@link RECORD}. */
const keyOf = (at: ProjectAt, install: Install): string =>
  relative(at.boundary.path, install.dir) || ".";

/** How `install`, the project at `at`, installs, and whether its folder stands installed from the inputs it has now. */
const lookAt = async (at: ProjectAt, install: Install) => {
  const command = at.design ? plainInstall(install) : frozenInstall(install);
  const key = keyOf(at, install);
  const inputs = await inputsOf(at.boundary, install, command);
  const current =
    (await readInstalled(at.boundary.id))[key] === inputs &&
    INSTALLED.some((name) => existsSync(join(install.dir, name)));
  return { install, command, key, inputs, current };
};

/** The install the project at `at` stands on, by the hash of what it installed from; none for one never installed here, or that no manager names. */
export const installStanding = async (
  at: ProjectAt
): Promise<string | undefined> => {
  const install = await installOf(at);
  return install
    ? (await readInstalled(at.boundary.id))[keyOf(at, install)]
    : undefined;
};

/**
 * Whether the project at `at` no longer stands on install `on`
 * ({@link installStanding}): a file it installs from moved since
 * ({@link inputsIn}), installed anew by now or not, or its `node_modules`
 * went. False for a folder no manager names.
 */
export const installMoved = async (
  at: ProjectAt,
  on: string | undefined
): Promise<boolean> => {
  const install = await installOf(at);
  if (!install) {
    return false;
  }
  const { current, inputs } = await lookAt(at, install);
  return !current || inputs !== on;
};

/** Each folder looked at and installed now, by boundary: an ask meanwhile joins it. What stands installed is read inside it, so none installs again on a look the install before it has outdated. */
const installing = makeJoin<string, string | undefined>();

/**
 * The project at `at` installed inside its boundary by its manager's frozen
 * install, unless it stands installed from the inputs it has now. A folder
 * no manager names is refused in words when `required` (a sheet in a stage
 * clone, whose `node_modules` only this makes) and left as it is otherwise.
 * Refused in words when the machine has no such manager, or the install
 * fails, with the installer's last lines. One that exits 0 and leaves nothing
 * installed is no failure yet, since a project's own settings may put its
 * packages elsewhere: it answers what to say of it should the stage then
 * never serve (stage.ts `starting`).
 */
export const installProject = async (
  at: ProjectAt,
  required: boolean
): Promise<string | undefined> => {
  const install = await installOf(at);
  if (!install) {
    if (required) {
      throw new Error(
        `${shown(at, at.from)} has no lockfile (${LOCKFILES.join(", ")}) and no packageManager in a package.json up to its repository's root, so the stage can't tell which package manager installs it: commit the project's lockfile, then call again.`
      );
    }
    return;
  }
  return installing.runPromise(`${at.boundary.id}:${install.dir}`, () =>
    installMissing(at, install)
  );
};

/** `install`, the project at `at`, run unless it stands installed from the inputs it has now. */
const installMissing = async (
  at: ProjectAt,
  install: Install
): Promise<string | undefined> => {
  // The settings it installs by, as its manifests stand now: written before
  // they are hashed, in a boundary that runs, whose start writes them too.
  await ensureBoundary(at.boundary);
  await writeInstallSettings(at.boundary);
  const look = await lookAt(at, install);
  // Every entry its install links to on the host, whether this install runs
  // or one a session ran in the view stands already (its links made there,
  // in its own layer, when the host lacked them): the host's check of it
  // (stage.ts `installed`) then resolves what the view resolves. A fill of
  // files filled already does nothing.
  await fillBeforeInstall(at, look.install.dir);
  if (!look.current) {
    return runInstall(at, look);
  }
};

/**
 * The host's stores filled from the lockfiles in `dir` (host-store-fill.ts
 * `fillFromFolder`) before the install ({@link installProject}), so the
 * install inside the view links to the host's entries and writes none of
 * its own, and the folder resolves on the host as inside its view. On Linux,
 * where the install runs in the workspace's view over them: none for a folder's view, whose folder the host reads as
 * the person keeps it, not as the view has it. A fill that fails is said in
 * the log, and the install goes on, making in its own layer what the host
 * lacks.
 */
const fillBeforeInstall = async (at: ProjectAt, dir: string): Promise<void> => {
  if (process.platform !== "linux" || overlaySync(at.boundary.id)) {
    return;
  }
  await fillFromFolder(dir).catch((error: unknown) =>
    console.warn(
      `[stage] ${shortId(at.boundary.id)}: the host's stores were not filled from ${dir} before its install: ${error instanceof Error ? error.message : String(error)}`
    )
  );
};

const runInstall = async (
  at: ProjectAt,
  { install, command, key, inputs }: Awaited<ReturnType<typeof lookAt>>
): Promise<string | undefined> => {
  const where = shown(at, install.dir);
  const { id } = at.boundary;
  if (at.quiet) {
    // Nobody waits on it, and nothing it installs from has moved: it would fail so again. A person's or an agent's ask runs it whatever.
    const failed = (await readFailures(id))[key];
    if (failed?.inputs === inputs && failed.times >= SAME_FAILURES) {
      throw new Error(failed.why);
    }
  }
  const result = await runHubCommand(
    install.dir,
    `${at.quiet ? BACKGROUND_SHELL : ""}command -v ${install.manager} >/dev/null 2>&1 || { echo '${NO_MANAGER}'; exit 127; }\n${command} || exit\n${INSTALLED.map((name) => `[ -e ${name} ]`).join(" || ")} || echo '${NOTHING_INSTALLED}'`,
    STAGE_INSTALL_MS,
    at.boundary
  );
  if (result.stdout.includes(NO_MANAGER)) {
    throw new Error(
      `${where} installs with ${install.manager} (${install.named}), and this machine has no ${install.manager}: ${HOW_TO_GET[install.manager]}, then call again.`
    );
  }
  if (result.exitCode !== 0) {
    const last = lastLines(
      (result.stderr || result.stdout)
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
      LAST_LINES,
      "\n"
    );
    const why = `${where} did not install: \`${command}\` (${install.named}) exited ${result.exitCode}:\n${last}`;
    await keepFailed(id, { inputs, key }, why);
    throw new Error(why);
  }
  await keepFailed(id, { inputs, key }, null);
  // A plain install wrote its lockfile just now: what it named goes into the
  // host's stores too.
  if (at.design) {
    await fillBeforeInstall(at, install.dir);
  }
  const record = await readInstalled(at.boundary.id);
  // A plain install wrote the lockfile it now stands installed from.
  const installedFrom = at.design
    ? await inputsOf(at.boundary, install, command)
    : inputs;
  await writeStateFile(
    recordOf(at.boundary.id),
    `${JSON.stringify({ ...record, [key]: installedFrom })}\n`
  );
  console.info(
    `[stage] ${shortId(at.boundary.id)}: ${key} installed with \`${command}\` (${install.named})`
  );
  // Named where it ran, a place's stage clone included: there the command
  // does again what it did. A project with no dependency has nothing to install.
  return result.stdout.includes(NOTHING_INSTALLED) &&
    (await dependenciesIn(install.dir)).length > 0
    ? stageInstallWords.nothingInstalled(install.manager, install.dir, command)
    : undefined;
};
