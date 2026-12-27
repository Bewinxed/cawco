/**
 * The plugins of a workspace's Claude Code session whose hooks may change a
 * call: the person's, wherever Claude Code has them from, and the fleet's.
 *
 * Claude Code runs a plugin's hooks as the plugin's files and its
 * marketplace's entry hold them. So as a session starts, each such plugin is
 * copied, and the hooks in the copy run behind CawCo's guard
 * (../fleet-hook-guard.ts). The copies are in the part of the workspace's
 * state dir that a command inside reads and none writes.
 *
 * - One of a marketplace is copied into a plugins root of the session's own
 *   (`CLAUDE_CODE_PLUGIN_CACHE_DIR`, "Find plugins on disk",
 *   code.claude.com/docs/en/plugins/loading), laid out as the person's is and
 *   linked to it for all else ({@link makeRoot}). It is the same plugin there
 *   by the same id, with its settings, its secrets and its data.
 * - One synced from claude.ai is read from no such root, and the fleet's are
 *   in none: each is handed on the command line, where it is loaded in place
 *   of a synced one of its name ("Name conflicts", same page). Its id there
 *   is another, which the person's settings for it and its data are given
 *   under; its secrets can't be.
 *
 * Which plugins a session loads is asked of Claude Code itself (`claude
 * plugin list --json`), under the session's own settings and lock. One that
 * can't be copied so is turned off in the session, and named: core
 * `PluginLeftOut` says why. So is any whose hook Claude Code says it runs
 * unguarded once it has started (claude.ts `#leaveOutUnguarded`).
 */
import { existsSync } from "node:fs";
import {
  cp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { isRecord } from "@cawco/core/is-record";
import { workspaceReadOnlyDir } from "@cawco/core/paths/workspace";
import { runLive } from "@cawco/core/run-captured";
import type { PluginLeftOut } from "@cawco/core/words/session-rules";
import { z } from "zod";
import { readLaunchPlugins, writeLaunchPlugins } from "../claude-launch-files";
import { CHANGES_CALLS } from "../fleet-hook-guard";
import {
  type HooksLock,
  hooksOf,
  judgedHooks,
  type LockedSession,
  pluginConfigs,
  postLimits,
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
  /** The session's own plugins root; none where no plugin of a marketplace is copied. */
  root: z.string().optional(),
});

/** What became of a session's plugins as it was launched. */
export type PluginSwap = Readonly<z.infer<typeof SwapSchema>>;

/** That of a session none was copied for or left out of. */
export const NO_SWAP: PluginSwap = {
  configs: {},
  copies: [],
  left: [],
  off: [],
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

/** The person's plugins `session` loads; none that Claude Code says it can't. */
const loadedPlugins = async (
  { cwd }: LockedSession,
  { env, executable, fleet, lock }: PluginLaunch
): Promise<Loaded[]> => {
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
  return ListedSchema.parse(JSON.parse(stdout)).flatMap(
    ({ enabled, errors = [], id, installPath, readFromFolder }) => {
      const dir = readFromFolder ?? installPath;
      return enabled && errors.length === 0 && dir && !NOT_THEIRS.test(id)
        ? [{ dir, id, isInPlace: readFromFolder !== undefined }]
        : [];
    }
  );
};

const jsonAt = async (path: string): Promise<unknown> => {
  const text = await readFile(path, "utf8").catch(unlessGone(undefined));
  return text === undefined ? undefined : JSON.parse(text);
};

const writeJson = (path: string, value: unknown): Promise<void> =>
  writeFile(path, JSON.stringify(value));

const MANIFEST = join(".claude-plugin", "plugin.json");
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
    join("hooks", "hooks.json"),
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

/** What a copy leaves out of a plugin's folder. */
const NOT_COPIED = new Set([".git", "node_modules"]);

/** The plugin at `dir`, whose hooks are `own`, copied to `to` with each guarded where it stands, and with no hooks module. */
const copyPlugin = async (
  dir: string,
  to: string,
  { files, manifest }: OwnHooks,
  guards: Guards
): Promise<void> => {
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
      })
    )
  ),
});
const CatalogSchema = z.looseObject({
  plugins: z.array(z.looseObject({ name: z.string() })),
});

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

