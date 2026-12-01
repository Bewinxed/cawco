<script lang="ts">
  /**
   * The empty board with Caw: its figure, the board with every column
   * empty, and he stands beside it at 80 (`seat`, the page's CawSeat); the
   * project's starters are its one action (DESIGN.md,
   * The Empty Starts Work Rule). While his panel is open they are in it
   * (CawFloat); put away, they stand here and open it with their words.
   * ProjectPage stands this in its captured skeleton (SkeletonOf) while
   * Caw's project is read; /dev/bones draws it with a mock Caw.
   */
  import type { Snippet } from "svelte";
  import type { Starter } from "#lib/cawco/project-tasks.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import StarterCards from "./StarterCards.svelte";

  let {
    seat,
    open,
    line,
    starters,
    onstarter,
  }: {
    /** Caw at 80: he stands here instead of sitting in the head. */
    seat: Snippet;
    /** His panel is open: the starters stand in it, not here. */
    open: boolean;
    /** What Caw does, in this project's own stages. */
    line: string;
    starters: (Starter & { reason?: string })[];
    /** A starter pressed: his panel opens with its words in his composer. */
    onstarter: (text: string) => void;
  } = $props();
</script>

<div data-slot="caw-empty" class="mx-auto w-full max-w-182">
  <EmptyState
    actionWidth="fill"
    caw={seat}
    {line}
    scene="board"
    title="Nothing on the board yet"
  >
    {#snippet action()}
      {#if starters.length > 0 && !open}
        <StarterCards onpick={onstarter} {starters} />
      {/if}
    {/snippet}
  </EmptyState>
</div>
