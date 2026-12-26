<script lang="ts">
  /** The kit's TodoMark in a frame of its own (its states file's): each mark it is given, beside its to-do as a row sets it. */
  import { TodoMark, type TodoMarkState } from "./index.js";

  let { todos = [] }: { todos?: { name: string; state: TodoMarkState }[] } =
    $props();
</script>

<div class="flex flex-col gap-items">
  {#each todos as { name, state } (name)}
    <span class="mark-line flex items-center mark-inside type-body">
      <TodoMark {state} />
      <span>{name}</span>
    </span>
  {/each}
</div>
