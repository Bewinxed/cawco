/**
 * The plugins of a workspace's Claude Code session whose hooks may change a
 * call: the person's, wherever Claude Code has them from, and the fleet's.
 *
 * Claude Code runs a plugin's hooks as the plugin's files and its
 * marketplace's entry hold them. So each such plugin is copied, and the hooks
 * in the copy run behind CawCo's guard (../fleet-hook-guard.ts). The sessions
 * of a config dir share the copies ({@link PluginSet}), which are kept by what
 * they hold, where every workspace reads and none writes. What is a session's
 * own, its judge above all, is in no copy: the guard finds it by the session's
 * plugins root ({@link makeRoot}).
 *
 * - One of a marketplace is found in that root
 *   (`CLAUDE_CODE_PLUGIN_CACHE_DIR`, "Find plugins on disk",
 *   code.claude.com/docs/en/plugins/loading), which is laid out as the
 *   person's is and linked to it for all else. It is the same plugin there by
 *   the same id, with its settings, its secrets and its data.
 * - One synced from claude.ai is read from no such root, and the fleet's are
 *   in none: each is handed on the command line, where it is loaded in place
 *   of a synced one of its name ("Name conflicts", same page). Its id there
 *   is another, which the person's settings for it and its data are given
 *   under; its secrets can't be.
 *
 * Which plugins a session loads is asked of Claude Code itself (`claude
 * plugin list --json`), under the session's own settings and lock, and asked
 * again only once something it answers by has changed ({@link stampOf}). One that
 * can't be copied so is turned off in the session, and named: core
 * `PluginLeftOut` says why. So is any whose hook Claude Code says it runs
 * unguarded once it has started (claude.ts `#leaveOutUnguarded`).
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import {
  cp,
  lstat,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { projectClaudeRelative } from "@cawco/core/claude-dirs";
import { detach } from "@cawco/core/detach";
import { makeFolder } from "@cawco/core/folders";
import { isRecord } from "@cawco/core/is-record";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { fleetHooksDir } from "@cawco/core/paths/fleet";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { runLive } from "@cawco/core/run-captured";
import { writeStateFile } from "@cawco/core/state-file";
import { HOUR_MS } from "@cawco/core/time";
import type { PluginLeftOut } from "@cawco/core/words/session-rules";
import { z } from "zod";
import {
  everyLaunchPlugins,
  readLaunchPlugins,
  writeLaunchPlugins,
  writeLaunchPost,
} from "../claude-launch-files";
import {
  CHANGES_CALLS,
  SESSION_WALLS,
  type SessionWalls,
  SHARED,
  sessionPluginsRoot,
} from "../fleet-hook-guard";
import {
  type HooksLock,
  hooksOf,
  judgedHooks,
  type LockedSession,
  type PostLimits,
  pluginConfigs,
  postLimits,
  settingsOver,
} from "./claude-hooks-lock";

type Settings = Readonly<Record<string, unknown>>;

const PluginLeftOutSchema = z.object({
  id: z.string(),
  why: z.enum(["late", "module", "secret", "uncopied"]),
});

const SwapSchema = z.object({
  /** The person's settings for each copy handed on the command line, by the copy's id. */
  configs: z.record(z.string(), z.unknown()),
  /** The folder of each copy. */
  copies: z.array(z.string()),
  /** What doesn't run in it: a plugin, or of one with `module`, that alone. */
  left: z.array(PluginLeftOutSchema),
  /** The ids of the plugins turned off. */
  off: z.array(z.string()),
  /** The session's own plugins root; none where no plugin is copied. */
  root: z.string().optional(),
  /** The ids of those that run with no guard before their hooks: an administrator's settings keep them on. */
  unjudged: z.array(z.string()).default([]),
});

/** What became of a session's plugins as it was launched. */
export type PluginSwap = Readonly<z.infer<typeof SwapSchema>>;

/** That of a session none was copied for or left out of. */
export const NO_SWAP: PluginSwap = {
  configs: {},
  copies: [],
  left: [],
  off: [],
  unjudged: [],
};

/** What became of the plugins of instance `instanceId`, as its launch kept it. */
export const swapOf = (instanceId: string): PluginSwap => {
  const kept = readLaunchPlugins(instanceId);
  return kept === undefined ? NO_SWAP : SwapSchema.parse(JSON.parse(kept));
};

/** `swap` with the plugins `ids` turned off too, kept for instance `instanceId`. */
export const leftOutOf = (
  instanceId: string,
  swap: PluginSwap,
  ids: readonly string[]
): PluginSwap => {
  const next: PluginSwap = {
    ...swap,
    left: [...swap.left, ...ids.map((id) => ({ id, why: "late" as const }))],
    off: [...swap.off, ...ids],
  };
  writeLaunchPlugins(instanceId, JSON.stringify(next));
  return next;
};

