<script lang="ts">
  import { linkedWords } from "@cawco/core/words/linked";
  /**
   * A landed commit's change, drawn in place in the report that made it
   * (`GET /api/work-items/:id/diff`, hub landed.ts `landedDiff`): every
   * file it changed with its lines added and removed, one file's diff open
   * under them (the transcript's DiffView, whose own button opens it at full
   * size), the first at first. A file pressed opens its diff in that place.
   * A diff the hub could not read says why, with Try again.
   */
  import type { FileDiffMetadata } from "@pierre/diffs";
  import DiffView from "#lib/components/features/DiffView.svelte";
  import { diffLibrary } from "#lib/components/features/diff-library.js";
  import { hub } from "#lib/platform/hub.js";
  import { failureWords, hubData } from "#lib/platform/hub-read.js";
  import { cn } from "#lib/utils.js";
  import RowFault from "./RowFault.svelte";

  let { item }: { item: string } = $props();

  interface Changed {
    added: number | null;
    path: string;
    removed: number | null;
  }

  /** The files it changed, each with its parsed diff when the patch held it. */
  let files = $state<{ file: Changed; diff: FileDiffMetadata | null }[]>([]);
  let fault = $state<string | null>(null);
  let shown = $state(0);

  async function read(id: string): Promise<void> {
    fault = null;
    try {
      const [answer, { parsePatchFiles }] = await Promise.all([
        hubData(hub.api["work-items"]({ id }).diff.get()),
        diffLibrary(),
      ]);
      if (answer.unread !== null) {
        fault = linkedWords.diffUnread(answer.unread);
        return;
      }
      const parsed = parsePatchFiles(answer.patch).flatMap(
        (patch) => patch.files
      );
      files = answer.files.map((file) => ({
        file,
        diff: parsed.find((one) => one.name === file.path) ?? null,
      }));
      shown = 0;
    } catch (error) {
      fault = linkedWords.diffUnread(failureWords(error));
    }
  }

  $effect(() => {
    read(item);
  });

  const open = $derived(files[shown]);
</script>

<section class="flex min-w-0 flex-col gap-space-2" data-slot="landed-diff">
  <RowFault again={() => read(item)} reason={fault} />
  {#if files.length > 0}
    <h4 class="m-0 type-meta text-tx-2">{linkedWords.changes(files.length)}</h4>
    <ul class="m-0 flex list-none flex-col p-0">
      {#each files as { file }, at (file.path)}
        <li>
          <button
            class={cn(
              "flex w-full min-w-0 items-baseline gap-space-3 rounded-xs px-space-3 py-space-1 text-start can-hover:hover:bg-ui",
              at === shown && "bg-ui"
            )}
            aria-pressed={at === shown}
            onclick={() => {
              shown = at;
            }}
            type="button"
          >
            <span class="min-w-0 flex-1 truncate type-code text-tx"
              >{file.path}</span
            >
            {#if file.added !== null}
              <span class="flex-none type-code text-success">+{file.added}</span
              >
            {/if}
            {#if file.removed !== null}
              <span class="flex-none type-code text-danger"
                >−{file.removed}</span
              >
            {/if}
          </button>
        </li>
      {/each}
    </ul>
    {#if open?.diff}
      {#key open.file.path}
        <DiffView
          fileDiff={open.diff}
          filePath={open.file.path}
          newContent=""
          oldContent=""
        />
      {/key}
    {/if}
  {/if}
</section>
