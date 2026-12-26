/**
 * Each place's file: what CawCo's sessions in one place (a project's
 * checkout, or a workspace clone this agent cut) take of the project's rows
 * there, beside the trees placed inside the folder itself (its
 * `.claude/skills`, `.claude/rules/cawco`). One file per place, in a dir of
 * CawCo's own (core paths/fleet.ts `fleetPlacesDir`), named by the place key
 * (core `placeKeyOf`, or its hash for a folder too deep to name a file by):
 * the fleet's converge writes each place's (fleet.ts `converge`,
 * fleet-converger.ts `#syncFleet`), a workspace's cut writes its clone's alone (fleet-converger.ts `placeClone`), and an archive removes it
 * with the clone. No place's content is in a file every session on the
 * machine reads (fleet-mcp-set.ts, fleet-harness-set.ts hold the fleet's
 * own), so a workspace's cut or archive moves nothing machine-wide.
 *
 * A session reads the file of the deepest place at or above its folder
 * ({@link placeSetAt}), found by the folder's own ancestors, as Claude Code
 * reads a folder's own map over its user scope.
 */
import { readdir, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type FleetMcpConfig, placeKeyOf } from "@cawco/core/fleet";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { fleetPlacesDir } from "@cawco/core/paths/fleet";
import { fittingName } from "@cawco/core/state-file";
import {
  dropRules,
  FleetRulesUnread,
  readRules,
  rulesWhole,
  writeRules,
} from "./fleet-rules-file";
import type { SetHarnessConfig, SetHook } from "./fleet-set-rows";
import { FleetPlaceSetShape } from "./stored-shapes";

/** What CawCo's sessions in one place take of its project's rows. */
export interface FleetPlaceSet {
  /** Its Claude Code settings, OpenCode plugins and pi extensions, by `<kind>:<name>@<place key>`. */
  config: Record<string, SetHarnessConfig>;
  /** The place's folder. */
  cwd: string;
  /** Its hooks, by `<hook id>@<place key>`, each command its script on this machine. */
  hooks: Record<string, SetHook>;
  /** Its MCP servers as this machine launches them, by the name sessions see. */
  mcp: Record<string, FleetMcpConfig>;
  /** Those of {@link mcp} the hub holds no sign-in for (fleet-mcp-set.ts `signedOutOf`), by name; none in a file written before it was kept. */
  signedOut?: string[];
  /** Its skills' dirs (`<cwd>/.claude/skills/<name>`), by name: pi, which reads no `.claude/skills`, loads them from here. */
  skills: Record<string, string>;
}

const EXT = ".json";

/** A place's file. */
const fileOf = (cwd: string): string =>
  join(fleetPlacesDir(), fittingName(placeKeyOf(cwd), EXT));

/** Every place's file on this machine. */
const placeFiles = async (): Promise<string[]> =>
  (await readdir(fleetPlacesDir()).catch((): string[] => []))
    .filter((name) => name.endsWith(EXT))
    .map((name) => join(fleetPlacesDir(), name));

/** A place's file, for what a session starts with or answers by: none when there is none; throws {@link FleetRulesUnread} for one that can't be read (fleet-rules-file.ts). */
const placeRules = (file: string): Promise<FleetPlaceSet | undefined> =>
  readRules(file, FleetPlaceSetShape, "taken-away");

/** A place's file as a fleet sync reads it, which writes it: none for one it can't read. */
const syncedPlace = (file: string): Promise<FleetPlaceSet | undefined> =>
  placeRules(file).catch(() => undefined);

/** The file of the place `cwd` as a fleet sync reads it ({@link syncedPlace}). */
export const readPlaceSet = (cwd: string): Promise<FleetPlaceSet | undefined> =>
  syncedPlace(fileOf(cwd));

/** Each place's file's writes, one after another per file, so one's fields never land over another's; other places' files are written beside them. */
const writing = makeKeyedLock<string>();

/**
 * Place `cwd`'s file with `fields` written over what it holds, every other
 * field as it stands (none for one never written): each part of a converge
 * writes its own.
 */
export const keepPlaceSet = (
  cwd: string,
  fields: Partial<Omit<FleetPlaceSet, "cwd">>
): Promise<void> =>
  writing.run(fileOf(cwd), async () => {
    const held = await readPlaceSet(cwd);
    const set: FleetPlaceSet = {
      cwd,
      config: {},
      hooks: {},
      mcp: {},
      skills: {},
      ...held,
      ...fields,
    };
    await writeRules(fileOf(cwd), set);
  });

const dropPlaceFile = (file: string): Promise<void> =>
  writing.run(file, () => dropRules(file));

/** Place `cwd`'s file taken away: the place is gone (its clone archived). */
export const dropPlaceSet = (cwd: string): Promise<void> =>
  dropPlaceFile(fileOf(cwd));

/** Each place whose file on this machine can't be read, with why. */
export const placesUnread = async (): Promise<FleetRulesUnread[]> => {
  const read = await Promise.all(
    (await placeFiles()).map((file) =>
      placeRules(file).then(
        () => undefined,
        (error: unknown) =>
          error instanceof FleetRulesUnread ? error : undefined
      )
    )
  );
  return read.filter((one) => one !== undefined);
};

/** What every place's file on this machine holds. */
export const placeSets = async (): Promise<FleetPlaceSet[]> => {
  const sets = await Promise.all((await placeFiles()).map(syncedPlace));
  return sets.filter((set): set is FleetPlaceSet => set !== undefined);
};

/** Each place's file whose folder is none of `places` taken away, one that can't be read too: a converge's places are every one there is. */
export const keepOnlyPlaceSets = async (
  places: readonly string[]
): Promise<void> => {
  const kept = new Set(places.map(fileOf));
  await Promise.all(
    (await placeFiles()).filter((file) => !kept.has(file)).map(dropPlaceFile)
  );
};

/** `path` and each folder above it, deepest first. */
const upFrom = (path: string): string[] => {
  const up: string[] = [];
  for (let at = path; ; at = dirname(at)) {
    up.push(at);
    if (dirname(at) === at) {
      return up;
    }
  }
};

/**
 * The file of the deepest place at or above `cwd`, by the folder as named
 * and as its real path; none when no place holds it.
 */
export const placeSetAt = async (
  cwd: string
): Promise<FleetPlaceSet | undefined> => {
  await rulesWhole();
  const real = await realpath(cwd).catch(() => cwd);
  for (const folder of new Set([...upFrom(cwd), ...upFrom(real)])) {
    const set = await placeRules(fileOf(folder));
    if (set) {
      return set;
    }
  }
};

/** A place's MCP servers under the keys a report names them by: `<name>@<place key>`. */
export const placedMcpKeys = (sets: readonly FleetPlaceSet[]): string[] =>
  sets.flatMap((set) =>
    Object.keys(set.mcp).map((name) => `${name}@${placeKeyOf(set.cwd)}`)
  );