/** `swap` with `ids`, those of its plugins turned off that run nonetheless, as {@link PluginSwap.unjudged}, kept for instance `instanceId`. */
export const unjudgedOf = (
  instanceId: string,
  swap: PluginSwap,
  ids: readonly string[]
): PluginSwap => {
  const next: PluginSwap = {
    ...swap,
    left: swap.left.filter(({ id }) => !ids.includes(id)),
    unjudged: [...ids],
  };
  writeLaunchPlugins(instanceId, JSON.stringify(next));
  return next;
};

/** A plugin as `claude plugin list --json` lists it. */
const ListedSchema = z.array(
  z.looseObject({
    enabled: z.boolean(),
    errors: z.array(z.string()).optional(),
    id: z.string(),
    installPath: z.string().optional(),
    /** Where one is read from its marketplace's own folder, in place of a copy. */
    readFromFolder: z.string().optional(),
  })
);

/** The origins of an id that name no plugin of the person's to copy: Claude Code's own, those of a command line, and the folders among a person's skills, which the lock leaves out. */
const NOT_THEIRS = /@(?:builtin|inline|skills-dir)$/u;

/** What starts a session's Claude Code: its program, its environment and the lock it runs under. */
export interface PluginLaunch {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly executable: string;
  readonly fleet: Settings;
  readonly lock: HooksLock;
}

/** One of the person's plugins, as Claude Code loads it. */
interface Loaded {
  /** The folder it is read from. */
  readonly dir: string;
  readonly id: string;
  /** That folder is its marketplace's own, not one Claude Code unpacked it to. */
  readonly isInPlace: boolean;
}

/** The person's plugins `session` loads, and the folder of each that Claude Code says it can't. */
const listedPlugins = async (
  { cwd }: LockedSession,
  { env, executable, fleet, lock }: PluginLaunch
): Promise<{ failed: string[]; loaded: Loaded[] }> => {
  const ran = await runLive(
    [
      executable,
      "--settings",
      JSON.stringify({ enabledPlugins: fleet.enabledPlugins ?? {} }),
      "--managed-settings",
      JSON.stringify(lock),
      "plugin",
      "list",
      "--json",
    ],
    { cwd, env: { ...env }, keep: "whole" }
  );
  if (ran.kind === "unanswered") {
    throw new Error(`claude plugin list said nothing for ${ran.after} ms`);
  }
  const { code, stderr, stdout } = ran.value;
  if (code !== 0) {
    throw new Error(`claude plugin list exited ${code}: ${stderr.trim()}`);
  }
  const failed: string[] = [];
  const loaded: Loaded[] = [];
  for (const one of ListedSchema.parse(JSON.parse(stdout))) {
    const { enabled, errors = [], id, installPath, readFromFolder } = one;
    const dir = readFromFolder ?? installPath;
    if (!(enabled && dir) || NOT_THEIRS.test(id)) {
      continue;
    }
    if (errors.length > 0) {
      failed.push(dir);
    } else {
      loaded.push({ dir, id, isInPlace: readFromFolder !== undefined });
    }
  }
  return { failed, loaded };
};

const jsonAt = async (path: string): Promise<unknown> => {
  const text = await readFile(path, "utf8").catch(unlessGone(undefined));
  return text === undefined ? undefined : JSON.parse(text);
};

const writeJson = (path: string, value: unknown): Promise<void> =>
  writeFile(path, JSON.stringify(value));

const MANIFEST = join(".claude-plugin", "plugin.json");
const HOOKS = join("hooks", "hooks.json");
const CATALOG = join(".claude-plugin", "marketplace.json");
const INSTALLED = "installed_plugins.json";
const KNOWN = "known_marketplaces.json";

/** Whether a hook of `hooks`, by event, may change a call. */
const mayChange = (hooks: unknown): boolean =>
  Object.entries(hooksOf(hooks)).some(
    ([event, entries]) => CHANGES_CALLS.has(event) && entries.length > 0
  );

/** Where a plugin's files hold its hooks: the files that do, by path in it, and what its manifest holds itself. */
interface OwnHooks {
  readonly files: ReadonlyMap<string, Settings>;
  readonly manifest: Settings;
}

/** A manifest's `hooks`, each part of it: a path, or hooks by event. */
const partsOf = ({ hooks }: Settings): unknown[] =>
  hooks === undefined ? [] : [hooks].flat();

const ownHooks = async (dir: string): Promise<OwnHooks> => {
  const read = await jsonAt(join(dir, MANIFEST));
  const manifest = isRecord(read) ? read : {};
  const paths = [
    HOOKS,
    ...partsOf(manifest).flatMap((part) =>
      typeof part === "string" ? [relative(dir, resolve(dir, part))] : []
    ),
  ].filter((path) => !path.startsWith(".."));
  const files = new Map<string, Settings>();
  for (const path of new Set(paths)) {
    const held = await jsonAt(join(dir, path));
    if (isRecord(held)) {
      files.set(path, held);
    }
  }
  return { files, manifest };
};

/** Whether a plugin has hooks that are code Claude Code runs itself (a mod's `modules`). */
const hasModule = ({ files }: OwnHooks): boolean =>
  [...files.values()].some(({ modules }) => modules !== undefined);

