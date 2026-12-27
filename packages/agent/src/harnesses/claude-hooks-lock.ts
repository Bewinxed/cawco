/**
 * The hooks of a workspace's Claude Code session: CawCo's (its boundary's),
 * the fleet's, the person's own, those of their plugins, and those its
 * repository's default branch declares (claude-repository-hooks.ts). The
 * workspace's own files give it none.
 *
 * CawCo hands them over as one plugin (claude-launch-files.ts
 * `writeLaunchHooks`), in a folder no workspace reads or writes, and launches
 * Claude Code under managed settings that take hooks from plugins alone
 * ({@link hooksLock}): "NOT blocked: managed (policySettings) sources,
 * plugin-provided customizations" (sdk.d.ts 0.3.358,
 * `strictPluginOnlyCustomization`). Those of `--settings` are not taken then,
 * nor any in `managedSettings` itself, which passes "a restrictive-key
 * allowlist" (same file, `ResolveSettingsOptions.managedSettings`).
 *
 * CawCo's settings turn the plugin on ({@link pluginOn}), over every settings
 * file's.
 *
 * What managed settings would come of an administrator's and these is asked
 * before a session starts ({@link startRefusal}). Once it has, Claude Code is
 * asked which it holds and which hooks it runs, before any message reaches
 * it: a session that lacks any doesn't go on ({@link managedRefusal}, {@link
 * lackedHooks}).
 */
import { join } from "node:path";
import {
  resolveSettings,
  type Options as SdkOptions,
} from "@anthropic-ai/claude-agent-sdk";
import { isRecord } from "@cawco/core/is-record";
import { claudeHome } from "@cawco/core/paths/claude";
import { sessionRulesWords } from "@cawco/core/words/session-rules";
import {
  judgeCall,
  type Policy,
  readPolicy,
} from "@cawco/core/workspace-judge";
import { Effect } from "effect";
import { z } from "zod";
import { heldQuery, initialized } from "../accounts";
import { idle } from "../auth";
import type { Boundary } from "../boundary/state";
import { readRow } from "../claude-rows";
import { readSettingsFile } from "../claude-settings-file";
import { claudeToStart } from "../claude-version";
import { runPromise } from "../daemon-runtime";
import { knownMarketplaceSources } from "../fleet";
import { CHANGES_CALLS, type HookWalls, judgedHook } from "../fleet-hook-guard";
import { fromPromise } from "../rejected";
import { heldSettings } from "./claude-rules";

type Settings = Readonly<Record<string, unknown>>;
export type HooksLock = NonNullable<SdkOptions["managedSettings"]>;
type Marketplace = NonNullable<HooksLock["strictKnownMarketplaces"]>[number];

/** A session in a workspace, as its lock reads it. */
export interface LockedSession {
  /** Its workspace's walls: its policy, and what its hooks run in. */
  readonly boundary: HookWalls & Pick<Boundary, "policy">;
  /** The config dir it runs on, whose settings are the person's own. */
  readonly configDir: string;
  /** The folder it runs in. */
  readonly cwd: string;
  /** Its workspace's id. */
  readonly workspace?: string;
}

/** The plugin's name, which no fleet plugin has. */
export const HOOKS_PLUGIN = "cawco-session-hooks";

/** Its id: a plugin handed on the command line is of the marketplace `inline`. */
const HOOKS_PLUGIN_ID = `${HOOKS_PLUGIN}@inline`;

/** The settings that turn the plugin on, beside the plugins the fleet's rows turn on or off (`fleet`). */
export const pluginOn = (fleet: unknown) => ({
  enabledPlugins: {
    ...(isRecord(fleet) ? fleet : {}),
    [HOOKS_PLUGIN_ID]: true,
  },
});

const HookEntrySchema = z.object({
  matcher: z.string().optional(),
  hooks: z.array(z.looseObject({ type: z.string() })),
});
const HooksSchema = z.record(z.string(), z.array(HookEntrySchema));

/** A session's hooks as its plugin holds them, by event. */
export type PluginHooks = z.infer<typeof HooksSchema>;

/** `sets` as one: each event's entries, those of the first set first. */
export const joinedHooks = (sets: readonly PluginHooks[]): PluginHooks => {
  const joined: PluginHooks = {};
  for (const [event, entries] of sets.flatMap((set) => Object.entries(set))) {
    joined[event] = [...(joined[event] ?? []), ...entries];
  }
  return joined;
};

/** A URL that may hold a secret: the lock is on Claude Code's command line, which every local user reads. */
const isPrivate = (url: string): boolean => {
  const { password, search, username } = URL.parse(url) ?? {};
  return Boolean(password || search || username);
};

/** What tells a marketplace's source from another, as Claude Code compares them (2.1.337), and nothing else of it: its headers are secrets. None for one the lock can't name. */
const MarketplaceSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("github"),
    repo: z.string(),
    ref: z.string().optional(),
    path: z.string().optional(),
  }),
  z.object({
    source: z.literal("git"),
    url: z.string(),
    ref: z.string().optional(),
    path: z.string().optional(),
  }),
  z.object({ source: z.literal("url"), url: z.string() }),
  z.object({ source: z.literal("npm"), package: z.string() }),
  z.object({ source: z.literal("file"), path: z.string() }),
  z.object({ source: z.literal("directory"), path: z.string() }),
]);

