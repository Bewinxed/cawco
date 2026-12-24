<script lang="ts">
  /**
   * One paragraph of a document's or a slide's words, editable where it is
   * listed: its words in a field that grows with them, Save under it once
   * they are changed, Enter saving and Escape putting the words back. A
   * refused edit keeps what was typed, with the reason under it.
   */
  import type { OfficeEdit } from "@cawco/core/office-edit";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { untrack } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import type { SendEdit } from "./file-viewer";

  let {
    text,
    label,
    edit,
    onEdit,
    ontyping,
  }: {
    /** The words as the file has them. */
    text: string;
    /** The field's name, read out. */
    label: string;
    /** The edit that makes them `next`. */
    edit: (next: string) => OfficeEdit;
    onEdit: SendEdit;
    /** Something typed waits on Save (1), or no longer does (-1). */
    ontyping: (by: 1 | -1) => void;
  } = $props();

  const uid = $props.id();
  let typed = $state<string | null>(null);
  let saving = $state(false);
  let refused = $state<string | null>(null);

  const dirty = $derived(typed !== null && typed !== text);
  $effect(() => {
    if (dirty) {
      untrack(() => ontyping(1));
      return () => ontyping(-1);
    }
  });

  const back = () => {
    typed = null;
    refused = null;
  };

  const save = async () => {
    if (!dirty || saving || typed === null) {
      return;
    }
    saving = true;
    refused = null;
    try {
      await onEdit(edit(typed));
      typed = null;
    } catch (error) {
      refused = failureWords(error);
    } finally {
      saving = false;
    }
  };

  const keys = (event: KeyboardEvent) => {
    if (event.key === "Enter" && !event.isComposing) {
      // A paragraph is one: Enter saves it, and never breaks it in two.
      event.preventDefault();
      save();
    } else if (event.key === "Escape" && typed !== null) {
      event.preventDefault();
      event.stopPropagation();
      back();
    }
  };
</script>

<div class="flex min-w-0 flex-col gap-items" data-slot="text-line">
  <Textarea
    aria-describedby={refused ? `${uid}-refused` : undefined}
    aria-invalid={refused ? true : undefined}
    aria-label={label}
    autocomplete="off"
    height="line"
    onkeydown={keys}
    readonly={saving}
    rows={1}
    bind:value={
      () => typed ?? text,
      (next: string) => {
        // Words pasted over several lines stay one paragraph.
        typed =
          next.includes("\n") && !text.includes("\n")
            ? next.replaceAll(/\s*\n\s*/gu, " ")
            : next;
        refused = null;
      }
    }
  />
  {#if refused}
    <p class="m-0 type-meta text-danger" id="{uid}-refused" role="alert">
      {refused}
    </p>
  {/if}
  {#if dirty}
    <div class="flex justify-end gap-items">
      <Button
        disabled={saving}
        label={fileCardWords.cancel}
        onclick={back}
        size="sm"
        variant="ghost"
      />
      <Button
        label={fileCardWords.save}
        onclick={save}
        pending={saving}
        pendingLabel={fileCardWords.saving}
        size="sm"
        variant="neutral"
      />
    </div>
  {/if}
</div>