/** Whether the plugin of `own` is one to copy: a hook of its files or its marketplace's `entry` may change a call. */
const isToCopy = (own: OwnHooks, entry: Settings | undefined): boolean =>
  hasModule(own) ||
  [...own.files.values()].some(({ hooks }) => mayChange(hooks)) ||
  partsOf(own.manifest).some(mayChange) ||
  mayChange(entry?.hooks);

/** Hooks by event as a session runs them, for a value that holds some; as it is, for one that holds none that is read. */
type Guards = (hooks: unknown) => unknown;

/** `held` with its `hooks` guarded, where it has any. */
const withGuarded = (held: Settings, guards: Guards): Settings =>
  held.hooks === undefined ? held : { ...held, hooks: guards(held.hooks) };

/** Where Claude Code keeps, in a plugin's folder, who runs it now: written by every one that starts. */
const IN_USE = ".in_use";

/** What a copy leaves out of a plugin's folder. */
const NOT_COPIED = new Set([".git", IN_USE, "node_modules"]);

/** The plugin's folder `dir` copied to `to`. */
const copyFolder = async (dir: string, to: string): Promise<void> => {
  await cp(dir, to, {
    // A plugin's own links may lead out of it, to others of its marketplace.
    dereference: true,
    filter: (from) =>
      !(dirname(from) === dir && NOT_COPIED.has(basename(from))),
    recursive: true,
  });
  const packages = join(dir, "node_modules");
  if (existsSync(packages)) {
    await symlink(packages, join(to, "node_modules"));
  }
};

/** The plugin at `dir`, whose hooks are `own`, copied to `to` with each guarded where it stands, and with no hooks module. */
const copyPlugin = async (
  dir: string,
  to: string,
  { files, manifest }: OwnHooks,
  guards: Guards
): Promise<void> => {
  await copyFolder(dir, to);
  for (const [path, { modules: _, ...held }] of files) {
    await writeJson(join(to, path), withGuarded(held, guards));
  }
  const parts = partsOf(manifest);
  if (parts.some(isRecord)) {
    await writeJson(join(to, MANIFEST), {
      ...manifest,
      hooks: parts.map((part) => (isRecord(part) ? guards(part) : part)),
    });
  }
};

/** A plugin's id in two: its name in its marketplace, and the marketplace's. */
const partedId = (id: string): { market: string; name: string } => {
  const at = id.lastIndexOf("@");
  return { market: id.slice(at + 1), name: id.slice(0, at) };
};

const SYNCED = "synced";

/** What Claude Code's records hold of each marketplace and each install, as far as a session's own root says otherwise. */
const KnownSchema = z.record(
  z.string(),
  z.looseObject({ installLocation: z.string().optional() })
);
const InstalledSchema = z.looseObject({
  plugins: z.record(
    z.string(),
    z.array(
      z.looseObject({
        entryDeclarations: z.looseObject({}).optional(),
        installPath: z.string().optional(),
        projectPath: z.string().optional(),
      })
    )
  ),
});
const CatalogSchema = z.looseObject({
  plugins: z.array(z.looseObject({ name: z.string() })),
});

/** Keeps what the file or folder at `path` is before it is read ({@link stampOf}), so that a change made meanwhile is one made since. */
type Watch = (path: string) => void;

/** The plugins root at `dir`, as its records say it. */
interface Records {
  /** Each marketplace's list of plugins, by its name, with the file it is in. */
  readonly catalogs: ReadonlyMap<
    string,
    { readonly file: string; readonly held: z.infer<typeof CatalogSchema> }
  >;
  readonly dir: string;
  readonly installed: z.infer<typeof InstalledSchema>;
  readonly known: z.infer<typeof KnownSchema>;
}

/** The records at `dir`, each file `watch`ed that they are read from. */
const recordsAt = async (dir: string, watch: Watch): Promise<Records> => {
  const read = (path: string): Promise<unknown> => {
    watch(path);
    return jsonAt(path);
  };
  const known = KnownSchema.parse((await read(join(dir, KNOWN))) ?? {});
  const catalogs = new Map<
    string,
    { file: string; held: z.infer<typeof CatalogSchema> }
  >();
  for (const [name, { installLocation }] of Object.entries(known)) {
    if (installLocation === undefined) {
      continue;
    }
    // One added as a file is that file; any other, a folder that holds it.
    const file = installLocation.endsWith(".json")
      ? installLocation
      : join(installLocation, CATALOG);
    const { data } = CatalogSchema.safeParse(await read(file));
    if (data) {
      catalogs.set(name, { file, held: data });
    }
  }
  return {
    catalogs,
    dir,
    installed: InstalledSchema.parse(
      (await read(join(dir, INSTALLED))) ?? { plugins: {} }
    ),
    known,
  };
};

const entryIn = ({ catalogs }: Records, id: string): Settings | undefined => {
  const { market, name } = partedId(id);
  return catalogs.get(market)?.held.plugins.find((one) => one.name === name);
};

/** A plugin's id as its folder of data is named. */
const dataName = (id: string): string => id.replaceAll(/[^\w-]/gu, "-");

