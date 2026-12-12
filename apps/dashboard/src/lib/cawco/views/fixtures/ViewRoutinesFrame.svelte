<script lang="ts">
  import type { ProjectSuggestion } from "@cawco/core/project-suggestions";
  /**
   * The states file's frame (ViewRoutines.stories.ts): the live Routines
   * page (ViewRoutines) for the Cawco-Dev of the story's state, its reads
   * answered by the hub the states file stands on (routines-fixture
   * `ROUTINES_HUB`). Its other blocks stand hidden: the
   * suggestion is judged in the routines' own. A state with no routine
   * names the chips the empty state offers and Caw able to start; one where
   * he can't says why. Caw stands in at rest (`lead`), with no head to sit
   * down in, and his panel is none of this frame's: Ask Caw asks nothing.
   */
  import { ProjectBlocks } from "#lib/cawco/blocks/arrangement.svelte.js";
  import {
    RESTING_LEAD,
    sitDownNowhere,
  } from "#lib/cawco/project/caw-lead.fixture.js";
  import { PROJECTS, type RoutinesState } from "../routines-fixture";
  import ViewRoutines from "../ViewRoutines.svelte";

  let {
    state,
    suggestions = [],
    canTalk = false,
  }: {
    /** Which Cawco-Dev the page is of: the state the hub holds it in. */
    state: RoutinesState;
    /** What the empty page offers to ask Caw for. */
    suggestions?: ProjectSuggestion[];
    /** Caw can start: the empty page's chips, or its Ask Caw, stand. */
    canTalk?: boolean;
  } = $props();

  const project = $derived(PROJECTS[state]);
  const blocks = new ProjectBlocks(
    () => project.id,
    () => []
  );
  $effect.pre(() => {
    blocks.arrangement = {
      pages: {
        routines: [
          { block: "routines", width: "wide", hidden: false },
          { block: "sources", width: "narrow", hidden: true },
          { block: "actions", width: "narrow", hidden: true },
        ],
      },
      proposed: [],
    };
  });
</script>

<div class="flex min-h-0 w-full flex-auto flex-col ground-here p-space-4">
  <ViewRoutines
    {blocks}
    {canTalk}
    lead={RESTING_LEAD}
    sitDown={sitDownNowhere}
    cawProblem={canTalk ? null : "Caw's machine is away in this frame."}
    {project}
    {suggestions}
    askCaw={async () => undefined}
    viewItems={{}}
  />
</div>
