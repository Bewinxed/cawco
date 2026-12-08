<script lang="ts">
  import type { ProjectSuggestion } from "@cawco/core/project-suggestions";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { crossIn } from "#lib/platform/motion/curves.svelte.js";
  /**
   * The hero of Caw's panel before a conversation starts (ProjectConversation):
   * "What's next for {project}?", the line when he is off, and the
   * project's suggestions as rows. From the room's top, its inline padding the composer's
   * own column (centred, with half its desk nudge, c-composer-nudge), so its
   * glyph, the title, the line and the suggestions share the composer's start
   * edge (--spacing-space-3 where the composer goes edge to edge,
   * under 900px): words over rows take the rows' edge (DESIGN.md, The
   * Alignment Rule). It clears the composer as a transcript does, and the
   * panel's bar where one floats over it; its scroll is the bar's scroll edge
   * (BarFloat).
   */
  import { COMPOSER_EDGE } from "./composer-edge";
  import SuggestionCards from "./SuggestionCards.svelte";

  let {
    projectName,
    off,
    suggestions,
    onpick,
  }: {
    projectName: string;
    /** Caw is off: he acts only when written to, and the line says so. */
    off: boolean;
    suggestions: ProjectSuggestion[];
    /** A suggestion puts its words in the composer, unsent. */
    onpick: (text: string) => void;
  } = $props();
</script>

<div
  class="isolate flex min-h-0 flex-auto flex-col overflow-y-auto scroll-timeline-transcript-head px-(--hero-px) pt-(--bar-room,0px) pb-(--composer-clearance) max-desk:px-space-3"
  data-slot="conversation-hero"
  style:--hero-px={COMPOSER_EDGE}
  in:crossIn
>
  <EmptyState
    actionWidth="fill"
    scene="conversation"
    line={off ? "Caw is off and acts only when you write." : undefined}
    title="What’s next for {projectName}?"
  >
    {#snippet more()}
      {#if suggestions.length > 0}
        <SuggestionCards {onpick} rows {suggestions} />
      {/if}
    {/snippet}
  </EmptyState>
</div>