/** What a set's copies are made of. */
interface SetOf {
  /** The plugins copied to be guarded, by id, with their hooks. */
  readonly copied: ReadonlyMap<string, OwnHooks>;
  readonly guardsOf: (id: string) => Guards;
  readonly loaded: readonly Loaded[];
  readonly records: Records;
  readonly watch: Watch;
}

/** The folders in a set's own that hold its copies: whole marketplaces, plugins Claude Code unpacked, and those handed on the command line. */
const MARKETS = "marketplaces";
const UNPACKED = "unpacked";
const HANDED = "handed";

/** Where Claude Code looks for the plugin `one` in a plugins root's cache, from there. */
const cachedAt = ({ dir, id }: Loaded): string => {
  const { market, name } = partedId(id);
  return join(market, name, basename(dir));
};

/**
 * Marketplace `market` at `to`, with the entries of the plugins copied
 * guarded, and each plugin a session reads in place there: one in its
 * marketplace's own folder must stand in the copy's, as a link leads out of
 * it. Answers those copied, by path in it.
 */
const copyMarket = async (
  market: string,
  to: string,
  { copied, guardsOf, loaded, records, watch }: SetOf
): Promise<string[]> => {
  const from = records.known[market]?.installLocation ?? "";
  const { file = from, held } = records.catalogs.get(market) ?? {};
  const isFile = from === file;
  const folder = isFile ? dirname(from) : from;
  const here = loaded
    .filter(({ id, isInPlace }) => isInPlace && partedId(id).market === market)
    // Two may be of one folder: the guarded one is the one that stands.
    .toSorted((a, b) => Number(copied.has(b.id)) - Number(copied.has(a.id)));
  const made = new Map<string, boolean>();
  for (const { dir, id } of here) {
    const path = relative(folder, dir);
    if (made.has(path)) {
      continue;
    }
    const at = join(to, path);
    const own = copied.get(id);
    made.set(path, own !== undefined);
    for (const one of treeOf(dir)) {
      watch(one);
    }
    await (own ? copyPlugin(dir, at, own, guardsOf(id)) : copyFolder(dir, at));
  }
  const catalog = join(to, isFile ? basename(file) : CATALOG);
  await makeFolder(dirname(catalog));
  await writeJson(catalog, {
    ...held,
    plugins: held?.plugins.map((entry) => {
      const id = `${entry.name}@${market}`;
      return copied.has(id) ? withGuarded(entry, guardsOf(id)) : entry;
    }),
  });
  return [...made].flatMap(([path, isCopy]) => (isCopy ? [path] : []));
};

/** The records of `records` for a set whose copies are in `folder`: where each marketplace copied is, and what each install of a plugin copied declares. */
const recordsIn = (
  folder: string,
  { copied, guardsOf, records }: SetOf
): Pick<PluginSet, "installed" | "known"> => {
  const known = { ...records.known };
  for (const market of marketsOf(copied, records)) {
    const { installLocation = "" } = known[market] ?? {};
    const at = join(folder, MARKETS, market);
    known[market] = {
      ...known[market],
      // One added as a file is found by it; any other, by its folder.
      installLocation: installLocation.endsWith(".json")
        ? join(at, basename(installLocation))
        : at,
    };
  }
  const plugins = Object.fromEntries(
    Object.entries(records.installed.plugins).map(([id, installs]) => [
      id,
      copied.has(id)
        ? installs.map(({ entryDeclarations: entry, ...install }) => ({
            ...install,
            ...(entry && {
              entryDeclarations: withGuarded(entry, guardsOf(id)),
            }),
          }))
        : installs,
    ])
  );
  return { installed: { ...records.installed, plugins }, known };
};

/** Each marketplace of a plugin that is copied, by its name. */
const marketsOf = (
  copied: ReadonlyMap<string, OwnHooks>,
  { catalogs }: Records
): string[] => [
  ...new Set(
    [...copied.keys()]
      .map((id) => partedId(id).market)
      .filter((market) => catalogs.has(market))
  ),
];

/** A setting kept in the person's credential store, which only the plugin's own id opens, and a bundle that may ask for one. */
const SECRET = /"sensitive"\s*:\s*true|\.(?:mcpb|dxt)"/u;

/** What a hook names its plugin's folder by, which says nothing to a person. */
const FOLDER_NAMED = /"?\$\{CLAUDE_PLUGIN_ROOT\}"?\/?/gu;

const said = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** What tells the file or folder at `path` from another there, or from none: a folder by the names in it, and a file by its `ctime`, which every write to it changes, whoever sets its other times (inode(7)). */
const stampOf = (path: string): string => {
  const at = statSync(path, { throwIfNoEntry: false });
  if (at?.isDirectory()) {
    const names = readdirSync(path).filter((name) => name !== IN_USE);
    return names.sort().join("/");
  }
  return at ? `${at.ctimeMs}:${at.size}:${at.ino}` : "-";
};

