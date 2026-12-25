/**
 * The fleet's own harness config, as this machine's CawCo sessions take it:
 * its hooks and its Claude Code settings, OpenCode plugins and pi
 * extensions, every command hook pointed at the script the sync wrote for
 * it; each project's placed copies are in their place's file
 * (fleet-place-set.ts). Written whole by each fleet
 * sync (fleet.ts `converge`) into a file of CawCo's own
 * ({@link fleetHarnessSetFile}), and followed by every CawCo session as it
 * runs: Claude Code's is handed each change (claude-rules.ts), OpenCode's
 * reads it at each call through CawCo's plugin (opencode-plugin.ts), as pi's
 * does through CawCo's inline extension (pi-runtime.ts), whose own
 * extensions are read as it starts (started-with.ts). No config file the person's own `claude`, `opencode` or
 * `pi` reads holds one of them, and nothing is written into a checkout.
 */
import type { FleetItemState } from "@cawco/core/fleet";
import type { HarnessConfigKind } from "@cawco/core/harness-config";
import {
  type HookEvent,
  type HookHarness,
  type HookVerdict,
  hookUnsupported,
  hookWorkspaceNote,
} from "@cawco/core/hooks";
import { fleetHarnessSetFile } from "@cawco/core/paths/fleet";
import { type FleetPlaceSet, placeSetAt } from "./fleet-place-set";
import {
  FleetRulesUnread,
  readRules,
  rulesWhole,
  writeRules,
} from "./fleet-rules-file";
import type { SetHarnessConfig, SetHook } from "./fleet-set-rows";
import { FleetHarnessSetShape } from "./stored-shapes";

export interface FleetHarnessSet {
  /** The fleet's own Claude Code settings, OpenCode plugins and pi extensions, by `<kind>:<name>`. */
  config: Record<string, SetHarnessConfig>;
  /** The fleet's own hooks, by id. */
  hooks: Record<string, SetHook>;
}

const EMPTY: FleetHarnessSet = { config: {}, hooks: {} };

/** The set's file read: none before the first sync, and a throw for one that can't be ({@link FleetRulesUnread}). */
export const harnessSetStored = () =>
  readRules(
    fleetHarnessSetFile(),
    FleetHarnessSetShape.unwrap().partial(),
    "lost"
  );

const readSet = async (): Promise<FleetHarnessSet> => ({
  ...EMPTY,
  ...(await harnessSetStored()),
});

/** The set the last sync wrote, for what a session starts with or answers by: throws {@link FleetRulesUnread} for one that can't be read (fleet-rules-file.ts). */
export const readFleetHarnessSet = async (): Promise<FleetHarnessSet> => {
  await rulesWhole();
  return await readSet();
};

/** The set as a fleet sync reads it, which writes it: empty for one it can't read, as that sync writes every part of it. */
export const syncedHarnessSet = (): Promise<FleetHarnessSet> =>
  readSet().catch(() => EMPTY);

/** The set, written whole. */
export const writeFleetHarnessSet = (set: FleetHarnessSet): Promise<void> =>
  writeRules(fleetHarnessSetFile(), set);

/** Which of the fleet's rules a session takes: a clean one its folder's alone, a fenced one the fleet's own alone, any other both. */
export interface RulesTaken {
  readonly clean: boolean;
  readonly fence: boolean;
}

/**
 * The hooks a session in `cwd` runs at `event` ({@link hooksAt}), read as the
 * event comes; or, with rules that can't be read, the verdict in their place:
 * a call is refused, as any of them might, and the rest goes on.
 */
export const hooksNow = async (
  event: HookEvent,
  cwd: string,
  { clean, fence }: RulesTaken = { clean: false, fence: false }
): Promise<{ hooks: SetHook[] } | { verdict: HookVerdict }> => {
  try {
    const place = fence ? undefined : await placeSetAt(cwd);
    return {
      hooks: clean
        ? Object.values(place?.hooks ?? {})
        : hooksAt(await readFleetHarnessSet(), place),
    };
  } catch (error) {
    if (!(error instanceof FleetRulesUnread)) {
      throw error;
    }
    return {
      verdict:
        event === "PreToolUse" ? { block: `cawco: ${error.message}` } : {},
    };
  }
};

/**
 * What `harness` makes of each hook, by the id the machine reports it under:
 * applied (with what a workspace session makes of one that could rewrite a
 * call's input, core `hookWorkspaceNote`), or unsupported with why (core
 * `hookUnsupported`), or the failed update it refused while the version
 * before runs on (`SetHook.refused`), never left out.
 * The hooks the harness set and the places' files hold ({@link hookStatesInSet}).
 */
const hookStatesOn = (
  harness: HookHarness,
  hooks: readonly SetHook[]
): Record<string, FleetItemState> =>
  Object.fromEntries(
    hooks.map((hook) => {
      const why = hookUnsupported(harness, hook);
      // What a workspace session makes of a hook that could rewrite input.
      const note = hookWorkspaceNote(hook);
      let state: FleetItemState = { state: "applied" };
      if (why) {
        state = { state: "unsupported", detail: why };
      } else if (hook.refused) {
        state = hook.refused;
      } else if (note) {
        state = { state: "applied", detail: note };
      }
      return [hook.id, state] as const;
    })
  );

/** {@link hookStatesOn} for every hook of the set and of every place's file: what OpenCode's and pi's sessions run (harness.ts `fleetHooks`). */
export const hookStatesInSet = (
  harness: HookHarness,
  set: FleetHarnessSet,
  places: readonly FleetPlaceSet[]
): Record<string, FleetItemState> =>
  hookStatesOn(harness, [
    ...Object.values(set.hooks),
    ...places.flatMap((place) => Object.values(place.hooks)),
  ]);

/** The hooks a session runs on a harness that takes the fleet's from here: the fleet's, then those of its `place` (fleet-place-set.ts `placeSetAt`). */
export const hooksAt = (
  set: FleetHarnessSet,
  place: FleetPlaceSet | undefined
): SetHook[] => [
  ...Object.values(set.hooks),
  ...Object.values(place?.hooks ?? {}),
];

/**
 * The rows of `kind` a session loads: the fleet's own, then those of its
 * `place` (fleet-place-set.ts `placeSetAt`). Claude Code settings are joined
 * from there (claude-rows.ts `joinedRows`).
 */
export const configAt = (
  set: FleetHarnessSet,
  place: FleetPlaceSet | undefined,
  kind: HarnessConfigKind
): SetHarnessConfig[] =>
  [...Object.values(set.config), ...Object.values(place?.config ?? {})].filter(
    (row) => row.kind === kind
  );
