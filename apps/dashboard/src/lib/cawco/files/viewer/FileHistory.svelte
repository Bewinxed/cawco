<script lang="ts">
  /**
   * A file's copies, newest first, as History opens them under the card's
   * head: each its subject, who saved it and when, its short commit name;
   * the newest marked Current, every older one with Restore, which brings
   * it back as the file's newest copy (the copy it replaces stays among
   * them). Until the store answers it claims nothing; a read refused says
   * why in its place, and so does a restore, beside the row it was for.
   */
  import { shortSha } from "@cawco/core/short-id";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Skeleton } from "#lib/components/ui/skeleton/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { formatTimestamp } from "#lib/utils/time.js";
  import type { FileCopies } from "./file-viewer";

  let {
    copies,
    onrestore,
  }: {
    copies: FileCopies;
    onrestore: (sha: string) => Promise<void>;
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

<section
  aria-label={fileCardWords.copies}
  class="border-y border-border-hairline"
  data-slot="file-history"
>
  {#if copies.state === "reading"}
    <div class="flex flex-col gap-space-2 py-space-3">
      <Skeleton class="w-2/3" line="body" />
      <Skeleton class="w-1/2" line="body" />
    </div>
  {:else if copies.state === "unread"}
    <p class="m-0 py-space-3 type-body text-ink-muted">
      {fileCardWords.historyUnread(copies.why)}
    </p>
  {:else}
    <ol class="m-0 list-none p-0">
      {#each copies.copies as copy, at (copy.sha)}
        <li
          class="flex flex-col gap-space-1 border-border-hairline py-space-3 not-first:border-t"
          data-copy={copy.sha}
        >
          <div class="flex min-w-0 items-center gap-space-3">
            <div class="flex min-w-0 flex-1 flex-col gap-space-row">
              <span class="min-w-0 wrap-break-word type-label text-ink-strong"
                >{copy.subject}</span
              >
              <span class="type-meta num text-ink-muted">
                {copy.by}, {formatTimestamp(new Date(copy.at))}
                <span class="font-mono liga-none text-ink-subtle"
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
            <p class="m-0 type-meta text-status-fail-ink" role="alert">
              {fileCardWords.restoreFailed(refused.why)}
            </p>
          {/if}
        </li>
      {/each}
      {#if copies.copies.length === 1}
        <li class="border-t border-border-hairline py-space-3">
          <span class="type-meta text-ink-muted">{fileCardWords.noEarlier}</span
          >
        </li>
      {/if}
    </ol>
  {/if}
</section>