const recordsAt = async (dir: string): Promise<Records> => {
  const known = KnownSchema.parse((await jsonAt(join(dir, KNOWN))) ?? {});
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
    const { data } = CatalogSchema.safeParse(await jsonAt(file));
    if (data) {
      catalogs.set(name, { file, held: data });
    }
  }
  return {
    catalogs,
    dir,
    installed: InstalledSchema.parse(
      (await jsonAt(join(dir, INSTALLED))) ?? { plugins: {} }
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

/** What {@link makeRoot} makes a root of. */
interface RootOf {
  /** The plugins copied, by id, with their hooks. */
  readonly copied: ReadonlyMap<string, OwnHooks>;
  readonly guardsOf: (id: string) => Guards;
  readonly loaded: readonly Loaded[];
  readonly records: Records;
}

/** The plugin `one` at `to`: as a copy where it is `copied`, else by `standsIn`, what stands there for one that isn't. Whether it was copied. */
const put = async (
  one: Loaded,
  to: string,
  { copied, guardsOf }: RootOf,
  standsIn: () => Promise<void>
): Promise<boolean> => {
  const hooks = copied.get(one.id);
  await makeFolder(dirname(to));
  await (hooks ? copyPlugin(one.dir, to, hooks, guardsOf(one.id)) : standsIn());
  return hooks !== undefined;
};

/**
 * Marketplace `market` at `to`, with the entries of the plugins copied
 * guarded, and each plugin a session reads in place there: one in its
 * marketplace's own folder must stand in the session's, as a link leads out
 * of it. Answers where Claude Code finds it, and the copies.
 */
const ownMarket = async (
  market: string,
  to: string,
  of: RootOf
): Promise<{ copies: string[]; installLocation: string }> => {
  const { copied, guardsOf, loaded, records } = of;
  const from = records.known[market]?.installLocation ?? "";
  const { file = from, held } = records.catalogs.get(market) ?? {};
  // One added as a file is found by it; any other, by its folder.
  const isFile = from === file;
  const folder = isFile ? dirname(from) : from;
  const here = loaded
    .filter(({ id, isInPlace }) => isInPlace && partedId(id).market === market)
    // Two may be of one folder: the copy is the one that stands.
    .toSorted((a, b) => Number(copied.has(b.id)) - Number(copied.has(a.id)));
  const made = new Map<string, boolean>();
  for (const one of here) {
    const at = join(to, relative(folder, one.dir));
    if (!made.has(at)) {
      const isCopy = await put(one, at, of, () =>
        cp(one.dir, at, { dereference: true, recursive: true })
      );
      made.set(at, isCopy);
    }
  }
  const catalog = isFile ? join(to, basename(file)) : join(to, CATALOG);
  await makeFolder(dirname(catalog));
  await writeJson(catalog, {
    ...held,
    plugins: held?.plugins.map((entry) => {
      const id = `${entry.name}@${market}`;
      return copied.has(id) ? withGuarded(entry, guardsOf(id)) : entry;
    }),
  });
  return {
    copies: [...made].flatMap(([at, isCopy]) => (isCopy ? [at] : [])),
    installLocation: isFile ? catalog : to,
  };
};

type Installs = z.infer<typeof InstalledSchema>["plugins"][string];

/** `installs`, the record of the plugin `one`, for its being at `at`. */
const installsAt = (
  installs: Installs,
  { dir, id }: Loaded,
  at: string,
  { copied, guardsOf }: RootOf
): Installs =>
  installs.map(({ entryDeclarations: entry, ...install }) => ({
    ...install,
    ...(install.installPath === dir ? { installPath: at } : {}),
    ...(entry && {
      entryDeclarations: copied.has(id)
        ? withGuarded(entry, guardsOf(id))
        : entry,
    }),
  }));

/** The names in a plugins root that a session's own says itself. */
const SAID_ITSELF: ReadonlySet<string> = new Set([
  INSTALLED,
  KNOWN,
  "cache",
  "data",
]);

/**
 * The plugins root `root` made for a session: the person's by links, but for
 * what the copies are named by. Each plugin it loads is where Claude Code
 * looks for it, and nothing else is in its cache: what Claude Code clears out
 * of a session's cache is never the person's. Answers each copy's folder.
 */
const makeRoot = async (root: string, of: RootOf): Promise<string[]> => {
  const { copied, loaded, records } = of;
  const copies: string[] = [];
  await makeFolder(join(root, "data"));
  for (const name of await readdir(records.dir)) {
    if (!SAID_ITSELF.has(name)) {
      await symlink(join(records.dir, name), join(root, name));
    }
  }
  const known = { ...records.known };
  const markets = new Set([...copied.keys()].map((id) => partedId(id).market));
  for (const market of markets) {
    if (records.catalogs.has(market)) {
      const own = await ownMarket(
        market,
        join(root, "own-marketplaces", market),
        of
      );
      known[market] = {
        ...known[market],
        installLocation: own.installLocation,
      };
      copies.push(...own.copies);
    }
  }
  const plugins = { ...records.installed.plugins };
  for (const one of loaded) {
    const data = dataName(one.id);
    await makeFolder(join(records.dir, "data", data));
    await symlink(join(records.dir, "data", data), join(root, "data", data));
    const { market, name } = partedId(one.id);
    const at = join(root, "cache", market, name, basename(one.dir));
    if (
      !one.isInPlace &&
      market !== SYNCED &&
      (await put(one, at, of, () => symlink(one.dir, at)))
    ) {
      copies.push(at);
    }
    const installs = plugins[one.id];
    if (installs) {
      plugins[one.id] = installsAt(installs, one, at, of);
    }
  }
  await writeJson(join(root, INSTALLED), { ...records.installed, plugins });
  await writeJson(join(root, KNOWN), known);
  return copies;
};

/** Leaves the plugin `id` out of a session, for `why`; `by`, what went wrong. */
type Leaves = (id: string, why: PluginLeftOut["why"], by?: unknown) => void;

/** Those of `loaded` to copy, by id, each with its hooks; one whose files can't be read is left out. */
const toCopy = async (
  loaded: readonly Loaded[],
  records: Records,
  leave: Leaves
): Promise<Map<string, OwnHooks>> => {
  const copied = new Map<string, OwnHooks>();
  for (const { dir, id } of loaded) {
    try {
      const own = await ownHooks(dir);
      if (isToCopy(own, entryIn(records, id))) {
        copied.set(id, own);
      }
    } catch (error) {
      leave(id, "uncopied", error);
    }
  }
  return copied;
};

/** A setting kept in the person's credential store, which only the plugin's own id opens, and a bundle that may ask for one. */
const SECRET = /"sensitive"\s*:\s*true|\.(?:mcpb|dxt)"/u;

/** What a hook names its plugin's folder by, which says nothing to a person. */
const FOLDER_NAMED = /"?\$\{CLAUDE_PLUGIN_ROOT\}"?\/?/gu;

/** The folder of instance `instanceId`'s copies in workspace `workspace`. */
const copiesOf = (workspace: string, instanceId: string): string =>
  join(workspaceReadOnlyDir(workspace), "plugins", instanceId);

const said = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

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
  const { boundary, configDir, instanceId, workspace } = session;
  const swap: z.infer<typeof SwapSchema> = {
    configs: {},
    copies: [],
    left: [],
    off: [],
  };
  const leave: Leaves = (id, why, by) => {
    if (by !== undefined) {
      console.warn(`[claude] ${instanceId}: plugin ${id}: ${said(by)}`);
    }
    swap.left.push({ id, why });
    swap.off.push(id);
  };
  const limits = await postLimits(configDir, launch.fleet);
  const guardsOf =
    (id: string): Guards =>
    (hooks) =>
      judgedHooks(hooksOf(hooks), {
        instanceId,
        limits,
        named: (runs) => `${id}: ${runs.replaceAll(FOLDER_NAMED, "")}`,
        walls: boundary,
      });
  const folder = workspace && copiesOf(workspace, instanceId);
  if (folder) {
    await rm(folder, { force: true, recursive: true });
  }
  /** The plugin at `dir`, handed on the command line as a copy, by the id it has there. */
  const hand = async (
    dir: string,
    own: OwnHooks,
    called: string
  ): Promise<string> => {
    if (!folder) {
      throw new Error("its session has no workspace to keep a copy in");
    }
    const name =
      typeof own.manifest.name === "string" ? own.manifest.name : basename(dir);
    // Its folder is its name, where its manifest gives none.
    const to = join(folder, "handed", String(swap.copies.length), name);
    await copyPlugin(dir, to, own, guardsOf(called));
    swap.copies.push(to);
    dirs.push(to);
    return `${name}@inline`;
  };
  const dirs: string[] = [];
  for (const dir of fleetDirs) {
    const called = `${basename(dir)}@inline`;
    try {
      const own = await ownHooks(dir);
      if (isToCopy(own, undefined)) {
        await hand(dir, own, called);
        if (hasModule(own)) {
          swap.left.push({ id: called, why: "module" });
        }
      } else {
        dirs.push(dir);
      }
    } catch (error) {
      leave(called, "uncopied", error);
    }
  }
  /** The synced plugin at `dir`, handed on the command line with the person's settings for it and its data. */
  const handSynced = async (
    { dir, id }: Loaded,
    own: OwnHooks,
    root: string
  ): Promise<void> => {
    if (SECRET.test(JSON.stringify(own.manifest))) {
      leave(id, "secret");
      return;
    }
    try {
      const copy = await hand(dir, own, id);
      await symlink(dataName(id), join(root, "data", dataName(copy)));
      const { [id]: config } = await pluginConfigs(configDir);
      if (config !== undefined) {
        swap.configs[copy] = config;
      }
    } catch (error) {
      leave(id, "uncopied", error);
    }
  };
  /** The session's own root, and each synced plugin among the copies handed to it. */
  const handRoot = async (of: RootOf): Promise<void> => {
    if (!folder) {
      throw new Error("its session has no workspace to keep copies in");
    }
    const root = join(folder, "root");
    const copies = await makeRoot(root, of);
    for (const one of of.loaded) {
      const own = of.copied.get(one.id);
      if (own && hasModule(own)) {
        swap.left.push({ id: one.id, why: "module" });
      }
      if (own && partedId(one.id).market === SYNCED) {
        await handSynced(one, own, root);
      }
    }
    swap.copies.push(...copies);
    swap.root = root;
  };
  try {
    const loaded = await loadedPlugins(session, launch);
    const records = await recordsAt(
      launch.env.CLAUDE_CODE_PLUGIN_CACHE_DIR ?? join(configDir, "plugins")
    );
    const copied = await toCopy(loaded, records, leave);
    if (copied.size > 0) {
      await handRoot({ copied, guardsOf, loaded, records });
    }
  } catch (error) {
    console.warn(
      `[claude] ${instanceId}: its plugins were not copied, so each whose hooks may change a call is left out: ${said(error)}`
    );
  }
  writeLaunchPlugins(instanceId, JSON.stringify(swap));
  return { dirs, swap };
};
