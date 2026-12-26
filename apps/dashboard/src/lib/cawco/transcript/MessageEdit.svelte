<script lang="ts">
  /**
   * A sent message being said again, in its own place: the composer over the
   * words, texts, files and pictures it went with, so what it carried goes
   * again unless the person takes it off. Sending goes back to this message
   * and replaces everything after it, which is said before the press
   * (DESIGN.md, the Stay In Context Rule).
   */
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { Button } from "#lib/components/ui/button/index.js";
  import { readerSkills, refreshReaderSkills } from "../reader-skills.svelte";
  import Composer from "./Composer.svelte";
  import type { ComposerDraft } from "./composer-draft.svelte";

  let {
    draft,
    instanceId,
    refused,
    pending,
    reading,
    onsend,
    oncancel,
    ref = $bindable(null),
  }: {
    draft: ComposerDraft;
    /** The session it was sent to, which reads it again: whose skills "/" names. */
    instanceId: string;
    /** Why the last send of it didn't go. */
    refused: string;
    pending: boolean;
    /** Its pictures are on their way back from the hub: nothing goes without them. */
    reading: boolean;
    /** What is written is the draft's. */
    onsend: () => void;
    oncancel: () => void;
    ref?: HTMLElement | null;
  } = $props();

  const id = $props.id();
  const reader = $derived({ session: instanceId });

  function sent(): void {
    // The words stand where they were until the session has gone back.
    if (draft.unsent) {
      draft.fill(draft.unsent);
      draft.settle();
    }
    onsend();
  }

  function escaped(event: KeyboardEvent): void {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      oncancel();
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
<!-- biome-ignore lint/a11y/noStaticElementInteractions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
<!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
<div
  aria-describedby="{id}-cost"
  class="flex min-w-0 flex-col gap-items"
  data-slot="message-edit"
  onkeydown={escaped}
  bind:this={ref}
>
  <Composer
    action={transcriptWords.sendEdited}
    boxed={false}
    commands={readerSkills(reader)}
    {draft}
    flush
    held={reading}
    heldWhy={transcriptWords.editReading}
    mentionsFrom={instanceId}
    onmenu={() => refreshReaderSkills(reader)}
    onstop={() => undefined}
    onsubmit={sent}
    paneVisible={false}
    placeholder={transcriptWords.editMessage}
    sendError={refused}
    sending={pending}
  />
  <div class="flex min-w-0 flex-wrap items-center gap-items">
    <p
      class="min-w-0 flex-1 type-meta text-pretty text-tx-2"
      data-slot="edit-cost"
      id="{id}-cost"
    >
      {transcriptWords.editCost}
    </p>
    <Button
      data-slot="action"
      disabled={pending}
      onclick={oncancel}
      size="xs"
      variant="ghost"
    >
      {transcriptWords.cancelEdit}
    </Button>
  </div>
</div>
