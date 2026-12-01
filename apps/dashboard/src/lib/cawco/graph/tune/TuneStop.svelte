<script lang="ts">
  /**
   * A value Tune can't write at the scope he chose (tsk-618 stories 13 to
   * 16): never offered as if it could be. It says why in a few words, names
   * the expression and its line where the trace stopped there, and offers
   * what can be done: the other scope, or a pin for the session's agent
   * carrying the same from → to. Status reads by glyph, then word.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconCommentLinear, IconWarningTriangle } from "#lib/icons.js";
  import type { Stop } from "./tune";

  let {
    stop,
    onscope,
    onask,
  }: {
    stop: Stop;
    /** The other scope, where it is offered. */
    onscope: () => void;
    /** A pin for the agent, carrying the change. */
    onask: () => void;
  } = $props();
</script>

<div
  class="flex w-full min-w-0 flex-wrap items-start gap-x-space-2 gap-y-space-1 rounded-sm bg-status-attn-bg px-space-2 py-space-2"
  data-slot="tune-stop"
>
  <span class="mark-line flex min-w-0 flex-1 basis-48 items-start gap-space-2">
    <IconWarningTriangle
      class="size-icon-sm flex-none text-status-attn-ink"
      data-box
    />
    <span class="min-w-0 type-meta text-status-attn-ink text-pretty">
      {stop.why}
      {#if stop.code}
        <code class="block type-code wrap-anywhere">{stop.code}</code>
      {/if}
    </span>
  </span>
  {#if stop.offer === "agent"}
    <Button
      icon={IconCommentLinear}
      label="Ask the agent"
      onclick={onask}
      size="xs"
      variant="outline"
    />
  {:else}
    <Button
      label={stop.offer === "every" ? "Change every use" : "Change this one"}
      onclick={onscope}
      size="xs"
      variant="outline"
    />
  {/if}
</div>
