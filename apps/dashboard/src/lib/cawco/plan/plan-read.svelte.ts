/**
 * What the plan's card is drawn from, live (plan-line.ts `planTasks`): the
 * plan, the delegates on its steps, the questions open in the conversation
 * and, where a step names a task, its project's tasks. Each from the store
 * that holds it; the two nothing else keeps here are read while the card
 * stands.
 */
import { detach } from "@cawco/core/detach";
import { isNoteStep, type SessionPlan } from "@cawco/core/plan";
import { untrack } from "svelte";
import { track } from "#lib/platform/track.js";
import { artifactNamed } from "../artifact-names.svelte";
import { sessionLabel } from "../session-name";
import { asksStore } from "../stores/asks.svelte";
import { boardStore } from "../stores/board.svelte";
import { minute } from "../stores/clock.svelte";
import { openAsksStore } from "../stores/open-asks.svelte";
import { plansStore } from "../stores/plans.svelte";
import {
  projectTasksStore,
  readProjectTasks,
} from "../stores/project-tasks.svelte";
import { tickersStore } from "../stores/tickers.svelte";
import { loadWorkItems, workItemsStore } from "../stores/work-items.svelte";
import { composerIdOfRow, type WaitingRow } from "../waiting/rows";
import { type PlanTask, planTasks } from "./plan-line";
import { sessionStanding } from "./standing";

interface PlanReadInput {
  /** The session whose plan it is. */
  instanceId: () => string;
  /** The card stands open: a project's tasks are read again as they change only while somebody sees them. */
  shown: () => boolean;
  /** What waits on the person in the conversation (waiting/session-waiting.svelte.ts). */
  waiting: () => readonly WaitingRow[];
}

/** Whether a step of `plan` is a task or a to-do, whose sessions, waits and name its project's tasks have. */
const namesTasks = (plan: SessionPlan | undefined): boolean =>
  !!plan &&
  (plan.taskId !== undefined ||
    plan.steps.some((step) => !isNoteStep(step.id)));

export class PlanRead {
  readonly #input: PlanReadInput;
  readonly #id = $derived.by(() => this.#input.instanceId());
  readonly #plan = $derived(plansStore.planOf(this.#id));
  /** The project whose tasks its steps name; null where none does. */
  readonly projectId = $derived(
    namesTasks(this.#plan)
      ? (boardStore.rowOf(this.#id)?.projectId ?? null)
      : null
  );
  /** Why the project's tasks could not be read, in a clause. */
  readonly failure = $derived(
    this.projectId ? projectTasksStore.failureOf(this.projectId) : undefined
  );
  /** The step each question of the session's own was asked at, by its id on the composer. */
  readonly #askedAt = $derived(
    new Map(
      openAsksStore.of(this.#id).flatMap((one) => {
        const [from, step] =
          one.kind === "pick"
            ? [one.item.askedBy, one.item.step]
            : [
                one.request.request.originInstanceId ?? one.request.instanceId,
                one.request.request.step,
              ];
        return from === this.#id && step ? [[one.id, step] as const] : [];
      })
    )
  );
  readonly tasks = $derived.by((): PlanTask[] =>
    planTasks(this.#plan, {
      artifact: (id) => artifactNamed(id)?.title,
      asks: this.#input.waiting().map((row) => ({
        row,
        step: this.#askedAt.get(composerIdOfRow(row)),
      })),
      doing: sessionStanding,
      items: workItemsStore.onPlanOf(this.#id),
      now: minute.now,
      own: { busy: asksStore.busyOf(this.#id), id: this.#id },
      session: sessionLabel,
      tasks: this.projectId ? (projectTasksStore.of(this.projectId) ?? []) : [],
    })
  );

  /** Reads while the component that made it stands. */
  constructor(input: PlanReadInput) {
    this.#input = input;
    $effect(() => {
      if (!this.#plan) {
        return;
      }
      detach(loadWorkItems(this.#id, "plan"), "loadWorkItems");
    });
    $effect(() => {
      const { projectId } = this;
      if (!projectId) {
        return;
      }
      if (input.shown()) {
        track(tickersStore.tasksChangedOf(projectId));
      } else if (untrack(() => projectTasksStore.of(projectId))) {
        return;
      }
      detach(untrack(this.again), "readProjectTasks");
    });
  }

  /** Reads the project's tasks now (a failure's Try again). */
  again = async (): Promise<void> => {
    if (this.projectId) {
      await readProjectTasks(this.projectId);
    }
  };
}
