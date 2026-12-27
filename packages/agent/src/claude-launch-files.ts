/**
 * The files a Claude Code process is launched with, and the guard that keeps
 * the session's bearer off its command line.
 *
 * Its settings go in a file that `--settings` names ({@link
 * writeLaunchSettings}): one argument of a command line holds 131,072 bytes
 * on Linux (MAX_ARG_STRLEN), settings hold what a machine and a project give
 * them, and a hook's command among them may name a secret. Each launch
 * writes its own, whole before the process starts, owner-only, and where no
 * workspace reads or writes (private-files.ts). Claude Code reads it once,
 * as it starts; the file stays while the process runs, for the agent that
 * takes the process back (boundary/launched-hook.ts) and the prune that
 * keeps what it names (core live-processes.ts).
 *
 * A workspace session's hooks go in a plugin beside it, which `--plugin-dir`
 * names ({@link writeLaunchHooks}; harnesses/claude-hooks-lock.ts says why).
 * Claude Code reads that one again whenever it reads its plugins again, so
 * it stands for as long as the process does, and what it holds is changed in
 * place ({@link rewriteLaunchHooks}).
 *
 * CawCo's MCP server carries the session's bearer (`headers.Authorization`),
 * and anything on argv is `/proc/<pid>/cmdline` and `ps` to every local user.
 * A session's servers now reach Claude Code over stdin, in the initialize
 * request (harnesses/claude.ts, `mcpServersDelivery: "initialize"`), and a
 * launch whose command line would carry the bearer anyway is refused
 * ({@link refuseCredentialOnArgv}).
 *
 * Before that, CawCo moved them to a file too (`--mcp-config <file>`).
 *
 * Each is named `<instanceId>.<launch>.json`, a plugin's folder with no
 * `.json`. A child may outlive the agent
 * that launched it: its files are removed when it ends ({@link
 * removeLaunchFile}, {@link removeLaunchFilesOf}) or at an agent's first look
 * at sessiond once it is gone ({@link sweepLaunchFiles}).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { makeFolderSync } from "@cawco/core/folders";
import {
  stateTemporaryTarget,
  writeStateFileSync,
} from "@cawco/core/state-file";
import {
  dropPrivate,
  namesIn,
  privatePlaces,
  readPrivate,
  writePrivate,
} from "./private-files";

/** The folder launches' settings are in, in each place a private file may be. */
const SETTINGS_DIR = "claude-settings";

/** `--settings` naming a file in a {@link SETTINGS_DIR}, the two in one argument or in two. */
const LAUNCH_SETTINGS = new RegExp(
  String.raw`(?:^| )--settings[= ](/.*?/${SETTINGS_DIR}/[^/ ]+\.json)(?: |$)`,
  "u"
);

/** The folder launches' plugins of hooks are in, in each place a private file may be. */
const HOOKS_DIR = "claude-hooks";

/** `--plugin-dir` naming a folder in a {@link HOOKS_DIR}, the two in one argument or in two; another argument is never read as part of its path. */
const LAUNCH_HOOKS = new RegExp(
  `(?:^| )--plugin-dir[= ](/(?:(?! --).)*?/${HOOKS_DIR}/[^/ ]+)(?: |$)`,
  "u"
);

/** A plugin's one file, by its path in it: its manifest, which holds its hooks too. */
const MANIFEST = join(".claude-plugin", "plugin.json");

/** The folder of what launches' HTTP hooks post with ({@link writeLaunchPost}). */
const POSTS_DIR = "claude-posts";

/** The folder of what became of the plugins launches found ({@link writeLaunchPlugins}). */
const PLUGINS_DIR = "claude-plugins";

/** Where launches' files are kept: their settings, their hooks and what those post with, what became of their plugins, and the MCP configs of earlier builds' launches. */
const launchFileDirs = (): string[] =>
  [SETTINGS_DIR, HOOKS_DIR, POSTS_DIR, PLUGINS_DIR, "claude-mcp"].flatMap(
    privatePlaces
  );

/**
 * Keeps `text`, what an HTTP hook of instance `instanceId` posts with (the
 * guard's form, fleet-hook-guard.ts `postText`), and answers the file. It is
 * named by what it holds, so a session's hooks read again name the same one.
 */
export const writeLaunchPost = (instanceId: string, text: string): string => {
  const hash = createHash("sha256").update(text).digest("hex");
  const name = join(POSTS_DIR, `${instanceId}.${hash}.json`);
  const held = privatePlaces(name).find((file) => existsSync(file));
  return held ?? writePrivate(name, text);
};

/** The files of `dir`; none for one never made. */
const filesIn = (dir: string): string[] =>
  namesIn(dir).map((name) => join(dir, name));

const pluginsFile = (instanceId: string): string =>
  join(PLUGINS_DIR, `${instanceId}.plugins.json`);

/** Keeps `text`, what became of the plugins instance `instanceId` was launched with (harnesses/claude-plugin-hooks.ts), for as long as its process runs. */
export const writeLaunchPlugins = (instanceId: string, text: string): void => {
  writePrivate(pluginsFile(instanceId), text);
};

