/**
 * The overview's lines, live: core's fold (core overview.ts) over what the
 * stores hold, for a conversation, a project or every project. Nothing here
 * decides what a line says; it names which store answers each record, and
 * which sessions are a project's conversations.
 *
 * What a tab on a conversation would bring it is read for the ones drawn
 * without one while a component draws them ({@link followOverview}): each
 * one's plan and its delegates', their work items, its artifacts, its open
 * picks, and its project's tasks.
 */
import { detach } from "@cawco/core/detach";
import {
  conversationWork,
  everyProjectLines,
  type OverviewLine,
  type OverviewProject,
  type OverviewRecords,
  type OverviewWork,
  projectLines,
  saidLast,
} from "@cawco/core/overview";
import {
  actionAskedOf,
  askedOf,
  type OverviewAsk,
  pickAskedOf,
  taskAskedOf,
} from "@cawco/core/overview-ask";
import { isDone } from "@cawco/core/project-membership";
import type { InstanceRow } from "@cawco/core/protocol";
import type { TaskSummary } from "@cawco/core/task-views";
import { untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { newestRead } from "#lib/platform/newest-read.js";
import { track } from "#lib/platform/track.js";
import { epochOf } from "../board.svelte";
import { artifactsOf, readArtifacts, waitingKey } from "../files/files.svelte";
import { home } from "../home/home-state.svelte";
import { atWork } from "../home/recent.svelte";
import { load } from "../hub/load";
import { connectionCount, connectionState } from "../hub/socket.svelte";
import { listTasks } from "../project-tasks";
import { asksStore } from "../stores/asks.svelte";
import { boardStore } from "../stores/board.svelte";
import { madeOf } from "../stores/made.svelte";
import { needsStore } from "../stores/needs.svelte";
import { openAsksStore } from "../stores/open-asks.svelte";
import { holdParked, readParked } from "../stores/parked.svelte";
import { plansState, plansStore } from "../stores/plans.svelte";
import { previewsStore } from "../stores/previews.svelte";
import { projectsStore } from "../stores/projects.svelte";
import { sessionsStore } from "../stores/sessions.svelte";
import { followPlans } from "../stores/subscriptions.svelte";
import { tickersStore } from "../stores/tickers.svelte";
import { loadWorkItems, workItemsStore } from "../stores/work-items.svelte";

/** What the overview covers. */
export type OverviewCovers =
  | { kind: "everything" }
  | { id: string; kind: "project" }
  | { id: string; kind: "session" };

/** Each project's tasks, as its last read here answered. */
const taskLists = new SvelteMap<string, TaskSummary[]>();
const taskReads = new Map<string, ReturnType<typeof newestRead>>();

const readTasks = async (projectId: string): Promise<void> => {
  const reads = taskReads.get(projectId) ?? newestRead();
  taskReads.set(projectId, reads);
  const newest = reads.next();
  const read = await load(listTasks(projectId));
  if (read && newest()) {
    taskLists.set(projectId, read.tasks);
  }
};

/** The board's sessions the overview may draw: none the person is done with, but one that still asks, and none that went on in another. */
const drawn = $derived(
  boardStore.listedInstances.filter(
    (row) =>
      !row.continuedInto &&
      (!isDone(row) || asksStore.activityOf(row.id) === "blocked")
  )
);

/** The sessions each session started that run no work item, those that ask the person through it (stores/asks.svelte.ts `parentOf`). */
const startedBy = $derived(
  Map.groupBy(
    drawn.filter((row) => !row.workItemId),
    (row) => asksStore.parentOf(row.id)
  )
);

/** The sessions that are conversations of their own: each the person talks to itself, a run the hub started on a task among them, the one they wrote to last first. */
const conversations = $derived(
  drawn
    .filter((row) => asksStore.parentOf(row.id) === null)
    .toSorted((a, b) => lastWrote(b) - lastWrote(a))
);

const lastWrote = (row: InstanceRow): number =>
  epochOf(row, "wroteAt") || epochOf(row, "createdAt");

/** Every task that waits on the person by itself, as Needs you lists it. */
const taskAsks = $derived(
  home.taskRows.map((row) =>
    taskAskedOf(
      row,
      taskLists
        .get(row.task.projectId)
        ?.find((listed) => listed.id === row.task.id)
    )
  )
);

/** What `conversation` has open with the person: the composer's own gathering. A task's review and a proposed action wait beside it (`apart`): no composer holds them. */
const asksOf = (conversation: string): OverviewAsk[] =>
  openAsksStore
    .of(conversation)
    .map((one) =>
      one.kind === "request"
        ? askedOf(one.request.request)
        : pickAskedOf(one.item)
    );

const records: OverviewRecords = {
  artifacts: (conversation) => artifactsOf(conversation)?.list ?? [],
  asks: asksOf,
  delegates: workItemsStore.onPlanOf,
  made: madeOf,
  now: (session) => {
    const row = boardStore.rowOf(session);
    return {
      glance: asksStore.currentToolOf(session)?.glance ?? null,
      working: row !== undefined && atWork(row),
    };
  },
  plan: plansStore.planOf,
  started: (session) => startedBy.get(session) ?? [],
  apart: () => [...taskAsks, ...needsStore.actions.map(actionAskedOf)],
};

const projectOf = (id: string): OverviewProject => ({
  conversations: conversations.filter((row) => row.projectId === id),
  id,
  name: projectsStore.project(id)?.name ?? id,
  tasks: taskLists.get(id) ?? [],
});

/** The sessions of `covers` whose work it is, before their delegates. */
const coveredBy = (covers: OverviewCovers): string[] => {
  switch (covers.kind) {
    case "everything":
      return conversations.map((row) => row.id);
    case "project":
      return conversations
        .filter((row) => row.projectId === covers.id)
        .map((row) => row.id);
    case "session":
      return [covers.id];
    default:
      return covers satisfies never;
  }
};

/** `sessions` and every session under one of them that a line is drawn for, at any depth; `live`, without the delegates that ended. */
const drawnUnder = (sessions: readonly string[], live = false): string[] => {
  const tree = new Set(sessions);
  for (const id of tree) {
    for (const item of workItemsStore.onPlanOf(id)) {
      if (!(live && item.endedAt !== null)) {
        tree.add(item.instanceId);
      }
    }
    for (const row of startedBy.get(id) ?? []) {
      tree.add(row.id);
    }
  }
  return [...tree];
};

/** Session ids as one value, so what reads the list wakes only as it changes. */
const joined = (ids: readonly string[]): string => ids.toSorted().join("\n");
const parted = (ids: string): string[] => (ids ? ids.split("\n") : []);

/**
 * Reads again, of what is drawn, only what moved: `read` for each id whose
 * key is another than the one it was last read at, and for every id once the
 * socket comes back, since what moved meanwhile was said to no one.
 */
const readsMoved = (read: (id: string) => void) => {
  const readAt = new Map<string, string>();
  return (ids: readonly string[], keyOf: (id: string) => string): void => {
    track(connectionState.status);
    // The page's first connection is no return: what was read before it stands.
    const connection = Math.max(connectionCount(), 1);
    const keys = new Map(ids.map((id) => [id, `${connection}|${keyOf(id)}`]));
    for (const id of readAt.keys()) {
      if (!keys.has(id)) {
        readAt.delete(id);
      }
    }
    for (const [id, key] of keys) {
      if (readAt.get(id) !== key) {
        readAt.set(id, key);
        untrack(() => read(id));
      }
    }
  };
};

/** Session `id`'s plan as held now: a write of it moves what stands on its steps, with no frame of its own (hub plans.ts `stepsWritten`). */
const planRev = (id: string): string => String(plansState.plans[id]?.rev ?? "");

/**
 * Keeps what `covers` is drawn from current while the component that calls
 * this stands: called as it is made, as an effect is.
 */
export function followOverview(covers: () => OverviewCovers): void {
  const covered = $derived(joined(coveredBy(covers())));
  const tree = $derived(joined(drawnUnder(parted(covered))));
  const live = $derived(joined(drawnUnder(parted(covered), true)));
  /** The sessions whose list of picks holds one that waits on the person. */
  const askers = $derived.by(() => {
    const holding = new Set(
      needsStore.artifactNeeds.map((need) => need.instanceId)
    );
    return joined(
      parted(covered)
        .flatMap((id) => [id, ...openAsksStore.picksUnder(id)])
        .filter((id) => holding.has(id))
    );
  });
  const projects = $derived.by(() => {
    const what = covers();
    if (what.kind === "everything") {
      return joined(projectsStore.projects.map((project) => project.id));
    }
    return what.kind === "project"
      ? what.id
      : (boardStore.rowOf(what.id)?.projectId ?? "");
  });
  const picksMoved = readsMoved(readParked);
  const artifactsMoved = readsMoved((id) =>
    detach(readArtifacts(id), "readArtifacts")
  );
  const tasksMoved = readsMoved((id) => detach(readTasks(id), "readTasks"));

  $effect(() => followPlans(parted(tree)));
  $effect(() => {
    for (const id of parted(live)) {
      detach(loadWorkItems(id, "plan"), "loadWorkItems");
    }
  });
  $effect(() => holdParked(parted(askers)));
  $effect(() =>
    picksMoved(parted(askers), (id) => `${planRev(id)}|${waitingKey(id)}`)
  );
  // One made or removed anywhere under a conversation, one answered, or one moved to another step.
  $effect(() =>
    artifactsMoved(parted(covered), (conversation) =>
      drawnUnder([conversation])
        .map(
          (id) =>
            `${planRev(id)}|${previewsStore.previews[id]?.artifacts?.join(",") ?? ""}|${waitingKey(id)}`
        )
        .join("\n")
    )
  );
  $effect(() =>
    tasksMoved(parted(projects), (id) =>
      String(tickersStore.tasksChangedOf(id))
    )
  );
}

/** The overview's lines as they stand now. */
export const overviewStore = {
  /** Every project over its conversations, then the conversations in none. */
  everything: (): OverviewLine[] =>
    everyProjectLines(
      {
        alone: conversations.filter(
          (row) => !(row.projectId && projectsStore.project(row.projectId))
        ),
        projects: projectsStore.projects.map((project) =>
          projectOf(project.id)
        ),
      },
      records
    ),
  /** A project's conversations, and its tasks none of them is on. */
  project: (id: string): OverviewLine[] => projectLines(projectOf(id), records),
  /** A conversation's work; undefined for one the board does not hold. */
  session: (id: string): OverviewWork | undefined => {
    const row = boardStore.rowOf(id);
    return row && conversationWork(row, records);
  },
  /** What the person said last to a conversation, until its turn ends on it. */
  said: (id: string): string | null => {
    const row = boardStore.rowOf(id);
    return saidLast(
      Object.values(sessionsStore.session(id)?.records ?? {}),
      (row && epochOf(row, "turnEndedAt")) || null
    );
  },
};
