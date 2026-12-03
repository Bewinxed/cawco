<script lang="ts">
  import { externalItemWords } from "@cawco/core/words/external-items";
  import { projectWords } from "@cawco/core/words/project";
  import { flagsOf, type TaskSummary } from "#lib/cawco/project-tasks.js";
  import { isRetry } from "#lib/cawco/tasks/retry.js";
  /**
   * One task on the board: its id, its title, and only what it has to say
   * past that — an attempt running or failed, what it still waits on (the
   * hub's waits, a task by its id, a card, pin or pull request by its
   * name), its to-dos.
   * A task with nothing to say is two lines (The Idle Has No Fill Rule).
   * Its footer speaks only of live state: an attempt working or trying
   * again, a wait on you, or the date it is set for. Its head says when an
   * attempt failed, or when the hub could not start one (Can't start, the
   * hub's reason as its title; the task's pane says it whole). Its foot
   * names each external item it links by the source's mark and its ref; the
   * task's pane lists them whole, each a link out.
   *
   * The card is a link to the task (`?task=tsk-12`), so it opens in a new
   * tab and is shared like one; a plain click opens it beside what it was
   * pressed in (`onopen`), or follows the link where nothing stands beside
   * it (the task's own page). It
   * is also what a drag carries, and the one object a move flies (`land`):
   * a card that changes column travels there from where it was drawn.
   */
  import ProviderLogo from "#lib/components/features/ProviderLogo.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { elevatedVariants, rise } from "#lib/components/ui/elevated/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import {
    IconError,
    IconLock,
    IconNeedsYou,
    IconWarningTriangle,
  } from "#lib/icons.js";
  import { land, waiting } from "#lib/platform/motion/share.svelte.js";
  import { plainClick } from "#lib/platform/plain-click.js";
  import { dragTask } from "./board-dnd.svelte.js";
  import { actionsOf, asksOf, taskProject } from "./needs.svelte";
  import TodoCount from "./TodoCount.svelte";
  import { taskShare } from "./task-share.js";

  let {
    task,
    href,
    onopen,
    date = null,
    movable = true,
  }: {
    task: TaskSummary;
    href: string;
    /** The date the task's file sets it for, said short ("Thu 09:30"). */
    date?: string | null;
    /** Opens it in place; left out, the card is a plain link. */
    onopen?: (id: string) => void;
    /**
     * A drag carries it to another column (the board). Off where a drag is
     * the surface's own (the canvas pans).
     */
    movable?: boolean;
  } = $props();

  const flags = $derived(flagsOf(task));
  /** The project the card stands in: an action names its task within it. */
  const project = taskProject();
  /** Its session asks you, or an action filed for it waits on you. */
  const asks = $derived(asksOf(task).length > 0);
  const approves = $derived(
    project ? actionsOf(project(), task.id).length > 0 : false
  );
  const retry = $derived(isRetry(task));
  /** What it still waits on, its own and its whole's, as the hub settles it: a task by its id, anything else by its name. */
  const waitsOn = $derived(flags.waiting);
  const key = $derived(taskShare(task.id));
  /** A card arriving by a move flies in; it is not uncovered as a new row. */
  const flying = $derived(waiting(key));

  function open(event: MouseEvent) {
    if (!(onopen && plainClick(event))) {
      return;
    }
    event.preventDefault();
    onopen(task.id);
  }

  /** Its step on the surface ladder (ui/elevated). */
  const ownLevel = rise("panel");
</script>

<a
  data-level={ownLevel}
  class={elevatedVariants({
    look: "inset",
    press: true,
    class:
      "focus-inset flex flex-col gap-space-1 px-space-3 pt-space-2 pb-space-3 text-tx no-underline transition-[background-color,opacity] duration-(--duration-fast) ease-out data-dragging:opacity-40 not-group-data-picked/task:hover:bg-ui not-data-dragging:group-data-moving/task:opacity-60 group-data-picked/task:bg-ui",
  })}
  data-task-card
  data-flip-enter={flying ? "own" : undefined}
  data-share={key}
  data-task={task.id}
  {href}
  onclick={open}
  {@attach movable
    ? dragTask(() => ({ taskId: task.id, from: task.stage }))
    : undefined}
  {@attach land(() => key, { uniform: true })}
