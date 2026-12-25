/**
 * What Claude Code reads of a row's settings (core harness-config.ts,
 * `claudeSettings`), by its own engine: the Agent SDK's `resolveSettings`,
 * "the same merge engine as the CLI" (its sdk.d.ts), which reads each value
 * as Claude Code 2.1.329 and 2.1.358 do. The hub refuses a value it can't
 * read as the row is written. Of a stored row the machine leaves out that
 * value alone, before the row is joined with the others
 * (claude-settings-join.ts): the rest of it is in force.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Settings } from "@anthropic-ai/claude-agent-sdk";
import { everyOf } from "./every-of";
import { isRecord } from "./is-record";
import { projectClaudeDir } from "./paths/claude";

/** The keys a type of the SDK's names, without "any other". */
type Named<T> = Extract<
  keyof {
    [
      K in keyof T as string extends K ? never : number extends K ? never : K
    ]: T[K];
  },
  string
>;
type Sandbox = NonNullable<Settings["sandbox"]>;

/**
 * The keys Claude Code documents (`Settings`, agent SDK 0.3.358), by where
 * they are, in the parts whose keys refuse or let through. A key it gains
 * fails the types here until it is named.
 */
const KNOWN: Readonly<Record<string, readonly string[]>> = {
  "": everyOf<Named<Settings>>()([
    "$schema",
    "additionalMarketplaces",
    "advisorModel",
    "agent",
    "agentPushNotifEnabled",
    "allowAllClaudeAiMcps",
    "allowClaudeInChromeWithManagedMcp",
    "allowManagedHooksOnly",
    "allowManagedMcpServersOnly",
    "allowManagedPermissionRulesOnly",
    "allowNestedModelAccessUnderForceLogin",
    "allowedChannelPlugins",
    "allowedHttpHookUrls",
    "allowedMarketplaces",
    "allowedMcpServers",
    "allowedProviders",
    "alwaysThinkingEnabled",
    "apiKeyHelper",
    "appendPlugins",
    "askUserQuestionTimeout",
    "attribution",
    "attributionProject",
    "attributionProjectPolicy",
    "autoCompactEnabled",
    "autoCompactWindow",
    "autoContinueAtUsageLimit",
    "autoDreamEnabled",
    "autoMemoryDirectory",
    "autoMemoryEnabled",
    "autoMode",
    "autoScrollEnabled",
    "autoUpdatesChannel",
    "autoUploadSessions",
    "availableModels",
    "availableModelsMatch",
    "awsAuthRefresh",
    "awsCredentialExport",
    "bashEditDiffEnabled",
    "bashOutputMaxChars",
    "blockedMarketplaces",
    "channelsEnabled",
    "claudeMd",
    "claudeMdExcludes",
    "cleanupPeriodDays",
    "companyAnnouncements",
    "crossSessionInbound",
    "customHeadersHelper",
    "daemonColdStart",
    "defaultShell",
    "defaultView",
    "deniedMcpServers",
    "deniedModels",
    "desktopMcpServersListScope",
    "desktopSessionCleanupPeriodDays",
    "dialogExpiry",
    "disableAgentView",
    "disableAllHooks",
    "disableArtifact",
    "disableAutoMode",
    "disableBundledSkills",
    "disableClaudeAiConnectors",
    "disableCommandPluginSources",
    "disableDeepLinkRegistration",
    "disableRemoteControl",
    "disableReplyCheck",
    "disableSideloadFlags",
    "disableSkillShellExecution",
    "disableWindowsBashCommandSplit",
    "disableWorkflows",
    "disabledMcpjsonServers",
    "downloadsMirrorUrl",
    "editorMode",
    "effortLevel",
    "emojiCompletionEnabled",
    "enableAllProjectMcpServers",
    "enableArtifact",
    "enableWorkflows",
    "enabledMcpjsonServers",
    "enabledPlugins",
    "enforceAvailableModels",
    "env",
    "extraKnownMarketplaces",
    "fallbackModel",
    "fastMode",
    "fastModePerSessionOptIn",
    "feedbackDrafts",
    "feedbackSurveyRate",
    "fileCheckpointingEnabled",
    "fileSuggestion",
    "footerLinksRegexes",
    "forceLoginGatewayUrl",
    "forceLoginMethod",
    "forceLoginOrgUUID",
    "forceRemoteSettingsRefresh",
    "gatewayInternalNetworks",
    "gcpAuthRefresh",
    "hooks",
    "httpHookAllowedEnvVars",
    "idleCompaction",
    "includeCoAuthoredBy",
    "includeGitInstructions",
    "inferenceIdpOidc",
    "inputNeededNotifEnabled",
    "isolatePeerMachines",
    "keybindingFlavor",
    "language",
    "lockedEffortLevel",
    "managedMcpServers",
    "managedSourcesBehavior",
    "maxEffortLevel",
    "maxProseWidth",
    "minimumVersion",
    "model",
    "modelOverrides",
    "modelPicker",
    "modelPricing",
    "modelSettings",
    "otelHeadersHelper",
    "outputStyle",
    "parentSettingsBehavior",
    "permissions",
    "plansDirectory",
    "pluginConfigs",
    "pluginRedirects",
    "pluginSuggestionMarketplaces",
    "pluginTrustMessage",
    "policyHelper",
    "prUrlTemplate",
    "precomputeCompactionEnabled",
    "preferredNotifChannel",
    "prefersReducedMotion",
    "prependPlugins",
    "processWrapper",
    "promptCacheTtl",
    "promptSuggestionEnabled",
    "proxyAuthHelper",
    "remote",
    "remoteControlAtStartup",
    "requiredMaximumVersion",
    "requiredMinimumVersion",
    "respectGitignore",
    "respondToBashCommands",
    "sandbox",
    "showClearContextOnPlanAccept",
    "showMessageTimestamps",
    "showThinkingSummaries",
    "showTurnDuration",
    "skillListingBudgetFraction",
    "skillListingMaxDescChars",
    "skillOverrides",
    "skipAutoPermissionPrompt",
    "skipDangerousModePermissionPrompt",
    "skipWebFetchPreflight",
    "spellcheck",
    "spinnerTipsEnabled",
    "spinnerTipsOverride",
    "spinnerVerbs",
    "sshConfigs",
    "sshHostCommands",
    "statusLine",
    "strictKnownMarketplaces",
    "strictPluginOnlyCustomization",
    "subagentPromptCacheTtl",
    "subagentStatusLine",
    "switchModelsOnFlag",
    "syncClaudeAiPlugins",
    "syncClaudeAiSkills",
    "syntaxHighlightingDisabled",
    "taskOutputMaxChars",
    "teammateMode",
    "terminalProgressBarEnabled",
    "terminalTitleFromRename",
    "theme",
    "timeFormat",
    "timeZone",
    "todoFeatureEnabled",
    "tui",
    "ultracode",
    "useAutoModeDuringPlan",
    "verbose",
    "viewMode",
    "vimInsertModeRemaps",
    "voice",
    "voiceEnabled",
    "wheelScrollAccelerationEnabled",
    "workflowKeywordTriggerEnabled",
    "workflowSizeGuideline",
    "worktree",
    "wslInheritsWindowsSettings",
  ]),
  permissions: everyOf<Named<NonNullable<Settings["permissions"]>>>()([
    "additionalDirectories",
    "allow",
    "ask",
    "blockReadsExemptPaths",
    "blockReadsOutsideWorkingDirectories",
    "blockWritesOutsideWorkingDirectories",
    "defaultMode",
    "deny",
    "denyInsteadOfPrompting",
    "disableAutoMode",
    "disableBypassPermissionsMode",
    "webFetchAllowRulesSkipAsk",
    "workingDirectoriesAsGiven",
    "workingDirectoriesExclude",
  ]),
  sandbox: everyOf<Named<Sandbox>>()([
    "allowAppleEvents",
    "allowManagedExcludedCommandsOnly",
    "allowNestedUserNamespaces",
    "allowNewRepositories",
    "allowUnsandboxedCommands",
    "autoAllowBashIfSandboxed",
    "bwrapPath",
    "credentials",
    "enableWeakerNestedSandbox",
    "enableWeakerNetworkIsolation",
    "enabled",
    "excludedCommands",
    "failIfUnavailable",
    "filesystem",
    "ignoreViolations",
    "limits",
    "network",
    "ripgrep",
    "socatPath",
  ]),
  "sandbox.network": everyOf<Named<NonNullable<Sandbox["network"]>>>()([
    "allow",
    "allowAllUnixSockets",
    "allowLocalBinding",
    "allowLocalPorts",
    "allowMachLookup",
    "allowManagedDomainsOnly",
    "allowUnixSockets",
    "allowedDomains",
    "ask",
    "covers",
    "deniedDomains",
    "deny",
    "httpProxyPort",
    "socksProxyPort",
    "strictAllowlist",
    "tlsTerminate",
    "trustGitOverSsh",
  ]),
  "sandbox.filesystem": everyOf<Named<NonNullable<Sandbox["filesystem"]>>>()([
    "allow",
    "allowManagedReadPathsOnly",
    "allowRead",
    "allowWrite",
    "ask",
    "deny",
    "denyRead",
    "denyWrite",
    "disabled",
  ]),
  "sandbox.credentials": everyOf<Named<NonNullable<Sandbox["credentials"]>>>()([
    "allowPlaintextInject",
    "awsPairs",
    "envVars",
    "files",
    "preset",
    "sigv4",
  ]),
  autoMode: everyOf<Named<NonNullable<Settings["autoMode"]>>>()([
    "allow",
    "classifyAllShell",
    "environment",
    "hard_deny",
    "soft_deny",
  ]),
};

