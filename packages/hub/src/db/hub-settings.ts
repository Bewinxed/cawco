/** The hub's own settings rows: the supervisor's mode, images, the fleet watch, connections, what Jev may spend, out-of-date tools. */

import type { FleetDeniedTool } from "@cawco/core/fleet";
import { FLEET_PROJECT_ID } from "@cawco/core/fleet-project";
import type { FleetWatchNotice, SetAside } from "@cawco/core/fleet-watch";
import type { OfferedMode } from "@cawco/core/harness/modes";
import {
  DEFAULT_IMAGE_SETTINGS,
  type ImageSettings,
} from "@cawco/core/image-generation";
import type { OwnTools, OwnToolsChosen } from "@cawco/core/own-tools";
import { SetAsideSchema } from "@cawco/core/stored-shapes";
import { TOOL_UPDATES_DEFAULT, type ToolUpdates } from "@cawco/core/tools";
import type { FeedbackConsent } from "@cawco/core/usability-feedback";
import {
  and,
  eq,
  getTableColumns,
  isNull,
  ne,
  type SQL,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import type { DbCore } from "./core";
import {
  FLEET_WATCH_ID,
  fleetDeniedTools,
  fleetWatchNotices,
  fleetWatchSettings,
  IMAGE_SETTINGS_ID,
  imageSettings,
  instances,
  JEV_SETTINGS_ID,
  jevSettings,
  OPENROUTER_CONNECTION_ID,
  openrouterConnection,
  projects,
  purgedSessions,
  SUPERVISOR_CONFIG_ID,
  supervisorConfig,
  TOOL_UPDATES_ID,
  toolUpdateSettings,
} from "./schema";

export interface HubSettingsDb {
  /** The fleet's choices row (`supervisor_config`) and its tool denials. */
  /** The permission mode the fleet starts a project's conversation in (`supervisor_config.caw_mode`); null for none. */
  readonly cawMode: () => OfferedMode | null;
  /** Forget the OpenRouter key. */
  readonly clearOpenRouterConnection: () => void;
  /** The fleet's denied tools, each with its replacement, in the order they were added. */
  readonly deniedTools: () => FleetDeniedTool[];
  /** The person dismissed notice `id`: {@link watchNotices} names it no more; true when it stood. */
  readonly dismissWatchNotice: (id: string) => boolean;
  /** Takes notice `id` down; true when it stood. */
  readonly dropWatchNotice: (id: string) => boolean;
  /** The hub's onboarding is over: skipped, or begun with a session. */
  readonly endFirstRun: () => void;
  /** Whether the onboarding has welcomed the fleet's first machine (`supervisor_config.first_machine_welcomed_at`). */
  readonly firstMachineWelcomed: () => boolean;
  /**
   * Whether this hub is still to be set up: no session and no project of a
   * person's is on it, no conversation was deleted from it, and nobody skipped its onboarding.
   */
  readonly firstRunOwed: () => boolean;
  /** Whether fleet watch is on for the fleet; on while no row says otherwise. */
  readonly fleetWatchOn: () => boolean;
  /**
   * Jev's own settings: the TypeSafe key the hub holds (null while none is,
   * or when the hub's key does not open it) and the suggestions switch.
   */
  readonly getJevSettings: () => {
    suggestWhileTyping: boolean;
    typesafeKey: string | null;
    typesafeKeySetAt: Date | null;
  };
  /** The stored OpenRouter key and when it was connected, or undefined while not connected. */
  readonly getOpenRouterConnection: () =>
    { apiKey: string; connectedAt: Date } | undefined;
  readonly getSupervisorConfig: () => {
    deniedTools: string[];
    updatedAt: Date;
  };
  /** The fleet's image default; core's `DEFAULT_IMAGE_SETTINGS` while no row says otherwise. */
  readonly imageSettings: () => ImageSettings;
  /** {@link watchNotices}, and those the person dismissed whose cause stands. */
  readonly keptWatchNotices: () => FleetWatchNotice[];
  /** The fleet's helpers and step lists (core own-tools.ts), each null until a person has chosen it. */
  readonly ownTools: () => OwnToolsChosen;
  /** Denies `row.tool` fleet-wide, or sets its replacement where it is denied already (none clears it). */
  readonly putDeniedTool: (row: FleetDeniedTool) => void;
  /** Raises a notice in place of the session's one of the same cause and workspace. */
  readonly putWatchNotice: (notice: FleetWatchNotice) => void;
  /** Takes `tool` off the fleet's denied tools; false where it was not on them. */
  readonly removeDeniedTool: (tool: string) => boolean;
  /** Sets {@link DbShape.cawMode}; null clears it. */
  readonly setCawMode: (mode: OfferedMode | null) => void;
  /** The first run welcomed the fleet's first machine now. */
  readonly setFirstMachineWelcomed: () => void;
  readonly setFleetWatchOn: (on: boolean) => void;
  /** Sets the fleet's image default. */
  readonly setImageSettings: (settings: ImageSettings) => void;
  /** Store (or replace) the OpenRouter key from a completed PKCE exchange. */
  readonly setOpenRouterConnection: (apiKey: string) => void;
  /** Sets whichever of the fleet's helpers and step lists `next` names. */
  readonly setOwnTools: (next: Partial<OwnTools>) => void;
  /** Turn composer suggestions on or off. Only meaningful while Jev is on. */
  readonly setSuggestWhileTyping: (enabled: boolean) => void;
  /** Sets {@link HubSettingsDb.toolUpdates}. */
  readonly setToolUpdates: (updates: ToolUpdates) => void;
  /** Hold (or replace) the TypeSafe key; null forgets it. */
  readonly setTypesafeKey: (key: string | null) => void;
  /** Sets {@link HubSettingsDb.usabilityFeedback}. */
  readonly setUsabilityFeedback: (on: boolean) => void;
  /** What the fleet does with a copy of a tool at a version CawCo does not run; core's `TOOL_UPDATES_DEFAULT` while no row says otherwise. */
  readonly toolUpdates: () => ToolUpdates;
  /** Whether agents may file usability feedback (core usability-feedback.ts): null until a person answers. */
  readonly usabilityFeedback: () => FeedbackConsent;
  /** Fleet watch's open needs-you notices, oldest first. */
  readonly watchNotices: () => FleetWatchNotice[];
}

/** The folders a notice's `raw` column names. One that doesn't read is no other notice: it says that files were set aside, and nobody can say they are gone, so it names none and stands until it is read. */
export const foldersKept = (raw: string | null): SetAside[] | null => {
  if (raw === null) {
    return null;
  }
  try {
    return z.array(SetAsideSchema).parse(JSON.parse(raw));
  } catch {
    return [];
  }
};

export const hubSettingsDb = (core: DbCore): HubSettingsDb => {
  const { db, supervisorChoices, deniedToolNames, deniedToolRows } = core;

  /** The kept notices, those that `are` alone, oldest first. */
  const noticesOf = (are?: SQL): FleetWatchNotice[] => {
    const { dismissedAt: _, ...columns } = getTableColumns(fleetWatchNotices);
    return db
      .select({
        ...columns,
        folders: sql<string | null>`${fleetWatchNotices.folders}`,
      })
      .from(fleetWatchNotices)
      .where(are)
      .orderBy(fleetWatchNotices.at)
      .all()
      .map((row) => ({
        ...row,
        at: row.at.getTime(),
        folders: foldersKept(row.folders),
      }));
  };

  return {
    endFirstRun: () => {
      supervisorChoices();
      const now = new Date();
      db.update(supervisorConfig)
        .set({ firstRunEndedAt: now, updatedAt: now })
        .where(eq(supervisorConfig.id, SUPERVISOR_CONFIG_ID))
        .run();
    },
    firstRunOwed: () =>
      supervisorChoices().firstRunEndedAt === null &&
      db.select({ id: instances.id }).from(instances).limit(1).get() ===
        undefined &&
      db
        .select({ id: projects.id })
        .from(projects)
        .where(ne(projects.id, FLEET_PROJECT_ID))
        .limit(1)
        .get() === undefined &&
      db
        .select({ id: purgedSessions.sessionId })
        .from(purgedSessions)
        .limit(1)
        .get() === undefined,
    deniedTools: deniedToolRows,
    putDeniedTool: ({ tool, useInstead }) => {
      db.insert(fleetDeniedTools)
        .values({ tool, useInstead: useInstead ?? null })
        .onConflictDoUpdate({
          target: fleetDeniedTools.tool,
          set: { useInstead: useInstead ?? null },
        })
        .run();
    },
    removeDeniedTool: (tool) =>
      db
        .delete(fleetDeniedTools)
        .where(eq(fleetDeniedTools.tool, tool))
        .returning({ tool: fleetDeniedTools.tool })
        .all().length > 0,
    cawMode: () => supervisorChoices().cawMode,
    setCawMode: (mode) => {
      supervisorChoices();
      db.update(supervisorConfig)
        .set({ cawMode: mode, updatedAt: new Date() })
        .where(eq(supervisorConfig.id, SUPERVISOR_CONFIG_ID))
        .run();
    },
    ownTools: () => {
      const { helpers, stepLists } = supervisorChoices();
      return { helpers, stepLists };
    },
    setOwnTools: (next) => {
      supervisorChoices();
      db.update(supervisorConfig)
        .set({ ...next, updatedAt: new Date() })
        .where(eq(supervisorConfig.id, SUPERVISOR_CONFIG_ID))
        .run();
    },
    usabilityFeedback: () => supervisorChoices().usabilityFeedback,
    setUsabilityFeedback: (on) => {
      supervisorChoices();
      db.update(supervisorConfig)
        .set({ usabilityFeedback: on, updatedAt: new Date() })
        .where(eq(supervisorConfig.id, SUPERVISOR_CONFIG_ID))
        .run();
    },
    firstMachineWelcomed: () =>
      supervisorChoices().firstMachineWelcomedAt !== null,
    setFirstMachineWelcomed: () => {
      supervisorChoices();
      const now = new Date();
      db.update(supervisorConfig)
        .set({ firstMachineWelcomedAt: now, updatedAt: now })
        .where(eq(supervisorConfig.id, SUPERVISOR_CONFIG_ID))
        .run();
    },
    getSupervisorConfig: () => {
      const row = supervisorChoices();
      return {
        deniedTools: deniedToolNames(),
        updatedAt: row.updatedAt,
      };
    },
    imageSettings: () => {
      const row = db
        .select()
        .from(imageSettings)
        .where(eq(imageSettings.id, IMAGE_SETTINGS_ID))
        .get();
      return row
        ? { provider: row.provider, model: row.model }
        : DEFAULT_IMAGE_SETTINGS;
    },
    setImageSettings: (settings) => {
      db.insert(imageSettings)
        .values({ id: IMAGE_SETTINGS_ID, ...settings })
        .onConflictDoUpdate({ target: imageSettings.id, set: settings })
        .run();
    },
    fleetWatchOn: () =>
      db
        .select({ value: fleetWatchSettings.on })
        .from(fleetWatchSettings)
        .where(eq(fleetWatchSettings.id, FLEET_WATCH_ID))
        .get()?.value ?? true,
    setFleetWatchOn: (on) => {
      db.insert(fleetWatchSettings)
        .values({ id: FLEET_WATCH_ID, on })
        .onConflictDoUpdate({ target: fleetWatchSettings.id, set: { on } })
        .run();
    },
    toolUpdates: () =>
      db
        .select({ value: toolUpdateSettings.updates })
        .from(toolUpdateSettings)
        .where(eq(toolUpdateSettings.id, TOOL_UPDATES_ID))
        .get()?.value ?? TOOL_UPDATES_DEFAULT,
    setToolUpdates: (updates) => {
      db.insert(toolUpdateSettings)
        .values({ id: TOOL_UPDATES_ID, updates })
        .onConflictDoUpdate({ target: toolUpdateSettings.id, set: { updates } })
        .run();
    },
    keptWatchNotices: () => noticesOf(),
    watchNotices: () => noticesOf(isNull(fleetWatchNotices.dismissedAt)),
    dismissWatchNotice: (id) =>
      db
        .update(fleetWatchNotices)
        .set({ dismissedAt: new Date() })
        .where(
          and(
            eq(fleetWatchNotices.id, id),
            isNull(fleetWatchNotices.dismissedAt)
          )
        )
        .returning({ id: fleetWatchNotices.id })
        .all().length > 0,
    putWatchNotice: (notice) => {
      const { cause, instanceId, workspaceId } = fleetWatchNotices;
      db.transaction((tx) => {
        tx.delete(fleetWatchNotices)
          .where(
            and(
              eq(instanceId, notice.instanceId),
              eq(cause, notice.cause),
              notice.workspaceId === null
                ? isNull(workspaceId)
                : eq(workspaceId, notice.workspaceId)
            )
          )
          .run();
        tx.insert(fleetWatchNotices)
          .values({ ...notice, at: new Date(notice.at) })
          .run();
      });
    },
    dropWatchNotice: (id) =>
      db
        .delete(fleetWatchNotices)
        .where(eq(fleetWatchNotices.id, id))
        .returning({ id: fleetWatchNotices.id })
        .all().length > 0,
    getOpenRouterConnection: () => {
      const row = db
        .select()
        .from(openrouterConnection)
        .where(eq(openrouterConnection.id, OPENROUTER_CONNECTION_ID))
        .get();
      // A key the hub's key does not open reads as not connected: connect again.
      return row?.apiKey
        ? { apiKey: row.apiKey, connectedAt: row.connectedAt }
        : undefined;
    },
    getJevSettings: () => {
      const row = db
        .select()
        .from(jevSettings)
        .where(eq(jevSettings.id, JEV_SETTINGS_ID))
        .get();
      return {
        typesafeKey: row?.typesafeKey || null,
        typesafeKeySetAt: row?.typesafeKey ? row.typesafeKeySetAt : null,
        suggestWhileTyping: row?.suggestWhileTyping ?? false,
      };
    },
    setTypesafeKey: (key) => {
      const typesafeKeySetAt = key === null ? null : new Date();
      db.insert(jevSettings)
        .values({ id: JEV_SETTINGS_ID, typesafeKey: key, typesafeKeySetAt })
        .onConflictDoUpdate({
          target: jevSettings.id,
          set: { typesafeKey: key, typesafeKeySetAt },
        })
        .run();
    },
    setSuggestWhileTyping: (enabled) => {
      db.insert(jevSettings)
        .values({ id: JEV_SETTINGS_ID, suggestWhileTyping: enabled })
        .onConflictDoUpdate({
          target: jevSettings.id,
          set: { suggestWhileTyping: enabled },
        })
        .run();
    },
    setOpenRouterConnection: (apiKey) => {
      const connectedAt = new Date();
      db.insert(openrouterConnection)
        .values({ id: OPENROUTER_CONNECTION_ID, apiKey, connectedAt })
        .onConflictDoUpdate({
          target: openrouterConnection.id,
          set: { apiKey, connectedAt },
        })
        .run();
    },
    clearOpenRouterConnection: () => {
      db.delete(openrouterConnection)
        .where(eq(openrouterConnection.id, OPENROUTER_CONNECTION_ID))
        .run();
    },
  };
};
