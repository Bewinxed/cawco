import { controllerOf } from "@cawco/core/controller";
import type { InstanceRow } from "@cawco/core/protocol";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { ElysiaStatus, problem } from "elysia";
import type { ArtifactServiceDeps } from "./artifacts/deps";
import type { DbShape } from "./db";
import type { AttemptAsk } from "./db/stored-types";
import type { DelegateResult } from "./delegate-result";
import type { Dispatcher } from "./dispatch";
import type { Places } from "./places";

import type { createTreeStops } from "./tree-stops";
import type { WorkItemRequest, WorkItemStart, WorkItems } from "./work-items";
import type { DiscardAsked, Discarded } from "./workspace-discards";
import type { Unlanded } from "./workspaces";

/** What the work-item calls act through (server.ts's hub context holds each). */
export interface WorkItemCallsDeps {
  /** What a session's workspace holds on no remote, or why it could not be read. */
  readonly coldWork: (
    instanceId: string
  ) => Promise<Unlanded | { error: string } | null>;
  readonly db: DbShape;
  /** A `delegate` naming its task: an attempt at it (dispatch.ts), or what stops it (server.ts `delegatedAttempt`). */
  readonly delegatedAttempt: (
    asked: AttemptAsk &
      Pick<
        WorkItemRequest,
        | "clean"
        | "cwd"
        | "host"
        | "machineId"
        | "parentInstanceId"
        | "workspace"
      > & { task: string }
  ) => Promise<
    | DelegateResult
    | ReturnType<
        typeof problem<400, { code: "delegate-task-clean"; detail: string }>
      >
    | ReturnType<
        typeof problem<400, { code: "delegate-task-placed"; detail: string }>
      >
    | ReturnType<
        typeof problem<
          400,
          { code: "delegate-task-no-project"; detail: string }
        >
      >
    | Exclude<Awaited<ReturnType<Dispatcher["startAttempt"]>>, { task: string }>
  >;
  /**
   * Asks the person whether workspace `id` goes (asks.ts); a problem when
   * the workspace is not the session's, without a reason, or for a session
   * the hub does not have (artifact-events.ts `discardAsked`).
   */
  readonly discardAsked: (
    from: string,
    id: string,
    reason: string | undefined
  ) => Promise<DiscardAsked>;
  /** Workspace `id` discarded for `from` (artifact-events.ts `discarded`): what it says, or the problem that stopped it. */
  readonly discarded: (
    from: string,
    id: string,
    arg2?: { approved?: boolean }
  ) => Promise<Discarded>;
  /** Where a handle's work is, and whether a session reaches it (places.ts). */
  readonly places: Pick<Places, "placeOf" | "reachedPlace">;
  /**
   * The tree `at` stands for now, a retired workspace brought back first
   * (artifact-events.ts `placeWhere`): every use of a workspace by name
   * reads it so, `from` among them.
   */
  readonly placeWhere: ArtifactServiceDeps["placeWhere"];
  /** A session as the fleet names it. */
  readonly sessionName: (row: {
    derivedTitle?: string | null;
    id: string;
    title?: string | null;
  }) => string;
  readonly treeStops: ReturnType<typeof createTreeStops>;
  readonly workItems: WorkItems;
}

/** What `delegate` started (`POST /api/work-items` answers it too): the item, its session and workspace; or queued for owned files, with neither yet. */
const delegated = (
  started: WorkItemStart | { queued: string; text: string },
  asked: string
): DelegateResult =>
  "queued" in started
    ? {
        state: "queued",
        queued: started.queued,
        title: asked.trim(),
        text: started.text,
      }
    : {
        state: "started",
        workItemId: started.item.id,
        workspaceId: started.workspace.id,
        ...(started.workspace.tmp
          ? { workspaceTmp: started.workspace.tmp }
          : {}),
        instanceId: started.item.instanceId,
        title: started.item.title,
        text: started.text,
      };

/** What `delegate` asks for, as its route's body takes it. */
/** What a `delegate` call names of the session it starts; one naming no type runs as "medium" (work-items' default). */
interface DelegateNamed {
  fork?: boolean;
  harness?: string;
  model?: string;
  parentInstanceId: string;
  prompt: string;
  title: string;
  type?: string;
  workspace?: string;
}

type DelegateAsk = DelegateNamed &
  Omit<Parameters<WorkItemCallsDeps["delegatedAttempt"]>[0], "task"> & {
    task?: string;
  };

/**
 * THE CALLS a session's work-item tools make (delegation-actions.ts), each
 * the same function its route calls (routes/work-items.ts,
 * routes/workspaces.ts): a tool calls it directly, a route after its own
 * checks of who calls and what the body holds. What stops a call is a
 * returned problem with its status, code and words; a machine's failure
 * throws its words.
 */
