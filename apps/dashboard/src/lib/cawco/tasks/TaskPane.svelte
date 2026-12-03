<script lang="ts">
  import { DECIDED_FIELD, decidedOf } from "@cawco/core/decisions";
  import { detach } from "@cawco/core/detach";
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
  import { thingParentId } from "@cawco/core/triggers";
  import { commonWords } from "@cawco/core/words/common";
  import { type Snippet, untrack } from "svelte";
  import { readDecision } from "#lib/cawco/decisions/decisions-api.js";
  import { Alert, AlertDescription } from "#lib/components/ui/alert/index.js";
  import { Badge, type BadgeVariant } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { sectionHeadVariants } from "#lib/components/ui/section-header/index.js";
  import * as Select from "#lib/components/ui/select/index.js";
  import { Skeleton } from "#lib/components/ui/skeleton/index.js";
  import { IconError, IconNeedsYou, IconWorking } from "#lib/icons.js";
  import { failureWords as message } from "#lib/platform/hub-read.js";
  import {
    afterSkeleton,
    reveal,
    revealOut,
  } from "#lib/platform/motion/curves.svelte.js";
  import { newestRead } from "#lib/platform/newest-read.js";
  import { track } from "#lib/platform/track.js";
  import { formatDistanceToNow, formatTimestamp } from "#lib/utils/time.js";
  import { artifactNamed } from "../artifact-names.svelte";
  import { epochOf } from "../board.svelte";
  import { rowHref } from "../links";
  import {
    addComment,
    addTodo,
    attemptWord,
    changeTodo,
    flagsOf,
    linkTask,
    pollGitHub,
    readHistory,
    readTask,
    reviewOf,
    type StagesView,
    stageLabel,
    syncTracker,
    type TaskHistoryEvent,
    type TaskLinks,
    type TaskSummary,
    type TaskView,
    updateTask,
  } from "../project-tasks";
  import RowFault from "../RowFault.svelte";
  import SessionMark from "../SessionMark.svelte";
  import { sessionPlace, sessionTitle } from "../session-names.svelte";
  import { sessionStatus } from "../session-status";
  import PageSurface from "../side/PageSurface.svelte";
  import SideSurface from "../side/SideSurface.svelte";
  import { boardStore } from "../stores/board.svelte";
  import { tickersStore } from "../stores/tickers.svelte";
  import type { MarkStatus } from "../TreeMark.svelte";
  import { openBeside } from "./beside.svelte";
  import { resultStamp } from "./review-stamp";
  import { setSheetCards } from "./sheet-cards";
  import TaskActivity from "./TaskActivity.svelte";
  import TaskExternalLinks from "./TaskExternalLinks.svelte";
  import TaskFields from "./TaskFields.svelte";
  import TaskLabels from "./TaskLabels.svelte";
  import TaskNeeds from "./TaskNeeds.svelte";
  import TaskRelations from "./TaskRelations.svelte";
  import TaskReview from "./TaskReview.svelte";
  import TextSection from "./TextSection.svelte";
  import TodoList from "./TodoList.svelte";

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
    todo?: string | null;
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
  /** Every label the project's tasks carry, offered when one is added. */
  const known = $derived(
    [...new Set(tasks.flatMap((each) => each.labels))].sort()
  );
  /** Its own fields; `decided` is said as its own line under the title. */
  const fields = $derived(
    Object.fromEntries(
      Object.entries(shown?.extra ?? {}).filter(
        ([key]) => key !== DECIDED_FIELD
      )
    )
  );
  /**
   * The sessions a trigger on it started (core triggers.ts: a fresh session
   * whose parent is the task), which are not its attempts, newest first, as
   * the board lists them.
   */
  const triggerRuns = $derived.by(() => {
    const parent = thingParentId({ kind: "task", id: taskId });
    return boardStore.listedInstances
      .filter(
        (row) => row.parentInstanceId === parent && row.projectId === projectId
      )
      .sort((a, b) => epochOf(b, "createdAt") - epochOf(a, "createdAt"));
  });
  /** Its attempts and its trigger runs: every session the Sessions list holds. */
  const sessionCount = $derived(
    (shown?.attempts.length ?? 0) + triggerRuns.length
  );

  /** Where a comment goes past the file (TaskActivity `reaches`). */
  const reaches = $derived.by(() => {
    const attempts = shown?.attempts ?? [];
    const live = attempts.find(
      (attempt) => attempt.state === "starting" || attempt.state === "running"
    );
    if (live) {
      return {
        kind: "live" as const,
        session: sessionTitle(live.instanceId) ?? commonWords.itsSession,
      };
    }
    const open = shown?.kind !== "done" && shown?.kind !== "dropped";
    return attempts.length > 0 && open ? { kind: "resumes" as const } : null;
  });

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
   * is one, else Details. Each task, and each to-do it is opened at, starts
   * unpicked.
   */
  let picked = $derived.by<"review" | "details" | null>(() => {
    track(taskId, todo);
    return null;
  });
  const view = $derived(picked ?? (reviewable && !todo ? "review" : "details"));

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
  let heard = { id: "", changes: 0 };
  $effect(() => {
    const id = taskId;
    const changes = tickersStore.taskChangedOf(projectId, id);
    if (heard.id === id && heard.changes !== changes) {
      untrack(() => detach(read(id), "read"));
    }
    heard = { id, changes };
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

  const when = (at: number) => new Date(at).toLocaleString();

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

  /** The body's arrival is its skeleton's reveal; Review and Details trading places is not. */
  const { arrive: arriveBody, stood: bodyStood } = afterSkeleton();
</script>

<!-- The task runs to its surface's top beneath the head floating over it
     (SideSurface's, or the page's): one scroller, its head and body
     together, padding its top by the head's room (`--side-room`) and the
     timeline the head's scroll edge effect plays on. Review fills it
     whole, its stage band scrolling on its own, its decision at the foot. -->
{#snippet content()}
  <div
    class="@container/task-frame flex flex-auto flex-col min-h-0 overflow-y-auto overscroll-contain pt-(--side-room) scroll-timeline-transcript-head"
    data-task-pane={taskId}
    style:--pane-inline={page
      ? "var(--spacing-space-5)"
      : "var(--spacing-space-3)"}
  >
    <header
      data-slot="head"
      class="flex flex-none flex-col gap-space-2 pt-space-2 px-(--pane-inline) pb-space-3"
    >
      <div data-slot="meta" class="flex flex-wrap items-center gap-space-2">
        <!-- Its id, which no bar prints: the facts' first, as the board's
             card leads with it. -->
        <span
          data-slot="id"
          class="type-meta font-mono liga-none text-ink-subtle">{taskId}</span
        >
        {#if shown}
          <!-- What the skeleton stood for, in its reveal. -->
          <span
            class="flex min-w-0 flex-auto flex-wrap items-center gap-space-2"
            in:reveal
          >
            <Select.Root
              disabled={moving}
              onValueChange={move}
              type="single"
              value={shown.stage}
            >
              <Select.Trigger aria-label="Stage">
                {stageLabel(shown.stage)}
              </Select.Trigger>
              <Select.Content>
                {#each stages.stages as stage (stage.name)}
                  <Select.Item
                    disabled={stage.name !== shown.stage &&
                      !allowed.has(stage.name)}
                    label={stageLabel(stage.name)}
                    value={stage.name}
                  >
                    <span>{stageLabel(stage.name)}</span>
                    {#if stage.kind === "you"}
                      <IconNeedsYou class="text-status-attn-glyph" />
                    {/if}
                  </Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
            {#if flags.live}
              <Badge variant="live"><IconWorking /><span>Working</span></Badge>
            {:else if flags.queued}
              <Badge variant="secondary"><span>Queued</span></Badge>
            {/if}
            <span class="type-meta text-ink-muted whitespace-nowrap">
              Created
              <time
                datetime={new Date(shown.createdAt).toISOString()}
                title={when(shown.createdAt)}
                >{formatTimestamp(new Date(shown.createdAt))}</time
              >
              · Updated
              <time
                datetime={new Date(shown.updatedAt).toISOString()}
                title={when(shown.updatedAt)}
                >{formatDistanceToNow(new Date(shown.updatedAt))}</time
              >
            </span>
            {#if shown.labels.length > 0}
              <!-- Its labels, as the board's card draws them: facts at the
                   line's end, never a row of their own. -->
              <span class="flex flex-wrap gap-space-1 ms-auto">
                {#each shown.labels as label (label)}
                  <Badge variant="secondary"><span>{label}</span></Badge>
                {/each}
              </span>
            {/if}
          </span>
        {:else}
          <span class="flex" out:revealOut>
            <Skeleton class="w-c-task-stage-skeleton-w" height="control-sm" />
          </span>
        {/if}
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
          <button
            class="select-none block w-(--title-w) -mx-space-1 p-space-1 rounded-sm type-title text-ink-strong text-start text-balance hover:enabled:bg-surface-hover press-tint focus-inset"
            disabled={!shown}
            onclick={() => {
              titleDraft = shown?.title ?? "";
            }}
            style:--title-w="calc(100% + var(--spacing-space-1) * 2)"
            title="Edit the title"
            type="button"
          >
            {shown?.title ?? summary?.title ?? ""}
          </button>
        </h2>
      {/if}
      <RowFault again={saveTitle} reason={titleProblem} />
      {#if decided}
        <p data-slot="decided" class="m-0 type-meta text-ink-muted">
          Decided on <a class="text-link-ink" href={decided.href}
            >{decided.question
              ? `${decided.page} › ${decided.question}`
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
          <Button
            class="mt-space-2"
            onclick={() => read(taskId)}
            size="sm"
            variant="outline">Retry</Button
          >
        </AlertDescription>
      </Alert>
    {:else if !shown}
      <div
        data-slot="task-pane-skeleton"
        aria-hidden="true"
        class="flex flex-col gap-space-2 mx-(--pane-inline)"
        out:revealOut
        {@attach bodyStood}
      >
        <Skeleton class="w-full" height="plot" radius="tile" />
        <Skeleton class="mt-space-2 w-1/3" line="label" />
        <Skeleton class="w-full" line="body" />
        <Skeleton class="w-11/12" line="body" />
        <Skeleton class="w-3/5" line="body" />
      </div>
    {:else if view === "review"}
      <div class="flex min-h-0 flex-auto flex-col" in:arriveBody>
        <TaskReview
          onchanged={took}
          onmove={moveTo}
          {projectId}
          {stages}
          task={shown}
        />
      </div>
    {:else}
      <div
        data-slot="task-body"
        in:arriveBody
        class="flex flex-auto flex-col gap-space-5 pt-space-3 px-(--pane-inline) pb-space-6 border-t border-t-border-hairline"
      >
        <TaskNeeds
          ended={false}
          onchanged={took}
          {onopen}
          {projectId}
          reopenTo={stages.stages.find(
            (stage) => stage.kind === "todo" && allowed.has(stage.name)
          )?.name ?? null}
          task={shown}
          {tasks}
        />

        {#if shown.problems.length > 0}
          <Alert variant="warning">
            <AlertDescription>{shown.problems.join(" ")}</AlertDescription>
          </Alert>
        {/if}

        {#if shown.links.length > 0}
          <!-- Out by the rows' own inset, so their words stand on the pane's column and a row's hover fills the pane's inset. -->
          <div class="-mx-space-2">
            <TaskExternalLinks
              comments={shown.comments}
              links={shown.links}
              onretry={async (each) => {
                await (each.mode === "record" || each.source === "linear"
                  ? syncTracker(projectId)
                  : pollGitHub(projectId));
                await read(taskId);
              }}
            />
          </div>
        {/if}

        <TextSection
          empty="Say what this task is for, so a session picking it up starts from it."
          heading="Description"
          onsave={async (description) => {
            if (shown) {
              took(await updateTask(projectId, shown.id, { description }));
            }
          }}
          text={shown.description}
        />

        <TextSection
          empty="List what has to be true for this task to count as done."
          heading="Acceptance criteria"
          onsave={async (acceptance) => {
            if (shown) {
              took(await updateTask(projectId, shown.id, { acceptance }));
            }
          }}
          text={shown.acceptance}
        />

        <TodoList
          linked={todo}
          onadd={async (text, under) => {
            if (shown) {
              took(await addTodo(projectId, shown.id, { text, under }));
            }
          }}
          onedit={async (todo, text) => {
            if (shown) {
              took(await changeTodo(projectId, shown.id, todo, { text }));
            }
          }}
          ontick={async (todo, done) => {
            if (shown) {
              took(await changeTodo(projectId, shown.id, todo, { done }));
            }
          }}
          todos={shown.todos}
        />

        <section class="flex flex-col gap-space-2">
          <h3 class={sectionHeadVariants({ inset: "flush" })}>Labels</h3>
          <TaskLabels
            {known}
            labels={shown.labels}
            onchange={async (labels) => {
              if (shown) {
                took(await updateTask(projectId, shown.id, { labels }));
              }
            }}
          />
        </section>

        <TaskFields
          {fields}
          onsave={async (change) => {
            if (shown) {
              took(await updateTask(projectId, shown.id, { fields: change }));
            }
          }}
        />

        <div class="flex flex-col gap-space-2">
          <TaskRelations
            onlink={link}
            {onopen}
            {projectId}
            task={shown}
            {tasks}
          />
          <RowFault reason={edgeProblem} />
        </div>

        {#if sessionCount > 0 || flags.startProblem}
          <section class="flex flex-col gap-space-2">
            <h3 class={sectionHeadVariants({ inset: "flush" })}>
              Sessions
              {#if sessionCount > 0}
                <span
                  data-num
                  data-slot="count"
                  class="num ms-auto type-meta text-ink-subtle"
                  >{sessionCount}</span
                >
              {/if}
            </h3>
            <RowFault reason={flags.startProblem} />
            <ol
              data-slot="sessions"
              class="flex flex-col gap-space-1 m-0 p-0 list-none"
            >
              {#each shown.attempts as attempt (attempt.workItemId)}
                {@const word = attemptWord(attempt.state)}
                <li>
                  <a
                    data-slot="session"
                    class="flex flex-wrap items-center gap-space-2 py-space-2 px-space-3 rounded-sm bg-surface-recess text-ink-strong no-underline hover:bg-surface-hover mark-line press-tint focus-inset"
                    href={rowHref(attempt.instanceId)}
                    onclick={(event) => {
                      event.preventDefault();
                      openBeside(attempt.instanceId, projectId, taskId);
                    }}
                  >
                    <SessionMark
                      id={attempt.instanceId}
                      place={sessionPlace(attempt.instanceId)}
                      status={TONE[word] ?? "idle"}
                    />
                    <span
                      class="flex-initial min-w-0 overflow-clip type-label text-ellipsis whitespace-nowrap"
                      >{sessionTitle(attempt.instanceId) ??
                        commonWords.itsSession}</span
                    >
                    <Badge data-box variant={TINT[word] ?? "secondary"}>
                      {#if word === "Failed"}
                        <IconError />
                      {/if}
                      <span>{word}</span>
                    </Badge>
                    <time
                      class="ms-auto type-meta text-ink-muted"
                      datetime={new Date(
                        attempt.endedAt ?? attempt.startedAt
                      ).toISOString()}
                      >{formatDistanceToNow(
                        new Date(attempt.endedAt ?? attempt.startedAt)
                      )}</time
                    >
                    {#if attempt.endedHow}
                      <span
                        class="basis-full type-meta text-ink-muted wrap-anywhere"
                        >{attempt.endedHow}</span
                      >
                    {/if}
                  </a>
                </li>
              {/each}
              {#each triggerRuns as run (run.id)}
                <li>
                  <a
                    data-slot="session"
                    class="flex flex-wrap items-center gap-space-2 py-space-2 px-space-3 rounded-sm bg-surface-recess text-ink-strong no-underline hover:bg-surface-hover mark-line press-tint focus-inset"
                    href={rowHref(run.id)}
                    onclick={(event) => {
                      event.preventDefault();
                      openBeside(run.id, projectId, taskId);
                    }}
                  >
                    <SessionMark
                      id={run.id}
                      place={sessionPlace(run.id)}
                      status={sessionStatus(run)}
                    />
                    <span
                      class="flex-initial min-w-0 overflow-clip type-label text-ellipsis whitespace-nowrap"
                      >{sessionTitle(run.id) ?? commonWords.itsSession}</span
                    >
                    <time
                      class="ms-auto type-meta text-ink-muted"
                      datetime={new Date(
                        epochOf(run, "createdAt")
                      ).toISOString()}
                      >{formatDistanceToNow(
                        new Date(epochOf(run, "createdAt"))
                      )}</time
                    >
                  </a>
                </li>
              {/each}
            </ol>
          </section>
        {/if}

        <TaskActivity
          comments={shown.comments}
          {history}
          {historyProblem}
          oncomment={async (text, id) => {
            if (shown) {
              took(await addComment(projectId, shown.id, text, id));
            }
          }}
          {reaches}
          rereadHistory={() => shown && readActivity(shown.id)}
        />
      </div>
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
  >
    {@render content()}
  </SideSurface>
{/if}
