<script lang="ts">
  /**
   * A task's review: a message from the session that worked it, then what
   * that session presented. Three fixed bands and the decision; only the
   * stage scrolls.
   * 1. The result: the session (its mark and title, and Open ↗, which opens
   *    it with this task beside it), its words at most three lines with
   *    More, the `Check:` line, and what else its work made (files, links
   *    and further artifacts), one wrapping row. A session that failed or was stopped says so, in the
   *    hub's words.
   * 2. The stage: the first artifact its work made (its `finish_item`'s,
   *    stores/made.svelte.ts), drawn whole by the artifact panel's own
   *    renderer (PreviewPane, inset). None: its words whole, with what to
   *    check as a list. The app never draws a file's format here.
   * 3. The decision, pinned: the note ("What should change"), always there,
   *    in the composer a task's comment is written in, its own send leaving
   *    it on the task and moving nothing; then Approve → the next stage the
   *    moves allow you, and Send back → the stage the hub names
   *    (`sendBack`), with who takes it up there under it. Approve and Send back take a written note with them. A
   *    session that failed or was stopped: Try again in Approve's place, a
   *    new session on the task.
   *
   * The result band is never empty. No session handed in a result (its
   * work landed from another session, or it waits on a decision), it says
   * what is under review instead: the commits its words say landed and its
   * description. In review, it names the cards it waits on you to answer.
   *
   * Two columns once the review is wide enough (the pane expanded, the
   * task's own page): the words beside the stage, unclamped.
   */
  import { detach } from "@cawco/core/detach";
  import { commonWords } from "@cawco/core/words/common";
  import { taskReviewWords as words } from "@cawco/core/words/task-review";
  import { type Act, ActRow } from "#lib/components/ui/act-row/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import {
    IconArrowUpRight,
    IconArtifactPage,
    IconDocument,
    IconError,
    IconLink,
  } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords as message } from "#lib/platform/hub-read.js";
  import { artifactNamed } from "../artifact-names.svelte";

  import { rowHref } from "../links";
  import MessageBody from "../MessageBody.svelte";
  import { plainMarkdown } from "../plain-markdown";
  import CommentComposer from "../preview/CommentComposer.svelte";
  import { previewTabHref } from "../preview/tab-href";
  import {
    addComment,
    approveTarget,
    decisionWait,
    landedOf,
    outputHref,
    readTask,
    retryTask,
    reviewOf,
    type StagesView,
    stageLabel,
    type TaskView,
  } from "../project-tasks";
  import RowFault from "../RowFault.svelte";
  import type { Reader } from "../reader-skills.svelte";
  import { referenceOf } from "../references";
  import SessionMark from "../SessionMark.svelte";
  import { sessionHarness, sessionTitle } from "../session-names.svelte";
  import { sessionStatus } from "../session-status";
  import { boardStore } from "../stores/board.svelte";
  import { madeOf } from "../stores/made.svelte";
  import { openBeside } from "./beside.svelte";
  import ArtifactStage from "./stage/ArtifactStage.svelte";
  import { TaskCommenting } from "./task-comment.svelte";

  let {
    projectId,
    task,
    stages,
    onmove,
    onchanged,
  }: {
    projectId: string;
    task: TaskView;
    stages: StagesView;
    /** Moves the task; throws the hub's refusal. */
    onmove: (stage: string) => Promise<TaskView>;
    /** The hub wrote the task. */
    onchanged: (task: TaskView) => void;
  } = $props();

  // --- the session and what its work made ----------------------------------------

  /** One thing its work made, as its chip in the result band says and opens it. */
  interface Attached {
    glyph: typeof IconLink;
    href: string;
    name: string;
    title: string;
  }

  const host = (url: string) => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  };

  const newest = $derived(
    task.attempts.find((attempt) => attempt.by === "attempt") ?? null
  );
  /** The newest session failed or was stopped, and none runs since. */
  const ended = $derived(
    !!newest &&
      !task.liveAttempt &&
      (newest.state === "failed" || newest.state === "cancelled")
  );
  const review = $derived(reviewOf(task));
  /** The session the review is from: the one that ended, else the newest that handed in. */
  const from = $derived(ended ? newest : (review?.attempt ?? newest));
  const result = $derived(ended ? (newest?.result ?? null) : review?.result);
  /** What its work item made; undefined until the hub has said. */
  const made = $derived(from ? madeOf(from.workItemId) : null);
  /** What it presents: the first artifact it made. */
  const presented = $derived(made?.artifacts[0] ?? null);
  /** What else it made: its other artifacts, what it made outside CawCo, and the task's outputs. Its landed commit is what the task's words say landed. */
  const attached = $derived<Attached[]>([
    ...(made?.artifacts.slice(1) ?? []).map((id) => ({
      glyph: IconArtifactPage,
      href: previewTabHref(id),
      name: artifactNamed(id)?.title ?? "Its page",
      title: artifactNamed(id)?.title ?? "Its page",
    })),
    ...(made?.links ?? []).flatMap((link) =>
      link.kind === "commit" || !link.url
        ? []
        : [
            {
              glyph: IconLink,
              href: link.url,
              name: `${link.title} on ${host(link.url)}`,
              title: link.url,
            },
          ]
    ),
    ...(ended ? [] : task.outputs).map((path) => ({
      glyph: IconDocument,
      href: outputHref(projectId, task.id, path),
      name: path.split("/").at(-1) ?? path,
      title: path,
    })),
  ]);
  /** No session handed in a result: the task's own words say what is under review. */
  const unreported = $derived(!(ended || result));
  /** The commits its words say landed. */
  const landed = $derived(unreported ? landedOf(task) : []);
  /** The decisions it waits on you to answer, while it is in review. */
  const asked = $derived(
    task.kind === "you" ? task.waits.filter(decisionWait) : []
  );
  const described = $derived(unreported ? task.description.trim() : "");
  const summary = $derived(result?.summary || plainMarkdown(described));
  /** Its words whole (markdown): the stage's, or the wide review's column. */
  const whole = $derived(
    ended ? (newest?.result?.summary ?? "") : review?.whole || described
  );
  const check = $derived(result?.check ?? []);
  /**
   * Nothing presented: a session's words are the stage. A task's own words stay in the result band, as a summary does.
   */
  const wordsStage = $derived(
    made !== undefined && !(presented || unreported) && whole.length > 0
  );

  const row = $derived(
    from ? boardStore.instanceIndex.byId.get(from.instanceId) : undefined
  );
  const fromName = $derived(
    from ? (sessionTitle(from.instanceId) ?? commonWords.itsSession) : ""
  );
  const markStatus = $derived(
    ended && newest?.state === "failed" ? "fail" : sessionStatus(row, true)
  );

  // --- band 1: three lines at most, the Check line always one of them ----------

  let more = $state(false);
  let wordsBox = $state<HTMLElement | null>(null);
  let clipped = $state(false);
  $effect(() => {
    const node = wordsBox;
    if (!node) {
      return;
    }
    // Clipped: the summary past its two lines, or the check past its one.
    const measure = () => {
      clipped = [
        ...node.querySelectorAll('[data-slot="summary"], [data-slot="check"]'),
      ].some((line) => line.scrollHeight > line.clientHeight + 1);
    };
    // Read now, and a change in the next frame (frameObserver): More comes
    // and goes on it.
    measure();
    const observer = frameObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  });

  // --- band 3: the decision ------------------------------------------------------

  const deciding = $derived(task.kind === "you");
  const approveTo = $derived(approveTarget(stages, task.stage));
  /** Where Send back puts it and who takes it up there: the hub's rule. */
  const back = $derived(deciding ? task.sendBack : null);
  const backBy = $derived.by(() => {
    switch (back?.by) {
      case "attempt":
        return words.backToAttempt;
      case "start":
        return words.backToStart;
      case "nobody":
        return words.backToNobody(stageLabel(back.stage));
      case undefined:
        return "";
    }
  });
  /** The decision's write under way, while one is. */
  let acting = $state<"approve" | "back" | "retry" | null>(null);
  let problem = $state<string | null>(null);
  /** Your note, written before any of the decision's buttons: it goes on the task as your comment, and nothing moves. */
  const note = new TaskCommenting(
    () => `task-review:${projectId}:${task.id}`,
    async (said, id) => {
      onchanged(await addComment(projectId, task.id, said, id));
    }
  );
  /** Who reads it: the session that worked it, where that one carries on, else whichever takes the task up. */
  const reader = $derived<Reader>(
    from && (task.liveAttempt || back?.by === "attempt")
      ? { session: from.instanceId }
      : { project: projectId }
  );

  /** The note is on its way, or a file of it isn't on the hub yet: Approve and Send back take it along, so they wait. */
  const noteGoing = $derived(note.sending || note.unready);

  /** One of the decision's writes; its refusal is said above the buttons. */
  async function act(
    which: NonNullable<typeof acting>,
    work: () => Promise<unknown>
  ) {
    acting = which;
    problem = null;
    try {
      await work();
    } catch (error) {
      problem = message(error);
    } finally {
      acting = null;
    }
  }

  /** The note first, when written, then the task goes on. */
  const approve = () =>
    act("approve", async () => {
      if (approveTo && (await note.leave())) {
        await onmove(approveTo.name);
      }
    });

  /** The note first, when written, then the task goes where the hub says. */
  const sendBack = () =>
    act("back", async () => {
      if (back && (await note.leave())) {
        await onmove(back.stage);
      }
    });

  /** A new session on the task, as the board's Retry starts one (the hub's `retry`). */
  const tryAgain = () =>
    act("retry", async () => {
      await retryTask(projectId, task.id);
      onchanged(await readTask(projectId, task.id));
    });

  /** The answer that carries the task on: a new session where its last one ended, else the next stage. */
  const onward = $derived.by<Act | undefined>(() => {
    if (ended) {
      return {
        disabled: acting !== null && acting !== "retry",
        label: commonWords.tryAgain,
        onclick: tryAgain,
        pending: acting === "retry",
        pendingLabel: "Starting…",
      };
    }
    if (deciding && approveTo) {
      return {
        disabled: noteGoing || (acting !== null && acting !== "approve"),
        label: words.approve(stageLabel(approveTo.name)),
        onclick: approve,
        pending: acting === "approve",
        pendingLabel: words.approving,
      };
    }
  });

  /** The words line: its summary, unless the stage carries its words. */
  const wordsLine = $derived(summary.length > 0 && !wordsStage);
  /** The result band has something to say. */
  const banded = $derived(
    !!from ||
      wordsLine ||
      attached.length > 0 ||
      landed.length > 0 ||
      asked.length > 0
  );
