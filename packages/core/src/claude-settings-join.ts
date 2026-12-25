/**
 * How the rows of Claude Code settings that reach one session (core
 * harness-config.ts, `claudeSettings`) become the settings it runs under: the
 * one place they are joined, for a session's start, for one that runs, and
 * for what is said of the rows (hub presenters/fleet-settings.ts).
 *
 * Claude Code's own rules for settings that come from several places, taken
 * from `managedSourcesBehavior: "merge"`, which joins several
 * administrators' settings
 * (https://code.claude.com/docs/en/settings-reference#managedsourcesbehavior):
 *
 * - "Lists: Combines entries from every source". Its deny rules win over its
 *   ask rules, and those over its allow rules, whichever row holds them.
 * - "Locks: Applies the strictest value any source sets" ({@link STRICTEST}).
 * - A list of settings by name (`env`) is joined name by name.
 * - Any other value is the narrower place's: the project's over its area's,
 *   over the fleet's (core areas.ts), and in one place the last row's by
 *   name, as the rows are listed.
 */
import { dirname, matchesGlob } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { SettingSource } from "./areas";
import { isRecord } from "./is-record";

type Settings = Readonly<Record<string, unknown>>;

/** Where a row applies; `session`: what the session's own start asks for. */
type SettingsPlace = SettingSource | "session";

/** One row's settings. */
export interface PlacedSettings {
  name: string;
  place: SettingsPlace;
  settings: Settings;
}

/** Two rows of one place that say different things of one setting. */
export interface SettingsConflict {
  /** The row in force. */
  by: string;
  /** The setting, `permissions.defaultMode`; or for `refused` the rule both name. */
  key: string;
  /** The rows it is in force over. */
  over: string[];
  /** Why that one: it is the last by name, it is stricter, or it refuses what the others allow. */
  why: "last" | "refused" | "stricter";
}

const recordOf = (value: unknown): Settings => (isRecord(value) ? value : {});

const PLACES: readonly SettingsPlace[] = [
  "fleet",
  "area",
  "project",
  "session",
];

/**
 * Each value Claude Code takes from whoever sets it, the strictest first,
 * by its path: its own list (agent SDK 0.3.358, `{path, restrictive}`, which
 * 2.1.329 has too).
 */
const STRICTEST: Readonly<Record<string, readonly unknown[]>> = {
  allowManagedHooksOnly: [true],
  allowManagedMcpServersOnly: [true],
  allowManagedPermissionRulesOnly: [true],
  askUserQuestionTimeout: ["never"],
  "attribution.sessionUrl": [false],
  autoContinueAtUsageLimit: [false],
  "autoMode.classifyAllShell": [true],
  autoUploadSessions: [false],
  availableModelsMatch: ["exact"],
  channelsEnabled: [false],
  crossSessionInbound: ["refuse", "hold"],
  dialogExpiry: ["never"],
  enforceAvailableModels: [true],
  fastModePerSessionOptIn: [true],
  feedbackDrafts: ["off"],
  fileCheckpointingEnabled: [false],
  "isolation.persistHome": [false],
  "isolation.required": [true],
  isolatePeerMachines: [true],
  maxEffortLevel: ["low", "medium", "high", "xhigh", "max"],
  modelProposedGoals: ["disabled", "alwaysAsk"],
  "permissions.blockReadsOutsideWorkingDirectories": [true],
  "permissions.blockWritesOutsideWorkingDirectories": [true],
  "permissions.denyInsteadOfPrompting": [true],
  "permissions.disableAutoMode": ["disable"],
  "permissions.disableBypassPermissionsMode": ["disable"],
  "permissions.webFetchAllowRulesSkipAsk": [false],
  remoteControlAtStartup: [false],
  "remoteControl.shareHostProfile": ["off", "basic"],
  remoteMessageReceipts: ["off", "on"],
  "remoteTools.allowUnattendedServing": [false],
  "remoteTools.allowWithoutSandbox": [false],
  responseComparisonEnabled: [false],
  "sandbox.allowAppleEvents": [false],
  "sandbox.allowManagedExcludedCommandsOnly": [true],
  "sandbox.allowNestedUserNamespaces": [false],
  "sandbox.allowNewRepositories": [false],
  "sandbox.allowUnsandboxedCommands": [false],
  "sandbox.autoAllowBashIfSandboxed": [false],
  "sandbox.credentials.allowPlaintextInject": [false],
  "sandbox.credentials.preset": ["standard"],
  "sandbox.credentials.sigv4.presigned": ["deny"],
  "sandbox.credentials.sigv4.sigv4a": ["deny"],
  "sandbox.credentials.sigv4.streaming": ["deny"],
  "sandbox.enabled": [true],
  "sandbox.enableWeakerNestedSandbox": [false],
  "sandbox.enableWeakerNetworkIsolation": [false],
  "sandbox.failIfUnavailable": [true],
  "sandbox.filesystem.allowManagedReadPathsOnly": [true],
  "sandbox.filesystem.disabled": [false],
  "sandbox.limits": ["all"],
  "sandbox.network.allowAllUnixSockets": [false],
  "sandbox.network.allowLocalBinding": [false],
  "sandbox.network.allowManagedDomainsOnly": [true],
  "sandbox.network.covers": ["everything"],
  "sandbox.network.strictAllowlist": [true],
  "sandbox.windows.backend": ["sandboxuser"],
  skipAutoPermissionPrompt: [false],
  skipDangerousModePermissionPrompt: [false],
  skipWebFetchPreflight: [false],
  skipWorkflowUsageWarning: [false],
  strictPluginOnlyCustomization: [true],
  syncClaudeAiPlugins: [false],
  syncClaudeAiSkills: [false],
  useAutoModeDuringPlan: [false],
  "worktree.bgIsolation": ["worktree"],
};

