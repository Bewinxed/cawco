/**
 * What the hub says of the fleet's rows of Claude Code settings beside the
 * rows themselves: read by Claude Code's engine and joined by the functions
 * a session's machine reads and joins them with (core
 * claude-settings-read.ts, claude-settings-join.ts), so what is said is what
 * a session gets. A row the hub can't open is said by {@link unopenedNote},
 * and the key's own fault ({@link keyNote}) ahead of every row.
 */
import { dirname, join } from "node:path";
import {
  joinClaudeSettings,
  type PlacedSettings,
} from "@cawco/core/claude-settings-join";
import {
  readClaudeSettings,
  type SettingsReading,
} from "@cawco/core/claude-settings-read";
import type { UnopenedFleetRow } from "@cawco/core/fleet";
import { harnessConfigKey } from "@cawco/core/fleet-items";
import type { FleetHarnessConfig } from "@cawco/core/harness-config";
import { claudeSettingsRowsWords } from "@cawco/core/words/claude-settings-rows";
import {
  sealedWords,
  unopenedRowsWords,
} from "@cawco/core/words/unopened-rows";
import { DB_PATH } from "./config";
import type { KeyFault } from "./db/unopened-rows";

/** What Claude Code reads of a row's settings, looked at beside the hub's database, where only its user reads. */
export const readOnHub = (
  settings: Readonly<Record<string, unknown>>
): Promise<SettingsReading> =>
  readClaudeSettings(settings, join(dirname(DB_PATH), "claude-settings-read"));

/** What is said ahead of the rows when it is the hub's key that is wrong; nothing while it isn't. */
export const keyNote = (fault: KeyFault | undefined): string[] =>
  fault
    ? [
        unopenedRowsWords.listedKey(
          fault.file,
          fault.sealed.map(({ count, what }) => sealedWords[what](count))
        ),
      ]
    : [];

/** What is said of the rows: ahead of them, of each by its name, and of those that meet. */
export interface SettingsNotes {
  key: string[];
  rows: Record<string, string[]>;
  together: string[];
}

const placeOf = (row: FleetHarnessConfig): PlacedSettings["place"] => {
  if (row.projectId) {
    return "project";
  }
  return row.areaId ? "area" : "fleet";
};

/** Whether one session may take both: not one project's and another's, nor one area's and another's. */
const meet = (a: FleetHarnessConfig, b: FleetHarnessConfig): boolean =>
  placeOf(a) !== placeOf(b) ||
  (a.projectId ?? a.areaId) === (b.projectId ?? b.areaId);

/** What is said of `rows`, every one of the fleet's: a row that is off is in no session. `unopened`: those the hub can't open, and `fault`, whether its key is why. */
export const settingsNotes = async (
  rows: readonly FleetHarnessConfig[],
  unopened: readonly UnopenedFleetRow[],
  fault: KeyFault | undefined
): Promise<SettingsNotes> => {
  const lost = new Set(unopened.flatMap((row) => (row.lost ? [row.key] : [])));
  const on = await Promise.all(
    rows
      .filter((row) => row.enabled && !row.unopened)
      .map(async (row) => ({ read: await readOnHub(row.settings ?? {}), row }))
  );
  const keys = [
    ...new Set(on.flatMap(({ read }) => Object.keys(read.settings))),
  ].toSorted();
  const shared = keys.flatMap((key) => {
    const setting = on
      .filter(({ read }) => key in read.settings)
      .map(({ row }) => row);
    const met = setting.filter((row) =>
      setting.some((other) => other !== row && meet(row, other))
    );
    return met.length > 0
      ? [
          claudeSettingsRowsWords.shared(
            key,
            met.map(({ name }) => name)
          ),
        ]
      : [];
  });
  const places = Map.groupBy(
    on,
    ({ row }) => row.projectId ?? row.areaId ?? ""
  );
  const conflicts = [...places.values()].flatMap(
    (held) =>
      joinClaudeSettings(
        held.map(({ read, row }) => ({
          name: row.name,
          place: placeOf(row),
          settings: read.settings,
        }))
      ).conflicts
  );
  const shut = rows.filter((row) => row.enabled && row.unopened);
  return {
    key: keyNote(fault),
    rows: Object.fromEntries([
      ...shut.map((row) => [
        row.name,
        [
          lost.has(harnessConfigKey(row))
            ? unopenedRowsWords.listedLost
            : unopenedRowsWords.listed,
        ],
      ]),
      ...on.map(({ read, row }) => [
        row.name,
        [
          ...(read.unread.length > 0
            ? [claudeSettingsRowsWords.leftOut(read.unread)]
            : []),
          ...(read.unknown.length > 0
            ? [claudeSettingsRowsWords.unknown(read.unknown)]
            : []),
        ],
      ]),
    ]),
    together:
      shared.length > 0
        ? [
            claudeSettingsRowsWords.joined,
            ...shared,
            ...conflicts.map(claudeSettingsRowsWords.conflict),
          ]
        : [],
  };
};
