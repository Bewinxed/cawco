<script lang="ts">
  /** The question a step waits on the person for, in the needs ink, as the way to where it is answered. */
  import { RaisedRow } from "#lib/components/ui/raised-row/index.js";

  let {
    about,
    onopen,
    question,
  }: {
    /** The step it is of, named where the question stands apart from it. */
    about?: string;
    onopen: () => void;
    question: string;
  } = $props();
</script>

<RaisedRow data-slot="plan-ask" to={onopen}>
  <span class="flex min-w-0 flex-auto flex-col wrap-anywhere text-needs">
    {#if about}
      <span class="text-tx-2">{about}</span>
    {/if}
    <span>{question}</span>
  </span>
</RaisedRow>
