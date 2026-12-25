/** Projects: their rows, places, links, offers, spend and notes, and folding one into another. */

import {
  type FleetSettings,
  type OnCap,
  type SettingsInEffect,
  settingsInEffect,
} from "@cawco/core/areas";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import type { MachinePath } from "@cawco/core/machine-path";
import type { ProjectNote } from "@cawco/core/project-conversation";
import type { SessionLimits } from "@cawco/core/protocol";
import { thingParentId } from "@cawco/core/triggers";
import type { StagesTemplate } from "@cawco/core/views";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { AreaRow } from "./areas";
import { projectPage } from "./artifacts";
import type { DbCore } from "./core";
import { walkOwned } from "./owned-rows";
import {
  actions,
  areas,
  artifacts,
  connectionProjects,
  delegateEvents,
  externalItems,
  fleetMemoryDocProjects,
  type HubFolder,
  instances,
  passkeySettings,
  planChanges,
  projectAccounts,
  projectFoldsOwed,
  projectLinks,
  projectNotes,
  projectOffers,
  projectPlaces,
  projects,
  queuedTaskStarts,
  queuedWorkItems,
  SESSION_LIMITS_ID,
  SPEND_SETTINGS_ID,
  sessionLimits,
  spendSettings,
  taskCommentIds,
  taskTriggers,
  usageBuckets,
  workItems,
  workspaces,
} from "./schema";
import { foldPlans } from "./session-plans";
import type { Tx } from "./tx";
import { foldWatches, followLink } from "./watches";

export type PlaceRow = typeof projectPlaces.$inferSelect;

/**
 * A project as every client reads it: its row, whose `machineId` and `cwd`
 * are its primary place, and every place it has, the primary first.
 */
export type ProjectRow = Omit<
  typeof projects.$inferSelect,
  "accountsLimited" | "cawHarness" | "cawHarnessChosen"
> & {
  /** The accounts its sessions may run on (`project_accounts`); null: every account. */
  accounts: string[] | null;
  /** The harness it was given for its Caw; null: none, and he runs on one that can (caw-runs-on.ts). */
  cawHarness: HarnessKind | null;
  /**
   * Its settings in effect, each with where it came from: its own, else its
   * area's, else the fleet's (core `settingsInEffect`), read with the row.
   * Every reader that acts on one of them reads it here.
   */
  inEffect: SettingsInEffect;
  /** Its links (`project_links`), one per repository, oldest first. */
  links: string[];
  places: PlaceRow[];
};

export type ProjectOfferRow = typeof projectOffers.$inferSelect;

/** A folder's trailing slashes, which {@link DbShape.projectHolding} reads past. */
const TRAILING_SLASHES = /\/+$/u;

/** A hub place's machine: the hub itself, which is no machine of the fleet. */
export const HUB_PLACE_MACHINE = "hub";

/** Where a place stands in its project's list: the primary checkout, other checkouts, then the hub's folder. */
const placeRank = (place: PlaceRow): number => {
  if (place.isPrimary) {
    return 0;
  }
  return { checkout: 1, hub: 2 }[place.kind];
};

/**
 * A project's primary checkout: where it is worked on, and the machine and
 * folder a client names it by. Undefined before it has a checkout (made on
 * the hub, its place still to be picked): "no checkout yet".
 */
export const checkoutOf = (project: ProjectRow): PlaceRow | undefined =>
  project.places.find((place) => place.isPrimary);

/** The project's folder on the hub, the place every project has from the start. */
const hubPlacePath = (projectId: string): HubFolder => `projects/${projectId}`;

/**
 * Each project with its places, the primary first, then oldest first, and
 * the accounts it allows: null for one not limited to some.
 */
const withPlaces = (
  rows: (typeof projects.$inferSelect)[],
  places: PlaceRow[],
  allowed: { accountId: string; projectId: string }[],
  links: { projectId: string; remote: string }[],
  above: { areas: readonly AreaRow[]; fleet: FleetSettings }
): ProjectRow[] => {
  const areaById = new Map(above.areas.map((area) => [area.id, area]));
  const linksOf = new Map<string, string[]>();
  for (const { projectId, remote } of links) {
    linksOf.set(projectId, [...(linksOf.get(projectId) ?? []), remote]);
  }
  const byProject = new Map<string, PlaceRow[]>();
  for (const place of places) {
    const listed = byProject.get(place.projectId);
    if (listed) {
      listed.push(place);
    } else {
      byProject.set(place.projectId, [place]);
    }
  }
  const accountsOf = new Map<string, string[]>();
  for (const { projectId, accountId } of allowed) {
    accountsOf.set(projectId, [
      ...(accountsOf.get(projectId) ?? []),
      accountId,
    ]);
  }
  return rows.map(({ accountsLimited, cawHarnessChosen, ...project }) => ({
    ...project,
    cawHarness: cawHarnessChosen ? project.cawHarness : null,
    inEffect: settingsInEffect(
      project,
      (project.areaId && areaById.get(project.areaId)) || null,
      above.fleet
    ),
    accounts: accountsLimited ? (accountsOf.get(project.id) ?? []) : null,
    links: linksOf.get(project.id) ?? [],
    places: (byProject.get(project.id) ?? []).sort(
      (a, b) =>
        placeRank(a) - placeRank(b) ||
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.id.localeCompare(b.id)
    ),
  }));
};

/** The project whose place holds the folder `cwd` on `machineId` (the deepest; the earliest made among equals). */
export const projectHoldingOf = (
  db: BunSQLiteDatabase,
  machineId: string,
  cwd: string
): string | undefined => {
  const at = cwd.replace(TRAILING_SLASHES, "") || "/";
  const base = sql`rtrim(${projectPlaces.path}, '/')`;
  return db
    .select({ projectId: projectPlaces.projectId })
    .from(projectPlaces)
    .innerJoin(projects, eq(projects.id, projectPlaces.projectId))
    .where(
      and(
        eq(projectPlaces.machineId, machineId),
        ne(projectPlaces.kind, "hub"),
        or(
          sql`${base} = ${at}`,
          sql`substr(${at}, 1, length(${base}) + 1) = ${base} || '/'`
        )
      )
    )
    .orderBy(
      desc(sql`length(${base})`),
      asc(projects.createdAt),
      asc(projects.id)
    )
    .limit(1)
    .get()?.projectId;
};

