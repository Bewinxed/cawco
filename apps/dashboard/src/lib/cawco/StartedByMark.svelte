<script lang="ts">
  /**
   * What started a session the hub or Caw started on their own (core
   * `startedByOf`): a task's glyph, a routine's or an event's, as find's
   * rows draw a task and a routine, its word kept for screen readers alone
   * (a state is a glyph, the word for whoever cannot see it).
   */
  import type { StartedBy } from "@cawco/core/triggers";
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { IconBolt, IconCalendar, IconTaskList } from "#lib/icons.js";

  let { by }: { by: StartedBy } = $props();

  const LOOK = {
    event: { glyph: IconBolt, word: sidebarWords.startedByEvent },
    task: { glyph: IconTaskList, word: sidebarWords.startedByTask },
    routine: { glyph: IconCalendar, word: sidebarWords.startedByRoutine },
  } as const;
  const look = $derived(LOOK[by]);
</script>

<span
  class="mark-line inline-flex flex-none items-center self-start min-h-space-5 text-ink-muted group-data-current/session-row:text-selected-ink group-data-compact/session-row:self-center"
  data-slot="started-by"
>
  <look.glyph aria-hidden="true" class="size-icon-sm" />
  <span class="sr-only">{look.word}</span>
</span>
