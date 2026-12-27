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
import { writeLaunchPost } from "../claude-launch-files";
import { readRow } from "../claude-rows";
import { readSettingsFile } from "../claude-settings-file";
import { claudeToStart } from "../claude-version";
import { runPromise } from "../daemon-runtime";
import { knownMarketplaceSources } from "../fleet";
import {
  CHANGES_CALLS,
  type HookWalls,
  isGuarded,
  judgedHook,
  judgedPost,
  postText,
  type Within,
} from "../fleet-hook-guard";
import { fromPromise } from "../rejected";
import { heldSettings } from "./claude-rules";

type Settings = Readonly<Record<string, unknown>>;
export type HooksLock = NonNullable<SdkOptions["managedSettings"]>;
type Marketplace = NonNullable<HooksLock["strictKnownMarketplaces"]>[number];

/** A session in a workspace, as its lock reads it. */
export interface LockedSession {
  /** Its workspace's walls: its policy, and what its hooks run in. */
  readonly boundary: Boundary & HookWalls;
  /** The config dir it runs on, whose settings are the person's own. */
  readonly configDir: string;
  /** The folder it runs in. */
  readonly cwd: string;
  /** Its instance's id. */
  readonly instanceId: string;
  /** Its workspace's id. */
  readonly workspace?: string;
}

/** The plugin's name, which no fleet plugin has. */
export const HOOKS_PLUGIN = "cawco-session-hooks";

/** Its id: a plugin handed on the command line is of the marketplace `inline`. */
const HOOKS_PLUGIN_ID = `${HOOKS_PLUGIN}@inline`;

/** What a session's settings say of the plugins CawCo hands it a copy of or leaves out (claude-plugin-hooks.ts). */
export interface PluginSwitches {
  /** The person's own settings for each copy, by the copy's id. */
  readonly configs: Readonly<Record<string, unknown>>;
  /** The ids of those left out. */
  readonly off: readonly string[];
}

