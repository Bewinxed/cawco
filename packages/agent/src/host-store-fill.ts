/**
 * The host's package stores, filled by the daemon from each lockfile a
 * workspace installs from, so every entry a workspace's install links to is
 * on the host (host-stores.ts).
 *
 * THE RULE: a clone's `node_modules`, its uv environment and its pnpm links
 * resolve the same on the host as inside its view. A workspace's view lays
 * an overlay over each host store, and the store is read-only to it, so an
 * entry the store lacks is made in the workspace's own upper, where the
 * host never sees it: on 2026-12-01, after an agent restart, a stage's
 * `bun install --frozen-lockfile` in a view linked 1,617 of a clone's 1,681
 * `node_modules/.bun` entries to `~/.bun/install/cache/links/` entries only
 * its upper held, and the agent's stage check on the host refused ("Vite
 * isn't installed"). So the daemon writes every such entry into the host
 * store itself, fetched from the registry by the lockfile with every install
 * script off, never copied out of a workspace's upper; the view's install
 * then links to entries the host already holds and writes nothing of its
 * own. What each tool's fill runs, as its docs give it:
 *
 * - Bun: `BUN_INSTALL_GLOBAL_STORE=1 bun install --frozen-lockfile
 *   --linker=isolated --ignore-scripts --cache-dir=<store>`. The global store
 *   is "off by default" and only "applies to the isolated linker"; its
 *   entries are `<cache>/links/<storepath>-<entry hash>`, the hash over "the
 *   package's own store path and tarball integrity, plus the hash of every
 *   dependency it links to" and the peers the project's `@types` decide
 *   (bun.com/docs/pm/global-store), so the fill installs the very manifests
 *   the clone has (each workspace member's, from `bun.lock`'s `workspaces`),
 *   and with the Bun the person runs and workspaces find on the same PATH:
 *   the hash "also covers a version number of the entry layout". What Bun
 *   keeps project-local (a patched or trusted package, a `workspace:` one)
 *   lives in the clone itself, which the host reads as it is.
 * - pnpm: `pnpm install --frozen-lockfile --ignore-scripts` with the global
 *   virtual store on and the host's store, the config every workspace gets
 *   (host-stores.ts `pnpmGlobalConfig`): pnpm makes `<store-path>/links/`
 *   at an install ("Each project's `node_modules` contains only symlinks
 *   pointing into this shared location", pnpm.io/global-virtual-store),
 *   which `pnpm fetch` does not, as it only fills the content-addressable
 *   store.
 * - uv: `uv sync --frozen --no-install-workspace --all-groups --all-extras
 *   --no-build --link-mode=symlink --cache-dir=<store>` into a throwaway
 *   environment: uv has no command that only fetches, and a sync unpacks
 *   each wheel into the cache's `archive-v0/`, which a workspace's
 *   environment links each file into (`UV_LINK_MODE=symlink`). `--no-build`
 *   keeps every build script off; a lockfile with a package that has no
 *   wheel is not filled, and says so.
 *
 * npm, pip and Bun's hoisted linker copy files into the project, so they
 * need no fill.
 *
 * The files a fill installs from are copied into a folder of the daemon's
 * own that goes once the install ends: the lockfile, each manifest it names,
 * the tool's config at the root, the patches the root manifest names, and
 * every local package a manifest or the lockfile names (a `file:` or
 * `link:` tarball or folder, a uv `path` or `directory` source), each
 * inside the source's root.
 * From the repository's object pool (object-pool.ts) for what has landed;
 * from a workspace's clone or place for what it installs now, each file
 * read only as a regular file under it, through no link. The registry each
 * package comes from is the lockfile's: Bun names each cache folder by name,
 * version and registry host (src/install/PackageManager/
 * PackageManagerDirectories.rs at bun-v1.4.5), uv and pnpm by content hash,
 * so a package from another registry never takes a default registry
 * package's place. A set of files filled already into the same store is
 * not installed again.
 *
 * Moments that fill: before every install the daemon runs in a view
 * (stage-install.ts); when a live workspace's lockfile changes
 * (lockfile-watch.ts); at a cut, from the remote's default branch; after a
 * landing's push, from its base (core `CommandRun.landsOn`); and as the
 * agent starts, from each pool's default branch. One fill runs at a time on
 * the machine. Each says what it did in the log; one that fails leaves the
 * store as it was.
 */

