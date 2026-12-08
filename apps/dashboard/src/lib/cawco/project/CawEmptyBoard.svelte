<script lang="ts">
  import type { ProjectSuggestion } from "@cawco/core/project-suggestions";
  /**
   * The empty board with Caw: its figure, the board with every column
   * empty, and he stands beside it at 80 (`seat`, the page's CawSeat); the
   * project's suggestions are its one action (DESIGN.md,
   * The Empty Starts Work Rule). While his panel is open they are in it
   * (CawFloat); put away, they stand here and open it with their words.
   * ProjectPage stands this in its captured skeleton (SkeletonOf) while
   * Caw's project is read; /dev/bones draws it with a mock Caw.
   */
  import type { Snippet } from "svelte";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import SuggestionCards from "./SuggestionCards.svelte";

  let {
    seat,
    open,
    line,
    suggestions,
    onsuggestion,
  }: {
    /** Caw at 80: he stands here instead of sitting in the head. */
    seat: Snippet;
    /** His panel is open: the suggestions stand in it, not here. */
    open: boolean;
    /** What Caw does, in this project's own stages. */
    line: string;
    suggestions: ProjectSuggestion[];
    /** A suggestion pressed: his panel opens with its words in his composer. */
    onsuggestion: (text: string) => void;
  } = $props();
</script>

<EmptyState
  actionWidth="fill"
  caw={seat}
  {line}
  scene="board"
  title="Nothing on the board yet"
>
  {#snippet more()}
    {#if suggestions.length > 0 && !open}
      <SuggestionCards onpick={onsuggestion} {suggestions} />
    {/if}
  {/snippet}
</EmptyState>
