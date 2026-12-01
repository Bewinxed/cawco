<script lang="ts">
  /**
   * The board's empty states as their callers draw them, for their states
   * files: `setup`, the board before it is set up as Caw offers it (the
   * real SetupScene with his seat, a short block centred as one, one
   * outline button); `starters`, the empty board as ProjectPage draws it:
   * its figure with Caw at 80 beside it, centred over the words, the
   * title, the line and the starters on their left edge; `panel`, the same
   * board while his panel is open and holds the starters, so nothing is
   * drawn under the words; `none`, the not-set-up board where Caw can't
   * start: its figure alone, no action, centred as one block. Caw stands in at rest,
   * with no head to sit down in.
   */
  import CawSeat from "#lib/cawco/project/CawSeat.svelte";
  import { RESTING_LEAD } from "#lib/cawco/project/caw-lead.fixture.js";
  import SetupScene from "#lib/cawco/project/SetupScene.svelte";
  import StarterCards from "#lib/cawco/project/StarterCards.svelte";
  import type { Starter } from "#lib/cawco/project-tasks.js";
  import EmptyState from "#lib/components/ui/empty/empty-state.svelte";

  let {
    look,
    starters = [],
  }: {
    look: "setup" | "starters" | "panel" | "none";
    starters?: Starter[];
  } = $props();
</script>

{#if look === "starters" || look === "panel"}
  <div class="mx-auto w-full max-w-182">
    <EmptyState
      actionWidth="fill"
      caw={seat}
      line="Tell Caw what to do: the tasks Caw files move through Backlog, In progress, Review and Done. One waiting on you shows in Review."
      scene="board"
      title="Nothing on the board yet"
    >
      {#snippet action()}
        {#if look === "starters"}
          <StarterCards onpick={() => undefined} {starters} />
        {/if}
      {/snippet}
    </EmptyState>
  </div>
{:else if look === "setup"}
  <SetupScene act={{ kind: "ask", ask: () => undefined }} {seat} />
{:else}
  <SetupScene act={{ kind: "none" }} />
{/if}

{#snippet seat()}
  <div data-slot="caw-80">
    <CawSeat
      lead={RESTING_LEAD}
      projectId="launch"
      projectName="Launch"
      size={80}
    />
  </div>
{/snippet}