import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, normalize } from "node:path";
import { INSTALL_SETTINGS } from "@cawco/core/deps";
import { makeLock } from "@cawco/core/keyed-lock";
import { CreateRecordSchema } from "@cawco/core/object-pool";
import {
  objectPoolsDir,
  workspaceCreateFile,
} from "@cawco/core/paths/workspace";
import { runLive } from "@cawco/core/run-captured";
import { SAFE_GIT_ENV, safeGitArgv } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { findProgram } from "@cawco/core/workspace-needs";
import type { HostStore, StoreName } from "@cawco/core/workspace-stores";
import { z } from "zod";
import { landedAt, trustFetched } from "./default-branch";
import { hubGitEnv, isHubRemote } from "./git/hub-remote";
import { gitLive } from "./git/run";
import { packageStores, pnpmGlobalConfig } from "./host-stores";
import { fetchIntoPool, poolGitEnv } from "./object-pool";
import { trustOf } from "./pool-trust";
import { removeTree } from "./remove-tree";

/** The tools whose installs link into their store, so whose store a fill fills. */
type FilledTool = Extract<StoreName, "bun" | "pnpm" | "uv">;

/** Each filled tool's lockfile, by which a folder says it installs with it. */
const LOCKFILE: Readonly<Record<FilledTool, string>> = {
  bun: "bun.lock",
  pnpm: "pnpm-lock.yaml",
  uv: "uv.lock",
};

/** The lockfiles a live workspace's change of is filled from (lockfile-watch.ts). */
export const FILLED_LOCKFILES: readonly string[] = Object.values(LOCKFILE);

/** Each tool's config at the root that its install reads besides the lockfile and manifests. */
const ROOT_CONFIG: Readonly<Record<FilledTool, readonly string[]>> = {
  bun: ["package.json", ...INSTALL_SETTINGS.bun],
  pnpm: ["package.json", ...INSTALL_SETTINGS.pnpm],
  uv: ["pyproject.toml", "uv.toml", ".python-version"],
};

/** The record of what was filled: `<tool> <files' hash> <store's identity>` each. */
const FILLED_FILE = join(homedir(), ".cawco", "host-store-filled.json");
const FilledSchema = z.object({ filled: z.array(z.string()) });

/** A branch's name as a fill takes it into a refspec: no option, no glob, no `..`. */
const BRANCH = /^[A-Za-z0-9_][A-Za-z0-9._/-]*$/u;

/** One fill at a time on this machine. */
const filling = makeLock();

/**
 * A fill's source, read by path from its root: `read` gives a file's bytes,
 * none when it has no file there; `list` gives the files under a folder of
 * it, by path from the root, none when it has no folder there.
 */
interface Source {
  readonly list: (dir: string) => Promise<string[]>;
  readonly read: (path: string) => Promise<Buffer | undefined>;
}

/** A path's leading `./`, which names nothing. */
const LEADING_DOT = /^\.\//u;

/** A path relative to a source's root, inside it: no `..`, not absolute. */
const insidePath = (path: string): string | undefined => {
  const plain = normalize(path).replace(LEADING_DOT, "");
  return plain &&
    plain !== "." &&
    !isAbsolute(plain) &&
    !plain.split("/").includes("..")
    ? plain
    : undefined;
};

/** The folders a local package's copy leaves out: what its own install and git make, never what an install reads. */
const NOT_COPIED: ReadonlySet<string> = new Set(["node_modules", ".git"]);

/**
 * Whether `rel` under `root` is reached through no link: each name on the
 * way, and itself, a folder or file of the root's own, so nothing a
 * workspace planted leads the daemon out of its folder. Answers what is at
 * `rel` when it is.
 */
const ownEntry = async (
  root: string,
  rel: string
): Promise<Awaited<ReturnType<typeof lstat>> | undefined> => {
  let at = root;
  let info: Awaited<ReturnType<typeof lstat>> | undefined;
  for (const part of rel.split("/")) {
    at = join(at, part);
    info = await lstat(at).catch(() => undefined);
    if (!info || info.isSymbolicLink()) {
      return;
    }
  }
  return info;
};

/**
 * A folder as a fill reads it: a regular file at a path under `root`, and
 * the regular files under a folder there, each reached through no link
 * ({@link ownEntry}); a link inside a listed folder is passed over.
 */
