<script lang="ts">
  /** One task: the board's own card, and the values `fields` names under it. */
  import TaskCard from "#lib/cawco/tasks/TaskCard.svelte";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { fieldText, isViewTaskRow, viewContext } from "./context";
  import type { OpenUIRenderProps } from "./OpenUiRenderer.svelte";

  let { props }: OpenUIRenderProps<{ task: unknown; fields?: unknown }> =
    $props();
  const view = viewContext();
  const task = $derived(isViewTaskRow(props.task) ? props.task : null);
  const extra = $derived(
    task && Array.isArray(props.fields)
      ? props.fields.map((path) => fieldText(task, path)).filter(Boolean)
      : []
  );
</script>

{#if task}
  <div class="flex flex-col gap-space-1">
    <TaskCard href={view.hrefOf(task.id)} onopen={view.onopen} {task} />
    {#if extra.length > 0}
      <Facts as="p" class="mx-space-3" facts={extra} />
    {/if}
  </div>
{/if}
