/**
 * WHAT STANDS ON THIS MACHINE OF A ROW ITS BUILD DOESN'T KNOW STAYS. A
 * converge takes away what the machine holds and the fleet doesn't name. A
 * row this build can't read, and the ledger holds no earlier version of
 * (fleet-ledger.ts `unknown`: a build before the ledger refused such rows
 * took it, or a newer one did before a rollback), is named by its id alone,
 * so what the last converge wrote of it is found here, by that converge's
 * own records, and named again as it stands: a hook may be the one that
 * refuses a command.
 *
 * Most rows can say so in the fleet's own words ({@link withStanding}): a
 * skill, plugin or document at the hash last written, which a converge that
 * finds it there leaves alone. A hook and a harness setting are kept by the
 * entries sessions already take (fleet.ts, by {@link standingRowsOf}). A shared MCP
 * server ran in the agent that has ended, so nothing of it stands.
 */
import { join } from "node:path";
import {
  type FleetMcpConfig,
  type FleetMcpServer,
  type FleetMemoryDoc,
  type FleetPlugin,
  type FleetPluginPayload,
  type FleetSkillPayload,
  type PlacedFleetConfig,
  placeKeyOf,
} from "@cawco/core/fleet";
import {
  type FleetItemKind,
  itemKindOf,
  reportKeyOf,
} from "@cawco/core/fleet-items";
import { HOSTED_PREFIX } from "@cawco/core/gateway-paths";
import { placedMemoryDir } from "@cawco/core/paths/claude";
import { fleetMemoriesDir, fleetMemoryFile } from "@cawco/core/paths/fleet";
import { type FleetMcpSet, readFleetMcpSet } from "./fleet-mcp-set";
import { type FleetPlaceSet, placeSets } from "./fleet-place-set";

type Unknown = Pick<PlacedFleetConfig, "places" | "unknown">;

/** A project's copy as the last converge wrote it: its folder, its name there and its hash. */
interface PlacedCopy {
  cwd: string;
  hash: string;
  name: string;
}

/** What the last converge wrote, by its hashes: the part of Claude Code's records (fleet.ts `ClaudeFleetSidecar`) read here. */
interface Written {
  memory?: string;
  memoryDocs: Readonly<Record<string, string>>;
  placedMemory: Readonly<Record<string, PlacedCopy>>;
  placedSkills: Readonly<Record<string, PlacedCopy>>;
  skills: Readonly<Record<string, string>>;
  vendoredPlugins?: Readonly<Record<string, string>>;
}

/** The report keys of the items of `kind` this build doesn't know and holds no version of. */
const unknownKeys = (
  { unknown = [] }: Pick<Unknown, "unknown">,
  kind: FleetItemKind
): string[] =>
  unknown.flatMap((id) =>
    itemKindOf(id) === kind ? [reportKeyOf(id) ?? pluginKeyOf(id)] : []
  );

/** A plugin payload's id, which no report names: the plugin's own. */
const pluginKeyOf = (id: string): string => id.slice(id.indexOf(":") + 1);

/** A key apart at its last `@`: a placed copy's row and place (`<key>@<place key>`), a plugin's name and marketplace. */
const apart = (key: string): readonly [before: string, after: string] => {
  const at = key.lastIndexOf("@");
  return [key.slice(0, at), key.slice(at + 1)];
};

/**
 * Those of `rows` on this machine, by their report keys, that are of a row
 * of the fleet's (`own`) or a project's (`placed`) this build doesn't know. A
 * project's copy stands while its place does.
 */
export const standingRowsOf = <T extends { cwd?: string }>(
  config: Unknown,
  { own, placed }: { own?: FleetItemKind; placed: FleetItemKind },
  rows: Readonly<Record<string, T>>
): Record<string, T> => {
  const fleet = new Set(own ? unknownKeys(config, own) : []);
  const projects = new Set(unknownKeys(config, placed));
  return Object.fromEntries(
    Object.entries(rows).filter(([key, { cwd }]) =>
      cwd === undefined
        ? fleet.has(key)
        : config.places.includes(cwd) && projects.has(apart(key)[0])
    )
  );
};

/** What the file at `path` holds; none when it isn't there, and nothing for one that can't be read, which a converge leaves as it is. */
const textAt = async (path: string): Promise<string | undefined> => {
  const file = Bun.file(path);
  return (await file.exists()) ? await file.text().catch(() => "") : undefined;
};

/** Whether `config` dials the agent's own gateway for a server it ran itself (mcp-host.ts). */
const isHosted = (config: FleetMcpConfig): boolean =>
  "url" in config &&
  (URL.parse(config.url)?.pathname.startsWith(HOSTED_PREFIX) ?? false);

