<!--
  Why a Preview's frame can't stand, in its picture's own place, with Try
  again: a hop that didn't answer as every frame's down state; anything else
  what happened in one line. It fills the box its picture holds, so nothing
  on the page moves when it fails: a picture shorter than its words scrolls
  them.
-->
<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import type { DownNames } from "@cawco/core/words/preview-down";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconRefresh } from "#lib/icons.js";
  import FrameDown from "../../preview/FrameDown.svelte";
  import type { EmbedFault } from "./embed-boot.svelte.js";

  let {
    fault,
    name,
    names,
    onretry,
  }: {
    fault: EmbedFault;
    /** What the page calls the preview. */
    name: string;
    /** What the page knows of where the preview is served, for a down state's words. */
    names?: DownNames;
    onretry: () => void;
  } = $props();
</script>

{#if fault.kind === "down"}
  <FrameDown
    class="size-full rounded-xs overflow-y-auto fold-room-0"
    hop={fault}
    {names}
    {onretry}
  />
{:else}
  <div
    class="flex size-full flex-col items-center justify-center-safe gap-items overflow-y-auto px-inset pt-inset fold-room-inset text-center"
    data-slot="embed-fault"
    role="alert"
  >
    {#if fault.kind === "unreached"}
      <p class="type-label text-tx wrap-anywhere">
        {decisionsWords.previewUnreached(name)}
      </p>
      <p class="type-meta text-danger wrap-anywhere" data-slot="embed-cause">
        {fault.cause}
      </p>
    {:else}
      <p class="type-label text-tx wrap-anywhere" data-slot="embed-cause">
        {fault.line}
      </p>
    {/if}
    <Button
      icon={IconRefresh}
      label={commonWords.tryAgain}
      onclick={onretry}
      size="sm"
      variant="neutral"
    />
  </div>
{/if}
