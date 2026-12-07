/**
 * The things a written word names beyond sessions and artifacts (core
 * references.ts): a project, a task and its to-do, a session's plan and its
 * step, a routine, a machine, and a workspace and a commit or a file in
 * one, as their chips read them: what each is
 * called, its state, the lines its peek says, and where a press opens it.
 *
 * What this browser holds is read at once (the store's projects, machines
 * and plans). What it doesn't (a task, a routine, another session's plan,
 * the work item a commit or a file was made in, where a workspace opens)
 * is asked of the hub once and kept for this tab, read again when the hub
 * says its project's tasks moved. A thing the hub holds no longer is null,
 * and its chip is its label alone (the registry's rule).
 */

import type { LinkedView, MadeView } from "@cawco/core/linked";
import { machineLabel } from "@cawco/core/machine-names";
import { isOneOf } from "@cawco/core/one-of";
import type { SessionPlan } from "@cawco/core/plan";
import {
  commitReference,
  fileReference,
  linkedReference,
  type ReferenceKind,
  referenceHref,
  referenceParts,
} from "@cawco/core/references";
import { planWords } from "@cawco/core/words/plan";
import { SvelteMap } from "svelte/reactivity";
import { hub } from "#lib/platform/hub.js";
import { hubData, type Refused } from "#lib/platform/hub-read.js";
import type { FrameOf } from "./hub/frames";
import { linkedFace } from "./linked-face";
import { conversationHref } from "./links";
import { planProgress } from "./plan";
import { readTask, stageLabel, type TaskView } from "./project-tasks";
import { boardStore } from "./stores/board.svelte";
import { plansStore } from "./stores/plans.svelte";
import { projectsStore } from "./stores/projects.svelte";
import { tickersStore } from "./stores/tickers.svelte";
import type { Beside } from "./tasks/beside.svelte";

/** The kinds this module names. */
const THING_KINDS = [
  "task",
  "todo",
  "plan",
  "step",
  "routine",
  "project",
  "machine",
  "workspace",
  "commit",
  "file",
  "change-request",
  "issue",
  "message",
  "release",
] as const satisfies readonly ReferenceKind[];
export type ThingKind = (typeof THING_KINDS)[number];

/** Whether a reference's kind is one this module names. */
export const isThingKind = (kind: ReferenceKind): kind is ThingKind =>
  isOneOf(THING_KINDS, kind);

/**
 * Where a press opens a thing: a page of the app, a session's plan (at a
 * step), or the machines' list. A task's and a to-do's page names the task
 * too (`task`), which a press in a conversation stands beside it instead
 * (tasks/beside.svelte.ts).
 */
type ThingPlace =
  | { href: string; task?: Beside }
  /** Where a linked result lives, outside the app: it opens in a tab of its own. */
  | { away: string }
  | { plan: string; step?: string }
  | { machines: string }
  | { artifact: string };

/** A thing as its chip reads it. */
export interface Thing {
  /** What it is called. */
  label: string;
  /**
   * What finished work made outside CawCo, as the hub reads it now (core
   * linked.ts), with the session that made it: its chip holds its kind's
   * acts, and an act that starts work goes to that session.
   */
  linked?: { view: LinkedView; maker: string };
  /** Its peek's lines under the label: its facts, in words. */
  peek: string[];
  place: ThingPlace;
  /** Its state in a word or two: a task's stage, ticked or not, k of n, a step's status. */
  state: string | null;
}

/** A routine as the hub answers it. */
const readRoutine = (id: string) =>
  hubData(hub.api.routines({ id }).get(), statusOf);
type Routine = Awaited<ReturnType<typeof readRoutine>>;

/** Each answer the hub gave, by `<kind>:<id>`, or null when it holds none by it. */
const answeredTasks = new SvelteMap<string, TaskView | null>();
const answeredPlans = new SvelteMap<string, SessionPlan | null>();
const answeredRoutines = new SvelteMap<string, Routine | null>();
const answeredItems = new SvelteMap<string, WorkItem | null>();
const asking = new Set<string>();

