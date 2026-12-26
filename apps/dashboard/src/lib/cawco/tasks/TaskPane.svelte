<script lang="ts">
  import { DECIDED_FIELD, decidedOf } from "@cawco/core/decisions";
  import { detach } from "@cawco/core/detach";
  import { plainReferences } from "@cawco/core/reference-faces";
  import { waitWords } from "@cawco/core/words/waits";
  /**
   * A task, whole, in the page beside what it was opened from (DESIGN.md,
   * The Open Page Rule): on a desk the side card of a split (Split, through
   * the project page or a conversation's SideSplit), the board or the
   * transcript live beside it. Beside a conversation on a phone, or in a
   * desk's pane under 900px, it is the same card in the sheet the preview
   * rises in (SideSheet, `sheet`), Close leading as the preview's does. On
   * the project page on a phone it is its own page, its bar Back's
   * symbol alone, named by where it goes (DESIGN.md, The Title Bars Follow
   * Liquid Glass Rule: "Back and Close are symbols, named by where they
   * go"). Opened at a to-do (`todo`, a to-do's chip or link), it opens on
   * Details with that to-do brought into view. Neither bar names the task:
   * its title is the head's first heading under it, and its id, never a bar's ("A title is the view's own
   * short name, never … an id"), leads the facts line, as it leads the
   * board's card (TaskCard).
   *
   * Its head stands still: the facts line (its stage, Working or Queued,
   * its dates, its labels at the end), then its title; under it a Review ·
   * Details switch, while there is a review: the task waits on you, a
   * session handed in a result, it names outputs, or its newest session
   * failed or was stopped. Review is TaskReview's fixed bands, where only
   * the stage scrolls; it opens there. Details scroll: what else it needs
   * from you (TaskNeeds), its description, acceptance criteria, to-dos,
   * edges and the sessions that worked it, then what happened on it
   * (TaskActivity: comments, history). Every change is the hub's to make
   * (each is a commit in the project folder), so each waits for the hub's
   * answer and shows the task
   * as the hub wrote it back; a refusal is said beside what it refused, in
   * the hub's own words. The task is read again whenever the list says it
   * changed, so a move made anywhere shows here.
   *
   * The stage picker offers the moves the project's stages allow you from
   * where the task is; the rest are listed, disabled, so the stages read in
   * order. The hub checks the move again either way.
   *
   * The outside items it links open its details (TaskExternalLinks): its
   * record first, each with the comments carried from it; a link whose read
   * failed is read again from its source (the tracker's sync for the record
   * and Linear, the GitHub poll for the rest), and the task with it.
   */
  import { type Snippet, untrack } from "svelte";
  import { readDecision } from "#lib/cawco/decisions/decisions-api.js";
  import { Alert, AlertDescription } from "#lib/components/ui/alert/index.js";
  import { claimPrimary } from "#lib/components/ui/button/index.js";
  import { EditTrigger } from "#lib/components/ui/edit-trigger/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import tasksPaneDetailsBones from "#lib/components/ui/skeleton/bones/tasks-pane-details.bones.json";
  import tasksPaneFactsBones from "#lib/components/ui/skeleton/bones/tasks-pane-facts.bones.json";
  import tasksPaneReviewBones from "#lib/components/ui/skeleton/bones/tasks-pane-review.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { failureWords as message } from "#lib/platform/hub-read.js";
  import { newestRead } from "#lib/platform/newest-read.js";
  import { track } from "#lib/platform/track.js";
  import { artifactNamed } from "../artifact-names.svelte";
  import PathWords from "../PathWords.svelte";
  import {
    flagsOf,
    type LinkedTodo,
    linkTask,
    pollGitHub,
    readHistory,
    readTask,
    reviewOf,
    type StagesView,
    syncTracker,
    type TaskHistoryEvent,
    type TaskLinks,
    type TaskSummary,
    type TaskView,
    updateTask,
  } from "../project-tasks";
  import RowFault from "../RowFault.svelte";
  import PageSurface from "../side/PageSurface.svelte";
  import SideSurface from "../side/SideSurface.svelte";
  import { tickersStore } from "../stores/tickers.svelte";
  import { resultStamp } from "./review-stamp";
  import { setSheetCards } from "./sheet-cards";
  import TaskDetails from "./TaskDetails.svelte";
  import TaskFacts from "./TaskFacts.svelte";
  import TaskReview from "./TaskReview.svelte";

  const primary = claimPrimary();

  let {
    projectId,
    taskId,
    stages,
    tasks,
    allowedFrom,
    onmove,
    onchanged,
    onclose,
    onopen,
    page,
    sheet = false,
    switcher,
    todo = null,
    pageOf = () => null,
  }: {
    /** A decision page of the project's, by its artifact: its name in Decisions; null when the project lists none by it. */
    pageOf?: (artifactId: string) => string | null;
    projectId: string;
    /** The task on show. */
    taskId: string;
    stages: StagesView;
    /** Every task, for naming edges and picking them. */
    tasks: TaskSummary[];
    allowedFrom: (stage: string) => Set<string>;
    /** Moves the task, as the board does (it owns the card's flight); throws the hub's refusal. */
    onmove: (taskId: string, stage: string) => Promise<TaskView>;
    /** The hub wrote the task: the list is read again. */
    onchanged: (task: TaskView) => void;
    /** Close beside a page and in a conversation's sheet; Back on the project page's phone page. */
    onclose: () => void;
    /** Shows another task in this one's place (an edge, a blocker). */
    onopen: (id: string) => void;
    /** A phone: the task is its own page, with Back to `backTo` (the view's name, Back's tooltip and accessible name), not a card beside the board. */
    page?: { backTo: string };
    /** In the sheet beside a conversation (SideSheet): Close leads the bar, as the preview's does there. */
    sheet?: boolean;
    /** The switch between what stands beside a conversation (SideSplit). */
    switcher?: Snippet;
    /** The to-do it opens at: on Details, that to-do brought into view (TodoList `linked`). */
    todo?: LinkedTodo | null;
  } = $props();

  let task = $state<TaskView | null>(null);
  // The cards the sheet names go to their page in Decisions, picked as the
  // hub says of the task's waits (sheet-cards.ts). A page the project's
  // list hasn't read yet is named by the artifact the dashboard holds.
  setSheetCards(() => (artifactId, card) => {
    const name = pageOf(artifactId) ?? artifactNamed(artifactId)?.name;
    if (!name) {
      return null;
    }
    // A wait on one option of the card keeps `=<option>` after its handle.
    const handle = `${artifactId}#${card}`;
    const wait = task?.waits.find(
      (one) =>
        one.kind === "card" &&
        (one.target === handle || one.target.startsWith(`${handle}=`))
    );
    return {
      href: `/project/${encodeURIComponent(projectId)}?view=decisions&page=${encodeURIComponent(name)}#${encodeURIComponent(card)}`,
      picked: wait ? wait.settled : null,
    };
  });
  /** Its file's commits, for the activity; null while they are read. */
  let history = $state<TaskHistoryEvent[] | null>(null);
  let historyProblem = $state<string | null>(null);
  let readProblem = $state<string | null>(null);
  let stageProblem = $state<string | null>(null);
  let edgeProblem = $state<string | null>(null);
  let titleDraft = $state<string | null>(null);
  let titleProblem = $state<string | null>(null);
  let moving = $state(false);

  const summary = $derived(tasks.find((each) => each.id === taskId) ?? null);
  /** What can be said before the file is read: the list's row. */
  const shown = $derived(task?.id === taskId ? task : null);
  const flags = $derived.by(() => {
    const known = shown ?? summary;
    return known
      ? flagsOf(known)
      : {
          live: false,
          failed: false,
          stopped: false,
          queued: false,
          startProblem: null,
          waiting: [],
        };
  });
  const allowed = $derived(
    shown ? allowedFrom(shown.stage) : new Set<string>()
  );

  /**
   * It has a review to draw: it waits on you, it has a result or outputs,
   * or its newest session failed or was stopped (Try again is there).
   */
  const reviewable = $derived(
    !!shown &&
      (shown.kind === "you" ||
        reviewOf(shown) !== null ||
        ((flags.failed || flags.stopped) && !flags.live))
  );
  /**
   * The switch's choice; null: Details at a to-do, else Review while there
   * is one, else Details. Each task, and each press that opens it at a to-do, starts
   * unpicked.
   */
  let picked = $derived.by<"review" | "details" | null>(() => {
    track(taskId, todo);
    return null;
  });
  const view = $derived(picked ?? (reviewable && !todo ? "review" : "details"));
  /**
   * The body it draws: its view once read; while it is read, Review where
   * the list's row says it has one (it waits on you, a session handed in a
   * result, it names outputs, or its newest session failed or was stopped).
   */
  const reviewing = $derived(
    shown
      ? view === "review"
      : picked !== "details" &&
          !todo &&
          !!summary &&
          (summary.kind === "you" ||
            summary.attempts.some((attempt) => attempt.result !== null) ||
            summary.outputs.length > 0 ||
            ((flags.failed || flags.stopped) && !flags.live))
  );

  // A new task starts clean, and is read.
  let readFor = "";
  $effect(() => {
    const id = taskId;
    if (readFor === id) {
      return;
    }
    readFor = id;
    history = null;
    titleDraft = null;
    stageProblem = null;
    edgeProblem = null;
    titleProblem = null;
    detach(read(id), "read");
  });
  // The hub says this task changed, or the project's tasks naming none (its
  // folder written by hand): the file is read again. Its times are whole
  // seconds, so a change in the second of the last one (a tracker's sync
  // beside you) shows the list no newer time; the frame still says it.
  // Another task's change is told by that task's name alone: one that came to
  // wait on this one, or that it waits on, moved. The list's row for this
  // task, read at every change, has its edges new, and the file is read again.
  let heard: { changes: number; edges: string | null; id: string } = {
    id: "",
    changes: 0,
    edges: null,
  };
  $effect(() => {
    const id = taskId;
    const changes = tickersStore.taskChangedOf(projectId, id);
    const edges = summary
      ? JSON.stringify([summary.waits, summary.unblocks, summary.parts])
      : null;
    if (
      heard.id === id &&
      (heard.changes !== changes ||
        (heard.edges !== null && edges !== null && heard.edges !== edges))
    ) {
      untrack(() => detach(read(id), "read"));
    }
    heard = { id, changes, edges };
  });
  // The list says it changed (a move, a comment, an attempt or its result,
  // from anywhere): the file is read again.
  $effect(() => {
    const at = summary?.updatedAt;
    const stage = summary?.stage;
    if (
      shown &&
      summary &&
      at !== undefined &&
      (at > shown.updatedAt ||
        (stage !== undefined && stage !== shown.stage) ||
        resultStamp(summary) !== resultStamp(shown))
    ) {
      detach(read(shown.id), "read");
    }
  });

  /**
   * Reads of the task, and of its history, so far: only each newest one's
   * answer is kept. A write's answer counts as the newest read of the task,
   * and the hub's `tasks.changed` after it reads the task again.
   */
  const taskReads = newestRead();
  const historyReads = newestRead();
  async function read(id: string) {
    readProblem = null;
    const newest = taskReads.next();
    detach(readActivity(id), "readActivity");
    try {
      const fresh = await readTask(projectId, id);
      if (taskId === id && newest()) {
        task = fresh;
      }
    } catch (error) {
      if (taskId === id && newest()) {
        readProblem = message(error);
      }
    }
  }

  /** Its file's history; a refusal is said over the activity, in the hub's words. */
  async function readActivity(id: string) {
    historyProblem = null;
    const newest = historyReads.next();
    try {
      const answered = await readHistory(projectId, id);
      if (taskId === id && newest()) {
        history = answered.events;
      }
    } catch (error) {
      if (taskId === id && newest()) {
        historyProblem = message(error);
      }
    }
  }

  /** Every write answers with the task as the hub wrote it, and is a commit in its history. */
  function took(next: TaskView) {
    taskReads.next();
    task = next;
    onchanged(next);
    detach(readActivity(next.id), "readActivity");
  }

  async function saveTitle() {
    if (!shown || titleDraft === null) {
      return;
    }
    const text = titleDraft.trim();
    if (!text || text === shown.title) {
      titleDraft = null;
      return;
    }
    titleProblem = null;
    try {
      took(await updateTask(projectId, shown.id, { title: text }));
      titleDraft = null;
    } catch (error) {
      titleProblem = message(error);
    }
  }

  /** A move, through the page that owns the card's flight; the moved task is shown. */
  async function moveTo(stage: string): Promise<TaskView> {
    if (!shown) {
      throw new Error("The task is still being read.");
    }
    const moved = await onmove(shown.id, stage);
    if (moved.id === taskId) {
      taskReads.next();
      task = moved;
      detach(readActivity(moved.id), "readActivity");
    }
    return moved;
  }

  async function move(stage: string) {
    if (!shown || stage === shown.stage) {
      return;
    }
    moving = true;
    stageProblem = null;
    try {
      await moveTo(stage);
    } catch (error) {
      stageProblem = message(error);
    } finally {
      moving = false;
    }
  }

  async function link(links: TaskLinks) {
    if (!shown) {
      return;
    }
    edgeProblem = null;
    try {
      took(await linkTask(projectId, shown.id, links));
    } catch (error) {
      edgeProblem = message(error);
    }
  }

  /**
   * The decision this task was made from (its `decided: <page>#<card>`
   * field, hub decisions.ts): the page's title and the card's question, as
   * its record has them, and the way to that card on the Decisions tab.
   */
  let decided = $state<{
    href: string;
    page: string;
    question: string | null;
  } | null>(null);
  $effect(() => {
    const field = shown?.extra[DECIDED_FIELD];
    const named = decidedOf(typeof field === "string" ? field : null);
    decided = null;
    if (!named) {
      return;
    }
    const href = `/project/${encodeURIComponent(projectId)}?view=decisions&page=${encodeURIComponent(named.page)}#${encodeURIComponent(named.card)}`;
    let live = true;
    readDecision(projectId, named.page)
      .then((found) => {
        if (live) {
          decided = {
            href,
            page: found.title,
            question:
              found.record?.cards.find((card) => card.id === named.card)
                ?.question ?? null,
          };
        }
      })
      .catch(() => {
        // The page is gone or did not read: the pane names no decision.
      });
    return () => {
      live = false;
    };
  });
