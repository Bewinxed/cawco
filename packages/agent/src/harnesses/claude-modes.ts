/**
 * The permission modes this machine's Claude Code takes, as its own settings
 * allow them: what its report says it has (claude.ts `detect`), so the hub
 * starts no session in a mode the CLI refuses (hub launches.ts `modeOf`,
 * core modes.ts `modeOn`: Auto asked where it is off runs in Bypass).
 *
 * Claude Code refuses a start in Auto when its merged settings turn it off:
 * `function F5e(e){return e.disableAutoMode==="disable"||e.permissions
 * ?.disableAutoMode==="disable"}` behind `case"settings":n="auto mode
 * disabled by settings"`, the CLI's "Cannot set permission mode to auto:
 * auto mode disabled by settings" (its bundled `claude`, agent SDK
 * 0.3.326); and in Bypass when `permissions.disableBypassPermissionsMode`
 * is `"disable"` ("bypassPermissions mode is disabled by settings"). Its
 * settings are read as the CLI merges them (the SDK's `resolveSettings`):
 * the user's and the machine's managed policy. A project's own
 * `.claude/settings.json` is the folder's, which no machine-wide report
 * can say.
 */
import { resolveSettings, type Settings } from "@anthropic-ai/claude-agent-sdk";
import type { HarnessCapabilities } from "@cawco/core/harness";
import type { OfferedMode } from "@cawco/core/harness/modes";

/** The value a Claude Code setting turns a mode off with. */
const OFF = "disable";

/** The modes `settings` turn off: Auto by `disableAutoMode`, Bypass and Full Send (Bypass on Claude Code) by `disableBypassPermissionsMode`. */
const modesOff = (settings: Settings): ReadonlySet<string> => {
  const off = new Set<OfferedMode>();
  if (
    settings.disableAutoMode === OFF ||
    settings.permissions?.disableAutoMode === OFF
  ) {
    off.add("auto");
  }
  if (settings.permissions?.disableBypassPermissionsMode === OFF) {
    off.add("bypassPermissions");
    off.add("fullSend");
  }
  return off;
};

/**
 * `capabilities` with the modes this machine's Claude Code settings turn
 * off taken out of its permission modes; as they are when the settings
 * cannot be read (the CLI says its own refusal then).
 */
export const claudeCapabilities = async (
  capabilities: HarnessCapabilities
): Promise<HarnessCapabilities> => {
  const resolved = await resolveSettings({ settingSources: ["user"] }).catch(
    (error: unknown) => {
      console.warn(
        `[claude] its settings were not read for the modes they allow: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  );
  const off = resolved ? modesOff(resolved.effective) : new Set<string>();
  return off.size === 0
    ? capabilities
    : {
        ...capabilities,
        permissionModes: capabilities.permissionModes.filter(
          (mode) => !off.has(mode)
        ),
      };
};
