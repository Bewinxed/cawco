/**
 * The host's own package stores, as every workspace on this machine reaches
 * them (core workspace-stores.ts): which stores the host has, the overlays
 * a Linux workspace's view mounts over them (layer.ts `startView`), the
 * clones a macOS workspace takes of them, and what a host store lost while
 * a view lay over it.
 *
 * Each tool is asked where its store is, the way the person's own installs
 * find it: Bun, uv, npm, pnpm and Go answer it themselves; Yarn's global
 * folder, Cargo's home, Maven's local repository and Gradle's caches are
 * where their tools keep them by default, or where the person's environment
 * moved them. A tool the host does not have has no store here. Each tool's
 * own linking then decides what a workspace links to and what it fetches
 * (boundary-env.ts `workspaceStoreEnv`, boundary/package-managers.ts).
 *
 * The kernel calls a lower layer that changes under a mounted overlay
 * undefined ("If the underlying filesystem is changed, the behavior of the
 * overlay is undefined, though it will not result in a crash or deadlock",
 * docs.kernel.org/filesystems/overlayfs.html). Additions showed through in
 * a running view; a deletion (`bun pm cache rm`, `uv cache clean`) left the
 * workspace's links dangling while the tools reported nothing to do
 * ("Checked 9 packages (no changes)"). So what each linked-from store held
 * as its view mounted it is kept ({@link noteStoresSeen}), and every boundary
 * start reads what it has lost since ({@link storesLost}).
 */