/** Asks once and keeps the answer in `answered` under `key`; a refusal keeps null, an unreached hub is asked again next time. */
function askOnce<T>(
  answered: SvelteMap<string, T | null>,
  key: string,
  read: () => Promise<T>
): T | null | undefined {
  if (answered.has(key)) {
    return answered.get(key);
  }
  if (!asking.has(key)) {
    asking.add(key);
    read()
      .then((value) => answered.set(key, value))
      .catch((error: unknown) => {
        const status =
          typeof error === "object" && error !== null && "status" in error
            ? error.status
            : undefined;
        if (typeof status === "number" && status >= 400 && status < 500) {
          answered.set(key, null);
        }
      })
      .finally(() => asking.delete(key));
  }
  return undefined;
}

/** A task as the hub answered it, read again whenever its project's tasks moved. */
const taskOf = (project: string, task: string): TaskView | null | undefined => {
  const moved = tickersStore.taskChangedOf(project, task);
  return askOnce(answeredTasks, `task:${project}/${task}@${moved}`, () =>
    readTask(project, task)
  );
};

/** A work item as the hub answers it. */
const readItem = (id: string) =>
  hubData(hub.api["work-items"]({ id }).get(), statusOf);
type WorkItem = Awaited<ReturnType<typeof readItem>>;

/** What a work item made, as the hub reads it now (`GET /api/work-items/:id/made`). */
const readMade = (id: string): Promise<MadeView> =>
  hubData(hub.api["work-items"]({ id }).made.get(), statusOf);

/** Each item's made things as the hub last said them, and the socket's coming in they were read for. */
const madeRead = new SvelteMap<
  string,
  { epoch: number; view: MadeView | null }
>();
const madeAsking = new Set<string>();
/** Bumped each time the socket comes back with a board whole: what made is read again. */
let madeEpoch = $state(0);

/**
 * What work item `id` made, as the hub said it: read once, then kept
 * current by the hub's word (`made.changed`, {@link takeMadeChanged}),
 * and read again when the socket comes back ({@link rereadMade}), what
 * it held standing meanwhile. Undefined until first read; null when the
 * hub holds no such item.
 */
export function madeOf(id: string): MadeView | null | undefined {
  const epoch = madeEpoch;
  const held = madeRead.get(id);
  if ((!held || held.epoch !== epoch) && !madeAsking.has(id)) {
    madeAsking.add(id);
    readMade(id)
      .then((view) => madeRead.set(id, { epoch, view }))
      .catch((error: unknown) => {
        const status =
          typeof error === "object" && error !== null && "status" in error
            ? error.status
            : undefined;
        if (typeof status === "number" && status >= 400 && status < 500) {
          madeRead.set(id, { epoch, view: null });
        }
      })
      .finally(() => madeAsking.delete(id));
  }
  return held?.view;
}

/** The hub's word that what an item made reads otherwise now. */
export function takeMadeChanged(frame: FrameOf<"made.changed">): void {
  madeRead.set(frame.item, { epoch: madeEpoch, view: frame.made });
}

/** The socket came back: each item's made things read again as a chip reads them. */
export function rereadMade(): void {
  madeEpoch += 1;
}

/**
 * A linked result as its chip reads it: its title, its state, its peek,
 * and where a press opens it (where it lives; a commit with no page there,
 * the session that made it). Undefined while asked.
 */
const linkedThing = (
  kind: "commit" | "change-request" | "issue" | "message" | "release",
  item: string,
  href: string,
  sha?: string
): Thing | null | undefined => {
  const made = madeOf(item);
  const work = askOnce(answeredItems, `item:${item}`, () => readItem(item));
  if (made === undefined || work === undefined) {
    return;
  }
  // A commit named by a short hash is the landed one it begins.
  const view = made?.links.find(
    (one) =>
      one.href === href ||
      (sha !== undefined && one.kind === "commit" && !!one.sha?.startsWith(sha))
  );
  if (!(view && work)) {
    return kind === "commit" && work ? inItem(work) : null;
  }
  const face = linkedFace(view);
  return {
    label: view.title,
    state: face.state,
    peek: face.peek,
    place: view.url ? { away: view.url } : inItem(work).place,
    linked: { view, maker: work.instanceId },
  };
};

/** Where a workspace's chip opens, as the hub answers it for any tree a workspace id names (places.ts `opensOf`). */
const readOpens = (id: string) =>
  hubData(hub.api.workspaces({ id }).opens.get(), statusOf);
