<script lang="ts">
  /**
   * Two copies of the file kept side by side (core kept-both.ts): a calm
   * notice on a card of its own, floating under the card's head over the
   * file, saying where the other copy stands and
   * whose it is, with the two ways on as peers: Keep both leaves the files
   * as they are, Restore that copy puts it in this file's place. A press
   * waits on its answer; one refused says why in the notice.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import {
    Alert,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconLayers } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import type { FileClash } from "./file-viewer";

  let { clash }: { clash: FileClash } = $props();

  let pending = $state<"keep" | "restore" | null>(null);
  let refused = $state<string | null>(null);

  async function act(which: "keep" | "restore") {
    pending = which;
    refused = null;
    try {
      await (which === "keep" ? clash.onkeep() : clash.onrestore());
    } catch (error) {
      refused = failureWords(error);
    } finally {
      pending = null;
    }
  }
</script>

<Alert data-slot="file-clash" icon={IconLayers} surface="card">
  <AlertTitle>{fileCardWords.clashTitle}</AlertTitle>
  <AlertDescription>
    <span
      >{fileCardWords.clashBody(clash.by)}
      <bdi class="font-mono liga-none wrap-anywhere">{clash.copy}</bdi></span
    >
    {#if refused}
      <span class="text-danger" role="alert">{refused}</span>
    {/if}
    <span class="mt-space-2 flex flex-wrap gap-space-2">
      <Button
        disabled={pending === "restore"}
        label={fileCardWords.keepBoth}
        onclick={() => act("keep")}
        pending={pending === "keep"}
        size="sm"
        variant="neutral"
      />
      <Button
        disabled={pending === "keep"}
        label={fileCardWords.restoreCopy}
        onclick={() => act("restore")}
        pending={pending === "restore"}
        size="sm"
        variant="neutral"
      />
    </span>
  </AlertDescription>
</Alert>
