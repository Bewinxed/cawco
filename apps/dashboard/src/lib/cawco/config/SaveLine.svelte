<script lang="ts">
  /**
   * A setting's save, said in its group's head: Saving…, Saved or Not saved,
   * each with the kit's live mark of it, nothing while idle. One
   * grid cell the words cross-fade in, so the head keeps its height whatever
   * it says. Models › Images and Helpers & step lists draw it.
   */
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { crossIn } from "#lib/platform/motion/curves.svelte.js";

  let {
    phase,
    words,
  }: {
    phase: "idle" | "saving" | "saved" | "failed";
    words: { saving: string; saved: string; notSaved: string };
  } = $props();
</script>

<p
  aria-live="polite"
  class="mark-line m-0 grid min-h-control-sm items-center type-meta text-tx-2"
  data-slot="save"
>
  {#key phase}
    <span
      class="mark-line col-start-1 row-start-1 flex items-center gap-space-2"
      transition:crossIn
    >
      {#if phase === "saving"}
        <LiveDot size="row" tone="muted" />
        <span>{words.saving}</span>
      {:else if phase === "saved"}
        <LiveDot size="row" status="done" />
        <span class="text-tx">{words.saved}</span>
      {:else if phase === "failed"}
        <LiveDot size="row" status="failed" />
        <span class="text-danger">{words.notSaved}</span>
      {/if}
    </span>
  {/key}
</p>
