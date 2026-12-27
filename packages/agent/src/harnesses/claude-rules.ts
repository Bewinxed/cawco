/**
 * How a running Claude Code follows the rules CawCo gives it: its
 * `permissions`, its hooks and its auto mode's rules, as the fleet, the
 * folder's project and CawCo set them now.
 *
 * It holds two layers of them (Claude Code 2.1.329, 2.1.358): its launch
 * settings, for its process's life, and what it was last handed as it runs
 * (`applyFlagSettings`), key by key, whole in place of what it was handed
 * before. It joins the lists of the two, and says the sum (`getSettings`).
 * So:
 *
 * - A list that lets something through ({@link launchPart}) is never in its
 *   launch settings. It is handed over ahead of the first message, so it can
 *   be taken back.
 * - What refuses, and the hooks of the start itself, are in its launch
 *   settings: no moment of its process is without them. One taken away is
 *   kept until its next start ({@link keptOf}), which it gets at its next
 *   rest (`ClaudeSession.outdated`).
 * - A process an earlier build started may hold any of them in its launch
 *   settings. One that let something through and was taken away is asked
 *   about or refused until its next start ({@link standInsOf}).
 * - What it was given is what it holds, by its own word: it is asked ahead of
 *   the first message and after every handing over, and one that lacks any of
 *   it ({@link lackedOf}) doesn't go on.
 *
 * A workspace session's hooks are in neither layer: they are its plugin's
 * (claude-hooks-lock.ts), written there whole and read again as they change.
 */
import type { Query } from "@anthropic-ai/claude-agent-sdk";
import { ALLOWING_LISTS, settingAt } from "@cawco/core/claude-settings-join";
import type { HookEvent } from "@cawco/core/hooks";
import { isRecord } from "@cawco/core/is-record";
import { fieldOf } from "../json-field";
import { pathRule, pathsBeside } from "./claude-reads";

type Settings = Readonly<Record<string, unknown>>;

/** The `permissions` that let something through. */
const ALLOWING = ["allow", "additionalDirectories"] as const;

/** What a workspace's limits set (claude-reads.ts), which change as it runs by other ways. */
const LIMITS = [
  "blockFileToolReadsOutsideWorkingDirectories",
  "blockReadsExemptPaths",
  "workingDirectoriesExclude",
] as const;

/** The setting a session's own control sets as it runs (claude.ts `CONTROL_SET_EFFORT`), in the same layer: read as a process starts alone. */
const OWN_CONTROL = "effortLevel";

/** The hooks that run as a process starts, ahead of anything it could be handed. */
const START_EVENTS: ReadonlySet<string> = new Set<HookEvent>([
  "InstructionsLoaded",
  "SessionStart",
  "Setup",
]);

const recordOf = (value: unknown): Settings => (isRecord(value) ? value : {});

const listOf = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

const stringsOf = (value: unknown): readonly string[] =>
  listOf(value).filter((one): one is string => typeof one === "string");

const without = (from: Settings, keys: readonly string[]): Settings =>
  Object.fromEntries(
    Object.entries(from).filter(([key]) => !keys.includes(key))
  );

/** The items of `held` that `want` has none of. */
const beyond = (held: unknown, want: unknown): readonly unknown[] =>
  listOf(held).filter(
    (one) => !listOf(want).some((other) => Bun.deepEquals(one, other))
  );

/** Whether `held` says what `want` does, a list in any order. */
const says = (held: unknown, want: unknown): boolean => {
  if (Array.isArray(held) && Array.isArray(want)) {
    return beyond(held, want).length === 0 && beyond(want, held).length === 0;
  }
  if (isRecord(held) && isRecord(want)) {
    return [...new Set([...Object.keys(held), ...Object.keys(want)])].every(
      (key) => says(held[key], want[key])
    );
  }
  return Bun.deepEquals(held, want);
};

/** The path of the list a workspace's limits set, which stays whole with them. */
const LIMITS_LIST = "permissions.blockReadsExemptPaths" as const;

/** `from` without its lists that let something through, but `kept`. */
const refusingPart = (
  from: Settings,
  kept: string | undefined,
  path: readonly string[] = []
): Settings =>
  Object.fromEntries(
    Object.entries(from).flatMap(([key, value]) => {
      const at = [...path, key];
      const name = at.join(".");
      if (name !== kept && ALLOWING_LISTS.some((one) => one === name)) {
        return [];
      }
      if (!isRecord(value)) {
        return [[key, value]];
      }
      const part = refusingPart(value, kept, at);
      return Object.keys(value).length > 0 && Object.keys(part).length === 0
        ? []
        : [[key, part]];
    })
  );