</script>

<!-- The task runs to its surface's top beneath the head floating over it
     (SideSurface's, or the page's): one scroller, its head and body
     together, padding its top by the head's room (`--side-room`) and the
     scroller the head's scroll edge effect follows. Review fills it
     whole, its stage band scrolling on its own, its decision at the foot. -->
{#snippet content()}
  <div
    class="@container/task-frame flex flex-auto flex-col min-h-0 overflow-y-auto fold-room-0 head-fade-scroller-side-room"
    data-task-pane={taskId}
    style:--pane-inline={page
      ? "var(--spacing-groups)"
      : "var(--spacing-items)"}
  >
    <header
      data-slot="head"
      class="flex flex-none flex-col gap-items pt-items px-inset pb-items"
    >
      <div data-slot="meta" class="flex flex-wrap items-center gap-items">
        <!-- Its id, which no bar prints: the facts' first, as the board's
             card leads with it. -->
        <span data-slot="id" class="type-code text-tx-2">{taskId}</span>
        <div class="min-w-0 flex-auto">
          <SkeletonOf
            label={waitWords.task}
            loading={!shown}
            bones={tasksPaneFactsBones}
            place={`tasks:pane-facts:${taskId}`}
          >
            {#if shown}
              <TaskFacts
                {allowed}
                live={flags.live}
                {moving}
                onmove={move}
                queued={flags.queued}
                {stages}
                task={shown}
              />
            {/if}
          </SkeletonOf>
        </div>
      </div>
      {#if titleDraft !== null}
        <form
          onsubmit={(event) => {
            event.preventDefault();
            saveTitle();
          }}
        >
          <Input
            aria-label="Title"
            autocomplete="off"
            onblur={saveTitle}
            text="title"
            onkeydown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                titleDraft = null;
                titleProblem = null;
              }
            }}
            bind:value={titleDraft}
            {@attach (node) => node.focus()}
          />
        </form>
      {:else}
        <h2 data-slot="title" class="m-0 type-title">
          <EditTrigger
            disabled={!shown}
            look="title"
            onclick={() => {
              titleDraft = shown?.title ?? "";
            }}
            title="Edit the title"
          >
            <PathWords text={shown?.title ?? summary?.title ?? ""} />
          </EditTrigger>
        </h2>
      {/if}
      <RowFault again={saveTitle} reason={titleProblem} />
      {#if decided}
        <p data-slot="decided" class="m-0 type-meta text-tx-2">
          Decided on <a class="text-accent" href={decided.href}
            >{decided.question
              ? `${decided.page} › ${plainReferences(decided.question)}`
              : decided.page}</a
          >
        </p>
      {/if}
      <RowFault reason={stageProblem} />
      {#if reviewable}
        <Tabs
          onValueChange={(next) => {
            picked = next === "details" ? "details" : "review";
          }}
          size="compact"
          value={view}
        >
          <TabsList aria-label="Review or details">
            <TabItem label="Review" value="review" />
            <TabItem label="Details" value="details" />
          </TabsList>
        </Tabs>
      {/if}
    </header>

    {#if readProblem}
      <Alert variant="destructive">
        <AlertDescription>
          {readProblem}
          <TryAgain
            reads
            class="mt-items"
            onclick={() => read(taskId)}
            size="sm"
            {primary}
          />
        </AlertDescription>
      </Alert>
    {:else if reviewing}
      <!-- Review fills the pane, its stage band scrolling on its own: its
           skeleton is as tall as the pane gives it. -->
      <SkeletonOf
        label={waitWords.review}
        bones={tasksPaneReviewBones}
        class="flex-auto"
        column
        fill
        loading={!shown}
        place={`tasks:pane-review:${taskId}`}
      >
        {#if shown}
          <TaskReview
            onchanged={took}
            onmove={moveTo}
            {projectId}
            {stages}
            task={shown}
          />
        {/if}
      </SkeletonOf>
    {:else}
      <SkeletonOf
        label={waitWords.details}
        loading={!shown}
        bones={tasksPaneDetailsBones}
        place={`tasks:pane-details:${taskId}`}
      >
        {#if shown}
          <TaskDetails
            {allowed}
            {edgeProblem}
            {history}
            {historyProblem}
            onchanged={took}
            onlink={link}
            {onopen}
            onretrylink={async (each) => {
              await (each.mode === "record" || each.source === "linear"
                ? syncTracker(projectId)
                : pollGitHub(projectId));
              await read(taskId);
            }}
            {projectId}
            rereadHistory={() => readActivity(shown.id)}
            {stages}
            startProblem={flags.startProblem}
            task={shown}
            {tasks}
            {todo}
          />
        {/if}
      </SkeletonOf>
    {/if}
  </div>
{/snippet}

{#if page}
  <!-- Its own page on a phone: Back to the view, no title over the task's
       own (its head's first heading), its id in the facts line. -->
  <PageSurface backTo={page.backTo} label="Task {taskId}" {onclose}>
    {@render content()}
  </PageSurface>
{:else}
  <!-- In the sheet its ground is the sheet's own well (SideSheet), so the
       head's scroll edge fades into the well. -->
  <SideSurface
    of="task"
    label="Task {taskId}"
    {onclose}
    placement={sheet ? "sheet" : "beside"}
    recessed={sheet}
    {switcher}
    switcherAt="end"
  >
    {@render content()}
  </SideSurface>
{/if}