/** What {@link writeLaunchPlugins} kept; none for one an earlier build launched. */
export const readLaunchPlugins = (instanceId: string): string | undefined =>
  readPrivate(pluginsFile(instanceId));

/** What {@link writeLaunchPlugins} kept for each launch whose files stand. */
export const everyLaunchPlugins = (): string[] =>
  privatePlaces(PLUGINS_DIR)
    .flatMap(filesIn)
    .filter((file) => file.endsWith(".plugins.json"))
    .map((file) => readFileSync(file, "utf8"));

/** Writes the `settings` instance `instanceId` is launched with now, and answers the file `--settings` names. */
export const writeLaunchSettings = (
  instanceId: string,
  settings: Record<string, unknown>
): string =>
  writePrivate(
    join(SETTINGS_DIR, `${instanceId}.${crypto.randomUUID()}.json`),
    JSON.stringify(settings)
  );

/** The settings file {@link writeLaunchSettings} wrote that `commandLine` names, as Linux's words joined by spaces or macOS's `ps` gives it. */
export const launchSettingsIn = (commandLine: string): string | undefined =>
  LAUNCH_SETTINGS.exec(commandLine)?.[1];

/** A plugin called `name` that is `hooks` and nothing else, as its manifest's text. */
const hooksManifest = (name: string, hooks: LaunchHooks): string =>
  JSON.stringify({
    name,
    version: "1.0.0",
    description: "What CawCo runs in this session.",
    hooks,
  });

/** Hooks by event, as Claude Code's settings hold them. */
type LaunchHooks = Readonly<Record<string, readonly unknown[]>>;

/** Writes `hooks` as the plugin `name` instance `instanceId` is launched with now, and answers the folder `--plugin-dir` names. */
export const writeLaunchHooks = (
  instanceId: string,
  name: string,
  hooks: LaunchHooks
): string =>
  dirname(
    dirname(
      writePrivate(
        join(HOOKS_DIR, `${instanceId}.${crypto.randomUUID()}`, MANIFEST),
        hooksManifest(name, hooks)
      )
    )
  );

/** Puts `hooks` in the plugin `name` at `folder`, where its process reads it again, whole; whether it held others, or was gone. */
export const rewriteLaunchHooks = (
  folder: string,
  name: string,
  hooks: LaunchHooks
): boolean => {
  const file = join(folder, MANIFEST);
  const next = hooksManifest(name, hooks);
  if (existsSync(file) && readFileSync(file, "utf8") === next) {
    return false;
  }
  makeFolderSync(dirname(file), { mode: 0o700 });
  writeStateFileSync(file, next, { mode: 0o600 });
  return true;
};

/** The folder {@link writeLaunchHooks} wrote that `commandLine` names, read as {@link launchSettingsIn} reads it. */
export const launchHooksIn = (commandLine: string): string | undefined =>
  LAUNCH_HOOKS.exec(commandLine)?.[1];

/** What the plugin at `folder` holds, as its text. */
export const launchHooksText = (folder: string): Promise<string> =>
  readFile(join(folder, MANIFEST), "utf8");

/** The instance a launch file was written for: its name is `<instanceId>.<launch>.json`, or `<instanceId>.<launch>` for a plugin's folder. */
const instanceOf = (name: string): string | undefined => {
  const [instanceId, launch, extension = "json", ...rest] = name.split(".");
  return launch && extension === "json" && rest.length === 0
    ? instanceId
    : undefined;
};

/**
 * Refuses a launch whose command line carries `credential`, the session's
 * CawCo bearer, when it has one.
 */
export const refuseCredentialOnArgv = (
  args: readonly string[],
  credential: string | undefined
): void => {
  if (credential && args.some((arg) => arg.includes(credential))) {
    throw new Error(
      "The Claude launch would carry its CawCo session credential on its command line; it was not started."
    );
  }
};

/** Removes one launch's file, or its plugin's folder; one already gone is the end asked for. */
export const removeLaunchFile = (file: string): void => dropPrivate(file);

/** Removes every launch file written before `before` whose instance `stale` says so. */
const removeWrittenBefore = (
  before: number,
  stale: (instanceId: string) => boolean
): void => {
  for (const file of launchFileDirs().flatMap(filesIn)) {
    // A staged file is its launch's, as the file it becomes.
    const name = basename(file);
    const instanceId = instanceOf(stateTemporaryTarget(name) ?? name);
    if (!(instanceId && stale(instanceId))) {
      continue;
    }
    const written = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
    if (written !== undefined && written < before) {
      removeLaunchFile(file);
    }
  }
};

/**
 * At an agent's first look at sessiond: the launch files of every instance
 * with no live child there. Only those written before this agent started: a
 * launch another agent on this machine is making now keeps its file.
 */
export const sweepLaunchFiles = (alive: ReadonlySet<string>): void =>
  removeWrittenBefore(
    performance.timeOrigin,
    (instanceId) => !alive.has(instanceId)
  );

/**
 * An attached child has exited: its instance's files written before
 * the attach. A relaunch under the same instance writes its own file after
 * the attach, and keeps it.
 */
export const removeLaunchFilesOf = (instanceId: string, before: number): void =>
  removeWrittenBefore(before, (one) => one === instanceId);