const folderSource = (root: string): Source => ({
  read: async (path) => {
    const rel = insidePath(path);
    const info = rel ? await ownEntry(root, rel) : undefined;
    return rel && info?.isFile() ? await readFile(join(root, rel)) : undefined;
  },
  list: async (dir) => {
    const rel = insidePath(dir);
    if (!(rel && (await ownEntry(root, rel))?.isDirectory())) {
      return [];
    }
    const walk = async (at: string): Promise<string[]> => {
      const entries = await readdir(join(root, at), {
        withFileTypes: true,
      }).catch(() => []);
      const found = await Promise.all(
        entries.map((entry) => {
          const path = `${at}/${entry.name}`;
          if (entry.isFile()) {
            return Promise.resolve([path]);
          }
          return entry.isDirectory() && !NOT_COPIED.has(entry.name)
            ? walk(path)
            : Promise.resolve([]);
        })
      );
      return found.flat();
    };
    return walk(rel);
  },
});

/**
 * A pool's files at commit `commit`, as git holds them: a blob's bytes
 * untrimmed (a frozen install compares the lockfile it would write with the
 * one it read; a tarball is binary), and the blobs under a tree.
 */
const poolSource = (pool: string, commit: string): Source => {
  const env = { ...poolGitEnv(hostEnvironment()), ...SAFE_GIT_ENV };
  return {
    read: async (path) => {
      const rel = insidePath(path);
      if (!rel) {
        return;
      }
      const shown = Bun.spawn(
        safeGitArgv(["-C", pool, "cat-file", "blob", `${commit}:${rel}`]),
        { env, stdin: "ignore", stdout: "pipe", stderr: "ignore" }
      );
      const [bytes, code] = await Promise.all([
        new Response(shown.stdout).arrayBuffer(),
        shown.exited,
      ]);
      return code === 0 ? Buffer.from(bytes) : undefined;
    },
    list: async (dir) => {
      const rel = insidePath(dir);
      if (!rel) {
        return [];
      }
      const listed = await gitLive(poolGitEnv(hostEnvironment()))(
        pool,
        "ls-tree",
        "-r",
        "-z",
        "--name-only",
        commit,
        "--",
        rel
      ).catch(() => "");
      return listed
        .split("\0")
        .filter(
          (path) =>
            path && !path.split("/").some((part) => NOT_COPIED.has(part))
        );
    },
  };
};