type Opens = Awaited<ReturnType<typeof readOpens>>;
const answeredOpens = new SvelteMap<string, Opens | null>();

/**
 * What is named in work item `item`'s place, the writer's label its name
 * (a commit's subject, a file's path, a workspace as the writer says it):
 * the item's title its peek, and a press opens the session that did it.
 */
const inItem = (item: WorkItem): Thing => ({
  label: "",
  state: null,
  peek: [item.title],
  place: {
    href: conversationHref(item.instanceId, boardStore.instanceIndex),
  },
});

/**
 * What a workspace's chip opens, the writer's label its name: the session
 * of the work item newest in it, the session working where it is (a place,
 * a place's stage clone), its artifact (a design folder), or the machine
 * it is on (one no session works in).
 */
const opened = (opens: Opens): Thing => {
  switch (opens.kind) {
    case "item":
      return inItem(opens.item);
    case "session":
      return {
        label: "",
        state: null,
        peek: [],
        place: {
          href: conversationHref(opens.instanceId, boardStore.instanceIndex),
        },
      };
    case "artifact":
      return {
        label: "",
        state: null,
        peek: [],
        place: { artifact: opens.artifactId },
      };
    case "machine": {
      const machine = boardStore.machines.find(
        (one) => one.machineId === opens.machineId
      );
      return {
        label: "",
        state: null,
        peek: machine ? [machineLabel(machine.hostname)] : [],
        place: { machines: opens.machineId },
      };
    }
    default:
      return opens satisfies never;
  }
};

/** What workspace `id`'s chip opens ({@link opened}): undefined while asked, null when the hub holds no such workspace. */
const workspaceThing = (id: string): Thing | null | undefined => {
  const opens = askOnce(answeredOpens, `workspace:${id}`, () => readOpens(id));
  return opens && opened(opens);
};

/** What is named in place `place` (a commit's, a file's): a work item's own id, else a workspace's ({@link workspaceThing}). */
const inPlace = (place: string): Thing | null | undefined => {
  const item = askOnce(answeredItems, `item:${place}`, () => readItem(place));
  return item === null ? workspaceThing(place) : item && inItem(item);
};

/** A session's plan: the store's, else the hub's answer. */
const planOf = (session: string): SessionPlan | null | undefined =>
  plansStore.planOf(session) ??
  askOnce(answeredPlans, `plan:${session}`, () =>
    hubData(hub.api.instances({ id: session }).plan.get(), statusOf)
  );

const STEP_WORDS: Record<string, string> = {
  pending: "To do",
  in_progress: "Under way",
  completed: "Done",
};

const TICKED = "Done";
const UNTICKED = "To do";

/** What a plan is called: its first step's words, else Plan. */
const planName = (plan: SessionPlan): string =>
  plan.steps[0]?.content || planWords.plan;

/** A refusal as its status, so a 4xx keeps "none". */
const statusOf = ({ response }: Refused) =>
  Object.assign(new Error(`${response.url} answered ${response.status}`), {
    status: response.status,
  });

const projectHref = (project: string) =>
  `/project/${encodeURIComponent(project)}`;

/** A linked result named by its item and address (`<item>/<url>`). */
const linked = (
  kind: "change-request" | "issue" | "message" | "release",
  id: string
): Thing | null | undefined => {
  const at = linkedReference(id);
  return at ? linkedThing(kind, at.item, referenceHref(kind, id)) : null;
};