export interface ProjectsDb {
  /**
   * Files a place of a project. One already there for that project, machine
   * and folder is answered as it is, with `added` false. A project's first
   * checkout becomes its primary. A checkout is one the person named unless
   * `made` says CawCo made its folder (schema `made`).
   */
  readonly addPlace: (
    place:
      | {
          projectId: string;
          machineId: string;
          path: MachinePath;
          kind: "checkout";
          made?: boolean;
        }
      | {
          projectId: string;
          machineId: string;
          path: HubFolder;
          kind: "hub";
        }
  ) => { place: PlaceRow; added: boolean };
  /**
   * Links a repository (normalised remote) to a project, as the published
   * copy of hub repository `publishedFrom` when one is named: whether it was
   * not linked before.
   */
  readonly addProjectLink: (
    id: string,
    remote: string,
    publishedFrom?: string
  ) => boolean;
  /** Records the answer, filing the offer first when it was taken unprompted. */
  readonly answerProjectOffer: (
    instanceId: string,
    answer: "accepted" | "dismissed",
    projectId?: string
  ) => void;
  /** Dollars a project's Caw sessions have spent, from the usage their machines report. */
  /** Dollars the project's Caw turns have cost since `since` (ms epoch). */
  readonly cawSpentSince: (projectId: string, since: number) => number;
  /** The project's Caw conversations, ever, and when the newest of their turns was reported (ms epoch; null before any). */
  readonly cawThreads: (projectId: string) => {
    lastTurnAt: number | null;
    threads: number;
  };
  /** Every project's checkouts on `machineId`, oldest first: each one's `origin` and root commit are to read; `found`, schema `found`. */
  readonly checkoutsOn: (
    machineId: string
  ) => { found: boolean; id: string; projectId: string; path: string }[];
  /** The session project `id`'s events reach (its Caw's), by its id; null while it has none, or for an id the hub does not hold. */
  readonly conversationOf: (id: string) => string | null;
  /**
   * A project, with its folder on the hub as its first place, and the
   * checkout it was made from (`checkout`), its primary, when it has one.
   */
  readonly createProject: (project: {
    id: string;
    name: string;
    /** Its first checkout, with the root commit read there (null: none read). */
    checkout?: { machineId: string; path: MachinePath; root?: string | null };
    remote: string | null;
    /** Made with Caw: its Caw starts on. */
    caw?: boolean;
    /** The template tapped on New project, kept as tapped until its setup page is sent. */
    tapped?: StagesTemplate | null;
  }) => ProjectRow;
  /**
   * Folds a duplicate project into the one it duplicates (project-merge.ts),
   * in one transaction: its checkout and workspace places join `keepId`'s
   * (the same folder once), and every row that names it becomes `keepId`'s
   * (sessions, work items, notes, the rules scoped
   * to it, routines with their routes and polls, events, actions, relays,
   * moves, artifacts, notices, fleet rows, offers, granted connections,
   * queued starts), task ids renamed through `taskIds`; then its row goes.
   * `keepId`'s settings, allowed accounts, primary place, repositories and
   * GitHub poller stand. Answers what moved.
   */
  readonly foldProject: (
    dupId: string,
    keepId: string,
    taskIds: ReadonlyMap<string, string>
  ) => { places: number; sessions: number; workItems: number };
  /**
   * Holds `path` for checkout place `id` until its machine can read it
   * (Locate folder with the machine away, project-locate.ts); null lets
   * what is held go.
   */
  readonly holdLocate: (id: string, path: MachinePath | null) => void;
  readonly listProjects: () => ProjectRow[];
  /**
   * Points checkout place `id` at `path` on its machine (Locate folder,
   * project-locate.ts), in one transaction: the folder is one the person
   * named (`made` false: a delete never removes it), it stands there, its
   * root commit is `root` as read there, and nothing is held for it. With
   * `sameRepository`, every live repository workspace on that machine made
   * from the old folder, or a folder inside it, records the same folder
   * under `path` as its source. The place as it is now; undefined when it
   * is no checkout.
   */
  readonly locatePlace: (
    id: string,
    path: MachinePath,
    root: string | null,
    sameRepository: boolean
  ) => PlaceRow | undefined;
  /**
   * Checkout place `id`'s folder moved, files and all (folder-moves.ts): the
   * place keeps its id, its root and whether CawCo made its folder, and is
   * now at `path` on `machineId`, its folder found there.
   */
  readonly movePlace: (
    id: string,
    machineId: string,
    path: MachinePath
  ) => void;
  /** Notes a comment written under the id its device chose, once committed. */
  readonly noteTaskComment: (said: {
    id: string;
    projectId: string;
    taskId: string;
  }) => void;
  /** Files an offer; false when the session was already offered one. */
  readonly offerProject: (offer: {
    instanceId: string;
    reason: ProjectOfferRow["reason"];
    line: string;
  }) => boolean;
  /** The offers nobody has answered yet. */
  readonly openProjectOffers: () => ProjectOfferRow[];
  /** Whether passkey relay is enabled fleet-wide; false before any is set. */
  readonly passkeyRelayEnabled: () => boolean;
  /** A project with its places, or undefined for an id the hub does not hold. */
  readonly project: (id: string) => ProjectRow | undefined;
  /** The oldest project that links `remote` (normalised). */
  readonly projectByRemote: (remote: string) => ProjectRow | undefined;
  /**
   * The project whose place on `machineId` holds `cwd` most closely (core
   * `projectAt`, the rule migration 0309 placed every older row by): the
   * deepest place, the oldest project where two share it. Undefined: none.
   */
  readonly projectHolding: (
    machineId: string,
    cwd: string
  ) => string | undefined;
  /** The link a project published hub repository `segment` as, if it has. */
  readonly projectLinkPublishedFrom: (
    projectId: string,
    segment: string
  ) => string | undefined;
  /**
   * The lines of the Caw chat's own acts (caw.ts `noteOwnAct`): `add`
   * keeps one, its conversation's line, or the next one's while it has none
   * (`instanceId` null); `adopt` makes the waiting ones the conversation's
   * that just started; `of` reads a conversation's, oldest first.
   */
  readonly projectNotes: {
    add: (
      projectId: string,
      instanceId: string | null,
      note: ProjectNote
    ) => { at: number; id: string; note: ProjectNote };
    adopt: (projectId: string, instanceId: string) => void;
    of: (instanceId: string) => { at: number; id: string; note: ProjectNote }[];
  };
  /** A session's "make this a project" offer, answered or not (project-offers.ts). */
  readonly projectOffer: (instanceId: string) => ProjectOfferRow | undefined;
  /**
   * The project's spend over today and this month, each part from the usage
   * its sessions reported: its conversations', every attempt's session's and
   * every other session's. The parts add up to the totals.
   */
  readonly projectSpend: (
    projectId: string,
    since: { monthStart: number; todayStart: number }
  ) => {
    caw: { monthUsd: number; todayUsd: number };
    others: { monthUsd: number; todayUsd: number };
    items: {
      at: number;
      state: string;
      taskId: string;
      title: string;
      type: string | null;
      usd: number;
    }[];
    monthUsd: number;
    todayUsd: number;
  };
  /**
   * The project's delegated work since `since` (ms epoch), by the delegate
   * type each work item ran on (attempts, routine runs, delegates; null where
   * none was named): what their sessions reported spending in the window, and
   * how many items spent. Most first.
   */
  readonly projectSpendByType: (
    projectId: string,
    since: number
  ) => { items: number; type: string | null; usd: number }[];
  /**
   * Dollars the project has cost since `since` (ms epoch): its Caw's booked
   * turns and every other session's reported usage. What its cap counts.
   */
  readonly projectSpentSince: (projectId: string, since: number) => number;
  /**
   * The projects with a work item on `machineId`: in a workspace there,
   * whatever checkout the project has there. The machine is sent their rows
   * (fleet-sources.ts `machineFleetItems`).
   */
  readonly projectsWorkedOn: (machineId: string) => string[];
  /**
   * Removes one of a project's places. Its primary checkout and its hub
   * folder are never removed here: forgetting the project is.
   */
  readonly removePlace: (
    projectId: string,
    placeId: string
  ) => "removed" | "primary" | "missing";
  /** The fleet's session limits; none set reads as `{}`. */
  readonly sessionLimits: () => SessionLimits;
  /** Whether passkey relay is enabled fleet-wide. */
  readonly setPasskeyRelay: (enabled: boolean) => void;
  /**
   * Records whether a folder stands at checkout place `id`'s path on its
   * machine, as it was looked for: `found` from the first time one does,
   * `missing` while none does after that (schema `found`, `missing`): a new
   * project's folder its first session has not made yet is not missing.
   * Whether either changed.
   */
  readonly setPlaceFolder: (id: string, stands: boolean) => boolean;
  /** A move's "Don't move", remembered on its project; null forgets it. */
  /** Records the root commit checkout place `id` was read at. */
  readonly setPlaceRoot: (id: string, commit: string) => void;
  /** The project's spend cap and what reaching it does (project-caps.ts). */
  readonly setProjectCap: (
    id: string,
    change: Pick<ProjectRow, "capUsd" | "capPeriod" | "onCap">
  ) => void;
  /** The project's Caw: on or off, its harness, and its conversation session (caw.ts). */
  readonly setProjectCaw: (
    id: string,
    change: Partial<
      Pick<
        ProjectRow,
        | "eventsOn"
        | "cawHarness"
        | "cawMode"
        | "cawModel"
        | "conversationInstanceId"
        | "firstWords"
        | "hearsTasks"
        | "attemptsHearComments"
        | "outsiders"
        | "cawChangesSettings"
      >
    >
  ) => void;
  /** The project's name, its large files and its account, as project-edit.ts checked them. */
  readonly setProjectDetails: (
    id: string,
    change: Partial<
      Pick<
        ProjectRow,
        "account" | "accountAtLimit" | "lfsConnection" | "lfsUrl" | "name"
      >
    >
  ) => void;
  /** The project's dispatch settings: whether it dispatches, its caps, its default budget and landing. */
  readonly setProjectDispatch: (
    id: string,
    change: Partial<
      Pick<
        ProjectRow,
        | "budgetMinutes"
        | "budgetTurns"
        | "budgetUnread"
        | "budgetUsd"
        | "dispatch"
        | "lands"
        | "maxAttempts"
        | "reviewLimit"
        | "runsOn"
      >
    >
  ) => void;
  /** What the project's session review runs as: its harness, model and effort (routines.ts `setReview`). */
  readonly setProjectReview: (
    id: string,
    change: Partial<
      Pick<ProjectRow, "reviewHarness" | "reviewModel" | "reviewEffort">
    >
  ) => void;
  /** The stage template a project last had applied: its starter skills follow it. */
  readonly setProjectTemplate: (id: string, template: StagesTemplate) => void;
  /** The fleet's session limits, whole: a field absent is no limit. */
  readonly setSessionLimits: (limits: SessionLimits) => void;
  /** What reaching a cap does where a project sets nothing. */
  readonly setSpendOnCap: (onCap: OnCap) => void;
  /** What reaching a cap does where a project sets nothing; its default before any is set. */
  readonly spendOnCap: () => OnCap;
  /** Keeps a folder a session named for a project with none (schema `suggestedPath`), for the person to add. */
  readonly suggestPlace: (
    projectId: string,
    place: { machineId: string; path: MachinePath }
  ) => void;
  /** The task a comment written under the id its device chose went on (`task_comment_ids`). */
  readonly taskCommentSaid: (
    id: string
  ) => { projectId: string; taskId: string } | undefined;
}