/** The servers of `servers` named in `names`, each a row that launches as it was last launched. */
const standingServers = (
  { servers, signedOut }: FleetMcpSet,
  names: readonly string[]
): FleetMcpServer[] =>
  names.flatMap((name) => {
    const config = servers[name];
    return config && !isHosted(config)
      ? [
          {
            name,
            config,
            enabled: true,
            ...(signedOut.includes(name)
              ? { auth: { mode: "oauth", state: "needs-auth" } as const }
              : {}),
          },
        ]
      : [];
  });

/** A place's servers of its project's rows this build doesn't know. */
const standingAt = (
  { cwd, mcp, signedOut = [] }: FleetPlaceSet,
  names: readonly string[]
): FleetMcpServer[] =>
  standingServers({ servers: mcp, signedOut }, names).map((row) => ({
    ...row,
    scope: "project",
    cwd,
    placeId: placeKeyOf(cwd),
  }));

/** The fleet's memory with what stands of its main document and of each linked one. */
const standingMemory = async (
  config: PlacedFleetConfig,
  records: Written
): Promise<PlacedFleetConfig["memory"]> => {
  const { memory } = config;
  const main =
    records.memory !== undefined && config.unknown?.includes("memory")
      ? await textAt(fleetMemoryFile())
      : undefined;
  const docs = await Promise.all(
    unknownKeys(config, "memoryDoc").map(
      async (path): Promise<FleetMemoryDoc[]> => {
        const hash = records.memoryDocs[path];
        const content =
          hash === undefined
            ? undefined
            : await textAt(join(fleetMemoriesDir(), path));
        return hash === undefined || content === undefined
          ? []
          : [{ path, content, hash }];
      }
    )
  );
  const base =
    main !== undefined && records.memory !== undefined
      ? { content: main, hash: records.memory, docs: memory?.docs ?? [] }
      : memory;
  return base && { ...base, docs: [...base.docs, ...docs.flat()] };
};

/** The plugins that stand: a row for each whose own isn't known, and each one's files at the hash last written. */
const standingPlugins = (
  config: PlacedFleetConfig,
  records: Written
): Pick<PlacedFleetConfig, "pluginPayloads" | "plugins"> => {
  const written = records.vendoredPlugins ?? {};
  const rows = unknownKeys(config, "plugin").filter((id) => written[id]);
  const stand = new Set([
    ...rows,
    ...unknownKeys(config, "pluginPayload").filter((id) => written[id]),
  ]);
  const idOf = ({ marketplace, name }: FleetPluginPayload): string =>
    `${name}@${marketplace}`;
  return {
    plugins: [
      ...config.plugins,
      ...rows.map((id): FleetPlugin => ({ id, enabled: true })),
    ],
    pluginPayloads: [
      ...config.pluginPayloads.filter((one) => !stand.has(idOf(one))),
      ...[...stand].map((id): FleetPluginPayload => {
        const [name, marketplace] = apart(id);
        return { name, marketplace, bytes: 0, hash: written[id] ?? "" };
      }),
    ],
  };
};

/** `config` with a row for what stands of each its build doesn't know, by `records` (what Claude Code's converge last wrote) and the sets sessions take. */
export const withStanding = async (
  config: PlacedFleetConfig,
  records: Written
): Promise<PlacedFleetConfig> => {
  if (!config.unknown) {
    return config;
  }
  const placedMcp = unknownKeys(config, "projectMcp");
  const [mcp, places, memory] = await Promise.all([
    readFleetMcpSet(),
    placeSets(),
    standingMemory(config, records),
  ]);
  const skills = unknownKeys(config, "skill").flatMap(
    (name): FleetSkillPayload[] => {
      const hash = records.skills[name];
      return hash === undefined ? [] : [{ name, hash }];
    }
  );
  const placedSkills = Object.entries(
    standingRowsOf(config, { placed: "projectSkill" }, records.placedSkills)
  ).map(([key, { cwd, hash, name }]): FleetSkillPayload => ({
    name,
    hash,
    cwd,
    scope: "project",
    placeId: apart(key)[1],
  }));
  const placedMemory = await Promise.all(
    Object.entries(
      standingRowsOf(config, { placed: "projectMemory" }, records.placedMemory)
    ).map(async ([key, { cwd, hash, name }]) => {
      const content = await textAt(join(placedMemoryDir(cwd), name));
      return content === undefined
        ? []
        : [
            {
              path: name,
              content,
              hash,
              cwd,
              scope: "project" as const,
              placeId: apart(key)[1],
            },
          ];
    })
  );
  return {
    ...config,
    ...standingPlugins(config, records),
    memory,
    mcp: [...config.mcp, ...standingServers(mcp, unknownKeys(config, "mcp"))],
    skills: [...config.skills, ...skills],
    placedMcp: [
      ...config.placedMcp,
      ...places
        .filter(({ cwd }) => config.places.includes(cwd))
        .flatMap((place) => standingAt(place, placedMcp)),
    ],
    placedSkills: [...config.placedSkills, ...placedSkills],
    placedMemory: [...config.placedMemory, ...placedMemory.flat()],
  };
};