/** Whether `settings` hold a workspace's limits. */
const limited = (settings: Settings): boolean =>
  settingAt(settings, `permissions.${LIMITS[0]}`) === true;

/** What of the settings `want` a process is launched with: all but the lists that let something through, and `placed` hooks but those of its start. */
export const launchPart = (
  { hooks, ...want }: Settings,
  placed: Readonly<Record<string, readonly unknown[]>>
): Settings => {
  const started = Object.entries(recordOf(hooks)).flatMap(
    ([event, entries]) => {
      const kept = START_EVENTS.has(event)
        ? listOf(entries)
        : beyond(entries, placed[event]);
      return kept.length > 0 ? [[event, kept] as const] : [];
    }
  );
  return {
    ...refusingPart(want, limited(want) ? LIMITS_LIST : undefined),
    ...(started.length > 0 ? { hooks: Object.fromEntries(started) } : {}),
  };
};

/** The paths of what `want` holds and `held` doesn't. */
const lackedAt = (held: unknown, want: unknown, path: string): string[] => {
  if (isRecord(want)) {
    return Object.entries(want).flatMap(([key, value]) =>
      lackedAt(recordOf(held)[key], value, path ? `${path}.${key}` : key)
    );
  }
  const lacks = Array.isArray(want)
    ? beyond(want, held).length > 0
    : !Bun.deepEquals(held, want);
  return lacks ? [path] : [];
};

/**
 * What a process was given in `want` and doesn't hold, by path. Not a key
 * Claude Code doesn't document (`unknown`), which it may pass over, nor
 * {@link OWN_CONTROL}.
 */
export const lackedOf = (
  held: Settings,
  want: Settings,
  unknown: readonly string[]
): string[] =>
  lackedAt(held, want, "").filter(
    (path) =>
      path !== OWN_CONTROL &&
      !unknown.some((one) => path === one || path.startsWith(`${one}.`))
  );

/** What `want` lets through that a process holding `held` didn't, nor its other settings (`theirs`): each rule and folder as written, any other list by its name. */
export const gainedOf = (
  { flag, theirs }: HeldSettings,
  want: Settings
): string[] =>
  ALLOWING_LISTS.flatMap((path) => {
    const gained = beyond(settingAt(want, path), settingAt(flag, path));
    if (path === "permissions.allow") {
      return stringsOf(beyond(gained, theirs.allow));
    }
    if (path === "permissions.additionalDirectories") {
      return stringsOf(beyond(gained, theirs.additionalDirectories));
    }
    return gained.length > 0 && !(path === LIMITS_LIST && limited(want))
      ? [path]
      : [];
  });

/** The settings a process holds from CawCo, those it holds as managed, and the rules its other settings let through, as `getSettings` answers them. */
export interface HeldSettings {
  readonly flag: Settings;
  readonly managed: Settings;
  /** What the person's own and the folder's files let through too. */
  readonly theirs: Readonly<
    Record<(typeof ALLOWING)[number], readonly string[]>
  >;
}

const heldSettingsIn = (reply: unknown): HeldSettings => {
  const sources = listOf(recordOf(reply).sources).map(recordOf);
  const settingsOf = (named: string) =>
    recordOf(sources.find(({ source }) => source === named)?.settings);
  const theirs = sources
    .filter(({ source }) => source !== "flagSettings")
    .map(({ settings }) => recordOf(recordOf(settings).permissions));
  return {
    flag: settingsOf("flagSettings"),
    managed: settingsOf("policySettings"),
    theirs: {
      additionalDirectories: theirs.flatMap((one) =>
        stringsOf(one.additionalDirectories)
      ),
      allow: theirs.flatMap((one) => stringsOf(one.allow)),
    },
  };
};

/** The {@link HeldSettings} of the process `handle` runs, asked of it: `getSettings` is on the `Query` at runtime but missing from its type (sdk.d.ts 0.3.358). */
export const heldSettings = async (handle: Query): Promise<HeldSettings> => {
  const read = fieldOf(handle, "getSettings");
  if (typeof read !== "function") {
    throw new Error("its Query has no getSettings");
  }
  const reply: unknown = await read.call(handle);
  return heldSettingsIn(reply);
};

/** The rules a process still holds that were taken away. */
export interface KeptRules {
  /** The allow rules, each as it was written. */
  readonly allow: readonly string[];
  /** The folders let through. */
  readonly folders: readonly string[];
  readonly hooks: number;
  /** The rules that ask or refuse, and an auto mode's. */
  readonly others: number;
  /** Any other setting. */
  readonly settings: number;
}