/** A value whose parts mean nothing apart: one row's, whole ("Values taken whole", and `fallbackModel` and `modelPicker`, an order of their own). */
const WHOLE: ReadonlySet<string> = new Set([
  "fallbackModel",
  "modelPicker",
  "sandbox.credentials.awsPairs",
  "sandbox.network.tlsTerminate",
  "sandbox.ripgrep",
]);

/** A list by name whose every entry is one row's, whole: "That entry replaces the lower-precedence entry and inherits none of its fields". */
const WHOLE_ENTRIES: ReadonlySet<string> = new Set([
  "additionalMarketplaces",
  "extraKnownMarketplaces",
  "managedMcpServers",
]);

/** What a model's own entry of `modelSettings` stands in for, in the settings that hold both. */
const MODEL_KEYS = [
  "autoCompactWindow",
  "effortLevel",
  "maxEffortLevel",
] as const;

/** Lists that name the same things, what refuses ahead of what allows. */
const OPPOSED: readonly (readonly string[])[] = [
  ["permissions.deny", "permissions.ask", "permissions.allow"],
  ["sandbox.network.deniedDomains", "sandbox.network.allowedDomains"],
  ["sandbox.filesystem.denyRead", "sandbox.filesystem.allowRead"],
  ["sandbox.filesystem.denyWrite", "sandbox.filesystem.allowWrite"],
];

/** The lists that let something through, by path. */
export const ALLOWING_LISTS = [
  "autoMode.allow",
  "permissions.additionalDirectories",
  "permissions.allow",
  "permissions.blockReadsExemptPaths",
  "sandbox.excludedCommands",
  "sandbox.filesystem.allowRead",
  "sandbox.filesystem.allowWrite",
  "sandbox.network.allow",
  "sandbox.network.allowLocalPorts",
  "sandbox.network.allowMachLookup",
  "sandbox.network.allowUnixSockets",
  "sandbox.network.allowedDomains",
] as const;

/** What is at `path` (`sandbox.network.allowedDomains`) of `settings`. */
export const settingAt = (settings: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (at, key) => (isRecord(at) ? at[key] : undefined),
      settings
    );

const itemsAt = (settings: unknown, path: string): readonly unknown[] => {
  const at = settingAt(settings, path);
  return Array.isArray(at) ? at : [];
};

/** `settings` with what is at `path` in its place, or taken out. */
const withAt = (
  settings: Settings,
  [key, ...rest]: readonly string[],
  value: unknown
): Settings => {
  if (key === undefined) {
    return settings;
  }
  const { [key]: held, ...others } = settings;
  const next =
    rest.length > 0 ? withAt(isRecord(held) ? held : {}, rest, value) : value;
  return next === undefined ? others : { ...others, [key]: next };
};

/** The strictest-first values of the setting at `path`; none for one Claude Code takes from the narrowest place. A switch of its own naming is read by its name. */
const strictestOf = (
  path: readonly string[]
): readonly unknown[] | undefined => {
  const [key = "", , field] = path;
  if (key === "modelSettings" && path.length === 3) {
    return field === "maxEffortLevel" ? STRICTEST.maxEffortLevel : undefined;
  }
  const listed = STRICTEST[path.join(".")];
  if (listed || path.length > 1) {
    return listed;
  }
  if (key.startsWith("disable")) {
    return [true, "disable"];
  }
  return key.startsWith("enable") ? [false] : undefined;
};

