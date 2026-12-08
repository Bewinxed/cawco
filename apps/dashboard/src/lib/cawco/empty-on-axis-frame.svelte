<script lang="ts">
  import type { ProjectSuggestion } from "@cawco/core/project-suggestions";
  /**
   * The board's empty states as their callers draw them, for their states
   * files: `setup`, the board before it is set up as Caw offers it (the
   * real SetupScene with his seat and one button); `suggestions`, the empty
   * board as ProjectPage draws it: its figure with Caw at 80 beside it, the
   * title, the line and the suggestions; `panel`, the same board while his
   * panel is open and holds the suggestions, so nothing is drawn under the
   * words; `none`, the not-set-up board where Caw can't start: its figure
   * alone, no action. Each is placed as the kit places every panel's empty
   * (ui/empty). Caw stands in at rest, with no head to sit down in.
   */
  import CawSeat from "#lib/cawco/project/CawSeat.svelte";
  import { RESTING_LEAD } from "#lib/cawco/project/caw-lead.fixture.js";
  import SetupScene from "#lib/cawco/project/SetupScene.svelte";
  import SuggestionCards from "#lib/cawco/project/SuggestionCards.svelte";
  import EmptyState from "#lib/components/ui/empty/empty-state.svelte";

  let {
    look,
    suggestions = [],
  }: {
    look: "setup" | "suggestions" | "panel" | "none";
    suggestions?: ProjectSuggestion[];
  } = $props();
</script>

{#if look === "suggestions" || look === "panel"}
  <EmptyState
    actionWidth="fill"
    caw={seat}
    line="Tell Caw what to do: the tasks Caw files move through Backlog, In progress, Review and Done. One waiting on you shows in Review."
    scene="board"
    title="Nothing on the board yet"
  >
    {#snippet more()}
      {#if look === "suggestions"}
        <SuggestionCards onpick={() => undefined} {suggestions} />
      {/if}
    {/snippet}
  </EmptyState>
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
