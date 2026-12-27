<script lang="ts">
  import { externalItemWords } from "@cawco/core/words/external-items";
  import { projectWords } from "@cawco/core/words/project";
  import { taskLinkWords } from "@cawco/core/words/task-links";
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
   * it (the task's own page). The link is the title's, stretched over the
   * card, so "+N" is a button over it and never inside it, and the card
   * tints for its links' presses alone. The card is also
   * what a drag carries, and the one object a move flies: a card that
   * changes column travels there from where it was drawn (`land`), or from
   * the hand that dropped it (board-dnd's ghost).
   */
  import ProviderLogo from "#lib/components/features/ProviderLogo.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import {
    IconError,
    IconLock,
    IconNeedsYou,
    IconWarningTriangle,
  } from "#lib/icons.js";
  import { land } from "#lib/platform/motion/share.svelte.js";
  import { plainClick } from "#lib/platform/plain-click.js";
  import { coarse } from "../workspace/dnd.svelte";
  import { boardDrag, dragTask } from "./board-dnd.svelte.js";
  import LabelLine from "./LabelLine.svelte";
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

  /** The most labels the card's foot names before "+N". */
  const LABELS_SHOWN = 2;
  const uid = $props.id();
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

  function open(event: MouseEvent) {
    if (!(onopen && plainClick(event))) {
      return;
    }
    event.preventDefault();
    onopen(task.id);
  }

  /**
   * What each link of the card is: the title's, stretched over it, and each
   * part with a tooltip, which stands above that one to be hovered. All are
   * the card's one link to the browser (a plain press, ⌘ or Ctrl, a middle
   * click, the context menu). Where a drag can carry the card, their own
   * drag stands aside, so a drag from any of them lifts the card.
   */
  const cardLink = $derived({
    onclick: open,
    draggable: movable && !coarse() ? ("false" as const) : undefined,
    "data-link": "",
  });
  /** A part above the stretched link: hovered for its title, pressed as the card is, and left out of the Tab order. */
  const partLink = $derived({ ...cardLink, tabindex: -1 });
</script>

<LabelLine labels={task.labels} most={LABELS_SHOWN}>
  {#snippet children(labels, measureLabels)}
    <div
      class={elevatedVariants({
        look: "inset",
        press: "link",
        class:
          "flex flex-col gap-inside px-inset pt-items pb-items text-tx transition-[background-color,opacity] duration-(--duration-fast) ease-out data-carried:invisible data-lifted:opacity-40 not-data-lifted:not-data-carried:group-data-moving/task:opacity-60 group-data-picked/task:bg-ui",
      })}
      data-task-card
      data-carried={boardDrag.carried(task.id, task.stage) || undefined}
      data-lifted={boardDrag.lifted(task.id, task.stage) || undefined}
      data-share={key}
      data-task={task.id}
      {@attach movable
        ? dragTask(() => ({ taskId: task.id, from: task.stage }))
        : undefined}
      {@attach land(() => key, { uniform: true })}
    >
      <span
        data-task-head
        id="{uid}-head"
        class="flex min-h-icon-20 items-center gap-inside group-data-pickable/task:pe-inset"
      >
        <span
          data-slot="id"
          class="type-code text-tx-2 group-data-picked/task:text-accent"
          >{task.id}</span
        >
        {#if task.problem}
          <a
            {...partLink}
            {href}
            class="relative z-1 inline-flex text-tx-2 group-data-picked/task:text-accent"
            title={task.problem}
          >
            <IconWarningTriangle aria-hidden="true" class="size-icon-16" />
            <span class="sr-only">{task.problem}</span>
          </a>
        {/if}
        {#if flags.startProblem && !flags.live}
          <!-- Why the hub could not start it, newer than any failure before. -->
          <Badge
            {...partLink}
            {href}
            class="relative z-1 ml-auto"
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
      <a
        {...cardLink}
        {href}
        aria-describedby="{uid}-head {uid}-status {uid}-foot"
        class="text-inherit no-underline rounded-inherit focus-inset-over after:absolute after:inset-0 after:rounded-inherit"
      >
        <span
          data-slot="title"
          class="line-clamp-2 type-label wrap-anywhere text-tx"
          >{task.title}</span
        >
      </a>
      {#if flags.live || task.kind === "you" || asks || approves || date}
        <span
          class="mark-line inline-flex items-center gap-items type-meta text-tx-2 group-data-picked/task:text-accent"
          id="{uid}-status"
        >
          {#if asks || approves}
            <!-- Waiting on you outranks working: the attempt is stopped on you. -->
            <IconNeedsYou
              aria-hidden="true"
              class="size-icon-16 flex-none text-caution"
            />
            <span
              >{asks ? "its session asks you" : "an action waits on you"}</span
            >
          {:else if flags.live}
            <LiveDot data-slot="dot" data-task-card-live size="row" />
            {#if retry}
              <span>retrying, attempt {task.attempts.length}</span>
            {:else}
              <span>{task.type ?? "attempt"} working</span>
            {/if}
          {:else if task.kind === "you"}
            <!-- The design's ◆: the house's needs-you glyph, still. -->
            <IconNeedsYou
              aria-hidden="true"
              class="size-icon-16 flex-none text-caution"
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
          class="mt-inside flex flex-wrap items-center gap-x-items gap-y-inside type-meta text-tx-2 group-data-picked/task:text-accent [&_[data-label-words]]:leading-icon-20"
          data-fit-line
          id="{uid}-foot"
          {@attach measureLabels}
        >
          {#if task.todos.total > 0}
            <a
              {...partLink}
              {href}
              class="relative z-1 inline-flex text-inherit no-underline"
              title="{task.todos.done} of {task.todos.total} to-dos done"
            >
              <TodoCount todos={task.todos} />
            </a>
          {/if}
          {#if waitsOn.length > 0}
            <a
              {...partLink}
              {href}
              class="mark-line relative z-1 inline-flex min-w-0 items-center gap-inside text-inherit no-underline"
              title={waitsOn
                .map((wait) =>
                  wait.flag
                    ? taskLinkWords.blocked(wait.label, wait.flag)
                    : wait.label
                )
                .join(", ")}
            >
              <IconLock aria-hidden="true" class="size-icon-16 flex-none" />
              <span class="flex-none"
                >{waitsOn[0]?.flag ? "blocked" : "waits on"}</span
              >
              {#if waitsOn[0]?.kind === "task"}
                <code class="type-code text-tx">{waitsOn[0].target}</code>
              {:else}
                <span
                  class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-tx"
                  >{waitsOn[0]?.label}</span
                >
              {/if}
              {#if waitsOn.length > 1}
                <span data-slot="num" class="num">+{waitsOn.length - 1}</span>
              {/if}
            </a>
          {/if}
          {#each task.links as link (link.url)}
            <!-- A link's mark and ref: the card opens the task, so the pane's row is the link out. -->
            <a
              {...partLink}
              {href}
              data-slot="link"
              class="mark-line relative z-1 inline-flex items-center mark-inside text-inherit no-underline"
              title="{externalItemWords.source[link.source]} {externalItemWords
                .kind[link.kind]} {link.ref}"
            >
              <ProviderLogo provider={link.source} size="meta" />
              <code class="type-code text-tx">{link.ref}</code>
            </a>
          {/each}
          {@render labels()}
        </span>
      {/if}
    </div>
  {/snippet}
</LabelLine>
