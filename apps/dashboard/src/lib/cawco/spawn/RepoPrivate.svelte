<script lang="ts">
  /** A private repository's lock, in the lock's column; its tooltip the list's one. */
  import { spawnWords } from "@cawco/core/words/spawn";
  import { glideHere } from "#lib/components/ui/tooltip/glide.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconLock as Lock } from "#lib/icons.js";

  const PRIVATE = spawnWords.location.private;
</script>

<Tip glide={glideHere()} label={PRIVATE} side="top">
  {#snippet children(tip)}
    <span
      {...tip}
      aria-label={PRIVATE}
      class="col-start-3 mark-cell justify-self-end text-tx-2 @max-sm/repos:row-start-2"
      data-box
      data-slot="private"
      role="img"
      tabindex="-1"><Lock class="size-icon-16" /></span
    >
  {/snippet}
</Tip>
