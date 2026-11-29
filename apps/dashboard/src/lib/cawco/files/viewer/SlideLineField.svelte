<script lang="ts">
  import type { OfficeSlideLine } from "@cawco/core/file-viewer";
  /**
   * One line of a slide's text, editable where it is listed (DeckView's Edit
   * text band): its words in a field, Save beside it once they are changed,
   * Enter saving and Escape putting the line back. While the edit is saved
   * the field holds still and Save turns to the wait; a refused edit keeps
   * what was typed in the field, with the reason under it.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import type { OnOfficeEdit } from "./file-viewer";

  let {
    line,
    slide,
    label,
    onEdit,
  }: {
    line: OfficeSlideLine;
    /** The slide's index, from 0. */
    slide: number;
    /** The field's name, read out. */
    label: string;
    onEdit: OnOfficeEdit;
  } = $props();

  let typed = $state<string | null>(null);
  let saving = $state(false);
  let refused = $state<string | null>(null);

  const value = $derived(typed ?? line.text);
  const dirty = $derived(typed !== null && typed !== line.text);
  const id = $derived(`slide-line-${slide}-${line.shape}-${line.paragraph}`);

  const save = async () => {
    if (!dirty || saving || typed === null) {
      return;
    }
    saving = true;
    refused = null;
    try {
      await onEdit({
        kind: "pptx-text",
        slide,
        shape: line.shape,
        paragraph: line.paragraph,
        was: line.text,
        text: typed,
      });
      typed = null;
    } catch (error) {
      refused = failureWords(error);
    } finally {
      saving = false;
    }
  };

  const keys = (event: KeyboardEvent) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      save();
    } else if (event.key === "Escape" && typed !== null) {
      event.preventDefault();
      event.stopPropagation();
      typed = null;
      refused = null;
    }
  };
</script>

<li class="flex flex-col gap-space-1" data-slide-line={id}>
  <div class="flex items-center gap-space-2">
    <Input
      aria-describedby={refused ? `${id}-refused` : undefined}
      aria-invalid={refused ? true : undefined}
      aria-label={label}
      autocomplete="off"
      class="min-w-0 flex-1"
      oninput={(event: Event) => {
        typed = (event.currentTarget as HTMLInputElement).value;
        refused = null;
      }}
      onkeydown={keys}
      readonly={saving}
      tone={dirty ? "edited" : undefined}
      {value}
    />
    <!-- Save's room is kept while the line is as the deck has it, so the
         field holds its width as typing starts. -->
    <span class="flex h-c-input-h w-16 flex-none items-center justify-center">
      {#if saving}
        <Spinner aria-label={fileCardWords.saving} role="status" tone="muted" />
      {:else if dirty}
        <Button class="w-full" onclick={save} variant="secondary"
          >{fileCardWords.save}</Button
        >
      {/if}
    </span>
  </div>
  {#if refused}
    <p class="m-0 type-meta text-error-11" id="{id}-refused" role="alert">
      {fileCardWords.editFailed(refused)}
    </p>
  {/if}
</li>
