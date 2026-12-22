<script lang="ts">
  /**
   * The ways on from a start of Caw's that was refused, beside its reason
   * (his composer's line, the page's notice): the page that puts it right,
   * as New Session links it, first; and where nobody is signed in and
   * OpenCode runs a free model, that model, which is only ever the person's
   * to choose: where their work goes is said before the press, and the press
   * starts the words that waited.
   */
  import { conversationWords } from "@cawco/core/words/project-conversation";
  import { Button } from "#lib/components/ui/button/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import type { CawLead } from "./caw-lead.svelte";

  let {
    lead,
    onfree,
  }: {
    lead: Pick<CawLead, "problemWay" | "view">;
    /** Chooses the free model and starts; throws why it could not be chosen. */
    onfree: () => Promise<void>;
  } = $props();

  let choosing = $state(false);
  let refused = $state("");
  async function choose() {
    choosing = true;
    refused = "";
    try {
      await onfree();
    } catch (error) {
      refused = failureWords(error);
    } finally {
      choosing = false;
    }
  }
</script>

{#if lead.problemWay}
  <div class="grid min-w-0 gap-inside" data-slot="start-ways">
    <div class="flex min-w-0 flex-wrap gap-items">
      <Button
        href={lead.problemWay.href}
        label={lead.problemWay.label}
        size="sm"
        variant="neutral"
      />
      {#if lead.view?.freeWay}
        <Button
          label={conversationWords.useFree}
          onclick={choose}
          pending={choosing}
          size="sm"
          variant="neutral"
        />
      {/if}
    </div>
    {#if lead.view?.freeWay}
      <p class="m-0 text-pretty text-tx-2 type-meta">
        {conversationWords.freeGoesTo}
      </p>
    {/if}
    {#if refused}
      <p class="m-0 text-danger type-meta" role="alert">{refused}</p>
    {/if}
  </div>
{/if}
