<script lang="ts">
  /**
   * A row's review actions in a Word document's Changes or Comments list
   * (DocumentView): each a small peer button that sends one edit (Accept,
   * Reject, Resolve). While one is sent the row's buttons hold still and
   * the pressed one turns to the wait; a refused edit says why under the
   * row, and the buttons stand ready again.
   */
  import type { OfficeEdit } from "@cawco/core/file-viewer";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { Button } from "#lib/components/ui/button/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import type { OnOfficeEdit } from "./file-viewer";

  let {
    actions,
    onEdit,
    describedby,
  }: {
    /** Each button: its word and the edit it sends. */
    actions: { label: string; edit: OfficeEdit }[];
    onEdit: OnOfficeEdit;
    /** The id of the row's words, read out with each button. */
    describedby: string;
  } = $props();

  let sending = $state<string | null>(null);
  let refused = $state<string | null>(null);

  const send = async (label: string, edit: OfficeEdit) => {
    if (sending) {
      return;
    }
    sending = label;
    refused = null;
    try {
      await onEdit(edit);
    } catch (error) {
      refused = failureWords(error);
    } finally {
      sending = null;
    }
  };
</script>

<div class="flex flex-col items-end gap-space-1">
  <div class="flex flex-none items-center gap-space-2">
    {#each actions as action (action.label)}
      <Button
        aria-describedby={describedby}
        disabled={sending !== null && sending !== action.label}
        label={action.label}
        onclick={() => send(action.label, action.edit)}
        pending={sending === action.label}
        pendingLabel={fileCardWords.saving}
        size="xs"
        variant="neutral"
      />
    {/each}
  </div>
  {#if refused}
    <p class="m-0 type-meta text-danger" role="alert">
      {refused}
    </p>
  {/if}
</div>
