<script lang="ts">
  /**
   * A file's copies, newest first, as History opens them: each its subject,
   * who saved it and when. The file as it stands is marked Current: the
   * newest copy, or, written since and in no copy yet (a session at work on
   * it), a row of its own before them, saying so. Pressing any other opens it in the viewer to read, and Restore brings it back as the file's
   * newest copy (the copy it replaces stays among them). The file's path
   * stands at their head, words to read and copy.
   * Until the store answers it claims nothing; a read refused says why in
   * its place, and so does a restore, beside the row it was for.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { waitWords } from "@cawco/core/words/waits";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import rowsBones from "#lib/components/ui/skeleton/bones/kit-rows.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { formatTimestamp } from "#lib/utils/time.js";
  import type { FileCopies } from "./file-viewer";

  let {
    copies,
    shown,
    onopen,
    onrestore,
    path,
  }: {
    copies: FileCopies;
    /** The older copy the viewer shows now; null while it shows the file as it stands. */
    shown: string | null;
    /** Opens a copy to read; null, the file as it stands. */
    onopen: (sha: string | null) => void;
    onrestore: (sha: string) => Promise<void>;
    /** The file's path in its store. */
    path: string;
  } = $props();

  /** The copy a restore is under way for. */
  let restoring = $state<string | null>(null);
  /** A restore refused: the copy it was for, and why. */
  let refused = $state<{ sha: string; why: string } | null>(null);

  async function restore(sha: string) {
    restoring = sha;
    refused = null;
    try {
      await onrestore(sha);
    } catch (error) {
      refused = { sha, why: failureWords(error) };
    } finally {
      restoring = null;
    }
  }
</script>

<!-- A copy's row, pressed to show it: what it is, whose, and when. -->
{#snippet row(
  one: { at: string; by?: string; subject: string },
  here: boolean,
  open: () => void
)}
  <button
    aria-current={here ? "true" : undefined}
    data-row-lit={here ? "true" : undefined}
    class="flex min-w-0 flex-1 flex-col gap-inside rounded-sm p-inside text-start select-none row-fill press-tint focus-inset transition-control"
    onclick={open}
    type="button"
  >
    <span class="min-w-0 wrap-anywhere type-label text-tx">{one.subject}</span>
    <span class="flex min-w-0 flex-wrap gap-x-items type-meta num text-tx-2">
      {#if one.by}
        <span class="min-w-0 truncate">{one.by}</span>
      {/if}
      <time datetime={one.at}>{formatTimestamp(new Date(one.at))}</time>
    </span>
  </button>
{/snippet}

<section
  aria-label={fileCardWords.copies}
  class="flex flex-col gap-items"
  data-slot="file-history"
>
  <bdi class="block type-code wrap-anywhere text-tx-2" data-slot="page-path"
    >{path}</bdi
  >
  {#if copies.state === "reading"}
    <!-- Until the store answers, the copies stand as the kit's rows. -->
    <SkeletonOf
      bones={rowsBones}
      label={waitWords.history}
      loading
      place="files:file-history"
      typical={{ count: 3 }}
    />
  {:else if copies.state === "unread"}
    <p class="m-0 type-body text-tx-2">{copies.why}</p>
  {:else}
    {const stands = $derived(copies.stands)}
    <ol class="m-0 flex list-none flex-col p-0">
      {#if stands.kind === "unsaved"}
        <li
          class="flex min-w-0 items-center gap-items border-t border-ui py-items"
          data-slot="copy-unsaved"
        >
          {@render row(
            { at: stands.at, subject: fileCardWords.unsaved },
            shown === null,
            () => onopen(null)
          )}
          <Badge kind="meta">{fileCardWords.current}</Badge>
        </li>
      {/if}
      {#each copies.copies as copy, at (copy.sha)}
        {const current = $derived(at === 0 && stands.kind === "saved")}
        {const here = $derived(current ? shown === null : shown === copy.sha)}
        <li
          class="flex flex-col gap-inside border-t border-ui py-items"
          data-copy={copy.sha}
        >
          <div class="flex min-w-0 items-center gap-items">
            {@render row(copy, here, () => onopen(current ? null : copy.sha))}
            {#if current}
              <Badge kind="meta">{fileCardWords.current}</Badge>
            {:else}
              <Button
                disabled={restoring !== null && restoring !== copy.sha}
                label={fileCardWords.restore}
                onclick={() => restore(copy.sha)}
                pending={restoring === copy.sha}
                pendingLabel={fileCardWords.restoring}
                size="sm"
                variant="neutral"
              />
            {/if}
          </div>
          {#if refused?.sha === copy.sha}
            <p class="m-0 type-meta text-danger" role="alert">{refused.why}</p>
          {/if}
        </li>
      {/each}
      {#if copies.more}
        <li class="border-t border-ui py-items type-meta text-tx-2">
          {fileCardWords.olderCopies}
        </li>
      {:else if copies.copies.length === (stands.kind === "saved" ? 1 : 0)}
        <li class="border-t border-ui py-items type-meta text-tx-2">
          {fileCardWords.noEarlier}
        </li>
      {/if}
    </ol>
  {/if}
</section>