/** The folder `dir` and everything a copy of it takes, its links followed as the copy follows them. */
const treeOf = (dir: string): string[] => {
  const down = (at: string, above: readonly string[]): string[] => {
    const real = realpathSync(at);
    // A link to a folder it is in: no copy of that is ever whole.
    if (above.includes(real)) {
      return [at];
    }
    const under = readdirSync(at, { withFileTypes: true }).flatMap((entry) => {
      const path = join(at, entry.name);
      if (at === dir && NOT_COPIED.has(entry.name)) {
        return [];
      }
      const isFolder =
        entry.isDirectory() ||
        (entry.isSymbolicLink() &&
          statSync(path, { throwIfNoEntry: false })?.isDirectory());
      return isFolder ? down(path, [...above, real]) : [path];
    });
    return [at, ...under];
  };
  return down(dir, []);
};

const LoadedSchema = z.object({
  dir: z.string(),
  id: z.string(),
  isInPlace: z.boolean(),
});

/** A plugin handed on the command line. */
const HandedSchema = z.object({
  /** Its id there. */
  as: z.string(),
  dir: z.string(),
  /** The plugin's own id: another for one synced from claude.ai. */
  id: z.string(),
  isCopy: z.boolean(),
});

const PluginSetSchema = z.object({
  /** The folder of each plugin copied. */
  copies: z.array(z.string()),
  /** The one folder all of them are in; none where there are none. */
  folder: z.string().optional(),
  handed: z.array(HandedSchema),
  installed: InstalledSchema,
  known: KnownSchema,
  left: z.array(PluginLeftOutSchema),
  loaded: z.array(LoadedSchema),
  off: z.array(z.string()),
  /** What the copies' HTTP hooks post with, by the name they have it by. */
  posts: z.record(z.string(), z.string()),
  /** The plugins root it was read from. */
  root: z.string(),
  /** Each path it was read from, and what was there ({@link stampOf}). */
  stamps: z.record(z.string(), z.string()),
  /** The plugins copied where Claude Code unpacked them, by where it looks for them. */
  unpacked: z.array(z.string()),
});

/** What the sessions of a config dir that ask alike ({@link keyOf}) are launched with: the plugins they load, and the copies made of them. */
type PluginSet = Readonly<z.infer<typeof PluginSetSchema>>;

/** Whether nothing `set` was read from has changed since, and its copies stand. */
const isStanding = ({ folder, stamps }: PluginSet): boolean =>
  (folder === undefined || existsSync(folder)) &&
  Object.entries(stamps).every(([path, stamp]) => stampOf(path) === stamp);

/** Where the copies are, a folder for each set by what it holds: beside the fleet's hook scripts, which every workspace reads and none writes. */
const copiesDir = (): string => join(fleetHooksDir(), "plugin-copies");

/** Where the sets are kept, by {@link keyOf}: in CawCo's data dir, which no workspace reads, as a hook's URL may be its key. */
const setsDir = (): string => join(cawcoDataDir(), "claude-plugin-sets");

/** Raised as what a set or its copies hold changes, so one an earlier build made is made again. */
const SET_FORM = 1;

const hashOf = (text: string | Uint8Array): string =>
  createHash("sha256").update(text).digest("hex");

/** The person's plugins root `launch` says, for config dir `configDir`. */
const rootIn = (configDir: string, { env }: PluginLaunch): string =>
  env.CLAUDE_CODE_PLUGIN_CACHE_DIR ?? join(configDir, "plugins");

/** What the set of a session under `settings` (claude-hooks-lock.ts `settingsOver`) is made of beside the files it is read from, as one name. */
const keyOf = async (
  { configDir, cwd }: LockedSession,
  launch: PluginLaunch,
  settings: readonly Settings[],
  fleetDirs: readonly string[]
): Promise<string> => {
  const root = rootIn(configDir, launch);
  const { data: installed } = InstalledSchema.safeParse(
    await jsonAt(join(root, INSTALLED))
  );
  // A clone's settings are its repository's, wherever it lies: by what they hold.
  const project = await Promise.all(
    ["settings.json", "settings.local.json"].map((name) =>
      readFile(join(cwd, projectClaudeRelative(name)), "utf8").catch(
        unlessGone("")
      )
    )
  );
  // A plugin may be installed for one project alone.
  const projects = Object.values(installed?.plugins ?? {})
    .flat()
    .flatMap(({ projectPath }) =>
      projectPath && `${cwd}/`.startsWith(`${projectPath}/`)
        ? [projectPath]
        : []
    );
  return hashOf(
    JSON.stringify([
      SET_FORM,
      configDir,
      root,
      launch.executable,
      launch.lock,
      settings,
      fleetDirs,
      project,
      projects,
    ])
  );
};

/** The copies in `making` moved to where they are kept, by what they hold; to those there already, where they are the same. */
const keepCopies = async (making: string): Promise<string> => {
  const held: string[] = [];
  const entries = await readdir(making, {
    recursive: true,
    withFileTypes: true,
  });
  for (const entry of entries) {
    const path = join(entry.parentPath, entry.name);
    if (!entry.isDirectory()) {
      const { mode } = await lstat(path);
      const what = entry.isSymbolicLink()
        ? await readlink(path)
        : await readFile(path);
      held.push(`${relative(making, path)} ${mode} ${hashOf(what)}`);
    }
  }
  const folder = join(copiesDir(), hashOf(held.sort().join("\n")));
  if (!existsSync(folder)) {
    await rename(making, folder);
  }
  return folder;
};