export const NONE_KEPT: KeptRules = {
  allow: [],
  folders: [],
  hooks: 0,
  others: 0,
  settings: 0,
};

/** Whether `held` says anything `want` doesn't. */
const exceeds = (held: unknown, want: unknown): boolean => {
  if (isRecord(held) && isRecord(want)) {
    return Object.entries(held).some(([key, value]) =>
      exceeds(value, want[key])
    );
  }
  return Array.isArray(held)
    ? beyond(held, want).length > 0
    : !Bun.deepEquals(held, want);
};

/**
 * What `held` holds beyond `want`. Not what `own` names, CawCo's own, which
 * is replaced or changed by other ways: the workspace's hook and its read
 * limits.
 */
export const keptOf = (
  held: Settings,
  want: Settings,
  own: {
    readonly hook?: string;
    readonly limits: readonly string[];
  }
): KeptRules => {
  const holds = recordOf(held.permissions);
  const wants = recordOf(want.permissions);
  const past = (key: string) => stringsOf(beyond(holds[key], wants[key]));
  const hooks = Object.entries(recordOf(held.hooks)).flatMap(
    ([event, entries]) => beyond(entries, recordOf(want.hooks)[event])
  );
  const auto = Object.entries(recordOf(held.autoMode)).flatMap(([key, rules]) =>
    beyond(rules, recordOf(want.autoMode)[key])
  );
  const rest = [
    ...Object.entries(without(held, ["autoMode", "hooks", "permissions"])).map(
      ([key, value]) => key !== OWN_CONTROL && exceeds(value, want[key])
    ),
    ...Object.entries(
      without(holds, [
        ...ALLOWING,
        ...(limited(want) ? LIMITS : []),
        "ask",
        "deny",
      ])
    ).map(([key, value]) => exceeds(value, wants[key])),
  ];
  return {
    allow: past("allow"),
    folders: past("additionalDirectories"),
    hooks: hooks.filter(
      (entry) =>
        !(own.hook && JSON.stringify(entry).includes(JSON.stringify(own.hook)))
    ).length,
    others:
      past("ask").length +
      past("deny").filter((rule) => !own.limits.includes(rule)).length +
      auto.length,
    settings: rest.filter(Boolean).length,
  };
};

/** Whether a process holds any rule that was taken away. */
export const keepsAny = ({
  allow,
  folders,
  hooks,
  others,
  settings,
}: KeptRules): boolean =>
  allow.length + folders.length + hooks + others + settings > 0;

/**
 * The rules that stand against `kept` until its process ends: an allow rule
 * asks, and a folder refuses, all but `open`, what the session works in and
 * is let through otherwise. None for what the person's own settings allow.
 */
export const standInsOf = (
  { allow, folders }: KeptRules,
  theirs: HeldSettings["theirs"],
  open: readonly string[]
): { readonly ask: readonly string[]; readonly deny: readonly string[] } => ({
  ask: allow.filter((rule) => !theirs.allow.includes(rule)),
  deny: folders
    .filter((folder) => !theirs.additionalDirectories.includes(folder))
    .flatMap((folder) => pathsBeside(folder, open))
    .flatMap((path) => [pathRule("Read", path), pathRule("Edit", path)]),
});

/** `want` with `standIns` among its permissions. */
export const withStandIns = (
  want: Settings,
  { ask, deny }: ReturnType<typeof standInsOf>
): Settings => {
  if (ask.length + deny.length === 0) {
    return want;
  }
  const permissions = recordOf(want.permissions);
  return {
    ...want,
    permissions: {
      ...permissions,
      ask: [...listOf(permissions.ask), ...ask],
      deny: [...listOf(permissions.deny), ...deny],
    },
  };
};

/**
 * What to hand a process that holds `held` for it to hold `want`: each key
 * that is not as it is wanted, whole, and `null` for one no longer wanted
 * ("Pass `null` for a key to clear it from the flag layer", sdk.d.ts
 * 0.3.358).
 */
export const patchOf = (
  held: Settings,
  want: Settings
): Record<string, unknown> => ({
  ...Object.fromEntries(
    Object.keys(held)
      .filter((key) => !(key in want) && key !== OWN_CONTROL)
      .map((key) => [key, null])
  ),
  ...Object.fromEntries(
    Object.entries(want).filter(
      ([key, value]) => key !== OWN_CONTROL && !says(held[key], value)
    )
  ),
});