/** Each kind's reading: the thing its id names, undefined while asked, null when there is none. */
const READS: Record<ThingKind, (id: string) => Thing | null | undefined> = {
  project: (id) => {
    const project = projectsStore.project(id);
    return project
      ? {
          label: project.name,
          state: null,
          peek: project.links,
          place: { href: projectHref(id) },
        }
      : null;
  },
  machine: (id) => {
    const machine = boardStore.machines.find((one) => one.machineId === id);
    return machine
      ? {
          label: machineLabel(machine.hostname),
          state: machine.status === "online" ? "Online" : "Offline",
          peek: [machine.hostname],
          place: { machines: id },
        }
      : null;
  },
  task: (id) => {
    const parts = referenceParts(id, 2);
    if (!parts) {
      return null;
    }
    const [project = "", task = ""] = parts;
    const view = taskOf(project, task);
    if (!view) {
      return view;
    }
    return {
      label: view.title,
      state: stageLabel(view.stage),
      peek: [
        `${view.id} in ${projectsStore.project(project)?.name ?? project}`,
        view.description.split("\n").find((line) => line.trim()) ?? "",
      ].filter(Boolean),
      place: {
        href: `${projectHref(project)}?task=${encodeURIComponent(task)}`,
        task: { projectId: project, taskId: task },
      },
    };
  },
  todo: (id) => {
    const parts = referenceParts(id, 3);
    if (!parts) {
      return null;
    }
    const [project = "", task = "", todo = ""] = parts;
    const view = taskOf(project, task);
    if (!view) {
      return view;
    }
    const found = view.todos.find((one) => (one.id ?? one.path) === todo);
    return found
      ? {
          label: found.text,
          state: found.done ? TICKED : UNTICKED,
          peek: [`${view.id}: ${view.title}`],
          place: {
            href: `${projectHref(project)}?task=${encodeURIComponent(task)}&todo=${encodeURIComponent(todo)}`,
            task: { projectId: project, taskId: task, todo },
          },
        }
      : null;
  },
  plan: (id) => {
    const plan = planOf(id);
    if (!plan) {
      return plan;
    }
    const { done, total } = planProgress(plan);
    return {
      label: planName(plan),
      state: total > 0 ? `${done} of ${total}` : null,
      peek: plan.steps
        .filter((step) => step.depth === 0)
        .slice(
          0,
          /* @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows */ 3
        )
        .map((step) => `${STEP_WORDS[step.status] ?? ""}: ${step.content}`),
      place: { plan: id },
    };
  },
  step: (id) => {
    const parts = referenceParts(id, 2);
    if (!parts) {
      return null;
    }
    const [session = "", stepId = ""] = parts;
    const plan = planOf(session);
    if (!plan) {
      return plan;
    }
    const step = plan.steps.find((one) => one.id === stepId);
    return step
      ? {
          label: step.content,
          state: STEP_WORDS[step.status] ?? null,
          peek: [planName(plan)],
          place: { plan: session, step: stepId },
        }
      : null;
  },
  workspace: workspaceThing,
  commit: (id) => {
    const at = commitReference(id);
    return at
      ? linkedThing("commit", at.place, referenceHref("commit", id), at.sha)
      : null;
  },
  "change-request": (id) => linked("change-request", id),
  issue: (id) => linked("issue", id),
  message: (id) => linked("message", id),
  release: (id) => linked("release", id),
  file: (id) => {
    const at = fileReference(id);
    return at ? inPlace(at.place) : null;
  },
  routine: (id) => {
    const routine = askOnce(answeredRoutines, `routine:${id}`, () =>
      readRoutine(id)
    );
    if (!routine) {
      return routine;
    }
    // A routine stands on its project's Routines; one of no project has no page to open.
    return routine.projectId
      ? {
          label: routine.name,
          state: routine.enabled ? "On" : "Paused",
          peek: [routine.prompt.split("\n")[0] ?? ""].filter(Boolean),
          place: {
            href: `${projectHref(routine.projectId)}?view=routines&routine=${encodeURIComponent(id)}`,
          },
        }
      : null;
  },
};

/** What reference `kind`/`id` names, as its chip reads it: undefined while the hub is asked, null when nothing is. */
export const thingNamed = (
  kind: ThingKind,
  id: string
): Thing | null | undefined => READS[kind](id);

/** A plan a chip asked the split to open, by session, and the step it opens at. */
const plansAsked = new SvelteMap<string, { step?: string }>();

/** A press on a plan's or a step's chip: the session's split opens its plan at `step`. */
export function askPlan(session: string, step?: string): void {
  plansAsked.set(session, step ? { step } : {});
}

/** What the split showing session `session`'s plan is asked to open; null when nothing. */
export const planAsked = (session: string): { step?: string } | null =>
  plansAsked.get(session) ?? null;

/** The split opened what it was asked: taken once. */
export function takePlan(session: string): void {
  plansAsked.delete(session);
}