/** How long after a start last found them copies are left alone, whoever names them: it says which are its own a moment later. */
const JUST_FOUND_MS = HOUR_MS;

/** Says `set`'s copies are found now ({@link JUST_FOUND_MS}). */
const found = async ({ folder }: PluginSet): Promise<void> => {
  if (folder !== undefined) {
    const now = new Date();
    await utimes(folder, now, now);
  }
};

/** Each set no session can be launched with again, removed, and each folder of copies that neither another set nor a running session's launch names. */
const dropCopies = async (): Promise<void> => {
  const named = everyLaunchPlugins().flatMap(
    (text) => SwapSchema.parse(JSON.parse(text)).copies
  );
  for (const name of await readdir(setsDir())) {
    const file = join(setsDir(), name);
    const { data } = PluginSetSchema.safeParse(await jsonAt(file));
    if (data && isStanding(data)) {
      named.push(...data.copies);
    } else {
      await rm(file, { force: true });
    }
  }
  for (const name of await readdir(copiesDir()).catch(unlessGone([]))) {
    const folder = join(copiesDir(), name);
    const { mtimeMs } = await lstat(folder);
    if (
      Date.now() - mtimeMs > JUST_FOUND_MS &&
      !named.some((copy) => copy.startsWith(`${folder}/`))
    ) {
      await rm(folder, { force: true, recursive: true });
    }
  }
};

/** One set as it is made. */
class Making {
  readonly #copies: string[] = [];
  readonly #folder = join(copiesDir(), `making-${randomUUID()}`);
  readonly #handed: z.infer<typeof HandedSchema>[] = [];
  readonly #left: PluginLeftOut[] = [];
  readonly #limits: PostLimits;
  readonly #off: string[] = [];
  readonly #posts: Record<string, string> = {};
  readonly #stamps: Record<string, string> = {};

  constructor(limits: PostLimits) {
    this.#limits = limits;
  }

  readonly watch: Watch = (path) => {
    this.#stamps[path] ??= stampOf(path);
  };

  readonly #guardsOf =
    (id: string): Guards =>
    (hooks) =>
      judgedHooks(hooksOf(hooks), {
        limits: this.#limits,
        named: (runs) => `${id}: ${runs.replaceAll(FOLDER_NAMED, "")}`,
        posts: (text) => {
          const name = hashOf(text);
          this.#posts[name] = text;
          return name;
        },
        within: SHARED,
      });

