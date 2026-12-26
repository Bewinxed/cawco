<script lang="ts">
  /**
   * Why a call an agent made came back undone, in what its row opens: a
   * refusal or an error the agent has read and gone on from, so it is said
   * in the reading ink. What waits on the person is ReasonLine's.
   */
  import type { ClassValue } from "svelte/elements";
  import ToolProse from "#lib/components/features/tool-cards/ToolProse.svelte";

  let {
    words,
    prose,
    class: className,
  }: {
    words: string;
    /** CawCo's own words, which are markdown; a harness's error is drawn as printed. */
    prose: boolean;
    class?: ClassValue;
  } = $props();
</script>

<div
  data-slot="refusal"
  class={["max-w-measure wrap-anywhere text-pretty", className]}
>
  {#if prose}
    <ToolProse source={words} />
  {:else}
    <p class="m-0 type-body text-tx whitespace-pre-wrap">{words}</p>
  {/if}
</div>