/** The settings that turn the plugin on, beside what the fleet's rows (`fleet`) and `switches` say of others. */
export const pluginOn = (
  fleet: Settings,
  { configs, off }: PluginSwitches
) => ({
  enabledPlugins: {
    ...(isRecord(fleet.enabledPlugins) ? fleet.enabledPlugins : {}),
    ...Object.fromEntries(off.map((id) => [id, false])),
    [HOOKS_PLUGIN_ID]: true,
  },
  ...(Object.keys(configs).length > 0
    ? {
        pluginConfigs: {
          ...(isRecord(fleet.pluginConfigs) ? fleet.pluginConfigs : {}),
          ...configs,
        },
      }
    : {}),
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

/** The settings a server gave the account of config dir `configDir`, as Claude Code last kept them; none where there are none to read. */
const servedSettings = async (
  configDir: string
): Promise<Settings | undefined> => {
  const served = await readSettingsFile(
    join(configDir, "remote-settings.json")
  );
  return served.state === "read" ? served.settings : undefined;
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
  const served = await servedSettings(env.CLAUDE_CONFIG_DIR ?? claudeHome());
  if (!served) {
    return without;
  }
  const withServed = managedRefusal(await managedOver(served));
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
      commandText: z.string(),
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

/** The plugins, by id, with a hook that may change a call and that `listing` says the process runs as it came, with no guard before it: none of Claude Code's own. */
export const unguardedPlugins = (listing: unknown): string[] => [
  ...new Set(
    HooksListingSchema.parse(listing).hooks.flatMap(
      ({ commandText, disabled, event, pluginName, type }) =>
        pluginName !== undefined &&
        pluginName !== HOOKS_PLUGIN_ID &&
        !pluginName.endsWith("@builtin") &&
        !disabled &&
        CHANGES_CALLS.has(event) &&
        GUARDED_TYPES.has(type) &&
        !isGuarded(commandText)
          ? [pluginName]
          : []
    )
  ),
];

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

/** `value`, a file's `hooks`, by event; none of one in no shape Claude Code reads. */
export const hooksOf = (value: unknown): PluginHooks =>
  HooksSchema.safeParse(value).data ?? {};

const hooksIn = (settings: Settings): PluginHooks => hooksOf(settings.hooks);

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

/** An HTTP hook, by what Claude Code posts with. */
const PostSchema = z.looseObject({
  allowedEnvVars: z.array(z.string()).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  type: z.literal("http"),
  url: z.string(),
});

/** The types of a hook the guard goes before. */
const GUARDED_TYPES: ReadonlySet<string> = new Set(["command", "http"]);

/** What a plugin's setting reads as in a hook's words. */
const PLUGIN_SETTING = "${user_config.";

/** What a session's settings let its HTTP hooks reach: the URLs, `*` for any text, and the variables their headers may name; none where no settings say. */
export interface PostLimits {
  readonly urls?: readonly string[];
  readonly variables?: readonly string[];
}

const listOver = (
  settings: readonly Settings[],
  key: string
): readonly string[] | undefined => {
  const lists = settings.flatMap((one) =>
    Array.isArray(one[key]) ? [one[key].map(String)] : []
  );
  return lists.length > 0 ? lists.flat() : undefined;
};

/** The settings that hold for a session on config dir `configDir` whatever its folder's files say: the person's own, the `fleet`'s and an administrator's. */
export const settingsOver = async (
  configDir: string,
  fleet: Settings
): Promise<Settings[]> => [
  await personSettings(configDir),
  fleet,
  await managedOver(await servedSettings(configDir)),
];

/** The {@link PostLimits} of a session under `settings` ({@link settingsOver}): their lists merged as Claude Code merges them ("Arrays merge across settings sources", sdk.d.ts 0.3.358, `allowedHttpHookUrls`). A list in the workspace's files adds nothing. */
export const postLimits = (settings: readonly Settings[]): PostLimits => ({
  urls: listOver(settings, "allowedHttpHookUrls"),
  variables: listOver(settings, "httpHookAllowedEnvVars"),
});

const isReached = (url: string, { urls }: PostLimits): boolean =>
  urls === undefined ||
  urls.some((pattern) =>
    new RegExp(
      `^${pattern.split("*").map(RegExp.escape).join(".*")}$`,
      "su"
    ).test(url)
  );

/** A hook as a settings or a plugin's file holds it. */
type OwnHook = PluginHooks[string][number]["hooks"][number];

/** What {@link judgedOwn} guards a hook with. */
interface Judging {
  readonly limits: PostLimits;
  /** What the person knows the hook by, by what it runs. */
  readonly named: (runs: string) => string;
  /** Keeps what an HTTP hook posts with, and answers what the guard finds it by. */
  readonly posts: (text: string) => string;
  readonly within: Within;
}

/**
 * `hook` of `event`, one of the person's own or of a plugin's, as a session
 * runs it: as it is, or where it may change a call, behind the guard
 * (../fleet-hook-guard.ts), which starts it as Claude Code does: a shell form
 * through the session's prefix, an exec form or PowerShell as itself, and
 * an HTTP hook by a POST with its own headers. None for an HTTP hook the
 * session's settings don't let reach its URL, which Claude Code runs neither;
 * and one whose shell form names a plugin's setting is left as it is, which
 * Claude Code refuses to run ("Shell-form hook commands … reject
 * ${user_config.*}", code.claude.com/docs/en/plugins/manifest-reference).
 */
const judgedOwn = (
  event: string,
  hook: OwnHook,
  { limits, named, posts, within }: Judging
): OwnHook | undefined => {
  if (!CHANGES_CALLS.has(event)) {
    return hook;
  }
  const { data: post } = PostSchema.safeParse(hook);
  if (post) {
    const { allowedEnvVars = [], headers = {}, url, ...rest } = post;
    const told = allowedEnvVars.filter(
      (name) => limits.variables?.includes(name) !== false
    );
    return isReached(url, limits)
      ? judgedPost(
          rest,
          posts(postText(url, headers, told)),
          named(URL.parse(url)?.origin ?? "http"),
          within
        )
      : undefined;
  }
  const { data } = CommandSchema.safeParse(hook);
  if (!data) {
    return hook;
  }
  const { args = [], command, shell, ...rest } = data;
  if (args.length === 0 && command.includes(PLUGIN_SETTING)) {
    return hook;
  }
  const [line = ""] = [command, ...args].join(" ").trim().split("\n");
  const inShell =
    shell === "powershell"
      ? {
          words: ["pwsh", "-NoProfile", "-NonInteractive", "-Command", command],
        }
      : { line: command };
  return judgedHook(
    rest,
    args.length > 0 ? { words: [command, ...args] } : inShell,
    named(line),
    within
  );
};

/** Each of `hooks` as {@link judgedOwn} has it. */
export const judgedHooks = (
  hooks: PluginHooks,
  judging: Judging
): PluginHooks =>
  Object.fromEntries(
    Object.entries(hooks).map(([event, entries]) => [
      event,
      entries.map((entry) => ({
        ...entry,
        hooks: entry.hooks.flatMap((hook) => {
          const judged = judgedOwn(event, hook, judging);
          return judged ? [judged] : [];
        }),
      })),
    ])
  );

/** The person's own hooks, which the plugin gives `session` with CawCo's, under the `fleet`'s settings. */
export const personHooks = async (
  { boundary, configDir, instanceId }: LockedSession,
  fleet: Settings
): Promise<PluginHooks> =>
  judgedHooks(hooksIn(await personSettings(configDir)), {
    limits: postLimits(await settingsOver(configDir, fleet)),
    named: (runs) => runs,
    posts: (text) => writeLaunchPost(instanceId, text),
    within: boundary,
  });

/** The person's own settings for their plugins, by the plugin's id. */
export const pluginConfigs = async (configDir: string): Promise<Settings> => {
  const { pluginConfigs: configs } = await personSettings(configDir);
  return isRecord(configs) ? configs : {};
};