const BunLockSchema = z.object({
  workspaces: z.record(z.string(), z.unknown()).optional(),
});
const PatchesSchema = z.object({
  patchedDependencies: z.record(z.string(), z.string()).optional(),
  pnpm: z
    .object({
      patchedDependencies: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
});
const PnpmLockSchema = z.object({
  importers: z.record(z.string(), z.unknown()).optional(),
});
const PnpmWorkspaceSchema = z.object({
  patchedDependencies: z.record(z.string(), z.string()).optional(),
});
const UvLockSchema = z.object({
  package: z
    .array(
      z.object({
        source: z
          .object({
            directory: z.string().optional(),
            editable: z.string().optional(),
            path: z.string().optional(),
            virtual: z.string().optional(),
          })
          .optional(),
      })
    )
    .optional(),
});

/** `text` parsed as `parse` reads it, through `schema`; none when it does not parse. */
const parsed = <T>(
  text: Buffer | undefined,
  parse: (text: string) => unknown,
  schema: z.ZodType<T>
): T | undefined => {
  if (!text) {
    return;
  }
  try {
    return schema.parse(parse(text.toString("utf8")));
  } catch {
    // Not one its tool reads either: it names no file.
    return undefined;
  }
};

/** A member's manifest by its folder from the root: the root's own for `.` or none. */
const memberFile = (dir: string, manifest: string): string =>
  dir === "" || dir === "." ? manifest : `${dir}/${manifest}`;

/**
 * The files `tool`'s lockfile and root config name beyond themselves: Bun's
 * workspace members, pnpm's importers and its workspace's patches, uv's
 * workspace members and path sources, by path from the root.
 */
const namedBy = (
  tool: FilledTool,
  files: ReadonlyMap<string, Buffer>
): string[] => {
  const lock = files.get(LOCKFILE[tool]);
  switch (tool) {
    case "bun":
      return Object.keys(
        parsed(lock, Bun.JSONC.parse, BunLockSchema)?.workspaces ?? {}
      ).map((dir) => memberFile(dir, "package.json"));
    case "pnpm":
      return [
        ...Object.keys(
          parsed(lock, Bun.YAML.parse, PnpmLockSchema)?.importers ?? {}
        ).map((dir) => memberFile(dir, "package.json")),
        ...Object.values(
          parsed(
            files.get("pnpm-workspace.yaml"),
            Bun.YAML.parse,
            PnpmWorkspaceSchema
          )?.patchedDependencies ?? {}
        ),
      ];
    case "uv":
      return (
        parsed(lock, Bun.TOML.parse, UvLockSchema)?.package ?? []
      ).flatMap(({ source }) => {
        const dir = source?.editable ?? source?.virtual ?? source?.directory;
        return dir === undefined ? [] : [memberFile(dir, "pyproject.toml")];
      });
  }
};

/** The patches a root `package.json` names, Bun's and pnpm's. */
const patchesOf = (files: ReadonlyMap<string, Buffer>): string[] => {
  const root = parsed(files.get("package.json"), JSON.parse, PatchesSchema);
  return [
    ...Object.values(root?.patchedDependencies ?? {}),
    ...Object.values(root?.pnpm?.patchedDependencies ?? {}),
  ];
};

/** The dependency fields of a `package.json`, Bun's and pnpm's alike. */
const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;
const ManifestDepsSchema = z.object(
  Object.fromEntries(
    DEPENDENCY_FIELDS.map((field) => [
      field,
      z.record(z.string(), z.string()).optional(),
    ])
  ) as Record<
    (typeof DEPENDENCY_FIELDS)[number],
    z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>
  >
);

/** A local package's spec: a tarball or folder by its path from the manifest naming it. */
const LOCAL_SPEC = /^(?:file|link):(.+)$/u;

/**
 * The local packages a `package.json` at `manifest` names (`file:` and
 * `link:` tarballs and folders, Bun's and pnpm's), by path from the
 * source's root; one outside the root is none.
 */
const localsOf = (manifest: string, text: Buffer): string[] => {
  const deps = parsed(text, JSON.parse, ManifestDepsSchema);
  return DEPENDENCY_FIELDS.flatMap((field) =>
    Object.values(deps?.[field] ?? {}).flatMap((spec) => {
      const path = LOCAL_SPEC.exec(spec)?.[1];
      const rel = path ? insidePath(join(dirname(manifest), path)) : undefined;
      return rel ? [rel] : [];
    })
  );
};

/** uv's local sources whole: a wheel, an archive or a folder by its path from the root (`path`, `directory`). */
const uvLocalsOf = (files: ReadonlyMap<string, Buffer>): string[] =>
  (
    parsed(files.get(LOCKFILE.uv), Bun.TOML.parse, UvLockSchema)?.package ?? []
  ).flatMap(({ source }) => {
    const path = source?.path ?? source?.directory;
    const rel = path === undefined ? undefined : insidePath(path);
    return rel ? [rel] : [];
  });

/**
 * Every file `tool`'s install reads from a source, by path from its root:
 * its lockfile, its config at the root, each manifest the lockfile names
 * ({@link namedBy}), the patches the root's manifests name, and every local
 * package a manifest or the lockfile names, a tarball's file or a folder's
 * files ({@link localsOf}, {@link uvLocalsOf}), a local folder's own
 * manifest looked through in turn. None when the source has no such
 * lockfile.
 */
const filesOf = async (
  tool: FilledTool,
  source: Source
): Promise<Map<string, Buffer> | undefined> => {
  const lock = await source.read(LOCKFILE[tool]);
  if (!lock) {
    return;
  }
  const files = new Map<string, Buffer>([[LOCKFILE[tool], lock]]);
  const take = async (paths: readonly string[]) => {
    for (const path of paths) {
      const rel = insidePath(path);
      const text = rel && !files.has(rel) ? await source.read(rel) : undefined;
      if (rel && text) {
        files.set(rel, text);
      }
    }
  };
  /** A local package whole: its file, or each file under its folder. */
  const takeLocal = async (path: string) => {
    if (files.has(path)) {
      return;
    }
    const text = await source.read(path);
    await (text ? take([path]) : take(await source.list(path)));
  };
  await take(ROOT_CONFIG[tool]);
  await take(namedBy(tool, files));
  await take(patchesOf(files));
  if (tool === "uv") {
    for (const path of uvLocalsOf(files)) {
      await takeLocal(path);
    }
    return files;
  }
  // Each manifest's local packages, and theirs in turn, until none is new.
  const looked = new Set<string>();
  for (;;) {
    const manifests = [...files.keys()].filter(
      (path) =>
        (path === "package.json" || path.endsWith("/package.json")) &&
        !looked.has(path)
    );
    if (manifests.length === 0) {
      return files;
    }
    for (const manifest of manifests) {
      looked.add(manifest);
      for (const path of localsOf(
        manifest,
        files.get(manifest) ?? Buffer.alloc(0)
      )) {
        await takeLocal(path);
      }
    }
  }
};

/** The hash of a fill's files: what it installs from, whichever source gave them. */
const hashOf = (
  tool: FilledTool,
  files: ReadonlyMap<string, Buffer>
): string => {
  const hash = new Bun.CryptoHasher("sha256").update(tool);
  for (const path of [...files.keys()].sort()) {
    hash
      .update("\0")
      .update(path)
      .update("\0")
      .update(files.get(path) ?? "");
  }
  return hash.digest("hex");
};

/** `<device> <inode>` of a store's own folder: a store removed and made again is another, and is filled again. */
const identityOf = async (store: HostStore): Promise<string | undefined> => {
  const info = await lstat(store.host).catch(() => undefined);
  return info ? `${info.dev} ${info.ino}` : undefined;
};

/** The install that fills `store` from the files in `tree`, with its environment; none when the host lacks the tool. */
const fillCommand = async (
  tool: FilledTool,
  store: HostStore,
  dir: string
): Promise<{ argv: string[]; env: Record<string, string> } | undefined> => {
  const program = findProgram(tool);
  if (!program) {
    return;
  }
  switch (tool) {
    case "bun":
      return {
        argv: [
          program,
          "install",
          "--frozen-lockfile",
          "--linker=isolated",
          "--ignore-scripts",
          `--cache-dir=${store.host}`,
        ],
        env: { ...hostEnvironment(), BUN_INSTALL_GLOBAL_STORE: "1" },
      };
    case "pnpm": {
      const config = join(dir, "config");
      await mkdir(join(config, "pnpm"), { recursive: true });
      const said = pnpmGlobalConfig(store.host, true);
      await writeFile(join(config, "pnpm", "config.yaml"), said.yaml);
      await writeFile(join(config, "pnpm", "rc"), said.rc);
      return {
        argv: [program, "install", "--frozen-lockfile", "--ignore-scripts"],
        env: { ...hostEnvironment(), XDG_CONFIG_HOME: config, CI: "1" },
      };
    }
    case "uv":
      return {
        argv: [
          program,
          "sync",
          "--frozen",
          "--no-install-workspace",
          "--all-groups",
          "--all-extras",
          "--no-build",
          "--link-mode=symlink",
          `--cache-dir=${store.host}`,
        ],
        env: {
          ...hostEnvironment(),
          UV_PROJECT_ENVIRONMENT: join(dir, "venv"),
        },
      };
  }
};

/**
 * The host's `tool` store filled from `files`, read from `from` (named in
 * the log), unless the host has no such tool or store, or these files were
 * filled into this store already. Run in {@link filling}'s turn.
 */
const fillTool = async (
  tool: FilledTool,
  files: ReadonlyMap<string, Buffer>,
  stores: readonly HostStore[],
  from: string
): Promise<void> => {
  const store = stores.find((one) => one.name === tool);
  const identity = store ? await identityOf(store) : undefined;
  if (!(store && identity)) {
    return;
  }
  const key = `${tool} ${hashOf(tool, files)} ${identity}`;
  const record = (await readRecord(FILLED_FILE, FilledSchema).catch(
    () => undefined
  )) ?? { filled: [] };
  if (record.filled.includes(key)) {
    return;
  }
  const dir = await mkdtemp(join(tmpdir(), `cawco-${tool}-fill-`));
  const started = Date.now();
  try {
    const tree = join(dir, "tree");
    for (const [path, text] of files) {
      await mkdir(dirname(join(tree, path)), { recursive: true });
      await writeFile(join(tree, path), text);
    }
    const command = await fillCommand(tool, store, dir);
    if (!command) {
      return;
    }
    const ran = await runLive(command.argv, {
      cwd: tree,
      env: command.env,
      keep: "tail",
    });
    if (ran.kind !== "answered" || ran.value.code !== 0) {
      console.warn(
        `[stores] the host's ${tool} store was not filled from ${from}: ${ran.kind === "answered" ? ran.value.stderr.trim() || `${tool} exited ${ran.value.code}` : `${tool} went quiet`}`
      );
      return;
    }
    const now = (await readRecord(FILLED_FILE, FilledSchema).catch(
      () => undefined
    )) ?? { filled: [] };
    await writeStateFile(
      FILLED_FILE,
      `${JSON.stringify({ filled: [...now.filled, key] })}\n`
    );
    console.info(
      `[stores] filled the host's ${tool} store from ${from} in ${Date.now() - started} ms`
    );
  } finally {
    await removeTree(dir);
  }
};

/** Every tool's store filled from what `source` gives ({@link fillTool}), each tool whose lockfile it has. */
const fillFrom = (source: Source, from: string): Promise<void> =>
  filling.run(async () => {
    const tools = (Object.keys(LOCKFILE) as FilledTool[]).filter(
      (tool) => findProgram(tool) !== undefined
    );
    const found = await Promise.all(
      tools.map(async (tool) => [tool, await filesOf(tool, source)] as const)
    );
    const present = found.filter(
      (each): each is readonly [FilledTool, Map<string, Buffer>] =>
        each[1] !== undefined
    );
    if (present.length === 0) {
      return;
    }
    const stores = await packageStores();
    for (const [tool, files] of present) {
      await fillTool(tool, files, stores, from);
    }
  });

/**
 * The host's stores filled from the lockfiles in folder `dir` on this
 * host: a workspace's clone or place, or a project folder in one, as it
 * stands now (a lockfile a session's `bun add` changed included). Run before
 * every install the daemon starts in a view, and when a live workspace's
 * lockfile changes.
 */
export const fillFromFolder = (dir: string): Promise<void> =>
  fillFrom(folderSource(dir), dir);

/**
 * The host's stores filled from the lockfiles at `ref` in pool `pool` (a
 * remote-tracking ref, `refs/remotes/origin/<branch>` or `…/HEAD`): what has
 * landed there and is trusted (default-branch.ts `landedAt`). Nothing when
 * the ref is not there.
 */
export const fillFromPool = async (
  pool: string,
  ref: string
): Promise<void> => {
  const commit = await landedAt(pool, ref);
  if (commit) {
    await fillFrom(
      poolSource(pool, commit),
      `${pool} ${ref} at ${commit.slice(0, 12)}`
    );
    for (const hear of hearers) {
      hear(pool);
    }
  }
};

const hearers = new Set<(pool: string) => void>();

/** `hear` told of each pool a branch came into, once the stores hold what that branch installs; the answer stops telling it. */
export const onPoolFilled = (hear: (pool: string) => void): (() => void) => {
  hearers.add(hear);
  return () => {
    hearers.delete(hear);
  };
};

/**
 * Each object pool's default branch filled from ({@link fillFromPool}), as
 * the agent starts: every repository a workspace was cut from on this
 * machine, so a host store that was never filled, or was cleared, is whole
 * before a workspace's first install.
 */
export const fillEveryPool = async (): Promise<void> => {
  const pools = await readdir(objectPoolsDir()).catch(() => [] as string[]);
  for (const name of pools.filter((one) => one.endsWith(".git"))) {
    await fillFromPool(
      join(objectPoolsDir(), name),
      "refs/remotes/origin/HEAD"
    ).catch((error: unknown) =>
      console.warn(
        `[stores] the host's stores were not filled from pool ${name}: ${error instanceof Error ? error.message : String(error)}`
      )
    );
  }
};

/**
 * The host's stores filled from branch `branch` of workspace `ref`'s origin,
 * once a landing's push there has run ({@link fillFromPool}): the branch
 * fetched from the remote into the pool the clone borrows from, with this
 * host's credential, then filled from. Nothing for a workspace that borrows
 * from no pool (a place, a folder's layer).
 */
export const fillLanded = async (
  ref: WorkspaceRef,
  branch: string
): Promise<void> => {
  if (!BRANCH.test(branch) || branch.includes("..")) {
    throw new Error(`"${branch}" is no branch name`);
  }
  const record = await readRecord(
    workspaceCreateFile(ref.id),
    CreateRecordSchema
  ).catch(() => undefined);
  const { origin, pool } = record ?? {};
  if (!(origin && pool)) {
    return;
  }
  const env = isHubRemote(origin) ? hubGitEnv(origin) : hostEnvironment();
  const there = await fetchIntoPool(
    pool,
    [`+refs/heads/${branch}:refs/remotes/origin/${branch}`],
    gitLive(poolGitEnv(env))
  );
  if (there) {
    if ((await trustOf(pool))?.branch === branch) {
      await trustFetched(pool, origin, branch);
    }
    await fillFromPool(pool, `refs/remotes/origin/${branch}`);
  }
};
