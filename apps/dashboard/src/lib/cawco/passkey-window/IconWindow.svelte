<script lang="ts">
  /** What the extension's icon opens: the CawCo it is connected to, and the way to let it go. */
  import { passkeyHereWords } from "@cawco/core/words/browser";
  import { Button } from "#lib/components/ui/button/index.js";
  import WindowFrame from "./WindowFrame.svelte";

  let {
    address,
    ondisconnect,
  }: {
    /** The connected CawCo; absent while none is. */
    address?: string | undefined;
    ondisconnect: () => void;
  } = $props();

  const words = passkeyHereWords.icon;
</script>

{#if address}
  <WindowFrame title={`${words.connected} ${address}`}>
    <div class="flex">
      <Button label={words.disconnect} onclick={ondisconnect} />
    </div>
  </WindowFrame>
{:else}
  <WindowFrame title={words.none} />
{/if}
