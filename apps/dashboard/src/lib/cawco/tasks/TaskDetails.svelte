<script lang="ts">
  /**
   * A task's Details in TaskPane, once its file is read: what else it needs
   * from you (TaskNeeds), its problems, the outside items it links
   * (TaskExternalLinks), its description, acceptance criteria, to-dos,
   * labels, fields, edges and the sessions that worked it, then what
   * happened on it (TaskActivity). Every change is the hub's to make: each
   * answers with the task as the hub wrote it, handed to `onchanged`.
   */
  import { DECIDED_FIELD } from "@cawco/core/decisions";
  import { commonWords } from "@cawco/core/words/common";
  import { workPlaceWords } from "@cawco/core/words/work-place";
  import { Alert, AlertDescription } from "#lib/components/ui/alert/index.js";
  import { Badge, type BadgeVariant } from "#lib/components/ui/badge/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { sectionHeadVariants } from "#lib/components/ui/section-header/index.js";
  import { IconError } from "#lib/icons.js";
  import { formatDistanceToNow } from "#lib/utils/time.js";
  import { machineName } from "../home/home-state.svelte";
  import { rowHref } from "../links";
  import {
    addComment,
    addTodo,
    attemptWord,
    changeTodo,
    type LinkedTodo,
    type StagesView,
    type TaskHistoryEvent,
    type TaskLinks,
    type TaskSummary,
    type TaskView,
    updateTask,
  } from "../project-tasks";
  import RowFault from "../RowFault.svelte";
  import SessionMark from "../SessionMark.svelte";
  import StartedByMark from "../StartedByMark.svelte";
  import { sessionHarness, sessionTitle } from "../session-names.svelte";
  import { tilde } from "../spawn/machine-rows";
  import type { MarkStatus } from "../TreeMark.svelte";
  import { openBeside } from "./beside.svelte";
  import TaskActivity from "./TaskActivity.svelte";
  import TaskExternalLinks from "./TaskExternalLinks.svelte";
  import TaskFields from "./TaskFields.svelte";
  import TaskLabels from "./TaskLabels.svelte";
  import TaskNeeds from "./TaskNeeds.svelte";
  import TaskRelations from "./TaskRelations.svelte";
  import TaskRunsOn from "./TaskRunsOn.svelte";
  import TextSection from "./TextSection.svelte";
  import TodoList from "./TodoList.svelte";

  let {
    projectId,
    task,
    tasks,
    stages,
    allowed,
    todo,
    startProblem,
    edgeProblem,
    history,
    historyProblem,
    onchanged,
    onopen,
    onlink,
    onretrylink,
    rereadHistory,
  }: {
    projectId: string;
    task: TaskView;
    /** Every task, for naming edges and picking them. */
    tasks: TaskSummary[];
    stages: StagesView;
    /** The stages it may move to from where it is. */
    allowed: Set<string>;
    /** The to-do it opens at, brought into view (TodoList `linked`). */
    todo: LinkedTodo | null;
    /** Why its session would not start; null when none failed. */
    startProblem: string | null;
    /** The hub's refusal of the last edge change; null when none. */
    edgeProblem: string | null;
    /** Its file's commits; null while they are read. */
    history: TaskHistoryEvent[] | null;
    historyProblem: string | null;
    /** The hub wrote the task: its answer. */
    onchanged: (task: TaskView) => void;
    /** Shows another task in this one's place (an edge, a blocker). */
    onopen: (id: string) => void;
    onlink: (links: TaskLinks) => Promise<void>;
    /** Reads a failed link again from its source, and the task with it. */
    onretrylink: (link: TaskView["links"][number]) => Promise<void>;
    rereadHistory: () => unknown;
  } = $props();

  /** Every label the project's tasks carry, offered when one is added. */
  const known = $derived(
    [...new Set(tasks.flatMap((each) => each.labels))].sort()
  );
  /** Its own fields; `decided` is said as its own line under the title. */
  const fields = $derived(
    Object.fromEntries(
      Object.entries(task.extra).filter(([key]) => key !== DECIDED_FIELD)
    )
  );
  /** Where a comment goes past the file (TaskActivity `reaches`). */
  const reaches = $derived.by(() => {
    const live = task.attempts.find(
      (attempt) => attempt.state === "starting" || attempt.state === "running"
    );
    if (live) {
      return {
        id: live.instanceId,
        kind: "live" as const,
        session: sessionTitle(live.instanceId) ?? commonWords.itsSession,
      };
    }
    const open = task.kind !== "done" && task.kind !== "dropped";
    // One of yours that waits says what it waits for: no session continues with the next one either.
    const waits = task.comments.some((comment) => comment.waits);
    return task.attempts.length > 0 && open && !waits
      ? { kind: "resumes" as const }
      : null;
  });

  /** A session's status word takes its status tint; anything else has none. */
  const TINT: Record<string, BadgeVariant> = {
    Working: "live",
    [commonWords.needsYou]: "attn",
    Done: "done",
    Failed: "fail",
  };
  /** And its mark the same tone. */
  const TONE: Record<string, MarkStatus> = {
    Working: "live",
    [commonWords.needsYou]: "attn",
    Done: "done",
    Failed: "fail",
  };
</script>

