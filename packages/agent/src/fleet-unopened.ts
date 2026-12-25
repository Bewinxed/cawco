/**
 * The fleet's rows the hub keeps and can't open, as this machine takes them
 * (core fleet.ts `FleetUnopened`, in the hub's policy). The machine goes on
 * with the item it holds of such a row: the hub sends neither a new one nor
 * its removal. Where it never held one of Claude Code's settings, what those
 * refuse isn't known here, so Claude Code's sessions in their reach wait.
 */
import type {
  FleetItemStatus,
  FleetUnopened,
  MachineFleetConfig,
} from "@cawco/core/fleet";
import {
  itemKindOf,
  noProjectRows,
  projectItemOf,
  reportKeyOf,
} from "@cawco/core/fleet-items";
import { unopenedRowsWords } from "@cawco/core/words/unopened-rows";
import { within } from "./fleet-mcp-set";
import { placesNow } from "./fleet-place";

/** Whether item `id` is of the fleet's harness settings, its own or a project's. */
const isSettings = (id: string): boolean => {
  const kind = itemKindOf(id);
  return kind === "harnessConfig" || kind === "projectHarnessConfig";
};

/** The names of the servers among `unopened`, but those no machine has held since before it was said. */
export const unopenedServersIn = (
  unopened: FleetUnopened | undefined
): string[] =>
  (unopened?.items ?? []).flatMap(({ id, lost }) =>
    lost || isSettings(id) ? [] : [reportKeyOf(id) ?? id]
  );

/** What the machine says of item `id`, which the hub can't open, holding a copy of it (`held`) or none. */
const saidOf = (
  { id, lost }: FleetUnopened["items"][number],
  keyFile: string | undefined,
  held: boolean
): string => {
  if (keyFile) {
    return unopenedRowsWords.key(keyFile);
  }
  if (held) {
    return unopenedRowsWords.kept;
  }
  return isSettings(id) && !lost
    ? unopenedRowsWords.waits
    : unopenedRowsWords.absent;
};

/** What a ledger says of an item (fleet-ledger.ts). */
interface Holds {
  has: (id: string) => boolean;
  hashOf: (id: string) => string;
}

/** Each of `unopened`'s items as the machine's fault. */
export const unopenedStatuses = (
  unopened: FleetUnopened | undefined,
  ledger: Holds
): FleetItemStatus[] =>
  (unopened?.items ?? []).map((item) => ({
    id: item.id,
    hash: ledger.has(item.id) ? ledger.hashOf(item.id) : "",
    state: "failed",
    error: saidOf(item, unopened?.keyFile, ledger.has(item.id)),
  }));

/**
 * Why a start in `cwd` of a harness that runs under these rows (agent
 * harness.ts `takesSettingsRows`) waits: the settings rows that reach it,
 * which the hub can't open and this machine has no copy of; none when it
 * doesn't.
 */
export const unopenedWait = async (
  cwd: string,
  unopened: FleetUnopened | undefined,
  ledger: Holds,
  projects: MachineFleetConfig["projects"]
): Promise<string | undefined> => {
  const missing = (unopened?.items ?? []).filter(
    ({ id, lost }) => isSettings(id) && !lost && !ledger.has(id)
  );
  if (missing.length === 0) {
    return;
  }
  // A project whose only row is one of these has none here.
  const named = Object.fromEntries(
    missing.flatMap(({ id }) => {
      const projectId = projectItemOf(id)?.projectId;
      return projectId === undefined
        ? []
        : [[projectId, projects[projectId] ?? noProjectRows()]];
    })
  );
  const here = new Set(
    (await placesNow(named))
      .filter(({ path }) => within(cwd, path))
      .map(({ projectId }) => projectId)
  );
  const reach = missing.filter(({ id }) => {
    const projectId = projectItemOf(id)?.projectId;
    return projectId === undefined || here.has(projectId);
  });
  return reach.length > 0
    ? unopenedRowsWords.startWaits(
        reach.map(({ id }) => {
          const key = reportKeyOf(id) ?? id;
          return key.slice(key.indexOf(":") + 1);
        }),
        unopened?.keyFile
      )
    : undefined;
};
