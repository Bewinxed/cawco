<script lang="ts">
  /**
   * What a session is doing (session-status.ts `sessionStatusOf`): its
   * harness's live mark (ui/agent-mark) playing it, or the spinner while
   * its stop is on its way, and its word beside it unless `compact` (a tab,
   * a list's row), where the word is said to a screen reader alone.
   */
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { sessionStatusOf } from "./session-status";

  let {
    sessionId = "",
    compact = false,
  }: {
    sessionId?: string;
    compact?: boolean;
  } = $props();
  const status = $derived(sessionStatusOf(sessionId));
</script>

<span
  aria-label={status.label}
  class="inline-flex items-center gap-space-1 mark-line type-label whitespace-nowrap text-tx-2"
  data-slot="session-status"
  data-session-status-tone={status.tone}
  role="img"
>
  {#if status.mark}
    <AgentMark agent={status.agent ?? ""} size="dot" state={status.mark} />
  {:else}
    <span class="grid size-icon-16 flex-none place-items-center" data-box
      ><Spinner aria-hidden="true" role="presentation" /></span
    >
  {/if}
  {#if !compact}
    <MorphText text={status.label} />
  {/if}
</span>