import { lstat, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import { credentialStores, hostCacheDir } from "@cawco/core/paths/host-policy";
import { cawcoHomeDir, xdgDataHome } from "@cawco/core/paths/roots";
import {
  workspaceScratchDir,
  workspaceStateDir,
  workspaceStoresFile,
} from "@cawco/core/paths/workspace";
import { runLive } from "@cawco/core/run-captured";
import { hostEnvironment } from "@cawco/core/session-env";
import { writeStateFile } from "@cawco/core/state-file";
import {
  findProgram,
  type SystemProgram,
  systemProgram,
} from "@cawco/core/workspace-needs";
import type {
  StoreMount,
  StoreName,
  WorkspaceStore,
  WorkspaceStores,
} from "@cawco/core/workspace-stores";

/** A store the host has, and whether a workspace writes it through an overlay or only reads it in place. */
export interface HostStore {
  readonly host: string;
  readonly name: StoreName;
  /** Read in place, never written (Gradle's read-only dependency cache): no overlay, no clone. */
  readonly readOnly: boolean;
}

/** Whether `path` is `root` or lies under it. */
const within = (path: string, root: string): boolean =>
  root === "/" || path === root || path.startsWith(`${root}/`);

/** `paths` with each one that lies under another of them gone. */
const outermost = (paths: readonly string[]): string[] =>
  [...new Set(paths)].filter(
    (path) => !paths.some((other) => other !== path && within(path, other))
  );

/**
 * The first line a tool answers, when it is an absolute path: `bun pm
 * cache`, `uv cache dir`, `npm config get cache`, `pnpm store path`, `go env
 * GOMODCACHE`. Asked in the home dir with the host's environment, as the
 * person's own shell would; none when the tool is not on the agent's PATH,
 * or answers no path.
 */
const askedPath = async (
  program: SystemProgram,
  args: readonly string[]
): Promise<string | undefined> => {
  const found = findProgram(program);
  if (!found) {
    return;
  }
  const ran = await runLive([found, ...args], {
    cwd: homedir(),
    env: hostEnvironment(),
  }).catch(() => undefined);
  if (ran?.kind !== "answered" || ran.value.code !== 0) {
    return;
  }
  const [line = ""] = ran.value.stdout.trim().split("\n");
  return isAbsolute(line.trim()) ? line.trim() : undefined;
};

/** Whether `path` is there. */
const there = async (path: string): Promise<boolean> =>
  (await lstat(path).catch(() => undefined)) !== undefined;

/**
 * Bun's cache dir when `bun pm cache` does not answer, by Bun's own rule
 * (bun.com/docs/pm/global-cache: "`BUN_INSTALL_CACHE_DIR` … defaults to
 * `$BUN_INSTALL/install/cache`", `BUN_INSTALL` defaulting to `~/.bun`).
 */
const bunCacheDefault = (): string =>
  process.env.BUN_INSTALL_CACHE_DIR ??
  join(process.env.BUN_INSTALL ?? join(homedir(), ".bun"), "install", "cache");

/** pnpm's store dir from `pnpm store path`, which names its versioned dir inside it (`…/store/v10`). */
const VERSIONED_STORE = /\/v\d+$/u;

/**
 * Where a store must not be laid over or cloned: at or above the home dir,
 * or inside what CawCo itself keeps (its home, every clone, every scratch
 * dir), or a credential store. A tool pointed there by the person's
 * environment has no store a workspace reaches.
 */
const refusedPlace = (path: string): boolean => {
  const home = homedir();
  return (
    path === "/" ||
    within(home, path) ||
    within(path, cawcoHomeDir()) ||
    within(path, join(home, ".worktrees")) ||
    credentialStores().some((store) => within(path, store))
  );
};

/** Each store a Linux workspace's view lays an overlay over, or a macOS one clones, and Gradle's read in place. */
const LINUX_STORES: readonly StoreName[] = [
  "cache",
  "bun",
  "uv",
  "npm",
  "pnpm",
  "yarn",
  "go",
  "cargo",
  "maven",
  "gradle",
];

/**
 * macOS: the stores a workspace clones, and Gradle's read in place. No
 * cache home (macOS's own, `~/Library/Caches`, is every app's), no Cargo
 * home (its credentials lie beside its registry and would be cloned with
 * it), no Maven repository (Maven's settings beside it are the person's).
 */
const DARWIN_STORES: readonly StoreName[] = [
  "bun",
  "uv",
  "npm",
  "pnpm",
  "yarn",
  "go",
  "gradle",
];

/**
 * Where the host keeps `name`'s store, made when its tool is here and it
 * is not (so a view has a lower layer to lay over); none when the host has
 * no such store.
 */
const hostStoreOf = async (name: StoreName): Promise<string | undefined> => {
  const made = async (path: string | undefined) => {
    if (path) {
      await mkdir(path, { recursive: true });
    }
    return path;
  };
  const kept = async (path: string) => ((await there(path)) ? path : undefined);
  switch (name) {
    case "cache":
      return made(hostCacheDir());
    case "bun":
      return findProgram("bun")
        ? made((await askedPath("bun", ["pm", "cache"])) ?? bunCacheDefault())
        : undefined;
    case "uv":
      return made(await askedPath("uv", ["cache", "dir"]));
    case "npm":
      return made(await askedPath("npm", ["config", "get", "cache"]));
    case "pnpm":
      return made(
        (await askedPath("pnpm", ["store", "path"]))?.replace(
          VERSIONED_STORE,
          ""
        )
      );
    case "go":
      return made(await askedPath("go", ["env", "GOMODCACHE"]));
    case "yarn":
      // Yarn's global folder, `$XDG_DATA_HOME/yarn/berry` off Windows
      // (yarnpkg/berry folderUtils.ts `getDefaultGlobalFolder`).
      return kept(join(xdgDataHome(), "yarn", "berry"));
    case "cargo":
      return kept(process.env.CARGO_HOME ?? join(homedir(), ".cargo"));
    case "maven":
      return kept(join(homedir(), ".m2", "repository"));
    case "gradle":
      return kept(
        join(
          process.env.GRADLE_USER_HOME ?? join(homedir(), ".gradle"),
          "caches"
        )
      );
  }
};

/**
 * The stores this host has for its workspaces, each where the host keeps
 * it, asked of each tool now. One whose place is refused
 * ({@link refusedPlace}) is said in the log and left out.
 */
export const hostStores = async (): Promise<HostStore[]> => {
  const names = process.platform === "darwin" ? DARWIN_STORES : LINUX_STORES;
  const found = await Promise.all(
    names.map(async (name) => {
      const host = await hostStoreOf(name).catch((error: unknown) => {
        console.warn(
          `[stores] the host's ${name} store could not be found or made, so no workspace reaches it: ${error instanceof Error ? error.message : String(error)}`
        );
      });
      if (!host) {
        return [];
      }
      if (refusedPlace(host)) {
        console.warn(
          `[stores] the host's ${name} store is at ${host}, at or above the home dir or inside CawCo's own folders or a credential store, so no workspace reaches it`
        );
        return [];
      }
      return [{ host, name, readOnly: name === "gradle" }];
    })
  );
  return found.flat();
};

/** Where a workspace's private dirs over the host's stores are: its layer dir's `stores/` (layer.ts `layerDir`). */
const storesDirOf = (id: string): string =>
  join(workspaceStateDir(id), "layer", "stores");

/** A store's folder name in {@link storesDirOf}: its path, made one name. */
const keyOf = (path: string): string =>
  new Bun.CryptoHasher("sha256").update(path).digest("hex").slice(0, 16);

/**
 * Linux: the stores of workspace `id`'s view, each at the host's own path,
 * and the overlays that lay over them: one per outermost store (the cache
 * home holds uv's cache), each with an upper and work dir of the
 * workspace's own, named by the store's path so a view mounted again takes
 * up the upper it had.
 */
export const viewStores = (
  id: string,
  stores: readonly HostStore[]
): { mounts: StoreMount[]; stores: WorkspaceStore[] } => ({
  stores: stores.map(({ host, name }) => ({ at: host, host, name })),
  mounts: outermost(
    stores.filter((store) => !store.readOnly).map((store) => store.host)
  ).map((at) => {
    const dir = join(storesDirOf(id), keyOf(at));
    return { at, upper: join(dir, "upper"), work: join(dir, "work") };
  }),
});

/** Writes workspace `id`'s record of its stores. */
export const writeStores = (
  id: string,
  stores: Omit<WorkspaceStores, "made">
): Promise<void> =>
  writeStateFile(
    workspaceStoresFile(id),
    `${JSON.stringify({ ...stores, made: Date.now() }, null, 2)}\n`
  );

/** Forgets workspace `id`'s record of its stores, once nothing lays over them. */
export const forgetStores = (id: string): Promise<void> =>
  rm(workspaceStoresFile(id), { force: true });

/**
 * macOS: workspace `id`'s own clones of the host's stores, made once, as
 * its boundary first starts: each an APFS clone (`cp -c -R`, clonefile(2):
 * "the cloned file dst shares its data blocks with the src file") in its
 * scratch dir, so a tool clones from it into the project as it does from
 * the host's, and nothing the workspace writes reaches the host's. A store
 * the host does not have yet is an empty folder of the workspace's own.
 * Gradle's cache is read in place, never cloned. How long each clone took
 * is said in the log.
 */
export const cloneStores = async (id: string): Promise<void> => {
  const root = join(workspaceScratchDir(id), "stores");
  const stores: WorkspaceStore[] = [];
  for (const store of await hostStores()) {
    if (store.readOnly) {
      stores.push({ at: store.host, host: store.host, name: store.name });
      continue;
    }
    const at = join(root, store.name);
    if (!(await there(at))) {
      await makeFolder(root);
      const started = Date.now();
      const cloned = await runLive(
        [systemProgram("cp"), "-c", "-R", store.host, at],
        { env: hostEnvironment() }
      );
      if (cloned.kind !== "answered" || cloned.value.code !== 0) {
        await rm(at, { recursive: true, force: true });
        await makeFolder(at);
        console.warn(
          `[stores] ${id}: the host's ${store.name} store at ${store.host} was not cloned (${cloned.kind === "answered" ? cloned.value.stderr.trim() || `cp exited ${cloned.value.code}` : "cp went quiet"}), so the workspace's own starts empty`
        );
      } else {
        console.info(
          `[stores] ${id}: cloned the host's ${store.name} store at ${store.host} in ${Date.now() - started} ms`
        );
      }
    }
    stores.push({ at, host: store.host, name: store.name });
  }
  await writeStores(id, { mounts: [], stores });
};

/**
 * The dirs of a store whose entries a workspace links to, so whose loss
 * leaves its links dangling: Bun's global store (`links/`) and its package
 * folders, uv's unpacked wheels (`archive-v0/`, which `UV_LINK_MODE=symlink`
 * links each file into), pnpm's global virtual store (`links/`), Yarn's zips
 * (`cache/`, which Plug'n'Play reads in place). The other stores' tools copy
 * from theirs, or fetch again what is gone.
 */
const LINKED_FROM: Partial<Record<StoreName, readonly string[]>> = {
  bun: ["", "links"],
  uv: ["archive-v0"],
  pnpm: ["links"],
  yarn: ["cache"],
};

/** The file that keeps what store `name` held as workspace `id`'s view mounted it. */
const seenFileOf = (id: string, name: StoreName): string =>
  join(storesDirOf(id), `seen-${name}`);

/** The entries of each of `store`'s {@link LINKED_FROM} dirs, as `<dir>/<name>` lines. */
const entriesOf = async (
  store: WorkspaceStore,
  dirs: readonly string[]
): Promise<string[]> => {
  const listed = await Promise.all(
    dirs.map(async (dir) =>
      (await readdir(join(store.host, dir)).catch(() => [])).map(
        (entry) => `${dir}/${entry}`
      )
    )
  );
  return listed.flat();
};

/** `<device> <inode>` of a store's own folder: a store removed and made again is another. */
const identityOf = async (path: string): Promise<string> => {
  const info = await lstat(path).catch(() => undefined);
  return info ? `${info.dev} ${info.ino}` : "";
};

/** Keeps what each linked-from store of workspace `id` holds now ({@link LINKED_FROM}): as its view mounts them. */
export const noteStoresSeen = async (
  id: string,
  stores: readonly WorkspaceStore[]
): Promise<void> => {
  await makeFolder(storesDirOf(id));
  await Promise.all(
    stores.flatMap((store) => {
      const dirs = LINKED_FROM[store.name];
      return dirs
        ? [
            (async () => {
              const lines = [
                await identityOf(store.host),
                ...(await entriesOf(store, dirs)),
              ];
              await writeStateFile(
                seenFileOf(id, store.name),
                `${lines.join("\n")}\n`
              );
            })(),
          ]
        : [];
    })
  );
};

/** What a host store lost since a view mounted it. */
export interface StoreLoss {
  /** It is no longer the folder it was: removed whole, and made again or not. */
  readonly cleared: boolean;
  /** How many of its linked-from entries are gone. */
  readonly gone: number;
  readonly store: WorkspaceStore;
}

/**
 * What each linked-from store of workspace `id`'s view lost on the host
 * since the view mounted it ({@link noteStoresSeen}): none when nothing it held
 * is gone. Entries the host added since count for nothing: a running view
 * links to them as they come.
 */
export const storesLost = async (
  id: string,
  stores: readonly WorkspaceStore[]
): Promise<StoreLoss[]> => {
  const lost = await Promise.all(
    stores.map(async (store): Promise<StoreLoss[]> => {
      const dirs = LINKED_FROM[store.name];
      const seen = dirs
        ? await readFile(seenFileOf(id, store.name), "utf8").catch(() => "")
        : "";
      const [identity = "", ...entries] = seen.split("\n").filter(Boolean);
      if (!(dirs && identity)) {
        return [];
      }
      const now = await identityOf(store.host);
      if (now !== identity) {
        return [{ cleared: true, gone: entries.length, store }];
      }
      const held = new Set(await entriesOf(store, dirs));
      const gone = entries.filter((entry) => !held.has(entry)).length;
      return gone > 0 ? [{ cleared: false, gone, store }] : [];
    })
  );
  return lost.flat();
};

/** A store's loss in a delegate's words. */
export const lossWords = (loss: StoreLoss): string =>
  loss.cleared
    ? `the host's ${loss.store.name} store (${loss.store.host}) was removed`
    : `${loss.gone} entr${loss.gone === 1 ? "y" : "ies"} of the host's ${loss.store.name} store (${loss.store.host}) ${loss.gone === 1 ? "was" : "were"} removed`;

/**
 * pnpm's global config turning its global virtual store on, with its store
 * `store` when there is one: what every workspace's config home holds
 * (boundary/package-managers.ts `writePnpmConfig`), and what the daemon's
 * fill of the host's pnpm store installs with (host-store-fill.ts), so both
 * make and link the same entries in `<store>/links/`. `yaml` for pnpm 11 and
 * later (`$XDG_CONFIG_HOME/pnpm/config.yaml`), `rc` for pnpm 10
 * (`$XDG_CONFIG_HOME/pnpm/rc`).
 */
export const pnpmGlobalConfig = (
  store: string | undefined
): { rc: string; yaml: string } => {
  const said =
    "# CawCo: pnpm's global virtual store, in the host's pnpm store, so this workspace's\n# installs link from it. A project's own setting overrides it.\n";
  return {
    yaml: `${said}${store ? `storeDir: ${JSON.stringify(store)}\n` : ""}enableGlobalVirtualStore: true\n`,
    rc: `${said}${store ? `store-dir=${store}\n` : ""}enable-global-virtual-store=true\n`,
  };
};
