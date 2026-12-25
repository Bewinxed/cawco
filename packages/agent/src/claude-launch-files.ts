/**
 * The files a Claude Code process is launched with, and the guard that keeps
 * the session's bearer off its command line.
 *
 * Its settings go in a file that `--settings` names ({@link
 * writeLaunchSettings}): one argument of a command line holds 131,072 bytes
 * on Linux (MAX_ARG_STRLEN), settings hold what a machine and a project give
 * them, and a hook's command among them may name a secret. Each launch
 * writes its own, whole before the process starts, owner-only, and in {@link
 * sessionIdentityDir}, which no workspace reads or writes. Claude Code reads
 * it once, as it starts; the file stays while the process runs, for the
 * agent that takes the process back (boundary/launched-hook.ts) and the
 * prune that keeps what it names (core live-processes.ts).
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
 * Both are named `<instanceId>.<launch>.json`. A child may outlive the agent
 * that launched it: its files are removed when it ends ({@link
 * removeLaunchFile}, {@link removeLaunchFilesOf}) or at an agent's first look
 * at sessiond once it is gone ({@link sweepLaunchFiles}).
 */
import { readdirSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { makeFolderSync } from "@cawco/core/folders";
import { sessionIdentityDir } from "@cawco/core/paths/cawco";
import {
  stateTemporaryTarget,
  writeStateFileSync,
} from "@cawco/core/state-file";

const SETTINGS_DIR = "claude-settings";

const settingsDir = (): string => join(sessionIdentityDir(), SETTINGS_DIR);

/** `--settings` naming a file of {@link settingsDir}'s, the two in one argument or in two. */
const LAUNCH_SETTINGS = new RegExp(
  String.raw`(?:^| )--settings[= ](/.*?/${SETTINGS_DIR}/[^/ ]+\.json)(?: |$)`,
  "u"
);

/** Where launches' files are kept: their settings, and the MCP configs of earlier builds' launches. */
const launchFileDirs = (): string[] => [
  settingsDir(),
  join(sessionIdentityDir(), "claude-mcp"),
];

/** Writes the `settings` instance `instanceId` is launched with now, and answers the file `--settings` names. */
export const writeLaunchSettings = (
  instanceId: string,
  settings: Record<string, unknown>
): string => {
  const dir = settingsDir();
  makeFolderSync(dir, { mode: 0o700 });
  const file = join(dir, `${instanceId}.${crypto.randomUUID()}.json`);
  writeStateFileSync(file, JSON.stringify(settings), { mode: 0o600 });
  return file;
};

/** The settings file {@link writeLaunchSettings} wrote that `commandLine` names, as Linux's words joined by spaces or macOS's `ps` gives it. */
export const launchSettingsIn = (commandLine: string): string | undefined =>
  LAUNCH_SETTINGS.exec(commandLine)?.[1];

/** The instance a launch file was written for: its name is `<instanceId>.<launch>.json`. */
const instanceOf = (name: string): string | undefined => {
  const [instanceId, launch, extension, ...rest] = name.split(".");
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

/** Removes one launch's file; a file already gone is the end asked for. */
export const removeLaunchFile = (file: string): void => {
  try {
    rmSync(file, { force: true });
  } catch (error) {
    console.warn(
      `[claude] could not remove the launch file ${file}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/** The files of `dir`; none for one never made. */
const filesIn = (dir: string): string[] => {
  try {
    return readdirSync(dir).map((name) => join(dir, name));
  } catch (error) {
    if (errnoCode(error) === "ENOENT") {
      return [];
    }
    throw error;
  }
};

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