/** Whether marketplace folder or file `path` is the session's own to write under `policy`. */
const isWritable = (policy: Policy, path: string): boolean =>
  [path, join(path, ".claude-plugin", "marketplace.json")].some(
    (file_path) =>
      judgeCall(policy, {
        cwd: policy.clone,
        harness: "claude",
        input: { content: "", file_path },
        tool: "Write",
      }).ok
  );

/** Those of `sources` a session under `policy` takes plugins from: a folder or file among them is one that is only read there. */
const takenFrom = (
  policy: Policy,
  sources: readonly unknown[]
): Marketplace[] =>
  sources.flatMap((source): Marketplace[] => {
    const { data } = MarketplaceSchema.safeParse(source);
    if (!data) {
      return [];
    }
    if ("url" in data && isPrivate(data.url)) {
      console.warn(
        `[claude] a plugin marketplace whose URL holds a sign-in is left out of ${policy.clone}'s sessions: ${URL.parse(data.url)?.host}`
      );
      return [];
    }
    const isLocal = data.source === "directory" || data.source === "file";
    return isLocal && isWritable(policy, data.path) ? [] : [data];
  });

/** The marketplaces `settings` declare. */
const declaredIn = (settings: Settings): unknown[] =>
  Object.values(
    isRecord(settings.extraKnownMarketplaces)
      ? settings.extraKnownMarketplaces
      : {}
  ).map((one) => (isRecord(one) ? one.source : undefined));

/**
 * The lock `session` is launched with: no hook but a plugin's, and no plugin
 * but those CawCo hands it and those of the marketplaces this machine's
 * Claude Code knows, or the person's own settings or the `fleet`'s declare.
 */
export const hooksLock = async (
  { boundary, configDir }: LockedSession,
  fleet: Settings
): Promise<HooksLock> => ({
  strictKnownMarketplaces: takenFrom(readPolicy(boundary.policy), [
    ...(await knownMarketplaceSources()),
    ...declaredIn(await personSettings(configDir)),
    ...declaredIn(fleet),
  ]),
  strictPluginOnlyCustomization: ["hooks"],
});

/** Whether managed settings lock a process as {@link hooksLock} does. An administrator's own lists count: theirs is the word on what is trusted. */
const isLocked = ({
  strictKnownMarketplaces,
  strictPluginOnlyCustomization: locked,
}: Settings): boolean =>
  (locked === true || (Array.isArray(locked) && locked.includes("hooks"))) &&
  Array.isArray(strictKnownMarketplaces);

/** The managed settings that leave the plugin's hooks out whatever else is set: the first two run none of them, and with the last Claude Code doesn't start (each measured on 2.1.358). */
const HOOKS_OFF = [
  "allowManagedHooksOnly",
  "disableAllHooks",
  "disableSideloadFlags",
] as const;

/** Why a workspace session doesn't run under the settings Claude Code holds as `managed`, in the person's words; undefined where the lock holds and the plugin's hooks run. */
export const managedRefusal = (managed: Settings): string | undefined => {
  const merge = !isLocked(managed);
  const off = HOOKS_OFF.filter((key) => managed[key] === true);
  return merge || off.length > 0
    ? sessionRulesWords.managed({ merge, off })
    : undefined;
};

/** The lock's own keys, for asking what comes of them under an administrator's settings: which marketplaces it names changes nothing of that. */
const LOCK_KEYS: HooksLock = {
  strictKnownMarketplaces: [],
  strictPluginOnlyCustomization: ["hooks"],
};

/** The managed settings Claude Code's own engine makes of this machine's, those a server gave the account (`served`) and the lock. */
const managedOver = async (served?: Settings): Promise<Settings> => {
  const { sources } = await resolveSettings({
    managedSettings: LOCK_KEYS,
    settingSources: [],
    ...(served ? { serverManagedSettings: served } : {}),
  });
  return { ...sources.find(({ source }) => source === "managed")?.settings };
};

/**
 * What Claude Code holds as managed with the lock in the environment `env`,
 * by its own word: a process of it is started, handed nothing, and asked. It
 * runs no hook, and reads of the settings files only the person's own, whose
 * `env` can name another provider (`settingSources`).
 */
const managedHeld = Effect.fnUntraced(function* (
  env: Readonly<Record<string, string | undefined>>,
  settingSources: SdkOptions["settingSources"]
) {
  const executable = yield* fromPromise(claudeToStart);
  const handle = yield* heldQuery({
    prompt: idle,
    options: {
      env: { ...env },
      managedSettings: LOCK_KEYS,
      mcpServers: {},
      pathToClaudeCodeExecutable: executable,
      persistSession: false,
      settings: { disableAllHooks: true },
      settingSources,
      strictMcpConfig: true,
    },
  });
  yield* initialized(
    handle,
    "Claude Code didn't answer which managed settings it holds"
  );
  return (yield* fromPromise(() => heldSettings(handle))).managed;
}, Effect.scoped);