/** One row's value of a setting. */
interface Held {
  row: PlacedSettings;
  value: unknown;
}

/** The value in force of `held`, wide to narrow, and what two rows of one place say differently into `said`. */
const joinedAt = (
  path: readonly string[],
  held: readonly Held[],
  said: SettingsConflict[]
): unknown => {
  const last = held.at(-1);
  if (!last || held.length === 1) {
    return last?.value;
  }
  const key = path.join(".");
  const strictest = strictestOf(path);
  const strict = strictest
    ?.map((strictly) => held.findLast((one) => one.value === strictly))
    .find((one) => one !== undefined);
  const whole =
    WHOLE.has(key) || (path.length === 2 && WHOLE_ENTRIES.has(path[0] ?? ""));
  if (!(strict || whole)) {
    const lists = held.filter((one) => Array.isArray(one.value));
    if (lists.length > 0) {
      return joinedLists(lists.map((one) => one.value));
    }
    const records = held.filter((one) => isRecord(one.value));
    if (records.length > 0 && isRecord(last.value)) {
      return joinedRecords(path, records, said);
    }
  }
  const { row, value } = strict ?? last;
  const over = held.filter(
    (one) => one.row.place === row.place && !isDeepStrictEqual(one.value, value)
  );
  if (over.length > 0) {
    said.push({
      by: row.name,
      key,
      over: over.map((one) => one.row.name),
      why: strict ? "stricter" : "last",
    });
  }
  return value;
};

const joinedLists = (lists: readonly unknown[]): unknown[] => {
  const joined: unknown[] = [];
  for (const item of lists.flat()) {
    if (!joined.some((one) => isDeepStrictEqual(one, item))) {
      joined.push(item);
    }
  }
  return joined;
};

const joinedRecords = (
  path: readonly string[],
  held: readonly Held[],
  said: SettingsConflict[]
): Settings => {
  const each = held.map(({ row, value }) => ({
    row,
    value: recordOf(value),
  }));
  const keys = new Set(each.flatMap(({ value }) => Object.keys(value)));
  return Object.fromEntries(
    [...keys].map((key) => [
      key,
      joinedAt(
        [...path, key],
        each.flatMap(({ row, value }) =>
          Object.hasOwn(value, key) ? [{ row, value: value[key] }] : []
        ),
        said
      ),
    ])
  );
};

/**
 * `rows` with each one's word on every model said of the models another row
 * names: a model's entry stands in for the general setting of its own row
 * alone ("Claude Code still applies caps from other sources",
 * settings-reference#maxeffortlevel).
 */
const byModel = (rows: readonly PlacedSettings[]): PlacedSettings[] => {
  const named = rows.flatMap(({ settings }) =>
    Object.entries(recordOf(settings.modelSettings)).flatMap(([model, entry]) =>
      MODEL_KEYS.filter((key) => key in recordOf(entry)).map((key) => ({
        key,
        model,
      }))
    )
  );
  return rows.map((row) => ({
    ...row,
    settings: named.reduce<Settings>(
      (settings, { key, model }) =>
        settings[key] === undefined ||
        key in recordOf(recordOf(settings.modelSettings)[model])
          ? settings
          : withAt(settings, ["modelSettings", model, key], settings[key]),
      row.settings
    ),
  }));
};

/** The end of a sandbox path that only says "and what is in it". */
const PATH_END = /(?:\/\*\*)?\/*$/u;
const WILD = /[*?[]/u;

/** A sandbox path without the end that only says "and what is in it". */
const plainPath = (path: string): string => path.replace(PATH_END, "") || "/";

const within = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder === "/" ? "/" : `${folder}/`);

/** `path` and each folder above it. */
const upFrom = (path: string): string[] =>
  dirname(path) === path ? [path] : [path, ...upFrom(dirname(path))];

/** Whether reading `read` again would open something `refused` refuses: a path at or in it, or a wildcard that may reach it. */
const reopens = (read: string, refused: string): boolean => {
  const path = plainPath(read);
  const shut = plainPath(refused);
  if (WILD.test(shut)) {
    return upFrom(path).some((one) => matchesGlob(one, shut));
  }
  const wild = path.search(WILD);
  if (wild < 0) {
    return within(path, shut);
  }
  const folder = plainPath(path.slice(0, path.lastIndexOf("/", wild) + 1));
  return within(folder, shut) || within(shut, folder);
};

