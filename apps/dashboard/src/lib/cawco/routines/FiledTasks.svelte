<script lang="ts">
  import type { FiledTasks } from "@cawco/core/routine-kinds";
  import { routinesWords as words } from "@cawco/core/words/routines";
  /**
   * The tasks a run filed, in its Result cell: each a link to its task on
   * the board, the first few, then the rest as they are asked for (those the
   * run carries, then the hub's next page).
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { readFiledTasks } from "./routines-api";

  let {
    routineId,
    runId,
    projectId,
    filed,
  }: {
    routineId: string;
    runId: string;
    projectId: string;
    filed: FiledTasks;
  } = $props();

  /** The tasks shown first, as a routine's runs are. */
  // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
  const SHOWN = 5;
  let all = $state(false);
  /** Tasks read from the hub past the ones the run carries. */
  let further = $state<FiledTasks["tasks"]>([]);
  let reading = $state(false);
  let fault = $state<string | null>(null);

  const held = $derived([...filed.tasks, ...further]);
  const shown = $derived(all ? held : held.slice(0, SHOWN));
  const unshown = $derived(Math.max(filed.total - shown.length, 0));

  /** More tasks: those already held first, then the hub's next page. */
  async function showMore(): Promise<void> {
    if (!all && held.length > shown.length) {
      all = true;
      return;
    }
    all = true;
    reading = true;
    fault = null;
    try {
      const page = await readFiledTasks(routineId, runId, held.length);
      further = [...further, ...page.tasks];
    } catch (error) {
      fault = failureWords(error);
    } finally {
      reading = false;
    }
  }
</script>

<ul data-slot="filed" class="m-0 flex list-none flex-col gap-inside p-0">
  {#each shown as task (task.id)}
    <li class="min-w-0">
      <a
        class="block truncate text-tx no-underline hover:text-accent hover:underline hover:underline-offset-3"
        href="/project/{encodeURIComponent(projectId)}?task={encodeURIComponent(
          task.id
        )}"
        title={task.title}>{task.title}</a
      >
    </li>
  {/each}
</ul>
{#if unshown > 0}
  <Button
    class="-ms-items self-start"
    disabled={reading}
    onclick={showMore}
    size="xs"
    variant="ghost">{words.moreFiled(unshown)}</Button
  >
{/if}
{#if fault}
  <p class="m-0 type-meta text-danger" role="status">{fault}</p>
{/if}