</script>

{#snippet attachment(one: Attached)}
  <Button
    data-slot="attachment"
    href={one.href}
    rel="noopener"
    size="xs"
    target="_blank"
    title={one.title}
    tone="quiet"
    variant="ghost"
    width="shrink"
  >
    <one.glyph class="flex-none size-icon-16" />
    <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
      >{one.name}</span
    >
  </Button>
{/snippet}

{#snippet checkList()}
  {#if check.length > 0}
    <h4 class="mt-items mx-0 mb-0 type-label text-tx">Check</h4>
    <ul
      data-slot="check-list"
      class="m-0 ps-groups type-body text-tx list-disc marker:text-tx-2"
    >
      {#each check as line, index (index)}
        <li>{line}</li>
      {/each}
    </ul>
  {/if}
{/snippet}

<section
  aria-label="Review {task.id}"
  class="group flex-auto grid grid-cols-1 grid-rows-(--review-rows) grid-areas-(--review-areas) @desk/task-frame:grid-areas-(--review-areas-wide) min-h-0 border-t border-t-ui @desk/task-frame:grid-cols-(--review-cols) @desk/task-frame:grid-rows-(--review-rows-wide)"
  data-words-staged={wordsStage || undefined}
  style:--review-areas={'"result" "stage" "decide"'}
  style:--review-areas-wide={'"result stage" "decide decide"'}
  style:--review-rows="auto minmax(0, 1fr) auto"
  style:--review-rows-wide="minmax(0, 1fr) auto"
  style:--review-cols="calc(var(--spacing) * 80) minmax(0, 1fr)"
>
  <!-- Band 1: the session, its words, what it attached; with no result,
       what landed, what it waits on you to answer, its description. -->
  <div
    data-slot="result"
    style:--area="result"
    class="row-(--area) col-(--area) flex flex-col gap-items pt-items fold-room-items px-inset @desk/task-frame:min-h-0 @desk/task-frame:overflow-y-auto @desk/task-frame:border-e @desk/task-frame:border-e-ui"
    data-band="result"
  >
    {#if from}
      <div
        data-slot="session"
        class="flex items-center gap-items min-w-0 mark-line"
        data-session={from.instanceId}
      >
        <SessionMark
          agent={sessionHarness(from.instanceId)}
          status={markStatus}
        />
        <span
          class="min-w-0 overflow-clip type-label text-tx text-ellipsis whitespace-nowrap"
          >{fromName}</span
        >
        {#if ended && newest}
          {#if newest.state === "failed"}
            <Badge data-box icon={IconError} variant="fail"
              ><span>Failed</span></Badge
            >
          {:else}
            <Badge data-box variant="secondary"><span>Stopped</span></Badge>
          {/if}
        {/if}
        <Button
          aria-label="Open its session beside this task"
          class="ms-auto"
          data-box
          href={rowHref(from.instanceId)}
          onclick={(event: MouseEvent) => {
            event.preventDefault();
            openBeside(from.instanceId, projectId, task.id);
          }}
          size="xs"
          variant="ghost"
        >
          <span>Open</span>
          <IconArrowUpRight data-icon="inline-end" />
        </Button>
      </div>
      {#if ended && newest?.endedHow}
        <p
          data-slot="ended"
          class="m-0 type-body text-tx-2 wrap-anywhere data-fail:text-danger"
          data-fail={newest.state === "failed" || undefined}
        >
          {newest.endedHow}
        </p>
      {/if}
    {/if}
    {#if landed.length > 0}
      <p
        data-slot="landed"
        class="flex flex-wrap items-baseline gap-x-items gap-y-0 m-0 type-body text-tx"
      >
        <span class="type-label">{words.landed}</span>
        {#each landed as sha (sha)}
          <code class="type-code">{sha}</code>
        {/each}
      </p>
    {/if}
    {#if asked.length > 0}
      <div
        data-slot="asked"
        class="flex flex-wrap items-baseline gap-x-items gap-y-inside type-body text-tx"
      >
        <span class="flex-none type-label">{words.waitsOnAnswer}</span>
        <!-- A long question wraps or ends inside its chip, never past the
             card's edge at 320 wide. -->
        {#each asked as wait (wait.target)}
          {const drawn = $derived(referenceOf(wait.href))}
          <span class="min-w-0 max-w-full wrap-anywhere">
            {#if drawn.draw === "element"}
              <drawn.element
                id={drawn.id}
                kind={drawn.kind}
                label={wait.label}
              />
            {:else}
              {wait.label}
            {/if}
          </span>
        {/each}
      </div>
    {/if}
    {#if wordsLine}
      <div
        data-slot="words"
        class="group/words flex flex-col @desk/task-frame:hidden"
        data-more={more || undefined}
        bind:this={wordsBox}
      >
        <p
          data-slot="summary"
          class="m-0 type-body text-tx text-pretty line-clamp-2 group-data-more/words:block"
        >
          {summary}
        </p>
        <!-- The last line: what to check, and More at its end. -->
        <div class="flex items-baseline gap-items">
          {#if check.length > 0}
            <p
              data-slot="check"
              class="flex-auto min-w-0 m-0 type-body text-tx-2 text-pretty line-clamp-1 group-data-more/words:block"
            >
              <span class="font-medium text-tx">Check:</span>
              {check.join(", ")}
            </p>
          {/if}
          {#if clipped || more}
            <Button
              data-slot="more"
              aria-expanded={more}
              class="ms-auto"
              label={more ? "Less" : "More"}
              onclick={() => {
                more = !more;
              }}
              size="xs"
              variant="link"
            />
          {/if}
        </div>
      </div>
      <!-- Two columns: the words whole, what to check as the list. -->
      <div class="hidden flex-col gap-items @desk/task-frame:flex">
        <MessageBody source={whole} />
        {@render checkList()}
      </div>
    {/if}
    {#if attached.length > 0}
      <div class="flex flex-wrap gap-items" data-band-part="attachments">
        {#each attached as one, index (index)}
          {@render attachment(one)}
        {/each}
      </div>
    {/if}
    {#if !banded}
      <p data-slot="nothing" class="m-0 type-body text-tx-2 text-pretty">
        {words.nothingToReview}
      </p>
    {/if}
  </div>

  <!-- Band 2: the stage, the only part that scrolls -->
  <div
    data-slot="stage"
    style:--area="stage"
    class="row-(--area) col-(--area) flex flex-col min-h-0 pt-items fold-room-items px-inset border-y border-y-ui overflow-y-auto data-framed:overflow-hidden @desk/task-frame:border-b-none"
    data-band="stage"
    data-framed={!!presented || undefined}
    id="stage-{task.id}"
  >
    {#if presented}
      <ArtifactStage artifactId={presented} />
    {:else if wordsStage}
      <div class="flex flex-col gap-items">
        <MessageBody source={whole} />
        {@render checkList()}
      </div>
    {:else if made !== undefined}
      <p class="m-0 type-body text-tx-2">
        {#if attached.length > 0}
          Nothing presented, only its files.
        {:else if from}
          Nothing handed in.
        {:else}
          No session has worked on it.
        {/if}
      </p>
    {/if}
  </div>

  <!-- Band 3: the decision, pinned: the note, always there, then the
       buttons; under them, who takes it up once it is sent back. -->
  {#if ended || deciding}
    <div
      class="flex flex-col gap-groups pt-items pb-decide-end px-inset row-(--area) col-(--area) @desk/task-frame:border-t @desk/task-frame:border-t-ui"
      data-band="decide"
      style:--area="decide"
    >
      {#if deciding}
        {#if note.held}
          {const box = $derived(note.held)}
          <CommentComposer
            action={words.comment}
            draft={box.draft}
            onchange={() => box.keeping.changed()}
            onsubmit={(said) => {
              detach(note.send(said), "leaveNote");
            }}
            placeholder={words.noteHint}
            sends="quiet"
            sendAgain={note.again}
            sendError={note.refused}
            sending={note.sending}
            to={reader}
          />
        {/if}
        <p class="m-0 type-meta text-tx-2 text-pretty" id="note-{task.id}-goes">
          {words.noteGoes}
        </p>
      {/if}
      <RowFault reason={problem} />
      <ActRow
        likely={onward}
        other={back
          ? {
              "aria-describedby": `back-${task.id}-by`,
              disabled: noteGoing || (acting !== null && acting !== "back"),
              label: words.sendBack(stageLabel(back.stage)),
              onclick: sendBack,
              pending: acting === "back",
              pendingGlyph: "sending",
              pendingLabel: words.sendingBack,
            }
          : undefined}
      />
      {#if back}
        <p
          class="m-0 type-meta text-end text-tx-2 text-pretty"
          id="back-{task.id}-by"
        >
          {backBy}
        </p>
      {/if}
    </div>
  {/if}
</section>
