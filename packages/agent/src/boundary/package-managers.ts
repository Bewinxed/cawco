/**
 * The package managers' configs a boundary writes in the workspace's own
 * config and data homes, never the project's, so bun, pnpm and yarn link
 * from the host stores the workspace reaches (core workspace-stores.ts),
 * and the clone's own hard-linked inodes copied apart.
 */

import { randomBytes } from "node:crypto";
import { constants, existsSync } from "node:fs";
import {
  copyFile,
  type FileHandle,
  lstat,
  open,
  readFile,
  readlink,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { errnoCode, unlessGone } from "@cawco/core/absent";
import { keepFolderMode, makeFolder } from "@cawco/core/folders";
import {
  sharedWorkspaceWrites,
  userGitConfigDir,
} from "@cawco/core/paths/host-policy";
import {
  linkWorkspaceTmp,
  scratchSocketProblem,
  workspaceCacheHome,
  workspaceCommandsDir,
  workspaceCredentialsDir,
} from "@cawco/core/paths/workspace";
import { hostEnvironment } from "@cawco/core/session-env";
import { writeStateFile } from "@cawco/core/state-file";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { systemProgram } from "@cawco/core/workspace-needs";
import {
  type WorkspaceStore,
  workspaceStoresSync,
} from "@cawco/core/workspace-stores";
import {
  storeAt,
  workspaceInstallSettings,
  workspaceMaestroHome,
  workspaceXdgDirs,
} from "../boundary-env";
import { type Bytes, onDisk } from "../byte-names";
import { pnpmGlobalConfig } from "../host-stores";
import { miseGlobalConfig, misePlugins } from "../version-managers";
import { makeRuntimeDir, ownInScratch } from "./exec";
import { NEEDS_INSIDE_NAMES, packagesInside } from "./packages-inside";
import { gitTemplateOf, roOf, scratchOf, stateDir } from "./state";

/**
 * The folders a boundary needs before it starts: its state dir, the part of
 * it a command reads (with the empty git template), the one its executors
 * mark their commands in (core `workspaceCommandsDir`), its scratch dir with its
 * XDG homes, Maestro's home and its cache home in it, and what every
 * workspace shares (core paths/host-policy.ts `sharedWorkspaceWrites`). Never nested in one another
 * (srt #446), but for the XDG homes, which are only the scratch dir's
 * contents. A HOME so long that a browser's socket in the scratch dir cannot
 * fit is said in the log: everything else in the workspace still runs. The
 * workspace writes its scratch dir, so a folder of it that a link the
 * workspace planted leads out of it ({@link ownInScratch}) is never made
 * through or written into, and the log says so; the git config link, the
 * bunfig, pnpm's and mise's config go only into a config home of the
 * scratch dir's own, and yarn's and mise's plugins' links only into a data
 * home of its own.
 */
export const makeDirs = async (ref: WorkspaceRef): Promise<void> => {
  const { id } = ref;
  const tooLong = scratchSocketProblem(id);
  if (tooLong) {
    console.warn(`[workspace] ${id}: ${tooLong}`);
  }
  const xdg = workspaceXdgDirs(id);
  const inScratch = [
    xdg.config,
    xdg.data,
    xdg.state,
    workspaceMaestroHome(id),
    workspaceCacheHome(id),
  ];
  const own = await Promise.all(
    inScratch.map((path) => ownInScratch(id, path))
  );
  const planted = inScratch.filter((_, at) => !own[at]);
  if (planted.length > 0) {
    console.warn(
      `[workspace] ${id}: ${planted.join(", ")} lead out of its scratch dir through a link in it, so nothing was made or written there`
    );
  }
  await Promise.all(
    [
      stateDir(id),
      roOf(id),
      workspaceCommandsDir(id),
      workspaceCredentialsDir(id),
      gitTemplateOf(id),
      scratchOf(id),
      ...inScratch.filter((path) => !planted.includes(path)),
      ...sharedWorkspaceWrites(),
    ].map((path) => makeFolder(path))
  );
  // One that was there before gets its mode too.
  keepFolderMode(workspaceCredentialsDir(id));
  await makeRuntimeDir(id);
  if (!planted.includes(xdg.config)) {
    await linkGitConfig(xdg.config);
    await writeInstallSettings(ref);
  }
  const mise = workspaceStoresSync(id)?.stores.find(
    (store) => store.name === "mise"
  );
  if (mise && !planted.includes(xdg.config)) {
    await writeMiseConfig(id, xdg.config);
  }
  if (!planted.includes(xdg.data)) {
    await linkYarnFolder(id, xdg.data);
    if (mise) {
      await linkMisePlugins(id, xdg.data, mise);
    }
  }
  // Its `TMPDIR`'s short name on macOS, made again after a restart cleared it.
  linkWorkspaceTmp(id);
};

/**
 * Workspace `ref`'s settings for bun and pnpm, by whether its packages link
 * from the host's stores or stay inside it (packages-inside.ts
 * `packagesInside`): one answer for the whole workspace, as the settings are.
 * Written as its boundary starts ({@link makeDirs}), before a stage installs
 * (stage-install.ts) and as its lockfiles change (lockfile-watch.ts), since
 * the answer moves with its manifests. A workspace with no config home has no
 * boundary to install in: the start that makes one writes them.
 */
export const writeInstallSettings = async (
  ref: WorkspaceRef
): Promise<void> => {
  if (!existsSync(workspaceXdgDirs(ref.id).config)) {
    return;
  }
  const inside = await packagesInside(ref);
  await writeBunConfig(ref.id, inside);
  await writePnpmConfig(ref.id, inside);
};

/** What the settings CawCo writes say of themselves: where the packages are now, and the rule. */
const settingsSaid = (inside: boolean): string =>
  `${OWN_MARK} this workspace's packages ${inside ? "are copied into it" : "link from the host's store"}. They are copied while a package.json in it
# names ${NEEDS_INSIDE_NAMES}, or none names a dependency, and link otherwise: after that changes,
# install again. A project's own settings override these.
`;

/** The global bunfig {@link writeBunConfig} writes: the isolated linker, and bun's global virtual store unless the packages stay inside. */
const bunfigText = (
  inside: boolean
): string => `${settingsSaid(inside)}[install]
linker = "isolated"
globalStore = ${!inside}
`;

/**
 * Linux: `<config home>/.bunfig.toml`, the global bunfig of every bun the
 * workspace runs (its `XDG_CONFIG_HOME`, `workspaceXdgEnv`), turning on the
 * isolated linker and, unless its packages stay `inside`, bun's global
 * virtual store. The workspace's bun cache
 * is the host's own, under its view's overlay (`BUN_INSTALL_CACHE_DIR`,
 * boundary-env.ts `workspaceStoreEnv`), and the clone is another mount, so
 * link(2) refuses across them (EXDEV: "link() does not work across
 * different mount points, even if the same filesystem is mounted on both")
 * and bun's hardlink backend would copy every package into each clone (2.0
 * GB in every cockpit clone, 2026-10-16). With the global store, a
 * package the host's store already holds in its linked form (`<cache>/links/`,
 * which the daemon's install of each landed lockfile makes, host-stores.ts)
 * is one symlink from the clone's `node_modules`
 * (bun.com/docs/pm/global-store: "Package files live in one shared cache;
 * each project's node_modules is a thin tree of symlinks into it"), and one
 * it lacks is fetched into the overlay's upper, the workspace's own. Only
 * the isolated linker uses the store ("the hoisted linker does not use
 * it"), so it is turned on here, in the global bunfig: a project whose
 * packages import what they never declare says `linker = "hoisted"` or
 * `globalStore = false` in its own (bun.com/docs/runtime/bunfig: "keys set in
 * the local file override the same keys in the global file"). The packages
 * bun keeps in the project's own `node_modules/.bun` (a patched package, a
 * trusted one and those that link to them) are copied into the clone,
 * across the mount. Written only as a new file, in a config home of the
 * scratch dir's own ({@link makeDirs}), over CawCo's own before
 * ({@link writeOwn}); one the workspace wrote is its own to keep. On macOS bun clones files from the workspace's own
 * clone of the store: Seatbelt makes no mounts.
 */
const writeBunConfig = async (id: string, inside: boolean): Promise<void> => {
  if (process.platform !== "linux") {
    return;
  }
  const [bunfig] = workspaceInstallSettings(id).bun;
  if (await ownInScratch(id, dirname(bunfig))) {
    await writeOwn(bunfig, bunfigText(inside));
  }
};

/** Whether `error` is a create's EEXIST: the path is already there. */
const isExisting = (error: unknown): boolean =>
  error instanceof Error && "code" in error && error.code === "EEXIST";

/** The first line of every config CawCo writes for a workspace: by it CawCo knows its own. */
const OWN_MARK = "# CawCo:";

/**
 * Writes `path` as a new file, or over one CawCo wrote there before (its
 * first line {@link OWN_MARK}) that says something else, as a build that
 * named another store left it. One the workspace wrote itself is its own to
 * keep. Never follows a link at `path`: a link is no file CawCo wrote.
 */
const writeOwn = async (path: string, content: string): Promise<void> => {
  try {
    await writeFile(path, content, { flag: "wx" });
    return;
  } catch (error) {
    if (!isExisting(error)) {
      throw error;
    }
  }
  const info = await lstat(path).catch(() => undefined);
  if (!info?.isFile()) {
    return;
  }
  const had = await readFile(path, "utf8").catch(() => "");
  if (had.startsWith(OWN_MARK) && had !== content) {
    await writeStateFile(path, content, { inPlace: true });
  }
};

/**
 * pnpm's global config in the workspace's config home (its
 * `XDG_CONFIG_HOME`), turning pnpm's global virtual store on unless its
 * packages stay `inside`, with its store
 * the host's pnpm store the workspace reaches (core workspace-stores.ts:
 * under its view's overlay on Linux, its own clone on macOS). pnpm's store
 * otherwise defaults to `$XDG_DATA_HOME/pnpm/store`
 * (pnpm.io/settings/store#storedir), the workspace's own data home, where
 * every workspace fetched every package again; and on Linux, since link(2)
 * refuses across the boundary's mounts (EXDEV, {@link writeBunConfig}), it
 * copied each one into its clone ("A store on a genuinely different
 * filesystem from `node_modules` cannot be hardlinked from at all — the
 * attempt fails with `EXDEV` — so `auto` already falls back to copying",
 * pnpm.io/settings/node-modules#packageimportmethod). With the global
 * virtual store a package is hardlinked once into `<store>/links/`, inside
 * the store's own mount, and a clone's `node_modules` is symlinks into it
 * ("Each project's `node_modules` contains only symlinks pointing into this
 * shared location", pnpm.io/global-virtual-store): a clone of 138 packages
 * took 780 KB where a copy took 119 MB, 2026-10-18. pnpm 12 locks the store
 * from outside it, in the workspace's own runtime dir ({@link makeRuntimeDir}).
 * With no pnpm store on record (the host has no pnpm), the store is left to
 * pnpm's default.
 *
 * Two files, one for each config pnpm has had. pnpm 11 and later read
 * `$XDG_CONFIG_HOME/pnpm/config.yaml` and take only auth and registry
 * settings from `rc` (pnpm.io/blog/releases/11.0: "Other settings must live
 * in `pnpm-workspace.yaml` or the new global `config.yaml`");
 * `enableGlobalVirtualStore` is the spelling every 11 and 12 reads
 * (`virtualStoreType` came in 11.23.0, and 11.22 warns at every install that
 * it "cannot be set in the global config file"). pnpm 10 reads every setting
 * from `$XDG_CONFIG_HOME/pnpm/rc` (`enable-global-virtual-store` since
 * 10.12.1). A config file and never the env's `pnpm_config_*`, which
 * overrides `pnpm-workspace.yaml` (pnpm.io/configuring#environment-variables):
 * a project's own `virtualStoreType: project` (or `.npmrc` on pnpm 10) still
 * installs into its own `node_modules/.pnpm`. Each written in a config home
 * of the scratch dir's own ({@link makeDirs}), over CawCo's own before
 * ({@link writeOwn}).
 */
const writePnpmConfig = async (id: string, inside: boolean): Promise<void> => {
  const [yaml, rc] = workspaceInstallSettings(id).pnpm;
  const dir = dirname(yaml);
  if (!(await ownInScratch(id, dir))) {
    console.warn(
      `[workspace] ${id}: ${dir} leads out of its scratch dir through a link in it, so pnpm's config was not written there`
    );
    return;
  }
  await makeFolder(dir);
  const config = pnpmGlobalConfig(storeAt(id, "pnpm"), !inside);
  const said = settingsSaid(inside);
  await Promise.all([
    writeOwn(yaml, `${said}${config.yaml}`),
    writeOwn(rc, `${said}${config.rc}`),
  ]);
};

/**
 * `<data home>/yarn/berry`, a link to the host's Yarn global folder the
 * workspace reaches (core workspace-stores.ts). Yarn (2 and later) keeps
 * every package as a zip in its global cache (`enableGlobalCache`, true by
 * default), inside `globalFolder`, whose default off Windows is
 * `$XDG_DATA_HOME/yarn/berry` (yarnpkg/berry folderUtils.ts
 * `getDefaultGlobalFolder`): the workspace's own data home, so every
 * workspace fetched every package again into its scratch dir. Through the
 * link Plug'n'Play, yarn's default linker, loads each package from its zip
 * there: a clone holds `.pnp.cjs` and only what a package's build unplugs
 * (16 MB of 138 packages, 2026-10-18). Yarn has no global config file
 * outside the home dir (it reads `~/.yarnrc.yml` and the project's own), and
 * its env settings override the project's ("such values will overwrite any
 * that might have been defined in the RC files",
 * yarnpkg.com/configuration/yarnrc), so the default path is where this goes:
 * a project's own `globalFolder` or `enableGlobalCache: false` still wins.
 * Made only in a data home of the scratch dir's own ({@link makeDirs}), and
 * only when the workspace reaches a Yarn store; a link there to another
 * place is made again, and a `berry` folder the workspace made is its own
 * to keep.
 */
const linkYarnFolder = async (id: string, dataHome: string): Promise<void> => {
  const store = storeAt(id, "yarn");
  if (!store) {
    return;
  }
  const dir = join(dataHome, "yarn");
  if (!(await ownInScratch(id, dir))) {
    console.warn(
      `[workspace] ${id}: ${dir} leads out of its scratch dir through a link in it, so yarn's link was not made there`
    );
    return;
  }
  await makeFolder(dir);
  const link = join(dir, "berry");
  const had = await readlink(link).catch(() => undefined);
  if (had !== undefined && had !== store) {
    // CawCo's link to the store a build before named: made again.
    await rm(link, { force: true });
  }
  try {
    await symlink(store, link);
  } catch (error) {
    if (!isExisting(error)) {
      throw error;
    }
  }
};

/**
 * `<config home>/mise/config.toml`, the global config of every mise the
 * workspace runs (its `XDG_CONFIG_HOME`): what resolves tool versions in the
 * config files mise reads under the host's home dir (version-managers.ts
 * `miseGlobalConfig`: `[tools]`, the aliases, the plugins' sources, the
 * settings), never their `[env]`. With mise's own data home the workspace's,
 * a shim inside found no global config and no install, said "bun is not a
 * valid shim", and node fell through to the system's; with this and the
 * host's installs as shared installs (`MISE_SHARED_INSTALL_DIRS`,
 * boundary-env.ts `workspaceManagerEnv`) it resolves what the person's shell
 * resolves, and installs what the host lacks into the workspace's data home.
 * Written over CawCo's own before ({@link writeOwn}), so it follows the host's
 * config at each boundary start; one the workspace wrote (`mise use -g`) is
 * its own to keep.
 */
const writeMiseConfig = async (
  id: string,
  configHome: string
): Promise<void> => {
  const dir = join(configHome, "mise");
  if (!(await ownInScratch(id, dir))) {
    console.warn(
      `[workspace] ${id}: ${dir} leads out of its scratch dir through a link in it, so mise's config was not written there`
    );
    return;
  }
  await makeFolder(dir);
  const config = await miseGlobalConfig();
  await writeOwn(
    join(dir, "config.toml"),
    `${OWN_MARK} the tool versions, aliases, plugins and settings of the host's mise config under\n# the home dir, never its [env]. A project's own mise.toml overrides it.\n${config ?? ""}`
  );
};

/**
 * `<data home>/mise/plugins/<name>`, a link to each of the host's mise
 * plugins (version-managers.ts `misePlugins`): a plugin-backed tool's shim
 * runs its plugin's scripts. A plugin the workspace installs goes beside
 * them, its own; a link of CawCo's to a plugin the host no longer has, or
 * has elsewhere, is made again. Made only in a data home of the scratch
 * dir's own ({@link makeDirs}).
 */
const linkMisePlugins = async (
  id: string,
  dataHome: string,
  store: WorkspaceStore
): Promise<void> => {
  const dir = join(dataHome, "mise", "plugins");
  if (!(await ownInScratch(id, dir))) {
    console.warn(
      `[workspace] ${id}: ${dir} leads out of its scratch dir through a link in it, so mise's plugins were not linked there`
    );
    return;
  }
  await makeFolder(dir);
  for (const plugin of await misePlugins(store)) {
    const link = join(dir, plugin.name);
    const had = await readlink(link).catch(() => undefined);
    if (had === plugin.path) {
      continue;
    }
    if (had !== undefined) {
      await rm(link, { force: true });
    }
    try {
      await symlink(plugin.path, link);
    } catch (error) {
      if (!isExisting(error)) {
        throw error;
      }
    }
  }
};

/**
 * `<config home>/git`, a link to the user's own git config dir: git reads
 * `$XDG_CONFIG_HOME/git/config` and `…/ignore` (git-config(1) "FILES",
 * gitignore(5) `core.excludesFile`), so with the workspace's own config home
 * it reads the user's, as it did before. Made only in a config home of the
 * scratch dir's own ({@link makeDirs}); a link the workspace replaced is its
 * own to keep.
 */
const linkGitConfig = async (configHome: string): Promise<void> => {
  try {
    await symlink(userGitConfigDir(), join(configHome, "git"));
  } catch (error) {
    if (!isExisting(error)) {
      throw error;
    }
  }
};

/** How many files {@link ownInodes} copies at once. */
const OWN_INODE_BATCH = 64;

/** How often {@link ownInodes} looks again after one that was no longer as it was listed. */
const OWN_INODE_LOOKS = 3;

/** The files under `root` with more than one link, on its own filesystem, each by its path from there. */
const linkedFiles = async (root: string): Promise<Bytes[]> => {
  const listed =
    await Bun.$`${systemProgram("find")} . -xdev -type f -links +1 -print0`
      .cwd(root)
      .env(hostEnvironment())
      .quiet()
      .nothrow();
  return listed.stdout
    .toString("latin1")
    .split("\0")
    .filter(Boolean)
    .map((path) => path.slice("./".length));
};

/** open(2) of the folder itself, to go on from: no link, whatever its permissions (asm-generic/fcntl.h `O_PATH`). */
const O_PATH = 0x20_00_00;
// biome-ignore-start lint/suspicious/noBitwiseOperators: open(2) takes its flags as one bit set
const FOLDER = O_PATH | constants.O_DIRECTORY | constants.O_NOFOLLOW;
const SOURCE = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const COPY =
  constants.O_WRONLY |
  constants.O_CREAT |
  constants.O_EXCL |
  constants.O_NOFOLLOW;
// biome-ignore-end lint/suspicious/noBitwiseOperators: open(2) takes its flags as one bit set

/** What an open file or folder is reached by on Linux, whatever its name leads to by now. */
const openAs = ({ fd }: FileHandle): string => `/proc/self/fd/${fd}`;

/** What the system answers where an entry is no longer what it was listed as: gone, a link, or another. */
const MOVED: ReadonlySet<string | undefined> = new Set([
  "ELOOP",
  "ENOENT",
  "ENOTDIR",
  "ENXIO",
]);

/** `act` in the folder that `path` of the tree at `root` is in, opened from the one it is in and so on up to the root, with its last name. */
const inItsFolder = async <T>(
  root: string,
  path: Bytes,
  act: (folder: string, name: string) => Promise<T>
): Promise<T> => {
  const names = path.split("/");
  const last = names.pop() ?? "";
  let folder = await open(root, FOLDER);
  try {
    for (const name of names) {
      const next = await open(onDisk(`${openAs(folder)}/${name}`), FOLDER);
      await folder.close();
      folder = next;
    }
    return await act(openAs(folder), last);
  } finally {
    await folder.close();
  }
};

/**
 * The file `name` of the open folder `folder` with an inode of its own: a
 * reflink where the filesystem has them, else a copy. A session may have
 * written the clone, so nothing here goes by a name it could know: the copy
 * is made as a new file, by a name nobody has, and given its content and its
 * permissions by its own handle, as the file is read by its. It takes the
 * name while that is still the file that was read. Answers whether it was
 * `copied`, has its `own` already, or `moved`: is another file by now.
 */
const apart = async (
  folder: string,
  name: string
): Promise<"copied" | "moved" | "own"> => {
  const at = onDisk(`${folder}/${name}`);
  const file = await open(at, SOURCE);
  try {
    const found = await file.stat();
    if (!found.isFile()) {
      return "moved";
    }
    if (found.nlink < 2) {
      return "own";
    }
    const half = `${folder}/.cawco-${randomBytes(8).toString("hex")}`;
    const copy = await open(half, COPY, 0o600);
    try {
      await copyFile(openAs(file), openAs(copy), constants.COPYFILE_FICLONE);
      // Without what lets a file run with its owner's or its group's rights: its content may be a session's.
      await copy.chmod(found.mode % 0o1000);
      const now = await lstat(at);
      if (now.ino !== found.ino || now.dev !== found.dev) {
        await unlink(half);
        return "moved";
      }
      await rename(half, at);
      return "copied";
    } catch (error) {
      await unlink(half).catch(unlessGone(undefined));
      throw error;
    } finally {
      await copy.close();
    }
  } finally {
    await file.close();
  }
};

/**
 * Gives every file in a clone an inode of its own, and answers how many it
 * copied. bun installs by hardlinking from its cache, so a clone installed
 * on the host from the host's bun cache shares inodes with it and every host
 * tree installed from it, and a write inside the clone would change a file
 * the host runs. Inside the boundary nothing links a clone's file to one
 * outside it: the clone is a mount of its own, and the stores its view lays
 * over are others (link(2), EXDEV). It copies and renames files in place, so
 * it runs only before a boundary starts with no sandbox of the workspace
 * running (its first start, a start after a reboot, a replacement once the
 * one before is stopped), never beside an older generation still running in
 * the clone at a handover (ensure.ts `launch`), and on Linux alone. A view of
 * a folder never runs it: its folder is the person's, and the overlay copies
 * a file up before any write reaches it (layer.ts).
 *
 * One that is no longer the file it was listed as is passed over, and the
 * clone is listed again; one that never stands still keeps the boundary from
 * starting, as it may share its inode still.
 */
export const ownInodes = async (path: string): Promise<number> => {
  let copied = 0;
  for (let left = OWN_INODE_LOOKS; left > 0; left -= 1) {
    const files = await linkedFiles(path);
    let hasMoved = false;
    for (let at = 0; at < files.length; at += OWN_INODE_BATCH) {
      const did = await Promise.all(
        files.slice(at, at + OWN_INODE_BATCH).map((file) =>
          inItsFolder(path, file, apart).catch((error: unknown) => {
            if (!MOVED.has(errnoCode(error))) {
              throw error;
            }
            return "moved" as const;
          })
        )
      );
      copied += did.filter((one) => one === "copied").length;
      hasMoved ||= did.includes("moved");
    }
    if (!hasMoved) {
      return copied;
    }
  }
  if ((await linkedFiles(path)).length === 0) {
    return copied;
  }
  throw new Error(
    `files in ${path} that share their content on disk with others changed while each was given its own`
  );
};