/** What Claude Code reads of a row's settings. */
export interface SettingsReading {
  /** As its engine reads them, every key it doesn't know as it is written. */
  settings: Record<string, unknown>;
  /** The keys it doesn't document, by path: they are kept, as it gains keys all the time. */
  unknown: string[];
  /** The values it can't read, by path: they are left out. */
  unread: string[];
}

/** Written beside a row's settings, as an empty file reads the same as one it takes nothing of. */
const MARK = "cawcoReads";

/**
 * `settings` as the engine reads them, or none for settings it takes nothing
 * of. It reads files alone: they are a project's, in a folder of its own in
 * `scratch`, which only the user reads, and gone at once.
 */
const readBy =
  (scratch: string) =>
  async (settings: unknown): Promise<Record<string, unknown> | undefined> => {
    if (!isRecord(settings)) {
      return undefined;
    }
    const { resolveSettings } = await import("@anthropic-ai/claude-agent-sdk");
    await mkdir(scratch, { recursive: true, mode: 0o700 });
    const cwd = await mkdtemp(join(scratch, "claude-settings-read-"));
    try {
      await mkdir(projectClaudeDir(cwd));
      await writeFile(
        projectClaudeDir(cwd, "settings.json"),
        JSON.stringify({ ...settings, [MARK]: true }),
        { mode: 0o600 }
      );
      const { sources } = await resolveSettings({
        cwd,
        settingSources: ["project"],
      });
      const read = sources.find(({ source }) => source === "project");
      if (!read) {
        return undefined;
      }
      const { [MARK]: _mark, ...rest } = read.settings;
      return rest;
    } finally {
      await rm(cwd, { force: true, recursive: true });
    }
  };

