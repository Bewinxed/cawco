<script lang="ts">
  /**
   * What the project's tasks made: each task with outputs, most recently
   * changed first, as a tile headed by the task (its id, title and stage,
   * a link that opens it beside the view) over its outputs drawn small by
   * kind (TaskOutput `compact`: a post's first words, a draft's first lines,
   * an image's thumbnail). One press opens the task, where each is drawn
   * whole.
   */
  import { madeWords } from "@cawco/core/words/made";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { IconNeedsYou } from "#lib/icons.js";
  import { outputFile, stageLabel, type TaskSummary } from "../project-tasks";
  import TaskOutput from "../tasks/TaskOutput.svelte";

  let {
    projectId,
    tasks,
    open,
    hrefOf,
    onopen,
  }: {
    projectId: string;
    tasks: TaskSummary[];
    /** The task open beside the view: its tile is marked. */
    open: string | null;
    hrefOf: (id: string) => string;
    onopen: (id: string) => void;
  } = $props();

  const made = $derived(
    tasks
      .filter((task) => task.outputs.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
  );
</script>

<ul
  aria-label={madeWords.tab}
  class="m-0 grid list-none grid-cols-(--made-cols) items-start gap-space-3 p-0"
  style:--made-cols={"repeat(auto-fill, minmax(min(100%, calc(var(--spacing) * 72)), 1fr))"}
>
  {#each made as task (task.id)}
    <li
      class={elevatedVariants({
        look: "panel",
        pad: "tile",
        class: "flex min-w-0 flex-col gap-space-2 data-open:edge-ink-tx-3",
      })}
      data-slot="tile"
      data-open={task.id === open || undefined}
    >
      <div {@attach highlight({ rows: '[data-slot="head"]' })}>
        <a
          data-slot="head"
          class="press-tint focus-inset grid min-h-control-sm grid-cols-(--head-cols) items-center gap-space-2 rounded-sm px-space-2 text-inherit no-underline"
          style:--head-cols="auto minmax(0, 1fr) auto"
          href={hrefOf(task.id)}
          onclick={(event) => {
            if (
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.button !== 0
            ) {
              return;
            }
            event.preventDefault();
            onopen(task.id);
          }}
        >
          <span data-slot="id" class="type-code text-tx-2">{task.id}</span>
          <span data-slot="title" class="type-label truncate text-tx"
            >{task.title}</span
          >
          <span
            data-you={task.kind === "you" || undefined}
            data-is-you={task.kind === "you" || undefined}
            data-slot="stage"
            class="mark-line type-meta inline-flex items-center gap-space-1 text-tx-2 data-is-you:text-needs"
          >
            {#if task.kind === "you"}
              <IconNeedsYou
                data-view-made-glyph
                class="size-icon-16 text-needs"
              />
            {/if}
            <span>{stageLabel(task.stage)}</span>
          </span>
        </a>
      </div>
      <div class="flex flex-col gap-space-2">
        {#each task.outputs as path (path)}
          <TaskOutput
            compact
            {path}
            {projectId}
            source={outputFile(projectId, task.id, path)}
            version={task.updatedAt}
          />
        {/each}
      </div>
    </li>
  {/each}
</ul>
