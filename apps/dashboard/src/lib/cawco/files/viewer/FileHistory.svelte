<script lang="ts">
  /**
   * A file's copies, newest first, as History opens them in the card hung
   * from its glass: each its subject, who saved it and when, its short
   * commit name; the newest marked Current, every older one with Restore,
   * which brings it back as the file's newest copy (the copy it replaces
   * stays among them). The file's path stands at its head, words to read
   * and copy, and under it who saved the newest copy and how long ago.
   * Until the store answers it claims nothing; a read refused says why in
   * its place, and so does a restore, beside the row it was for.
   */
  import { shortSha } from "@cawco/core/short-id";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Skeleton } from "#lib/components/ui/skeleton/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { formatDistanceToNow, formatTimestamp } from "#lib/utils/time.js";
  import type { FileCopies } from "./file-viewer";

  let {
    copies,
    onrestore,
    path,
  }: {
    copies: FileCopies;
    /** The file's path in its store. */
    path: string;
    onrestore: (sha: string) => Promise<void>;
  } = $props();

  /** Who saved the newest copy, and how long ago. */
  const saved = $derived.by(() => {
    const latest = copies.state === "read" ? copies.copies[0] : undefined;
    return latest
      ? fileCardWords.saved(formatDistanceToNow(new Date(latest.at)), latest.by)
      : null;
  });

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

<section aria-label={fileCardWords.copies} data-slot="file-history">
  <bdi
    class="block type-meta font-mono liga-none wrap-anywhere text-tx-2"
    data-slot="page-path">{path}</bdi
  >
  {#if saved}
    <p class="m-0 pt-space-1 type-meta num text-tx-2" data-slot="saved">
      {saved}
    </p>
  {/if}
  {#if copies.state === "reading"}
    <div class="flex flex-col gap-space-2 py-space-3">
      <Skeleton class="w-2/3" line="body" />
      <Skeleton class="w-1/2" line="body" />
    </div>
  {:else if copies.state === "unread"}
    <p class="m-0 py-space-3 type-body text-tx-2">
      {copies.why}
    </p>
  {:else}
    <ol class="m-0 mt-space-2 list-none border-t border-ui p-0">
      {#each copies.copies as copy, at (copy.sha)}
        <li
          class="flex flex-col gap-space-1 border-ui py-space-3 not-first:border-t"
          data-copy={copy.sha}
        >
          <div class="flex min-w-0 items-center gap-space-3">
            <div class="flex min-w-0 flex-1 flex-col gap-space-1">
              <span class="min-w-0 wrap-break-word type-label text-tx"
                >{copy.subject}</span
              >
              <span class="type-meta num text-tx-2">
                {copy.by}, {formatTimestamp(new Date(copy.at))}
                <span class="font-mono liga-none text-tx-2"
                  >{shortSha(copy.sha)}</span
                >
              </span>
            </div>
            {#if at === 0}
              <Badge kind="meta">{fileCardWords.current}</Badge>
            {:else}
              <Button
                aria-busy={restoring === copy.sha || undefined}
                disabled={restoring !== null}
                onclick={() => restore(copy.sha)}
                size="sm"
                variant="outline"
              >
                {restoring === copy.sha
                  ? fileCardWords.restoring
                  : fileCardWords.restore}
              </Button>
            {/if}
          </div>
          {#if refused?.sha === copy.sha}
            <p class="m-0 type-meta text-danger" role="alert">
              {refused.why}
            </p>
          {/if}
        </li>
      {/each}
      {#if copies.copies.length === 1}
        <li class="border-t border-ui py-space-3">
          <span class="type-meta text-tx-2">{fileCardWords.noEarlier}</span>
        </li>
      {/if}
    </ol>
  {/if}
</section>