type Path = readonly (number | string)[];
const pathWords = (path: Path): string => path.join(".");

/** Whether the engine reads a value in the place it stands for. */
type Reads = (value: unknown) => Promise<boolean>;

/** The items of `list` that read, each without what keeps it from reading. */
const readableItems = async (
  list: readonly unknown[],
  path: Path,
  reads: Reads,
  unread: string[]
): Promise<unknown[]> => {
  const kept: unknown[] = [];
  for (const [at, item] of list.entries()) {
    const read = await readable(
      item,
      [...path, at],
      (one) => reads([...kept, one]),
      unread
    );
    if (read !== undefined) {
      kept.push(read);
    }
  }
  return kept;
};

/** The fields of `record` that read, each without what keeps it from reading. */
const readableFields = async (
  record: Readonly<Record<string, unknown>>,
  path: Path,
  reads: Reads,
  unread: string[]
): Promise<Record<string, unknown>> => {
  let kept: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(record)) {
    const others = kept;
    const read = await readable(
      field,
      [...path, key],
      (one) => reads({ ...others, [key]: one }),
      unread
    );
    if (read !== undefined) {
      kept = { ...others, [key]: read };
    }
  }
  return kept;
};

/** The one field `record`, which needs some of its fields, reads without; none when no one field is at fault. */
const fieldAtFault = async (
  record: Readonly<Record<string, unknown>>,
  reads: Reads
): Promise<{ key: string; others: Record<string, unknown> } | undefined> => {
  for (const key of Object.keys(record)) {
    const { [key]: _fault, ...others } = record;
    if (await reads(others)) {
      return { key, others };
    }
  }
};