  /** Leaves the plugin `id` out, for `why`; `by`, what went wrong. */
  #leave(id: string, why: PluginLeftOut["why"], by?: unknown): void {
    if (by !== undefined) {
      console.warn(`[claude] plugin ${id}: ${said(by)}`);
    }
    this.#left.push({ id, why });
    this.#off.push(id);
  }

  /** The hooks of the plugin at `dir`, called `id`, whose marketplace lists it as `entry`, and whether it is one to copy; none for one left out, whose files can't be read. */
  async #read(
    dir: string,
    id: string,
    entry?: Settings
  ): Promise<{ isCopied: boolean; own: OwnHooks } | undefined> {
    this.watch(dir);
    try {
      const before = new Map(treeOf(dir).map((path) => [path, stampOf(path)]));
      const own = await ownHooks(dir);
      const isCopied = isToCopy(own, entry);
      // One that isn't is read for its hooks alone, there or not.
      const from = isCopied
        ? before.keys()
        : [MANIFEST, HOOKS, ...own.files.keys()].map((path) => join(dir, path));
      for (const path of from) {
        this.#stamps[path] = before.get(path) ?? stampOf(path);
      }
      if (isCopied && hasModule(own)) {
        this.#left.push({ id, why: "module" });
      }
      return { isCopied, own };
    } catch (error) {
      this.#leave(id, "uncopied", error);
    }
  }

  /** The plugin at `dir` copied to `path` in the set's folder, its hooks `own` guarded as those of `id`. */
  async #copy(
    dir: string,
    path: string,
    own: OwnHooks,
    id: string
  ): Promise<void> {
    await copyPlugin(dir, join(this.#folder, path), own, this.#guardsOf(id));
    this.#copies.push(path);
  }

  /** The plugin at `dir`, whose own id is `id` or, for one that has none but that of the command line, that; handed there, as a copy where it `isCopied`. */
  async #hand(
    dir: string,
    { isCopied, own }: { isCopied: boolean; own: OwnHooks },
    id?: string
  ): Promise<void> {
    const name =
      typeof own.manifest.name === "string" ? own.manifest.name : basename(dir);
    const as = `${name}@inline`;
    // Its folder is its name, where its manifest gives none.
    const path = join(HANDED, String(this.#handed.length), name);
    if (isCopied) {
      await this.#copy(dir, path, own, id ?? as);
    }
    this.#handed.push({
      as,
      dir: isCopied ? path : dir,
      id: id ?? as,
      isCopy: isCopied,
    });
  }

  /** The person's plugins `loaded`, those of `copied` as copies where Claude Code looks for each; where it looks in no root, handed. */
  async #put(of: SetOf): Promise<string[]> {
    const { copied, loaded, records } = of;
    for (const market of marketsOf(copied, records)) {
      const at = join(MARKETS, market);
      const paths = await copyMarket(market, join(this.#folder, at), of);
      this.#copies.push(...paths.map((path) => join(at, path)));
    }
    const unpacked: string[] = [];
    for (const one of loaded) {
      const own = copied.get(one.id);
      if (!own) {
        continue;
      }
      if (partedId(one.id).market !== SYNCED) {
        if (!one.isInPlace) {
          const at = cachedAt(one);
          await this.#copy(one.dir, join(UNPACKED, at), own, one.id);
          unpacked.push(at);
        }
      } else if (SECRET.test(JSON.stringify(own.manifest))) {
        this.#leave(one.id, "secret");
      } else {
        await this.#hand(one.dir, { isCopied: true, own }, one.id);
      }
    }
    return unpacked;
  }

  /** The set of the fleet's plugins at `fleetDirs` and the person's `loaded`, which `records` are of. */
  async made(
    fleetDirs: readonly string[],
    loaded: readonly Loaded[],
    records: Records
  ): Promise<PluginSet> {
    await makeFolder(this.#folder);
    try {
      for (const dir of fleetDirs) {
        const read = await this.#read(dir, `${basename(dir)}@inline`);
        if (read) {
          await this.#hand(dir, read);
        }
      }
      const copied = new Map<string, OwnHooks>();
      for (const { dir, id } of loaded) {
        const read = await this.#read(dir, id, entryIn(records, id));
        if (read?.isCopied) {
          copied.set(id, read.own);
        }
      }
      const of: SetOf = {
        copied,
        guardsOf: this.#guardsOf,
        loaded,
        records,
        watch: this.watch,
      };
      const unpacked = await this.#put(of);
      const folder =
        this.#copies.length > 0 || copied.size > 0
          ? await keepCopies(this.#folder)
          : undefined;
      const kept = (path: string): string => join(folder ?? "", path);
      return {
        copies: this.#copies.map(kept),
        ...(folder === undefined ? {} : { folder }),
        handed: this.#handed.map((one) =>
          one.isCopy ? { ...one, dir: kept(one.dir) } : one
        ),
        ...recordsIn(kept(""), of),
        left: this.#left,
        loaded: [...loaded],
        off: this.#off,
        posts: this.#posts,
        root: records.dir,
        stamps: this.#stamps,
        unpacked,
      };
    } finally {
      await rm(this.#folder, { force: true, recursive: true });
    }
  }
}

/** The person's plugins as their records have them installed, on or off: for a session that Claude Code doesn't say which it loads of. */
const installedIn = ({ dir, installed }: Records): Loaded[] =>
  Object.entries(installed.plugins).flatMap(([id, installs]) =>
    installs.flatMap(({ installPath }) =>
      installPath?.startsWith(`${join(dir, "cache")}/`) &&
      existsSync(installPath)
        ? [{ dir: installPath, id, isInPlace: false }]
        : []
    )
  );

/** The set each {@link keyOf} last had. */
const sets = new Map<string, PluginSet>();
/** One start at a time finds or makes the set of a key, and those that ask meanwhile take it. */
const finding = makeKeyedLock();

/** The {@link PluginSet} of `session` made now, and kept at `file`. */
const makeSet = async (
  session: LockedSession,
  launch: PluginLaunch,
  limits: PostLimits,
  fleetDirs: readonly string[],
  file: string
): Promise<PluginSet> => {
  const { configDir, instanceId } = session;
  const making = new Making(limits);
  making.watch(launch.executable);
  const synced = join(configDir, "plugins", SYNCED);
  making.watch(synced);
  for (const name of await readdir(synced).catch(unlessGone([]))) {
    making.watch(join(synced, name));
  }
  const records = await recordsAt(rootIn(configDir, launch), making.watch);
  let listed: Awaited<ReturnType<typeof listedPlugins>>;
  try {
    listed = await listedPlugins(session, launch);
  } catch (error) {
    console.warn(
      `[claude] ${instanceId}: Claude Code didn't say which plugins it loads, so each it has installed is taken to be one: ${said(error)}`
    );
    return await making.made(fleetDirs, installedIn(records), records);
  }
  // One that is mended is loaded again.
  for (const dir of listed.failed) {
    for (const path of existsSync(dir) ? treeOf(dir) : [dir]) {
      making.watch(path);
    }
  }
  const set = await making.made(fleetDirs, listed.loaded, records);
  await writeStateFile(file, JSON.stringify(set), { mode: 0o600 });
  detach(dropCopies(), "dropCopies");
  return set;
};

/** The {@link PluginSet} of `session`: the one kept for it, or one made now where none stands. */
const setFor = async (
  session: LockedSession,
  launch: PluginLaunch,
  fleetDirs: readonly string[]
): Promise<PluginSet> => {
  const settings = await settingsOver(session.configDir, launch.fleet);
  const key = await keyOf(session, launch, settings, fleetDirs);
  const file = join(setsDir(), `${key}.json`);
  return await finding.run(key, async () => {
    const kept =
      sets.get(key) ?? PluginSetSchema.safeParse(await jsonAt(file)).data;
    const set =
      kept && isStanding(kept)
        ? kept
        : await makeSet(session, launch, postLimits(settings), fleetDirs, file);
    sets.set(key, set);
    await found(set);
    return set;
  });
};

/** The names in a plugins root that a session's own says itself. */
const SAID_ITSELF: ReadonlySet<string> = new Set([
  INSTALLED,
  KNOWN,
  "cache",
  "data",
  SESSION_WALLS,
]);

/**
 * The plugins root of `session` at `root`, for the copies of `set` in
 * `folder`: the person's by links, but for what names the copies, and what
 * the guard in them goes by ({@link SESSION_WALLS}). Each plugin the session
 * loads is where Claude Code looks for it, and nothing else is in its cache:
 * what Claude Code clears out of a session's cache is never the person's.
 */
const makeRoot = async (
  root: string,
  { boundary, instanceId }: LockedSession,
  set: PluginSet,
  folder: string
): Promise<void> => {
  await makeFolder(join(root, "data"));
  for (const name of await readdir(set.root).catch(unlessGone([]))) {
    if (!SAID_ITSELF.has(name)) {
      await symlink(join(set.root, name), join(root, name));
    }
  }
  // Two ids may name one folder.
  const data = new Map(
    [...set.loaded.map(({ id }) => ({ as: id, id })), ...set.handed].map(
      ({ as, id }) => [dataName(as), dataName(id)]
    )
  );
  for (const [as, name] of data) {
    const real = join(set.root, "data", name);
    await makeFolder(real);
    await symlink(real, join(root, "data", as));
  }
  const plugins = { ...set.installed.plugins };
  for (const one of set.loaded) {
    if (one.isInPlace || partedId(one.id).market === SYNCED) {
      continue;
    }
    const at = cachedAt(one);
    const cached = join(root, "cache", at);
    await makeFolder(dirname(cached));
    await symlink(
      set.unpacked.includes(at) ? join(folder, UNPACKED, at) : one.dir,
      cached
    );
    plugins[one.id] = (plugins[one.id] ?? []).map((install) =>
      install.installPath === one.dir
        ? { ...install, installPath: cached }
        : install
    );
  }
  const walls: SessionWalls = {
    judge: dirname(boundary.hook),
    posts: Object.fromEntries(
      Object.entries(set.posts).map(([name, text]) => [
        name,
        writeLaunchPost(instanceId, text),
      ])
    ),
    prefix: boundary.prefix,
    rules: boundary.rules,
  };
  await writeJson(join(root, INSTALLED), { ...set.installed, plugins });
  await writeJson(join(root, KNOWN), set.known);
  await writeJson(join(root, SESSION_WALLS), walls);
};

/** What `session` makes of `set`: its own plugins root where there are copies, which the guard in them finds it by. */
const swapped = async (
  { configDir, instanceId, workspace, ...session }: LockedSession,
  set: PluginSet
): Promise<PluginSwap> => {
  const { copies, folder, handed, left, off } = set;
  const swap: PluginSwap = { ...NO_SWAP, left, off };
  const root = workspace && sessionPluginsRoot(workspace, instanceId);
  if (root) {
    await rm(root, { force: true, recursive: true });
  }
  if (folder === undefined) {
    return swap;
  }
  if (!root) {
    const ids = handed.flatMap(({ as, isCopy }) => (isCopy ? [as] : []));
    return {
      ...swap,
      left: [...left, ...ids.map((id) => ({ id, why: "uncopied" as const }))],
      off: [...off, ...ids],
    };
  }
  await makeRoot(root, { configDir, instanceId, ...session }, set, folder);
  const configs = await pluginConfigs(configDir);
  return {
    ...swap,
    configs: Object.fromEntries(
      handed.flatMap(({ as, id }) =>
        as === id || configs[id] === undefined ? [] : [[as, configs[id]]]
      )
    ),
    copies,
    root,
  };
};

/**
 * The plugins `session` is launched with, each whose hooks may change a call
 * as a copy: `dirs` are those it is handed on the command line, the
 * fleet's (at `fleetDirs`) among them. What became of them is kept for as
 * long as it runs ({@link swapOf}).
 */
export const guardedPlugins = async (
  session: LockedSession,
  launch: PluginLaunch,
  fleetDirs: readonly string[]
): Promise<{ readonly dirs: string[]; readonly swap: PluginSwap }> => {
  const set = await setFor(session, launch, fleetDirs);
  const swap = await swapped(session, set);
  writeLaunchPlugins(session.instanceId, JSON.stringify(swap));
  return {
    dirs: set.handed.flatMap(({ dir, isCopy }) =>
      isCopy && !swap.root ? [] : [dir]
    ),
    swap,
  };
};
