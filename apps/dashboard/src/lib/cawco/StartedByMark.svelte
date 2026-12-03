<script lang="ts">
  /**
   * What started a session the hub or Caw started on their own (core
   * `startedByOf`): a task's glyph, a routine's or an event's, by the one
   * map every reference's mark is drawn by (reference-looks.ts `markLook`),
   * its word kept for screen readers alone (a state is a glyph, the word
   * for whoever cannot see it).
   */
  import type { StartedBy } from "@cawco/core/triggers";
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { markLook } from "./reference-looks";

  let { by }: { by: StartedBy } = $props();

  const WORD = {
    event: sidebarWords.startedByEvent,
    task: sidebarWords.startedByTask,
    routine: sidebarWords.startedByRoutine,
  } as const satisfies Record<StartedBy, string>;
  const look = $derived(markLook({ of: by }));
</script>

<span
  class="mark-line inline-flex flex-none items-center self-start min-h-space-5 text-ink-muted group-data-current/session-row:text-selected-ink group-data-compact/session-row:self-center"
  data-slot="started-by"
>
  <span aria-hidden="true" class="contents">
    <look.glyph class="size-icon-sm" />
  </span>
  <span class="sr-only">{WORD[by]}</span>
</span>
