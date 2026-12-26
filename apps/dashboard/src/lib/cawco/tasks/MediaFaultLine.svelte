<script lang="ts">
  /**
   * Why a picture, a clip or a sound isn't shown, in a line where it would
   * stand, with its way on: Try again where its file could not be read, its
   * Download where this browser can't draw it.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { madeWords } from "@cawco/core/words/made";
  import { IconDownload } from "#lib/icons.js";
  import type { ServedFile } from "#lib/platform/hub-file.js";
  import RowFault from "../RowFault.svelte";
  import type { MediaFault } from "./media-fault";

  let {
    fault,
    source,
    name,
    again,
  }: {
    fault: MediaFault;
    source: ServedFile;
    /** Its file's name. */
    name: string;
    /** Shows it afresh. */
    again: () => void;
  } = $props();
</script>

{#if fault.refused === null}
  <RowFault
    end="0"
    goTo={{
      download: name,
      href: source.href,
      icon: IconDownload,
      label: fileCardWords.download,
    }}
    indent="0"
    reason={madeWords.notShown(name)}
  />
{:else}
  <RowFault {again} end="0" indent="0" reason={fault.refused} />
{/if}