const stringsAt = (settings: Settings, path: string): string[] =>
  itemsAt(settings, path).filter((one) => typeof one === "string");

/**
 * `row` with its sandbox under what another of `rows` refuses, as the Agent
 * SDK joins its `sandbox` option to its `settings` (sdk.d.ts 0.3.358, "With
 * `settings`"): another row's refused path, its file isolation and its
 * network lists hold.
 */
const undoingNothing = (
  row: PlacedSettings,
  rows: readonly PlacedSettings[],
  resolved: (path: string) => string
): PlacedSettings => {
  const others = rows.filter((one) => one !== row).map((one) => one.settings);
  const refusesAny = (paths: readonly string[]): boolean =>
    others.some((other) =>
      paths.some((path) => itemsAt(other, `sandbox.${path}`).length > 0)
    );
  let { settings } = row;
  const drop = (path: string): void => {
    if (settingAt(settings, path) !== undefined) {
      settings = withAt(settings, path.split("."), undefined);
    }
  };
  const refused = others.flatMap((other) =>
    stringsAt(other, "sandbox.filesystem.denyRead").map(resolved)
  );
  const read = itemsAt(settings, "sandbox.filesystem.allowRead");
  const reads = read.filter(
    (path) =>
      typeof path !== "string" ||
      !refused.some((one) => reopens(resolved(path), one))
  );
  if (reads.length < read.length) {
    settings = withAt(
      settings,
      ["sandbox", "filesystem", "allowRead"],
      reads.length > 0 ? reads : undefined
    );
  }
  if (
    settingAt(settings, "sandbox.filesystem.disabled") === true &&
    (refusesAny([
      "credentials.files",
      "filesystem.ask",
      "filesystem.deny",
      "filesystem.denyRead",
      "filesystem.denyWrite",
    ]) ||
      others.some(
        (other) => settingAt(other, "sandbox.credentials.preset") === "standard"
      ))
  ) {
    drop("sandbox.filesystem.disabled");
  }
  if (
    refusesAny([
      "network.allowedDomains",
      "network.ask",
      "network.deniedDomains",
      "network.deny",
    ]) ||
    others.some(
      (other) => settingAt(other, "sandbox.network.strictAllowlist") === true
    )
  ) {
    drop("sandbox.network.httpProxyPort");
    drop("sandbox.network.socksProxyPort");
    drop("sandbox.network.trustGitOverSsh");
  }
  return settings === row.settings ? row : { ...row, settings };
};

/** What one row of a place allows and another there refuses. */
const refusals = (rows: readonly PlacedSettings[]): SettingsConflict[] =>
  OPPOSED.flatMap((lists) =>
    lists.flatMap((refusing, at) =>
      rows.flatMap((row) =>
        stringsAt(row.settings, refusing).flatMap((item) => {
          const over = rows.filter(
            (one) =>
              one !== row &&
              one.place === row.place &&
              lists
                .slice(at + 1)
                .some((list) => stringsAt(one.settings, list).includes(item))
          );
          return over.length > 0
            ? [
                {
                  by: row.name,
                  key: item,
                  over: over.map(({ name }) => name),
                  why: "refused" as const,
                },
              ]
            : [];
        })
      )
    )
  );

/** `rows`, wide to narrow, and in one place by name: the order a single value is taken in, the last first. */
const inOrder = (rows: readonly PlacedSettings[]): PlacedSettings[] =>
  rows.toSorted((a, b) => {
    const apart = PLACES.indexOf(a.place) - PLACES.indexOf(b.place);
    if (apart !== 0) {
      return apart;
    }
    // As the hub lists them: by their names' bytes.
    return a.name < b.name ? -1 : Number(a.name > b.name);
  });

/**
 * The settings of `rows` joined, and what two of one place say differently.
 * `resolved` makes one path of a sandbox's the same as another that names
 * the same folder (`~/a`, `/home/me/a`), on the machine they are read on.
 */
export const joinClaudeSettings = (
  rows: readonly PlacedSettings[],
  resolved: (path: string) => string = (path) => path
): { conflicts: SettingsConflict[]; settings: Record<string, unknown> } => {
  const ordered = inOrder(rows);
  const conflicts = refusals(ordered);
  const held = byModel(
    ordered.map((row) => undoingNothing(row, ordered, resolved))
  );
  return {
    settings: {
      ...joinedRecords(
        [],
        held.map((row) => ({ row, value: row.settings })),
        conflicts
      ),
    },
    conflicts,
  };
};
