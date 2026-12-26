<script lang="ts">
  /** The kit's TaskMark in a frame of its own (its states file's): each mark it is given, beside its task's name as a row sets it; `finishes`, a press finishes the first in front of the reader. */
  import { Button } from "#lib/components/ui/button/index.js";
  import { TaskMark, type TaskMarkState } from "./index.js";

  let {
    tasks = [],
    finishes = false,
  }: {
    finishes?: boolean;
    tasks?: {
      done?: number;
      name: string;
      state: TaskMarkState;
      total?: number;
    }[];
  } = $props();

  let done = $state(false);
</script>

<div class="flex flex-col gap-items">
  {#each tasks as { name, ...mark }, i (name)}
    <span class="mark-line flex items-center mark-inside type-label">
      <TaskMark {...mark} state={done && i === 0 ? "done" : mark.state} />
      <span>{name}</span>
    </span>
  {/each}
  {#if finishes}
    <Button
      class="self-start"
      size="sm"
      onclick={() => {
        done = !done;
      }}
      type="button">{done ? "Open again" : "Finish"}</Button
    >
  {/if}
</div>
