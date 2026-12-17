<script lang="ts" module>
  /**
   * A head's heights, in px, as the diff list reserves them
   * (`itemMetrics.diffHeaderHeight`): the name alone, or the name over its
   * folder where the tree does not stand beside it; taller under a finger.
   */
  const HEIGHTS = {
    coarse: { folder: 52, name: 44 },
    fine: { folder: 48, name: 36 },
  } as const;
  export const headHeight = (folder: boolean, coarse: boolean): number =>
    HEIGHTS[coarse ? "coarse" : "fine"][folder ? "folder" : "name"];
</script>

<script lang="ts">
  /**
   * One changed file's head over its diff (ChangesDiffs): a press on it
   * folds the diff away or opens it, and its box marks the file viewed. It
   * says the file's name (with its folder, where that is one row in the
   * tree; over it, where no tree stands beside), what happened to it or what
   * it is, and its lines. A head is drawn for whichever file comes into
   * view, so only the one the person last pressed moves as it changes.
   */
  import type { FolderChangedFile } from "@cawco/core/session/controls";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { IconChevronDown } from "#lib/icons.js";
  import { hasLines, kindOf, nameOf } from "./changed-files";
  import type { ChangesReview } from "./changes-review.svelte";

  let {
    head,
    review,
    height,
    folder: withFolder,
  }: {
    /** The file it stands for, changed as the head is used for another. */
    head: { path: string };
    review: ChangesReview;
    height: () => number;
    /** Its folder stands under its name. */
    folder: () => boolean;
  } = $props();

  const file = $derived(review.fileAt(head.path));
  const kind = $derived(file ? kindOf(file) : null);
  const folded = $derived(!file || review.isFolded(file));
  const viewed = $derived(!!file && review.isViewed(file));
  const word = $derived.by(() => {
    if (kind) {
      return words[kind];
    }
    return file && file.status !== "modified"
      ? words.status[file.status]
      : null;
  });
  const names = $derived(file ? review.namesOf(file) : null);
  const title = $derived(
    file?.from ? `${file.from} → ${file.path}` : head.path
  );
</script>

<!-- What it says; a file with no lines to show has nothing to fold, and its name keeps the others' edge. -->
{#snippet said(of: FolderChangedFile)}
  <IconChevronDown
    aria-hidden="true"
    class={[
      "size-icon-16 flex-none text-tx-2 motion-safe:transition-[rotate] motion-safe:duration-(--duration-fast)",
      !hasLines(of) && "invisible",
      folded && "-rotate-90",
    ]}
  />
  <span class="flex min-w-0 flex-auto flex-col">
    <span
      class={[
        "truncate type-label",
        viewed && "text-tx-2",
        of.status === "deleted" && "line-through",
      ]}>{names?.name}</span
    >
    {#if withFolder() && names?.folder}
      <!-- Cut at its start, so the folder the file stands in is always read. -->
      <span class="truncate text-end type-meta text-tx-2 dir-rtl"
        ><bdi>{names.folder}</bdi></span
      >
    {/if}
  </span>
  {#if word}<span class="flex-none type-meta text-tx-2">{word}</span>{/if}
  {#if kind !== "binary" && hasLines(of)}
    <span class="flex flex-none gap-inside num type-meta">
      {#if of.added}<span class="text-success">+{of.added}</span>{/if}
      {#if of.removed}<span class="text-danger">−{of.removed}</span>{/if}
    </span>
  {/if}
{/snippet}

{#if file}
  <div
    class="changed-head-box flex items-center gap-items border-b border-ui ground-here pe-inset data-still:moves-still"
    data-slot="changed-head"
    data-still={review.acted !== file.path || undefined}
    data-viewed={viewed || undefined}
    style:--head-height="{height()}px"
  >
    {#if hasLines(file)}
      <Button
        aria-expanded={!folded}
        expanded="unfilled"
        look="file-head"
        onclick={() => review.fold(file, !folded)}
        ring="inset"
        {title}
        variant="ghost"
        width="shrink"
      >
        {@render said(file)}
      </Button>
    {:else}
      <div
        class="flex h-full min-w-0 flex-auto items-center gap-items ps-items"
        {title}
      >
        {@render said(file)}
      </div>
    {/if}
    <Checkbox
      aria-label="{words.viewed}, {nameOf(file.path)}"
      checked={viewed}
      onCheckedChange={(on) => review.view(file, on === true)}
      title={words.viewed}
    />
  </div>
{/if}