/**
 * What a fold makes of a parent id that names a thing of the project folded
 * (core `thingParentId`): one of its tasks by its number in the kept
 * project, the project itself by the kept one's id, and a task that did not
 * come by the project. Any other id is as it was.
 */
const thingsNow = (
  dupId: string,
  keepId: string,
  taskIds: ReadonlyMap<string, string>
): ((parentId: string) => string) => {
  const project = thingParentId({ kind: "project", id: keepId });
  const things = new Map<string, string>([
    [thingParentId({ kind: "project", id: dupId }), project],
  ]);
  for (const [was, now] of taskIds) {
    things.set(
      thingParentId({ kind: "task", id: was }),
      thingParentId({ kind: "task", id: now })
    );
  }
  const tasks = thingParentId({ kind: "task", id: "" });
  return (parentId) =>
    things.get(parentId) ?? (parentId.startsWith(tasks) ? project : parentId);
};

/** The parent ids of `sessions`, and of what is kept of their reports, each as `thingNow` ({@link thingsNow}) makes it. */
const foldParents = (
  tx: Tx,
  sessions: readonly string[],
  thingNow: (parentId: string) => string
): void => {
  for (const id of sessions) {
    const parent = tx
      .select({ id: instances.parentInstanceId })
      .from(instances)
      .where(eq(instances.id, id))
      .get()?.id;
    const now = parent ? thingNow(parent) : parent;
    if (parent && now && now !== parent) {
      tx.update(instances)
        .set({ parentInstanceId: now })
        .where(eq(instances.id, id))
        .run();
      tx.update(delegateEvents)
        .set({ parentInstanceId: now })
        .where(
          and(
            eq(delegateEvents.instanceId, id),
            eq(delegateEvents.parentInstanceId, parent)
          )
        )
        .run();
    }
  }
};