/**
 * {@link managedRefusal} for a session about to start in the environment
 * `env`, by the managed settings Claude Code would hold there. An
 * administrator's are taken alone unless they say `parentSettingsBehavior:
 * "merge"` (sdk.d.ts 0.3.358, `managedSettings`), so it is asked what comes
 * of them and the lock, never whether they are there.
 *
 * Those a server gave the account are kept in its config dir, and Claude
 * Code takes them by who is signed in, by the provider and by the file's age
 * and signature. The SDK's engine takes what it is handed, so where they
 * would decide it, Claude Code itself is asked ({@link managedHeld}). One
 * that gives no answer is taken to hold them.
 */
export const startRefusal = async (
  env: Readonly<Record<string, string | undefined>>,
  settingSources: SdkOptions["settingSources"]
): Promise<string | undefined> => {
  const without = managedRefusal(await managedOver());
  const served = await readSettingsFile(
    join(env.CLAUDE_CONFIG_DIR ?? claudeHome(), "remote-settings.json")
  );
  if (served.state !== "read") {
    return without;
  }
  const withServed = managedRefusal(await managedOver(served.settings));
  if (without === withServed) {
    return without;
  }
  try {
    return managedRefusal(await runPromise(managedHeld(env, settingSources)));
  } catch (error) {
    console.warn(
      `[claude] which managed settings hold was not answered, so the account's own are taken to: ${error instanceof Error ? error.message : String(error)}`
    );
    return withServed ?? without;
  }
};

const HooksListingSchema = z.object({
  hooks: z.array(
    z.object({
      disabled: z.boolean().optional(),
      event: z.string(),
      matcher: z.string(),
      pluginName: z.string().optional(),
      type: z.string(),
    })
  ),
});

/** The events of `want` with a hook that `listing`, a process's own word (`get_hooks_listing`), doesn't say the plugin runs. */
export const lackedHooks = (listing: unknown, want: PluginHooks): string[] => {
  const runs = new Set(
    HooksListingSchema.parse(listing).hooks.flatMap((hook) =>
      hook.pluginName === HOOKS_PLUGIN_ID && !hook.disabled
        ? [JSON.stringify([hook.event, hook.matcher, hook.type])]
        : []
    )
  );
  return Object.entries(want).flatMap(([event, entries]) =>
    entries.every(({ matcher = "", hooks }) =>
      hooks.every(({ type }) =>
        runs.has(JSON.stringify([event, matcher, type]))
      )
    )
      ? []
      : [`hooks.${event}`]
  );
};

/** What Claude Code reads of settings file `path`, by its own engine; nothing of one that is not there or can't be read, which is said. */
const settingsIn = async (path: string): Promise<Settings> => {
  const read = await readSettingsFile(path);
  if (read.state === "unread") {
    console.warn(`[claude] ${path} was not read for its hooks: ${read.why}`);
  }
  return read.state === "read" ? (await readRow(read.settings)).settings : {};
};

/** The person's own settings, in the config dir a session runs on. */
const personSettings = (configDir: string): Promise<Settings> =>
  settingsIn(join(configDir, "settings.json"));

const hooksIn = (settings: Settings): PluginHooks =>
  HooksSchema.safeParse(settings.hooks).data ?? {};

/** The hooks a settings file's `settings` declare, as Claude Code's own engine reads them. */
export const declaredHooks = async (settings: Settings): Promise<PluginHooks> =>
  hooksIn((await readRow(settings)).settings);

/** A command hook, by what Claude Code starts it with. */
const CommandSchema = z.looseObject({
  args: z.array(z.string()).optional(),
  command: z.string(),
  shell: z.string().optional(),
  type: z.literal("command"),
});

/**
 * The person's own `handler` of `event` as a session in `walls` runs it: as
 * it is, or where it may change a call, behind the guard
 * (../fleet-hook-guard.ts), which starts it as Claude Code does: a shell form
 * through the session's prefix, and an exec form or PowerShell as itself.
 */
const personHook = (
  event: string,
  handler: PluginHooks[string][number]["hooks"][number],
  walls: HookWalls
): PluginHooks[string][number]["hooks"][number] => {
  const { data } = CommandSchema.safeParse(handler);
  if (!(data && CHANGES_CALLS.has(event))) {
    return handler;
  }
  const { args = [], command, shell, ...rest } = data;
  const [name = ""] = [command, ...args].join(" ").trim().split("\n");
  const inShell =
    shell === "powershell"
      ? ["pwsh", "-NoProfile", "-NonInteractive", "-Command", command]
      : [walls.prefix, command];
  return judgedHook(
    rest,
    args.length > 0 ? [command, ...args] : inShell,
    name,
    walls
  );
};

/** The person's own hooks, which the plugin gives `session` with CawCo's. */
export const personHooks = async ({
  boundary,
  configDir,
}: LockedSession): Promise<PluginHooks> =>
  Object.fromEntries(
    Object.entries(hooksIn(await personSettings(configDir))).map(
      ([event, entries]) => [
        event,
        entries.map((entry) => ({
          ...entry,
          hooks: entry.hooks.map((one) => personHook(event, one, boundary)),
        })),
      ]
    )
  );
