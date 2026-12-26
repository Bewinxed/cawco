/**
 * The fleet's whole configuration as the dashboard reads it.
 */

import type { SkillFile } from "@cawco/core/fleet";
import { maskMcpServer } from "@cawco/core/fleet-secrets";
import { traitsOf } from "@cawco/core/harness/traits";
import type { SupportedCommands } from "@cawco/core/session-messages";
import {
  type ListedSkill,
  listedSkill,
  pluginListing,
} from "@cawco/core/skill-listing";
import { Elysia, t } from "elysia";
import type { HubContext } from "../hub-context";
import { boundTo, unbound } from "../project-placements";

type FleetCallsContext = Pick<
  HubContext,
  | "db"
  | "fleetMcp"
  | "marketplaceLinks"
  | "mcpReady"
  | "pluginRow"
  | "skillRow"
  | "unpushable"
>;

/**
 * The fleet's whole configuration as the dashboard reads it: the routes
 * answer it, and the admin tools read it directly.
 *
 * The skills come back as rows rather than as part of the config: what the
 * machines get carries every skill's files, and a page that only lists them
 * must not weigh what the fleet weighs. The subagents do carry their files —
 * a definition is a page of markdown, and an editor that has to fetch each
 * one again is a round trip for nothing.
 */
export const fleetCalls = (ctx: FleetCallsContext) => ({
  /** The fleet's desired state (NEW.md §11), every table at once: it is one page in the dashboard and one `syncFleetConfig` on a machine. */
  read: async () => {
    const { db, fleetMcp, marketplaceLinks, pluginRow, skillRow, unpushable } =
      ctx;
    await ctx.mcpReady;
    await fleetMcp.ready();
    const { mcp, marketplaces } = db.fleetConfig();
    return {
      // The plugins come from `listPlugins`, not from `fleetConfig`: the
      // config is what a MACHINE is sent, and it carries neither the hash a
      // resolve produced nor the sentence a failed one left. The dashboard
      // needs both — a plugin the hub could not fetch and a plugin a machine
      // would not install are different faults with different fixes.
      config: {
        // Every secret said as set, never its value (core fleet-secrets.ts).
        mcp: mcp.map(maskMcpServer),
        marketplaces,
        plugins: db.listPlugins().map(pluginRow),
      },
      // Links with no row yet: under way, or refused and not let go.
      links: [...marketplaceLinks.values()],
      skills: db.listSkills().map(skillRow),
      agents: db.listFleetAgents(),
      memory: db.getFleetMemory() ?? null,
      // The linked documents carry their files for the same reason the
      // subagents do: each one is a page of markdown, and the panel that
      // lists them is the panel that edits them.
      memoryDocs: db.listFleetMemoryDocs(),
      unpushable: Object.fromEntries(unpushable),
    };
  },
});

/** A fetched copy's names, by what it is a copy of: read again only once its files change. */
const listings = new Map<string, { hash: string; listed: ListedSkill[] }>();

const listingOf = (
  key: string,
  { hash, files }: { files?: SkillFile[]; hash: string },
  list: (
    paths: readonly string[],
    read: (path: string) => string
  ) => ListedSkill[]
): ListedSkill[] => {
  const kept = listings.get(key);
  if (kept?.hash === hash) {
    return kept.listed;
  }
  if (!files) {
    return [];
  }
  const texts = new Map(files.map((file) => [file.path, file.contentBase64]));
  const listed = list([...texts.keys()], (path) =>
    Buffer.from(texts.get(path) ?? "", "base64").toString("utf8")
  );
  listings.set(key, { hash, listed });
  return listed;
};

/**
 * Every skill and plugin command CawCo has, as the `/` menu lists them: the
 * fleet's, CawCo's own, every plugin's and `projectId`'s. No machine, folder
 * or harness is asked: each has them all.
 */
const fleetCommands = (
  db: FleetCallsContext["db"],
  projectId: string | undefined
): SupportedCommands => {
  const { skills, pluginPayloads } = db.fleetConfig();
  const areaId = projectId ? db.project(projectId)?.areaId : undefined;
  const reaching = [
    ...unbound(skills),
    ...(projectId ? boundTo(skills, projectId, areaId ?? null) : []),
  ];
  const listed = [
    ...reaching.flatMap((skill) =>
      listingOf(`skill:${skill.name}`, skill, (paths, read) =>
        paths
          .filter((path) => path === "SKILL.md")
          .flatMap((path) => listedSkill(skill.name, path, read(path)) ?? [])
      )
    ),
    ...pluginPayloads.flatMap((plugin) =>
      listingOf(
        `plugin:${plugin.name}@${plugin.marketplace}`,
        plugin,
        (paths, read) => pluginListing(plugin.name, paths, read)
      )
    ),
  ];
  return listed.map(({ name, description }) => ({
    name,
    description,
    argumentHint: "",
    kind: "skill",
  }));
};

/**
 * The skills session `asked` has, by the names a message gives them: those
 * its newest `init` listed, and, for a harness that lists no plugin's or
 * before any `init`, CawCo's own besides ({@link fleetCommands}), as the
 * conversation's `/` menu joins the two (dashboard SessionPane `commands`).
 * No machine is asked, so a sleeping session answers. None for no such
 * session.
 */
const sessionSkills = (
  db: FleetCallsContext["db"],
  asked: string
): SupportedCommands => {
  const [row] = db.getInstancesByIds([db.instanceIdOf(asked)]);
  if (!row) {
    return [];
  }
  const own = db.instanceCommands(row.id)?.skills ?? [];
  const fleet = fleetCommands(db, row.projectId ?? undefined);
  const said = new Map(fleet.map((skill) => [skill.name, skill]));
  const whole = own.length > 0 && traitsOf(row.harness).loadsPlugins;
  return [...new Set([...own, ...(whole ? [] : said.keys())])].map((name) => ({
    name,
    description: said.get(name)?.description ?? "",
    argumentHint: "",
    kind: "skill",
  }));
};

export const fleetRoutes = (ctx: FleetCallsContext) => {
  const { read } = fleetCalls(ctx);
  return (
    new Elysia()
      .get("/api/fleet", () => read())
      .get(
        "/api/fleet/commands",
        { query: t.Object({ project: t.Optional(t.String()) }) },
        ({ query }) => fleetCommands(ctx.db, query.project)
      )
      // What `/` names in a comment, a note or a reply this session will read.
      // The dashboard's alone, so out of the app's API document.
      .get(
        "/api/instances/:id/skills",
        { detail: { hide: true } },
        ({ params }) => sessionSkills(ctx.db, params.id)
      )
  );
};