export const workItemCalls = (ctx: WorkItemCallsDeps) => {
  /**
   * The workspace a `delegate`'s `from` or `workspace` names, any handle
   * read by places.ts: a workspace, its session, its work item, an artifact
   * drawn from it. `from` copies it, so its caller reaches it to copy
   * (reach.ts), and reads it where it stands now, one that retired brought
   * back first ({@link WorkItemCallsDeps.placeWhere}), so a name still
   * resolves after its workspace retires; `workspace` gives its session a
   * turn, whose rule stays work-items.ts's own. Refused in words when it
   * names no delegate's workspace, or one that can't come back.
   */
  const workspaceNamed = async (
    parent: InstanceRow,
    field: "from" | "workspace",
    asked: string
  ) => {
    const place =
      field === "from"
        ? ctx.places.reachedPlace(parent, asked, "copy")
        : ctx.places.placeOf(parent, asked);
    if (place instanceof ElysiaStatus) {
      return place;
    }
    if (!(place.kind === "tree" && workspaceIdKindOf(place.id) === "clone")) {
      return problem(400, {
        code: "work-item-place-unfit",
        detail: `${field} takes a delegate's workspace, or its session, work item or artifact; "${asked}" names ${place.said}.`,
      });
    }
    if (field === "workspace") {
      return place.id;
    }
    const where = await ctx.placeWhere(place.id);
    return where instanceof ElysiaStatus ? where : where.root.id;
  };
  return {
    /** `delegate`: one work item for `parentInstanceId`, or an attempt at its `task`; `from` and `workspace` read as {@link workspaceNamed} reads them. */
    async delegate(given: DelegateAsk) {
      const [parent] = given.parentInstanceId.trim()
        ? ctx.db.getInstancesByIds([given.parentInstanceId])
        : [];
      if (!parent) {
        return problem(400, {
          code: "work-item-parent-needed",
          detail: "work item needs a known non-empty parentInstanceId",
        });
      }
      const from = given.from
        ? await workspaceNamed(parent, "from", given.from)
        : undefined;
      if (from instanceof ElysiaStatus) {
        return from;
      }
      const workspace = given.workspace
        ? await workspaceNamed(parent, "workspace", given.workspace)
        : undefined;
      if (workspace instanceof ElysiaStatus) {
        return workspace;
      }
      const asked: DelegateAsk = {
        ...given,
        ...(from === undefined ? {} : { from }),
        ...(workspace === undefined ? {} : { workspace }),
      };
      const { task, ...plain } = asked;
      if (task) {
        return await ctx.delegatedAttempt({ ...plain, task });
      }
      const started = await ctx.workItems.delegate(plain);
      return started instanceof ElysiaStatus
        ? started
        : delegated(started, plain.title);
    },

    /** The workspace `delegate`'s `workspace` names for `caller`, as {@link workspaceNamed} reads it: what its cold check reads before it starts. */
    async followedWorkspace(caller: string, asked: string) {
      const [parent] = ctx.db.getInstancesByIds([caller]);
      return parent
        ? await workspaceNamed(parent, "workspace", asked)
        : problem(400, {
            code: "work-item-parent-needed",
            detail: "work item needs a known non-empty parentInstanceId",
          });
    },

    // `finish_item`, `stop_delegate` on a queued delegate and an item's
    // read are work-items.ts's own, called as they are.
    finishItem: ctx.workItems.finishItem,
    withdrawQueued: ctx.workItems.withdrawQueued,
    item: ctx.workItems.item,

    /**
     * `stop_delegate`: the session `instanceId` names (a former id by its id
     * now) and its tree stopped (tree-stops.ts) by `from`, the session that directs it or the
     * conversation of its project; how many sessions under it end first.
     */
    stop(from: string, instanceId: string) {
      const [requester] = ctx.db.getInstancesByIds([from]);
      const [row] = ctx.db.getInstancesByIds([ctx.db.instanceIdOf(instanceId)]);
      if (!(
        requester &&
        row &&
        (controllerOf(row) === requester.id ||
          ctx.workItems.ledBy(row.id, requester.id))
      )) {
        return problem(403, {
          code: "work-item-stop-not-yours",
          detail:
            "you can only stop the sessions you direct, or the work items of the project whose conversation you are",
        });
      }
      return ctx.treeStops.stop(row.id, {
        kind: "session",
        name: ctx.sessionName(requester),
      });
    },

    /**
     * What item `id`'s workspace holds on no remote now (workspaces.ts
     * `unlandedOf`), or why it could not be read; nothing when there is no
     * such item.
     */
    async unlandedOf(
      id: string
    ): Promise<
      | { unlanded: Awaited<ReturnType<WorkItemCallsDeps["coldWork"]>> }
      | undefined
    > {
      const item = ctx.workItems.item(id);
      return item
        ? { unlanded: await ctx.coldWork(item.instanceId) }
        : undefined;
    },

    /**
     * `discard_workspace` from `from`: workspace `id` discarded, or, with
     * `ask`, the person asked to decide (asks.ts).
     */
    async discard(
      from: string,
      id: string,
      asked: { ask?: boolean; reason?: string }
    ) {
      const decided = asked.ask
        ? await ctx.discardAsked(from, id, asked.reason)
        : { approved: false };
      if ("recorded" in decided) {
        return decided.recorded;
      }
      if (!("approved" in decided)) {
        return decided;
      }
      return await ctx.discarded(from, id, { approved: decided.approved });
    },
  };
};

export type WorkItemCalls = ReturnType<typeof workItemCalls>;