>
  <span
    data-task-head
    class="flex min-h-icon-lg items-center gap-space-1 group-data-pickable/task:pe-space-6"
  >
    <span
      data-slot="id"
      class="type-meta font-(family-name:--font-mono) liga-none text-tx-2 group-data-picked/task:text-accent"
      >{task.id}</span
    >
    {#if task.problem}
      <span
        class="inline-flex text-tx-2 group-data-picked/task:text-accent"
        title={task.problem}
      >
        <IconWarningTriangle aria-hidden="true" class="size-icon-sm" />
        <span class="sr-only">{task.problem}</span>
      </span>
    {/if}
    {#if flags.startProblem && !flags.live}
      <!-- Why the hub could not start it, newer than any failure before. -->
      <Badge
        class="ml-auto"
        data-start-problem
        icon={IconWarningTriangle}
        title={flags.startProblem}
        variant="fail"
      >
        <span>{projectWords.cantStart}</span>
        <span class="sr-only">{flags.startProblem}</span>
      </Badge>
    {:else if flags.failed && !flags.live}
      <Badge class="ml-auto" icon={IconError} variant="fail">
        <span>Failed</span>
      </Badge>
    {/if}
  </span>
  <span data-slot="title" class="line-clamp-2 type-label wrap-anywhere text-tx"
    >{task.title}</span
  >
  {#if flags.live || task.kind === "you" || asks || approves || date}
    <span
      class="mark-line inline-flex items-center gap-space-2 type-meta text-tx-2 group-data-picked/task:text-accent"
    >
      {#if asks || approves}
        <!-- Waiting on you outranks working: the attempt is stopped on you. -->
        <IconNeedsYou
          aria-hidden="true"
          class="size-icon-sm flex-none text-caution"
        />
        <span>{asks ? "its session asks you" : "an action waits on you"}</span>
      {:else if flags.live}
        <LiveDot data-slot="dot" data-task-card-live size="row" />
        {#if retry}
          <span>retrying · attempt {task.attempts.length}</span>
        {:else}
          <span>{task.type ?? "attempt"} working</span>
        {/if}
      {:else if task.kind === "you"}
        <!-- The design's ◆: the house's needs-you glyph, still. -->
        <IconNeedsYou
          aria-hidden="true"
          class="size-icon-sm flex-none text-caution"
        />
        <span>waiting on you</span>
      {:else if date}
        <span data-when data-slot="num" class="num">{date}</span>
      {/if}
    </span>
  {/if}
  {#if task.todos.total > 0 || waitsOn.length > 0 || task.labels.length > 0 || task.links.length > 0}
    <span
      data-slot="foot"
      class="mt-space-1 flex flex-wrap items-center gap-x-space-2 gap-y-space-1 type-meta text-tx-2 group-data-picked/task:text-accent"
    >
      {#if task.todos.total > 0}
        <TodoCount
          title="{task.todos.done} of {task.todos.total} to-dos done"
          todos={task.todos}
        />
      {/if}
      {#if waitsOn.length > 0}
        <span
          class="mark-line inline-flex min-w-0 items-center gap-space-1"
          title={waitsOn
            .map((wait) =>
              wait.flag ? `Blocked: ${wait.label} ${wait.flag}` : wait.label
            )
            .join(", ")}
        >
          <IconLock aria-hidden="true" class="size-icon-sm flex-none" />
          <span class="flex-none"
            >{waitsOn[0]?.flag ? "blocked" : "waits on"}</span
          >
          {#if waitsOn[0]?.kind === "task"}
            <span class="font-(family-name:--font-mono) liga-none text-tx"
              >{waitsOn[0].target}</span
            >
          {:else}
            <span
              class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-tx"
              >{waitsOn[0]?.label}</span
            >
          {/if}
          {#if waitsOn.length > 1}
            <span data-slot="num" class="num">+{waitsOn.length - 1}</span>
          {/if}
        </span>
      {/if}
      {#each task.links as link (link.url)}
        <!-- A link's mark and ref: the card is a link itself, so the pane's row is the link out. -->
        <span
          data-slot="link"
          class="mark-line inline-flex items-center gap-space-1"
          title="{externalItemWords.source[link.source]} {externalItemWords
            .kind[link.kind]} {link.ref}"
        >
          <ProviderLogo provider={link.source} size="meta" />
          <span class="font-(family-name:--font-mono) liga-none text-tx"
            >{link.ref}</span
          >
        </span>
      {/each}
      {#each task.labels.slice(0, /* @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows */ 2) as label (label)}
        <!-- A tag longer than the card ends in its ellipsis inside the
             badge (DESIGN.md, The Truncate Inside Rule), never past the
             card's edge; the task's own page lists it whole. Its line is
             the badge's height, so the clip the ellipsis needs leaves the
             descenders whole. -->
        <Badge class="max-w-full" title={label} variant="secondary"
          ><span
            class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap leading-icon-lg"
            >{label}</span
          ></Badge
        >
      {/each}
      {#if task.labels.length > /* @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows */ 2}
        <Badge data-num figures="tabular" variant="secondary"
          ><span>+{task.labels.length - 2}</span></Badge
        >
      {/if}
    </span>
  {/if}
</a>