<!-- Its foot clears the home indicator where it runs to the screen's foot
     (a phone's sheet); a phone's task page pads that itself. -->
<div
  data-slot="task-body"
  data-safe-bottom
  class="flex flex-auto flex-col gap-groups pt-items px-inset pb-safe-groups in-data-project-page:max-phone:pb-groups border-t border-t-ui"
>
  <TaskNeeds
    ended={false}
    {onchanged}
    {onopen}
    {projectId}
    reopenTo={stages.stages.find(
      (stage) => stage.kind === "todo" && allowed.has(stage.name)
    )?.name ?? null}
    {task}
    {tasks}
  />

  {#if task.problems.length > 0}
    <Alert variant="warning">
      <AlertDescription>{task.problems.join(" ")}</AlertDescription>
    </Alert>
  {/if}

  {#if task.links.length > 0}
    <!-- Out by the rows' own inset, so their words stand on the pane's column and a row's hover fills the pane's inset. -->
    <div class="-mx-items">
      <TaskExternalLinks
        comments={task.comments}
        links={task.links}
        onretry={onretrylink}
      />
    </div>
  {/if}

  <TextSection
    empty="Say what this task is for, so a session picking it up starts from it."
    heading="Description"
    onsave={async (description) => {
      onchanged(await updateTask(projectId, task.id, { description }));
    }}
    text={task.description}
  />

  <TextSection
    empty="List what has to be true for this task to count as done."
    heading="Acceptance criteria"
    onsave={async (acceptance) => {
      onchanged(await updateTask(projectId, task.id, { acceptance }));
    }}
    text={task.acceptance}
  />

  <TodoList
    linked={todo}
    onadd={async (text, under) => {
      onchanged(await addTodo(projectId, task.id, { text, under }));
    }}
    onedit={async (id, text) => {
      onchanged(await changeTodo(projectId, task.id, id, { text }));
    }}
    ontick={async (id, done) => {
      onchanged(await changeTodo(projectId, task.id, id, { done }));
    }}
    todos={task.todos}
  />

  <section class="flex flex-col gap-items">
    <h3 class={sectionHeadVariants({ inset: "flush" })}>Labels</h3>
    <TaskLabels
      {known}
      labels={task.labels}
      onchange={async (labels) => {
        onchanged(await updateTask(projectId, task.id, { labels }));
      }}
    />
  </section>

  <TaskFields
    {fields}
    onsave={async (change) => {
      onchanged(await updateTask(projectId, task.id, { fields: change }));
    }}
  />

  <div class="flex flex-col gap-items">
    <TaskRelations {onlink} {onopen} {projectId} {task} {tasks} />
    <RowFault reason={edgeProblem} />
  </div>

  <TaskRunsOn
    onpick={async (runsOn) => {
      onchanged(await updateTask(projectId, task.id, { runsOn }));
    }}
    {projectId}
    runsOn={task.runsOn}
  />

  {#if task.attempts.length > 0 || startProblem}
    <section class="flex flex-col gap-items">
      <h3 class={sectionHeadVariants({ inset: "flush" })}>
        Sessions
        {#if task.attempts.length > 0}
          <span
            data-num
            data-slot="count"
            class="num ms-auto type-meta text-tx-2">{task.attempts.length}</span
          >
        {/if}
      </h3>
      <RowFault reason={startProblem} />
      <ol
        data-slot="sessions"
        class="flex flex-col gap-inside m-0 p-0 list-none"
      >
        {#each task.attempts as attempt (attempt.workItemId)}
          {const word = $derived(attemptWord(attempt.state))}
          <li>
            <a
              data-slot="session"
              class={elevatedVariants({
                look: "inset",
                press: true,
                class:
                  "flex flex-wrap items-center gap-items py-items px-inset text-tx no-underline mark-line focus-inset",
              })}
              href={rowHref(attempt.instanceId)}
              onclick={(event) => {
                event.preventDefault();
                openBeside(attempt.instanceId, projectId, task.id);
              }}
            >
              <SessionMark
                agent={sessionHarness(attempt.instanceId)}
                status={TONE[word] ?? "idle"}
              />
              <span
                class="flex-initial min-w-0 overflow-clip type-label text-ellipsis whitespace-nowrap"
                >{sessionTitle(attempt.instanceId) ??
                  commonWords.itsSession}</span
              >
              {#if attempt.by === "trigger"}
                <StartedByMark by="task" />
              {/if}
              <Badge
                data-box
                icon={word === "Failed" ? IconError : undefined}
                variant={TINT[word] ?? "secondary"}
              >
                <span>{word}</span>
              </Badge>
              <time
                class="ms-auto type-meta text-tx-2"
                datetime={new Date(
                  attempt.endedAt ?? attempt.startedAt
                ).toISOString()}
                >{formatDistanceToNow(
                  new Date(attempt.endedAt ?? attempt.startedAt)
                )}</time
              >
              {#if attempt.place}
                <!-- The folder it runs in, and what decided it. -->
                <span
                  class="basis-full type-meta text-tx-2 wrap-anywhere"
                  data-slot="place"
                  >{workPlaceWords.picked(
                    tilde(attempt.place.path),
                    machineName(attempt.place.machineId),
                    attempt.place
                  )}</span
                >
              {/if}
              {#if attempt.endedHow}
                <span class="basis-full type-meta text-tx-2 wrap-anywhere"
                  >{attempt.endedHow}</span
                >
              {/if}
            </a>
          </li>
        {/each}
      </ol>
    </section>
  {/if}

  <TaskActivity
    comments={task.comments}
    {history}
    {historyProblem}
    oncomment={async (said, id) => {
      onchanged(await addComment(projectId, task.id, said, id));
    }}
    {projectId}
    {reaches}
    {rereadHistory}
    taskId={task.id}
  />
</div>