export const projectsDb = (core: DbCore): ProjectsDb => {
  const { db, dropArtifacts, supervisorChoices } = core;

  /** Writes a change to a project's row; nothing for an empty one. */
  const setProject = (
    id: string,
    change: Partial<typeof projects.$inferInsert>
  ): void => {
    if (Object.keys(change).length > 0) {
      db.update(projects).set(change).where(eq(projects.id, id)).run();
    }
  };

  /**
   * Dollars the project's conversations (sessions of origin `project`) cost
   * since `since` (ms epoch), from the usage buckets every session reports.
   */
  const cawSince = (projectId: string, since: number): number =>
    db
      .select({ usd: sql<number>`coalesce(sum(${usageBuckets.costUsd}), 0)` })
      .from(usageBuckets)
      .innerJoin(instances, eq(instances.sessionId, usageBuckets.sessionId))
      .where(
        and(
          eq(instances.projectId, projectId),
          eq(instances.origin, "project"),
          sql`${usageBuckets.start} >= ${since}`
        )
      )
      .get()?.usd ?? 0;

  /** What each session of the project that spent since `monthStart` spent since then, and since `todayStart`: one that spent nothing is not in it. */
  const spentBySession = (
    projectId: string,
    { todayStart, monthStart }: { monthStart: number; todayStart: number }
  ) =>
    db
      .select({
        id: instances.id,
        origin: instances.origin,
        today: sql<number>`sum(case when ${usageBuckets.start} >= ${todayStart} then ${usageBuckets.costUsd} else 0 end)`,
        month: sql<number>`sum(${usageBuckets.costUsd})`,
      })
      .from(instances)
      .innerJoin(usageBuckets, eq(usageBuckets.sessionId, instances.sessionId))
      .where(
        and(
          eq(instances.projectId, projectId),
          gte(usageBuckets.start, monthStart)
        )
      )
      // The order `instances_project` hands them over in, so SQLite sorts
      // nothing: by id it sorted every bucket of the month, twice the time.
      .groupBy(sql`${instances}.rowid`)
      .all();

  const onCapSet = db
    .select({ value: spendSettings.onCap })
    .from(spendSettings)
    .where(eq(spendSettings.id, SPEND_SETTINGS_ID))
    .prepare();

  /** What reaching a cap does across the fleet (`spend_settings`): `both` until it is set. */
  const fleetOnCap = (): OnCap => onCapSet.get()?.value ?? "both";

  /** Whether passkey relay is enabled across the fleet (`passkey_settings`): false until set. */
  const fleetPasskeyRelay = (): boolean =>
    db
      .select({ enabled: passkeySettings.enabled })
      .from(passkeySettings)
      .where(eq(passkeySettings.id, "passkey"))
      .get()?.enabled ?? false;

  /**
   * What stands above the projects read: their areas (`areaIds`, else every
   * area) and the fleet's settings, from which each reads its settings in
   * effect ({@link withPlaces}).
   */
  const aboveProjects = (
    areaIds?: string[]
  ): { areas: AreaRow[]; fleet: FleetSettings } => {
    const fleet = { cawMode: supervisorChoices().cawMode, onCap: fleetOnCap() };
    if (areaIds?.length === 0) {
      return { areas: [], fleet };
    }
    const query = db.select().from(areas);
    return {
      areas: areaIds
        ? query.where(inArray(areas.id, areaIds)).all()
        : query.all(),
      fleet,
    };
  };

  // One project is read by nearly every request and by each project of a
  // read across them: prepared once. They run on the hub's one connection,
  // so inside a transaction they read what it has written.
  const named = sql.placeholder("id");
  const rowOf = db
    .select()
    .from(projects)
    .where(eq(projects.id, named))
    .prepare();
  const placesOf = db
    .select()
    .from(projectPlaces)
    .where(eq(projectPlaces.projectId, named))
    .prepare();
  const accountsOf = db
    .select()
    .from(projectAccounts)
    .where(eq(projectAccounts.projectId, named))
    .orderBy(sql`rowid`)
    .prepare();
  const linksOf = db
    .select()
    .from(projectLinks)
    .where(eq(projectLinks.projectId, named))
    .orderBy(asc(projectLinks.createdAt), sql`rowid`)
    .prepare();

  const conversationOf = db
    .select({ id: projects.conversationInstanceId })
    .from(projects)
    .where(eq(projects.id, named))
    .prepare();

  /** One project and its places, read inside a transaction or out of one. */
  const projectOf = (id: string): ProjectRow | undefined => {
    const row = rowOf.get({ id });
    return row
      ? withPlaces(
          [row],
          placesOf.all({ id }),
          accountsOf.all({ id }),
          linksOf.all({ id }),
          aboveProjects(row.areaId ? [row.areaId] : [])
        )[0]
      : undefined;
  };

  return {
    projectHolding: (machineId, cwd) => projectHoldingOf(db, machineId, cwd),
    listProjects: () =>
      withPlaces(
        db.select().from(projects).all(),
        db.select().from(projectPlaces).all(),
        db
          .select()
          .from(projectAccounts)
          .orderBy(sql`rowid`)
          .all(),
        db
          .select()
          .from(projectLinks)
          .orderBy(asc(projectLinks.createdAt), sql`rowid`)
          .all(),
        aboveProjects()
      ),
    conversationOf: (id) => conversationOf.get({ id })?.id ?? null,
    project: (id) => projectOf(id),
    projectsWorkedOn: (machineId) =>
      db
        .selectDistinct({ projectId: workItems.projectId })
        .from(workItems)
        .innerJoin(workspaces, eq(workspaces.id, workItems.workspaceId))
        .where(
          and(
            eq(workspaces.machineId, machineId),
            isNotNull(workItems.projectId)
          )
        )
        .all()
        .flatMap(({ projectId }) => (projectId ? [projectId] : [])),
    projectByRemote: (remote) => {
      const [oldest] = db
        .select({ id: projects.id })
        .from(projectLinks)
        .innerJoin(projects, eq(projects.id, projectLinks.projectId))
        .where(eq(projectLinks.remote, remote))
        .orderBy(asc(projects.createdAt), asc(projects.id))
        .limit(1)
        .all();
      return oldest && projectOf(oldest.id);
    },
    checkoutsOn: (machineId) =>
      db
        .select({
          found: projectPlaces.found,
          id: projectPlaces.id,
          projectId: projectPlaces.projectId,
          path: projectPlaces.path,
        })
        .from(projectPlaces)
        .where(
          and(
            eq(projectPlaces.machineId, machineId),
            eq(projectPlaces.kind, "checkout")
          )
        )
        .orderBy(asc(projectPlaces.createdAt))
        .all(),
    addProjectLink: (id, remote, publishedFrom) =>
      db.transaction((tx) => {
        const added =
          tx
            .insert(projectLinks)
            .values({
              projectId: id,
              remote,
              publishedFrom: publishedFrom ?? null,
            })
            .onConflictDoNothing()
            .returning({ remote: projectLinks.remote })
            .all().length > 0;
        // A github.com repository linked to a project that follows GitHub is watched.
        if (added) {
          followLink(tx, id, remote);
        }
        return added;
      }),
    movePlace: (id, machineId, path) => {
      db.update(projectPlaces)
        .set({
          machineId,
          path,
          found: true,
          missing: false,
        })
        .where(eq(projectPlaces.id, id))
        .run();
    },
    holdLocate: (id, path) => {
      db.update(projectPlaces)
        .set({ locateTo: path })
        .where(eq(projectPlaces.id, id))
        .run();
    },
    locatePlace: (id, path, root, sameRepository) =>
      db.transaction((tx) => {
        const was = tx
          .select()
          .from(projectPlaces)
          .where(
            and(eq(projectPlaces.id, id), eq(projectPlaces.kind, "checkout"))
          )
          .get();
        if (!was) {
          return;
        }
        if (sameRepository) {
          const from = was.path;
          const inside = `${from.endsWith("/") ? from : `${from}/`}`;
          tx.run(
            sql`UPDATE ${workspaces} SET ${sql.identifier(workspaces.repoRoot.name)} = ${path} || substr(${sql.identifier(workspaces.repoRoot.name)}, ${from.length + 1}) WHERE ${sql.identifier(workspaces.machineId.name)} = ${was.machineId} AND ${sql.identifier(workspaces.kind.name)} = 'repo' AND ${sql.identifier(workspaces.state.name)} != 'archived' AND (${sql.identifier(workspaces.repoRoot.name)} = ${from} OR substr(${sql.identifier(workspaces.repoRoot.name)}, 1, ${inside.length}) = ${inside})`
          );
        }
        return tx
          .update(projectPlaces)
          .set({
            path,
            root,
            made: false,
            missing: false,
            found: true,
            locateTo: null,
          })
          .where(eq(projectPlaces.id, id))
          .returning()
          .get();
      }),
    setPlaceRoot: (id, commit) => {
      db.update(projectPlaces)
        .set({ root: commit })
        .where(eq(projectPlaces.id, id))
        .run();
    },
    setPlaceFolder: (id, stands) =>
      db
        .update(projectPlaces)
        .set(stands ? { missing: false, found: true } : { missing: true })
        .where(
          and(
            eq(projectPlaces.id, id),
            stands
              ? or(
                  eq(projectPlaces.missing, true),
                  eq(projectPlaces.found, false)
                )
              : and(
                  eq(projectPlaces.found, true),
                  eq(projectPlaces.missing, false)
                )
          )
        )
        .returning({ id: projectPlaces.id })
        .all().length > 0,
    projectLinkPublishedFrom: (projectId, segment) =>
      db
        .select({ remote: projectLinks.remote })
        .from(projectLinks)
        .where(
          and(
            eq(projectLinks.projectId, projectId),
            eq(projectLinks.publishedFrom, segment)
          )
        )
        .get()?.remote,
    setProjectDetails: (id, change) => {
      db.update(projects).set(change).where(eq(projects.id, id)).run();
    },
    setProjectTemplate: (id, template) => {
      db.update(projects).set({ template }).where(eq(projects.id, id)).run();
    },
    projectOffer: (instanceId) =>
      db
        .select()
        .from(projectOffers)
        .where(eq(projectOffers.instanceId, instanceId))
        .get(),
    openProjectOffers: () =>
      db.select().from(projectOffers).where(isNull(projectOffers.answer)).all(),
    offerProject: ({ instanceId, reason, line }) =>
      db
        .insert(projectOffers)
        .values({ instanceId, reason, line, offeredAt: new Date() })
        .onConflictDoNothing()
        .returning({ instanceId: projectOffers.instanceId })
        .all().length > 0,
    answerProjectOffer: (instanceId, answer, projectId) => {
      const answeredAt = new Date();
      db.insert(projectOffers)
        .values({
          instanceId,
          reason: "caw",
          line: "",
          offeredAt: answeredAt,
          answer,
          answeredAt,
          projectId: projectId ?? null,
        })
        .onConflictDoUpdate({
          target: projectOffers.instanceId,
          set: { answer, answeredAt, projectId: projectId ?? null },
        })
        .run();
    },
    setProjectDispatch: (id, change) => setProject(id, change),
    setProjectCaw: (id, { cawHarness, ...change }) =>
      setProject(id, {
        ...change,
        ...(cawHarness ? { cawHarness, cawHarnessChosen: true } : {}),
      }),
    setProjectReview: (id, change) => setProject(id, change),
    setProjectCap: (id, change) => {
      db.update(projects).set(change).where(eq(projects.id, id)).run();
    },
    setPasskeyRelay: (enabled) => {
      db.insert(passkeySettings)
        .values({ id: "passkey", enabled })
        .onConflictDoUpdate({ target: passkeySettings.id, set: { enabled } })
        .run();
    },
    passkeyRelayEnabled: fleetPasskeyRelay,
    setSpendOnCap: (onCap) => {
      db.insert(spendSettings)
        .values({ id: SPEND_SETTINGS_ID, onCap })
        .onConflictDoUpdate({ target: spendSettings.id, set: { onCap } })
        .run();
    },
    setSessionLimits: (limits) => {
      const values = {
        memoryPercent: limits.memoryPercent ?? null,
        cpuPercent: limits.cpuPercent ?? null,
      };
      db.insert(sessionLimits)
        .values({ id: SESSION_LIMITS_ID, ...values })
        .onConflictDoUpdate({ target: sessionLimits.id, set: values })
        .run();
    },
    sessionLimits: () => {
      const row = db
        .select()
        .from(sessionLimits)
        .where(eq(sessionLimits.id, SESSION_LIMITS_ID))
        .get();
      const memoryPercent = row?.memoryPercent ?? undefined;
      const cpuPercent = row?.cpuPercent ?? undefined;
      return {
        ...(memoryPercent === undefined ? {} : { memoryPercent }),
        ...(cpuPercent === undefined ? {} : { cpuPercent }),
      };
    },
    spendOnCap: fleetOnCap,
    projectSpentSince: (projectId, since) =>
      db
        .select({
          usd: sql<number>`coalesce(sum(${usageBuckets.costUsd}), 0)`,
        })
        .from(usageBuckets)
        .innerJoin(instances, eq(instances.sessionId, usageBuckets.sessionId))
        .where(
          and(
            eq(instances.projectId, projectId),
            sql`${usageBuckets.start} >= ${since}`
          )
        )
        .get()?.usd ?? 0,
    cawSpentSince: (projectId, since) => cawSince(projectId, since),
    cawThreads: (projectId) => {
      const conversations = and(
        eq(instances.projectId, projectId),
        eq(instances.origin, "project")
      );
      const threads =
        db
          .select({ count: sql<number>`count(*)` })
          .from(instances)
          .where(conversations)
          .get()?.count ?? 0;
      const last =
        db
          .select({ at: sql<number | null>`max(${usageBuckets.lastTs})` })
          .from(usageBuckets)
          .innerJoin(instances, eq(instances.sessionId, usageBuckets.sessionId))
          .where(conversations)
          .get()?.at ?? null;
      return { threads, lastTurnAt: last };
    },
    projectSpend: (projectId, { todayStart, monthStart }) => {
      const spent = spentBySession(projectId, { todayStart, monthStart });
      const usdOf = new Map(spent.map((one) => [one.id, one.month]));
      // Every attempt of each task that moved this month: one of its attempts
      // was made, ended or spent in it.
      const moved = db
        .select({ taskId: workItems.taskId })
        .from(workItems)
        .where(
          and(
            eq(workItems.projectId, projectId),
            isNotNull(workItems.taskId),
            or(
              gte(workItems.createdAt, new Date(monthStart)),
              gte(workItems.endedAt, new Date(monthStart)),
              sql`${workItems.instanceId} in (select value from json_each(${JSON.stringify([...usdOf.keys()])}))`
            )
          )
        );
      const items = db
        .select({
          taskId: workItems.taskId,
          title: workItems.title,
          type: workItems.type,
          state: workItems.state,
          createdAt: workItems.createdAt,
          endedAt: workItems.endedAt,
          instanceId: workItems.instanceId,
        })
        .from(workItems)
        .where(
          and(
            eq(workItems.projectId, projectId),
            inArray(workItems.taskId, moved)
          )
        )
        .orderBy(asc(workItems.createdAt))
        .all();
      const attempts = new Set(items.map((item) => item.instanceId));
      const caw = { todayUsd: 0, monthUsd: 0 };
      const others = { todayUsd: 0, monthUsd: 0 };
      const total = { todayUsd: 0, monthUsd: 0 };
      const add = (sum: typeof total, one: (typeof spent)[number]) => {
        sum.todayUsd += one.today;
        sum.monthUsd += one.month;
      };
      for (const one of spent) {
        add(total, one);
        // A session of the project is its conversation, an attempt, or
        // neither: each counted once.
        if (one.origin === "project") {
          add(caw, one);
        } else if (!attempts.has(one.id)) {
          add(others, one);
        }
      }
      return {
        ...total,
        caw,
        others,
        // The query took only rows with a task, which its row type does not say.
        items: items.flatMap(({ taskId, ...item }) =>
          taskId === null
            ? []
            : [
                {
                  taskId,
                  title: item.title,
                  type: item.type,
                  state: item.state,
                  usd: usdOf.get(item.instanceId ?? "") ?? 0,
                  at: (item.endedAt ?? item.createdAt).getTime(),
                },
              ]
        ),
      };
    },
    projectNotes: {
      add: (projectId, instanceId, note) => {
        const row = {
          id: `note-${crypto.randomUUID()}`,
          projectId,
          instanceId,
          at: new Date(),
          note,
        };
        db.insert(projectNotes).values(row).run();
        return { at: row.at.getTime(), id: row.id, note };
      },
      adopt: (projectId, instanceId) => {
        db.update(projectNotes)
          .set({ instanceId })
          .where(
            and(
              eq(projectNotes.projectId, projectId),
              isNull(projectNotes.instanceId)
            )
          )
          .run();
      },
      of: (instanceId) =>
        db
          .select()
          .from(projectNotes)
          .where(eq(projectNotes.instanceId, instanceId))
          .orderBy(asc(projectNotes.at))
          .all()
          .map((row) => ({ at: row.at.getTime(), id: row.id, note: row.note })),
    },
    projectSpendByType: (projectId, since) =>
      db
        .select({
          type: workItems.type,
          usd: sql<number>`coalesce(sum(${usageBuckets.costUsd}), 0)`,
          items: sql<number>`count(distinct ${workItems.id})`,
        })
        .from(workItems)
        .innerJoin(instances, eq(instances.id, workItems.instanceId))
        .innerJoin(
          usageBuckets,
          eq(usageBuckets.sessionId, instances.sessionId)
        )
        .where(
          and(
            eq(workItems.projectId, projectId),
            sql`${usageBuckets.start} >= ${since}`
          )
        )
        .groupBy(workItems.type)
        .orderBy(desc(sql`coalesce(sum(${usageBuckets.costUsd}), 0)`))
        .all(),
    taskCommentSaid: (id) =>
      db
        .select({
          projectId: taskCommentIds.projectId,
          taskId: taskCommentIds.taskId,
        })
        .from(taskCommentIds)
        .where(eq(taskCommentIds.id, id))
        .get(),
    noteTaskComment: ({ id, projectId, taskId }) => {
      db.insert(taskCommentIds)
        .values({ id, projectId, taskId, saidAt: new Date() })
        .onConflictDoNothing()
        .run();
    },
    createProject: ({ id, name, checkout, remote, caw = false, tapped }) =>
      db.transaction((tx) => {
        tx.insert(projects)
          .values({
            id,
            name,
            eventsOn: caw,
            tapped: tapped ?? null,
          })
          .run();
        if (remote) {
          tx.insert(projectLinks).values({ projectId: id, remote }).run();
        }
        tx.insert(projectPlaces)
          .values({
            id: crypto.randomUUID(),
            projectId: id,
            machineId: HUB_PLACE_MACHINE,
            path: hubPlacePath(id),
            kind: "hub",
          })
          .run();
        if (checkout) {
          tx.insert(projectPlaces)
            .values({
              id: crypto.randomUUID(),
              projectId: id,
              machineId: checkout.machineId,
              path: checkout.path,
              root: checkout.root ?? null,
              kind: "checkout",
              isPrimary: true,
            })
            .run();
        }
        const created = projectOf(id);
        if (!created) {
          throw new Error(`project ${id} was not filed`);
        }
        return created;
      }),
    addPlace: (place) => {
      const added = db.transaction((tx) => {
        // The first checkout a project gains is its primary.
        const primary =
          place.kind === "checkout" &&
          !tx
            .select({ id: projectPlaces.id })
            .from(projectPlaces)
            .where(
              and(
                eq(projectPlaces.projectId, place.projectId),
                eq(projectPlaces.isPrimary, true)
              )
            )
            .get();
        if (place.kind === "checkout") {
          // The person gave it a folder: one a session suggested is answered.
          tx.update(projects)
            .set({ suggestedMachineId: null, suggestedPath: null })
            .where(eq(projects.id, place.projectId))
            .run();
        }
        return tx
          .insert(projectPlaces)
          .values({ id: crypto.randomUUID(), ...place, isPrimary: primary })
          .onConflictDoNothing()
          .returning()
          .get();
      });
      if (added) {
        return { place: added, added: true };
      }
      const standing = db
        .select()
        .from(projectPlaces)
        .where(
          and(
            eq(projectPlaces.projectId, place.projectId),
            eq(projectPlaces.machineId, place.machineId),
            eq(projectPlaces.path, place.path)
          )
        )
        .get();
      if (!standing) {
        throw new Error(
          `place ${place.machineId}:${place.path} of project ${place.projectId} was neither filed nor found`
        );
      }
      return { place: standing, added: false };
    },
    suggestPlace: (projectId, { machineId, path }) => {
      db.update(projects)
        .set({ suggestedMachineId: machineId, suggestedPath: path })
        .where(eq(projects.id, projectId))
        .run();
    },
    removePlace: (projectId, placeId) => {
      const place = db
        .select()
        .from(projectPlaces)
        .where(
          and(
            eq(projectPlaces.id, placeId),
            eq(projectPlaces.projectId, projectId)
          )
        )
        .get();
      if (!place) {
        return "missing";
      }
      if (place.isPrimary || place.kind === "hub") {
        return "primary";
      }
      db.delete(projectPlaces).where(eq(projectPlaces.id, placeId)).run();
      return "removed";
    },
    foldProject: (dupId, keepId, taskIds) =>
      db.transaction((tx) => {
        const renamed = (taskId: string | null): string | null =>
          taskId ? (taskIds.get(taskId) ?? taskId) : null;
        /** The duplicate's rows of `table`, by `column`, the kept project's; `once`: but one the kept project has under the same key, which goes. */
        const moveRows = (column: SQLiteColumn, once = false): void => {
          const owner = sql.identifier(column.name);
          tx.run(
            sql`UPDATE ${once ? sql`OR IGNORE ` : sql``}${column.table} SET ${owner} = ${keepId} WHERE ${owner} = ${dupId}`
          );
          if (once) {
            tx.run(sql`DELETE FROM ${column.table} WHERE ${owner} = ${dupId}`);
          }
        };
        let places = 0;
        let sessions = 0;
        let items = 0;
        // The duplicate's first words, not gone yet, wait on the kept
        // project where it holds none of its own.
        const wordsOf = (id: string): string | null =>
          tx
            .select({ words: projects.firstWords })
            .from(projects)
            .where(eq(projects.id, id))
            .get()?.words ?? null;
        const waiting = wordsOf(dupId);
        if (waiting !== null && wordsOf(keepId) === null) {
          tx.update(projects)
            .set({ firstWords: waiting })
            .where(eq(projects.id, keepId))
            .run();
        }
        const thingNow = thingsNow(dupId, keepId, taskIds);
        const folded = tx
          .select({ name: projects.name })
          .from(projects)
          .where(eq(projects.id, dupId))
          .get();
        if (!folded) {
          throw new Error(`project ${dupId} is not there to fold`);
        }
        const sessionsOf = tx
          .select({ id: instances.id })
          .from(instances)
          .where(eq(instances.projectId, dupId))
          .all();
        /** The connections it was granted, the kept project's once its watches have moved. */
        const granted = tx
          .select({ connectionId: connectionProjects.connectionId })
          .from(connectionProjects)
          .where(eq(connectionProjects.projectId, dupId))
          .all();
        walkOwned(
          "foldProject",
          {
            // Places: the duplicate's checkouts join, each
            // folder once; its hub folder is its own, and goes with it.
            project_places: () => {
              const kept = tx
                .select()
                .from(projectPlaces)
                .where(eq(projectPlaces.projectId, keepId))
                .all();
              const where = new Set(
                kept.map((p) => `${p.machineId}\0${p.path}`)
              );
              let primary = kept.some((p) => p.isPrimary);
              for (const place of tx
                .select()
                .from(projectPlaces)
                .where(eq(projectPlaces.projectId, dupId))
                .orderBy(asc(projectPlaces.createdAt))
                .all()) {
                const key = `${place.machineId}\0${place.path}`;
                if (place.kind === "hub" || where.has(key)) {
                  continue;
                }
                const first = !primary && place.kind === "checkout";
                primary ||= first;
                where.add(key);
                tx.insert(projectPlaces)
                  .values({
                    ...place,
                    id: crypto.randomUUID(),
                    projectId: keepId,
                    isPrimary: first,
                  })
                  .run();
                places += 1;
              }
            },
            // Its links: each repository it linked, the kept project's too.
            project_links: () => {
              for (const link of tx
                .select()
                .from(projectLinks)
                .where(eq(projectLinks.projectId, dupId))
                .all()) {
                tx.insert(projectLinks)
                  .values({ ...link, projectId: keepId })
                  .onConflictDoNothing()
                  .run();
              }
            },
            instances: () => {
              sessions = sessionsOf.length;
              tx.update(instances)
                .set({ projectId: keepId })
                .where(eq(instances.projectId, dupId))
                .run();
              const ids = sessionsOf.map(({ id }) => id);
              foldParents(tx, ids, thingNow);
              // Each step of their plans names a task by its number, and what
              // of a plan its Caw has not heard is the kept project's Caw's.
              foldPlans(tx, ids, taskIds);
              tx.update(planChanges)
                .set({ receiver: `caw:${keepId}` })
                .where(eq(planChanges.receiver, `caw:${dupId}`))
                .run();
            },
            work_items: () => {
              const moved = tx
                .select({
                  id: workItems.id,
                  parent: workItems.parentInstanceId,
                  taskId: workItems.taskId,
                })
                .from(workItems)
                .where(eq(workItems.projectId, dupId))
                .all();
              for (const item of moved) {
                tx.update(workItems)
                  .set({
                    projectId: keepId,
                    parentInstanceId: thingNow(item.parent),
                    taskId: renamed(item.taskId),
                  })
                  .where(eq(workItems.id, item.id))
                  .run();
              }
              items = moved.length;
            },
            // A routine's trigger names its task by the duplicate's number.
            // The one the kept project's index made as the task's file came
            // in gives way to it: this one holds its runs, its state and
            // its approval. One whose task did not come stays behind and
            // goes with the duplicate. What it filed came with the files
            // (tasks.ts `adopt`).
            task_triggers: () => {
              for (const trigger of tx
                .select({ id: taskTriggers.id, taskId: taskTriggers.taskId })
                .from(taskTriggers)
                .where(eq(taskTriggers.projectId, dupId))
                .all()) {
                const taskId = trigger.taskId && taskIds.get(trigger.taskId);
                if (trigger.taskId && !taskId) {
                  continue;
                }
                if (taskId) {
                  tx.delete(taskTriggers)
                    .where(
                      and(
                        eq(taskTriggers.projectId, keepId),
                        eq(taskTriggers.taskId, taskId)
                      )
                    )
                    .run();
                }
                tx.update(taskTriggers)
                  .set({ projectId: keepId, taskId })
                  .where(eq(taskTriggers.id, trigger.id))
                  .run();
              }
            },
            // An action names its task by the duplicate's number.
            actions: () => {
              for (const action of tx
                .select({ id: actions.id, taskId: actions.taskId })
                .from(actions)
                .where(
                  and(eq(actions.projectId, dupId), isNotNull(actions.taskId))
                )
                .all()) {
                tx.update(actions)
                  .set({ taskId: renamed(action.taskId) })
                  .where(eq(actions.id, action.id))
                  .run();
              }
              moveRows(actions.projectId);
            },
            // A page of a name the kept project has goes: the kept project's
            // source of that name stood (project-merge.ts copies only the
            // files it lacks), and a project's page is the project's by its
            // name.
            artifacts: () => {
              const keptNames = tx
                .select({ name: artifacts.name })
                .from(artifacts)
                .where(and(projectPage, eq(artifacts.projectId, keepId)));
              dropArtifacts(
                tx,
                and(
                  projectPage,
                  eq(artifacts.projectId, dupId),
                  inArray(artifacts.name, keptNames)
                )
              );
              moveRows(artifacts.projectId);
            },
            // The connections it was granted go with its row, and are the
            // kept project's below.
            connection_projects: () => {
              tx.delete(connectionProjects)
                .where(eq(connectionProjects.projectId, dupId))
                .run();
            },
            // Its watches (db/watches.ts `foldWatches`).
            watches: () => {
              foldWatches(tx, dupId, keepId);
              // What each connector poll saw goes with it.
              tx.update(externalItems)
                .set({ projectId: keepId })
                .where(
                  and(
                    eq(externalItems.projectId, dupId),
                    eq(externalItems.provider, "connection")
                  )
                )
                .run();
            },
            // A memory document of both stays one link to the kept project.
            fleet_memory_doc_projects: () => {
              for (const link of tx
                .select()
                .from(fleetMemoryDocProjects)
                .where(eq(fleetMemoryDocProjects.projectId, dupId))
                .all()) {
                tx.insert(fleetMemoryDocProjects)
                  .values({ path: link.path, projectId: keepId })
                  .onConflictDoNothing()
                  .run();
              }
              tx.delete(fleetMemoryDocProjects)
                .where(eq(fleetMemoryDocProjects.projectId, dupId))
                .run();
            },
            queued_task_starts: () => {
              for (const queued of tx
                .select()
                .from(queuedTaskStarts)
                .where(eq(queuedTaskStarts.projectId, dupId))
                .all()) {
                tx.insert(queuedTaskStarts)
                  .values({
                    ...queued,
                    projectId: keepId,
                    taskId: renamed(queued.taskId) ?? queued.taskId,
                  })
                  .onConflictDoNothing()
                  .run();
              }
              tx.delete(queuedTaskStarts)
                .where(eq(queuedTaskStarts.projectId, dupId))
                .run();
            },
            // A queued delegate for one of its tasks starts the task it is now.
            queued_work_items: () => {
              for (const queued of tx
                .select({
                  id: queuedWorkItems.id,
                  parent: queuedWorkItems.parentInstanceId,
                  taskId: queuedWorkItems.taskId,
                })
                .from(queuedWorkItems)
                .where(eq(queuedWorkItems.projectId, dupId))
                .all()) {
                tx.update(queuedWorkItems)
                  .set({
                    projectId: keepId,
                    parentInstanceId: thingNow(queued.parent),
                    taskId: renamed(queued.taskId),
                  })
                  .where(eq(queuedWorkItems.id, queued.id))
                  .run();
              }
            },
          },
          // Its notes each where they stand, a rule scoped to it, its
          // routines with their routes and polls, the events it took in, its
          // relays and moves, Caw's turns and calls, its notices, hooks,
          // servers, skills and its offer: the kept project's from now on,
          // where the duplicate's row going would have taken them or left
          // them naming it.
          ({ column, foldProject }) => moveRows(column, foldProject === "once")
        );
        // Granted only now, so the watches above moved with the kept project
        // following what it did; connections.ts `projectFolded` has their
        // pollers follow it.
        for (const { connectionId } of granted) {
          tx.insert(connectionProjects)
            .values({ connectionId, projectId: keepId })
            .onConflictDoNothing()
            .run();
        }
        // What is not a row is owed from here: its folder, its mock files.
        tx.insert(projectFoldsOwed)
          .values({ fromId: dupId, fromName: folded.name, intoId: keepId })
          .run();
        // Its index rows and the rest of its own rows go with it (cascade).
        tx.delete(projects).where(eq(projects.id, dupId)).run();
        return { places, sessions, workItems: items };
      }),
  };
};
