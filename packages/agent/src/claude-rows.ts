/**
 * The fleet's rows of Claude Code settings as this machine's sessions run
 * under them: each read by Claude Code's engine (core
 * claude-settings-read.ts), and those that reach one session joined (core
 * claude-settings-join.ts).
 */
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  joinClaudeSettings,
  type PlacedSettings,
} from "@cawco/core/claude-settings-join";
import {
  readClaudeSettings,
  type SettingsReading,
} from "@cawco/core/claude-settings-read";
import { CLAUDE_SETTINGS_REFUSED } from "@cawco/core/harness-config";
import { configAt, type FleetHarnessSet } from "./fleet-harness-set";
import type { FleetPlaceSet } from "./fleet-place-set";
import type { SetHarnessConfig } from "./fleet-set-rows";
import { privatePlaces, takesNoWrite } from "./private-files";

/** What Claude Code reads of a row's `settings`, looked at in the first private place that takes a file. */
export const readRow = async (
  settings: Readonly<Record<string, unknown>>
): Promise<SettingsReading> => {
  let refused: unknown;
  for (const scratch of privatePlaces("claude-settings-read")) {
    try {
      return await readClaudeSettings(settings, scratch);
    } catch (error) {
      if (!takesNoWrite(error)) {
        throw error;
      }
      refused ??= error;
    }
  }
  throw refused;
};

/** A row's settings as Claude Code reads them; one an earlier build kept is read now. */
const readingOf = async ({
  settings = {},
  unknown = [],
  unread,
}: SetHarnessConfig): Promise<SettingsReading> =>
  unread ? { settings, unknown, unread } : await readRow(settings);

const placeOf = (row: SetHarnessConfig): PlacedSettings["place"] => {
  if (row.cwd === undefined) {
    return "fleet";
  }
  return row.area ? "area" : "project";
};

/** A sandbox path as the folder it names: what `~` is, and one with neither from the session's folder. */
const folderFrom =
  (cwd: string) =>
  (path: string): string =>
    path === "~" || path.startsWith("~/")
      ? join(homedir(), path.slice(1))
      : resolve(cwd, path);

/** The settings a session in `cwd` runs under of the fleet's, its place's and its own start's, and the keys among them Claude Code doesn't document. */
export interface JoinedRows {
  readonly settings: Record<string, unknown>;
  readonly unknown: readonly string[];
}

/**
 * The fleet's rows and those of the session's `place` (fleet-harness-set.ts
 * `configAt`), and what its own start asks of the sandbox (`sandbox`),
 * joined. A key the hub refuses a row (core `CLAUDE_SETTINGS_REFUSED`) is
 * left out here too.
 */
export const joinedRows = async (
  set: FleetHarnessSet,
  place: FleetPlaceSet | undefined,
  cwd: string,
  sandbox: object | undefined
): Promise<JoinedRows> => {
  const rows = await Promise.all(
    configAt(set, place, "claudeSettings").map(async (row) => {
      const { settings, unknown } = await readingOf(row);
      return {
        placed: {
          name: row.name,
          place: placeOf(row),
          settings: Object.fromEntries(
            Object.entries(settings).filter(
              ([key]) => !CLAUDE_SETTINGS_REFUSED.includes(key)
            )
          ),
        },
        unknown,
      };
    })
  );
  const { settings } = joinClaudeSettings(
    [
      ...rows.map(({ placed }) => placed),
      ...(sandbox
        ? [{ name: "", place: "session" as const, settings: { sandbox } }]
        : []),
    ],
    folderFrom(cwd)
  );
  return { settings, unknown: rows.flatMap(({ unknown }) => unknown) };
};
