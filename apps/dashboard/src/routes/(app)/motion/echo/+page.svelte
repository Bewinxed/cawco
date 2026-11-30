<script lang="ts">
  import { markColour, markOfNumber } from "#lib/cawco/mark.js";
  import TreeMark, { type MarkStatus } from "#lib/cawco/TreeMark.svelte";
  /**
   * ECHO BENCH — real tree marks in one list on its echo beat
   * (motion/echo), each put through its statuses by hand or from
   * `window.__echo`, so a script can check what plays, how many times, and
   * that it rests. No fleet needed: the marks are TreeMark itself.
   */
  import { echoBeat } from "#lib/platform/motion/echo.svelte.js";

  const STATUSES: MarkStatus[] = ["live", "attn", "fail", "done", "idle"];

  let marks = $state<MarkStatus[]>(["live", "attn", "idle"]);
  /** Bumped by `set` even with the same status: a re-render. */
  let renders = $state(0);

  const bench = {
    /** Row `row` takes `status` (the same one again is a re-render). */
    set(row: number, status: MarkStatus) {
      marks[row] = status;
      renders += 1;
    },
    marks: () => [...marks],
  };
  Object.assign(globalThis, { __echo: bench });
</script>

<svelte:head><title>Echo bench · CawCo</title></svelte:head>

<main
  class="type-body grid min-h-dvh place-items-center bg-bg-2 p-space-6 text-tx-2"
>
  <ul class="m-0 grid list-none gap-space-4 p-0" {@attach echoBeat()}>
    {#each marks as status, row (row)}
      <li
        class="flex items-center gap-space-4"
        data-renders={renders}
        data-row={row}
      >
        <TreeMark fill={markColour(markOfNumber(row + 1))} {status}>
          {#snippet face()}
            <span></span>
          {/snippet}
        </TreeMark>
        <span data-slot="controls" class="flex gap-space-2">
          {#each STATUSES as s (s)}
            <button
              class="select-none"
              aria-pressed={status === s}
              onclick={() => bench.set(row, s)}
              type="button"
            >
              {s}
            </button>
          {/each}
        </span>
      </li>
    {/each}
  </ul>
  <!-- A working mark in no beat: it never echoes, and stands still on its
       live dot. -->
  <p class="mark-line flex items-center gap-space-4" data-unbeaten>
    <TreeMark fill="var(--color-purple)" status="live">
      {#snippet face()}
        <span></span>
      {/snippet}
    </TreeMark>
    <span>no beat</span>
  </p>
</main>
