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
 * (boundary-env.ts `workspaceStoreEnv`, boundary/package-managers.ts). The
 * version managers' roots are stores of the same kind, each found by its
 * own rule (version-managers.ts).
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

import { lstat, mkdir, readdir, realpath, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { makeJoin } from "@cawco/core/effect/join";
import { makeFolder } from "@cawco/core/folders";
import { credentialStores, hostCacheDir } from "@cawco/core/paths/host-policy";
import { cawcoHomeDir, xdgDataHome } from "@cawco/core/paths/roots";
import {
  workspaceScratchDir,
  workspaceStateDir,
  workspaceStoresFile,
} from "@cawco/core/paths/workspace";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { findProgram } from "@cawco/core/workspace-needs";
import type {
  HostStore,
  PackageStoreName,
  StoreMount,
  StoreName,
  WorkspaceStore,
  WorkspaceStores,
} from "@cawco/core/workspace-stores";
import { namedAndMore } from "@cawco/providers/names";
import { z } from "zod";
import { namesAt } from "./byte-names";
import { runPromiseExit } from "./daemon-runtime";
import { askedPath } from "./host-ask";
import { type KeptOut, keptOut } from "./kept-out";
import { removeTree } from "./remove-tree";
import { type CloneTree, withCloner } from "./tree-clone";
import { versionManagerStores } from "./version-managers";

/** Whether `path` is `root` or lies under it. */
const within = (path: string, root: string): boolean =>
  root === "/" || path === root || path.startsWith(`${root}/`);

/** `paths` with each one that lies under another of them gone. */
const outermost = (paths: readonly string[]): string[] =>
  [...new Set(paths)].filter(
    (path) => !paths.some((other) => other !== path && within(path, other))
  );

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

/** Each store a Linux workspace's view lays an overlay over, and Gradle's read in place. */
const LINUX_STORES: readonly PackageStoreName[] = [
  "cache",
  "bun",
  "uv",
  "uv-python",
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
 * cache home (macOS's own, `~/Library/Caches`, is every app's), no Maven
 * repository (Maven's settings beside it are the person's). Cargo's home is
 * cloned without the credentials that lie beside its registry
 * ({@link cloneStores}).
 */
const DARWIN_STORES: readonly PackageStoreName[] = [
  "bun",
  "uv",
  "uv-python",
  "npm",
  "pnpm",
  "yarn",
  "go",
  "cargo",
  "gradle",
];

/**
 * Where the host keeps package store `name`, made when its tool is here and
 * it is not (so a view has a lower layer to lay over); none when the host
 * has no such store. A version manager's root is found by its own rule
 * (version-managers.ts).
 */
const hostStoreOf = async (
  name: PackageStoreName
): Promise<string | undefined> => {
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
    case "uv-python":
      // Where `uv python install` puts a Python, `UV_PYTHON_INSTALL_DIR` or
      // `$XDG_DATA_HOME/uv/python` (docs.astral.sh/uv/reference/cli,
      // `uv python dir`): written through the workspace's overlay or clone,
      // so a Python the host lacks installs there.
      return made(await askedPath("uv", ["python", "dir"]));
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

/** `stores` but each whose place is refused ({@link refusedPlace}), which the log says. */
const allowedStores = (stores: readonly HostStore[]): HostStore[] =>
  stores.filter((store) => {
    if (!refusedPlace(store.host)) {
      return true;
    }
    console.warn(
      `[stores] the host's ${store.name} store is at ${store.host}, at or above the home dir or inside CawCo's own folders or a credential store, so no workspace reaches it`
    );
    return false;
  });

/**
 * The package stores this host has, each where the host keeps it, asked of
 * each tool now: what the daemon fills from each landed lockfile
 * (host-store-fill.ts).
 */
export const packageStores = async (): Promise<HostStore[]> => {
  const names = process.platform === "darwin" ? DARWIN_STORES : LINUX_STORES;
  const found = await Promise.all(
    names.map(async (name): Promise<HostStore[]> => {
      const host = await hostStoreOf(name).catch((error: unknown) => {
        console.warn(
          `[stores] the host's ${name} store could not be found or made, so no workspace reaches it: ${error instanceof Error ? error.message : String(error)}`
        );
      });
      return host ? [{ host, name, readOnly: name === "gradle" }] : [];
    })
  );
  return allowedStores(found.flat());
};

/**
 * Every store this host has for its workspaces: its package stores
 * ({@link packageStores}) and its version managers' roots
 * (version-managers.ts `versionManagerStores`).
 */
export const hostStores = async (): Promise<HostStore[]> => {
  const [packages, managers] = await Promise.all([
    packageStores(),
    versionManagerStores().catch((error: unknown) => {
      console.warn(
        `[stores] the host's version managers could not be found, so no workspace reaches them: ${error instanceof Error ? error.message : String(error)}`
      );
      return [];
    }),
  ]);
  return [...packages, ...allowedStores(managers)];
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

/** Where a clone of a store is made, beside where it goes: a rename puts it there once it is whole, so what stands at a clone's own path is never part of one. */
const CLONING = ".cawco-cloning-";

/** Workspace `id`'s clone of the host's `store` made at `at`, by `clone`; an empty folder of its own where none can be. */
const cloneStore = async (
  id: string,
  store: HostStore,
  at: string,
  { clone, kept }: { clone: CloneTree; kept: KeptOut }
): Promise<void> => {
  const started = Date.now();
  const making = `${at}${CLONING}${started}`;
  const said = await clone({
    copies: false,
    from: await realpath(store.host),
    into: making,
    kept,
    // What its other files name is cloned after them: a tool writes a
    // package whole before it writes what names it.
    last: LINKED_FROM[store.name] ?? [],
  });
  if (said.unclonable) {
    await rm(making, { recursive: true, force: true });
    await makeFolder(at);
    console.warn(
      `[stores] ${id}: the host's ${store.name} store at ${store.host} is on a disk that can't clone it here, so the workspace's own starts empty`
    );
    return;
  }
  // A folder its owner may not write is renamed all the same: its parent stays.
  await rename(making, at);
  console.info(
    `[stores] ${id}: cloned the host's ${store.name} store at ${store.host} in ${Date.now() - started} ms, in ${said.calls} part(s), the longest ${Math.round(said.slowestMs)} ms${said.refused.length > 0 ? `; ${said.refused.length} of its entries could not be read, so its tool fetches them (${namedAndMore(said.refused)})` : ""}`
  );
};

/** Each workspace's stores being cloned: once, however many ask. */
const cloning = makeJoin<string, void>();
/** What ends each of those. */
const letGo = new Map<string, AbortController>();

/**
 * macOS: workspace `id`'s own clones of the host's stores, made once: each
 * an APFS clone (clonefile(2): "the cloned file dst shares its data blocks
 * with the src file") in its scratch dir, so a tool clones from it into the
 * project as it does from the host's, and nothing the workspace writes
 * reaches the host's. On a thread of its own and in small parts
 * (tree-clone.ts), with what no copy may hold left out from the start
 * (kept-out.ts: the credentials beside Cargo's registry), as the clone lies
 * where the workspace reads. A store the host does not have yet, or on a
 * disk that can't be cloned from, is an empty folder of the workspace's own,
 * which its tool fills. Gradle's cache is read in place, never cloned. How
 * long each clone took is said in the log. Begun with a workspace's cut
 * (workspace.ts) and waited for as its boundary starts; a second ask shares
 * the first.
 */
export const cloneStores = (id: string): Promise<void> =>
  cloning.runPromise(id, async () => {
    const end = new AbortController();
    letGo.set(id, end);
    try {
      const root = join(workspaceScratchDir(id), "stores");
      const stores: WorkspaceStore[] = [];
      await makeFolder(root);
      // What a clone cut short left, which nothing reads.
      for (const name of await readdir(root)) {
        if (name.includes(CLONING)) {
          removeTree(join(root, name)).catch((error: unknown) =>
            console.warn(
              `[stores] ${id}: what a clone cut short left was not removed: ${error instanceof Error ? error.message : String(error)}`
            )
          );
        }
      }
      const kept = await keptOut();
      await withCloner(async (clone) => {
        for (const store of await hostStores()) {
          const at = store.readOnly ? store.host : join(root, store.name);
          if (!(store.readOnly || (await there(at)))) {
            await cloneStore(id, store, at, { clone, kept });
          }
          stores.push({ at, host: store.host, name: store.name });
        }
      }, end.signal);
      await writeStores(id, { mounts: [], stores });
    } finally {
      letGo.delete(id);
    }
  });

/** Whether workspace `id`'s stores are being cloned now. */
export const storesCloning = (id: string): boolean => cloning.isRunning(id);

/** Waits for the clones of workspace `id`'s stores being made now, however they end. */
export const storesCloned = async (id: string): Promise<void> => {
  // Its exit, as a promise's rejection is a defect to the join, not a failure.
  await runPromiseExit(cloning.peek(id));
};

/** Workspace `id`'s clones ended, before the folder they are made in goes: nothing is written there after. */
export const endStores = async (id: string): Promise<void> => {
  letGo.get(id)?.abort();
  await storesCloned(id);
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

/** The file that keeps what store `name` held as workspace `id`'s view mounted it ({@link SeenSchema}). */
const seenFileOf = (id: string, name: StoreName): string =>
  join(storesDirOf(id), `seen-${name}.json`);

/** A store's own folder ({@link identityOf}) and what it held ({@link entriesOf}). */
const SeenSchema = z.object({
  entries: z.array(z.string()),
  identity: z.string(),
});

/** The entries of each of `store`'s {@link LINKED_FROM} dirs, as `<dir>/<name>`. */
const entriesOf = async (
  store: WorkspaceStore,
  dirs: readonly string[]
): Promise<string[]> => {
  const listed = await Promise.all(
    dirs.map(async (dir) =>
      (await namesAt(join(store.host, dir)).catch(() => [])).map(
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
              await writeStateFile(
                seenFileOf(id, store.name),
                JSON.stringify({
                  entries: await entriesOf(store, dirs),
                  identity: await identityOf(store.host),
                } satisfies z.infer<typeof SeenSchema>)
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
        ? await readRecord(seenFileOf(id, store.name), SeenSchema)
        : undefined;
      if (!(dirs && seen?.identity)) {
        return [];
      }
      const { entries, identity } = seen;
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