/** `value` without what keeps the engine from reading it, each part of that named in `unread`; none when nothing of it reads. */
const readable = async (
  value: unknown,
  path: Path,
  reads: Reads,
  unread: string[]
): Promise<unknown> => {
  if (await reads(value)) {
    return value;
  }
  if (Array.isArray(value) && (await reads([]))) {
    return await readableItems(value, path, reads, unread);
  }
  if (isRecord(value)) {
    if (await reads({})) {
      return await readableFields(value, path, reads, unread);
    }
    const fault = await fieldAtFault(value, reads);
    if (fault) {
      unread.push(pathWords([...path, fault.key]));
      return fault.others;
    }
  }
  unread.push(pathWords(path));
  return undefined;
};

/** Whether Claude Code documents `key` where `path` is, or says nothing of what is there. */
const documented = (path: Path, key: string): boolean =>
  KNOWN[pathWords(path)]?.includes(key) ?? true;

/** The keys of `settings` it doesn't document. */
const unknownIn = (settings: unknown, path: Path = []): string[] =>
  isRecord(settings)
    ? Object.entries(settings).flatMap(([key, value]) =>
        documented(path, key)
          ? unknownIn(value, [...path, key])
          : [pathWords([...path, key])]
      )
    : [];

/** Whether `read` is what the engine made of the list item `written`: a number as text, an object without a field it doesn't know. */
const madeOf = (written: unknown, read: unknown): boolean => {
  if (isRecord(written) && isRecord(read)) {
    return Object.entries(read).every(([key, value]) =>
      madeOf(written[key], value)
    );
  }
  return typeof written === "object" || typeof read === "object"
    ? isDeepStrictEqual(written, read)
    : String(written) === String(read);
};

/** `written` as it was `read`, with each key it doesn't document as it is written, and what else it passed over named in `unread`. */
const asRead = (
  written: unknown,
  read: unknown,
  path: Path,
  unread: string[]
): unknown => {
  if (isRecord(written) && isRecord(read)) {
    return Object.fromEntries(
      Object.entries(written).flatMap(([key, value]) => {
        const at = [...path, key];
        if (!documented(path, key)) {
          return [[key, value]];
        }
        if (!Object.hasOwn(read, key)) {
          unread.push(pathWords(at));
          return [];
        }
        return [[key, asRead(value, read[key], at, unread)]];
      })
    );
  }
  if (Array.isArray(written) && Array.isArray(read)) {
    for (const [at, item] of written.entries()) {
      if (!read.some((one) => madeOf(item, one))) {
        unread.push(
          pathWords([...path, typeof item === "string" ? `"${item}"` : at])
        );
      }
    }
    return read;
  }
  if (!madeOf(written, read)) {
    unread.push(pathWords(path));
    return undefined;
  }
  return read;
};

/** What Claude Code reads of `settings`; `scratch` is a folder only the user reads. */
export const readClaudeSettings = async (
  settings: Readonly<Record<string, unknown>>,
  scratch: string
): Promise<SettingsReading> => {
  const read = readBy(scratch);
  const unread: string[] = [];
  const kept = await readable(
    settings,
    [],
    async (value) => (await read(value)) !== undefined,
    unread
  );
  const written = isRecord(kept) ? kept : {};
  const answered = asRead(written, (await read(written)) ?? {}, [], unread);
  return {
    settings: isRecord(answered) ? answered : {},
    unknown: unknownIn(settings),
    unread,
  };
};
