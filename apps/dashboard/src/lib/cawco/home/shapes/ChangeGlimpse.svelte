<script lang="ts">
  /**
   * A finished task's change at a glance, in a cell of Home's grid: the
   * file it changed most, by its path and how many lines it added and
   * removed, over the first lines it changed, each its sign and its words
   * on one line, its hue's edge and tint telling added from removed,
   * in the kit's code well. The whole well opens the house's full diff
   * (DiffModal) at full size. The lines are the house diff library's own
   * reading of the change (`parseDiffFromFile`); the inline diff
   * (DiffView), its head and its wrapped rows, wants more room than a
   * cell gives.
   */
  import type { FileDiffMetadata } from "@pierre/diffs";
  import DiffModal from "#lib/components/features/DiffModal.svelte";
  import { diffLibrary } from "#lib/components/features/diff-library.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconMaximize } from "#lib/icons.js";
  import type { ShapeChange } from "./home-shape";

  let { change }: { change: ShapeChange } = $props();

  /** How many changed lines the glimpse shows. */
  const LINES = 4;

  let meta = $state<FileDiffMetadata | null>(null);
  let full = $state(false);

  $effect(() => {
    const { path, before, after } = change;
    let live = true;
    diffLibrary().then(({ parseDiffFromFile }) => {
      if (live) {
        meta = parseDiffFromFile(
          { name: path, contents: before },
          { name: path, contents: after }
        );
      }
    });
    return () => {
      live = false;
    };
  });

  /** The first changed lines, removed before added, as the diff reads them. */
  const lines = $derived.by(() => {
    if (!meta) {
      return [];
    }
    const out: { sign: "+" | "-"; text: string }[] = [];
    for (const hunk of meta.hunks) {
      for (const block of hunk.hunkContent) {
        if (block.type !== "change") {
          continue;
        }
        for (let i = 0; i < block.deletions; i += 1) {
          out.push({
            sign: "-",
            text: meta.deletionLines[block.deletionLineIndex + i] ?? "",
          });
        }
        for (let i = 0; i < block.additions; i += 1) {
          out.push({
            sign: "+",
            text: meta.additionLines[block.additionLineIndex + i] ?? "",
          });
        }
      }
    }
    return out.slice(0, LINES);
  });

  const stats = $derived(
    (meta?.hunks ?? []).reduce(
      (sum, hunk) => ({
        added: sum.added + hunk.additionLines,
        removed: sum.removed + hunk.deletionLines,
      }),
      { added: 0, removed: 0 }
    )
  );
</script>

<button
  aria-label="Open the change to {change.path}"
  class={wellVariants({
    look: "code",
    flush: true,
    class:
      "group/glimpse press-tint focus-inset flex w-full min-w-0 flex-col text-start",
  })}
  data-slot="change"
  onclick={() => {
    full = true;
  }}
  type="button"
>
  <span
    class="grid min-w-0 grid-cols-fluid-auto items-center gap-x-space-2 px-space-3 py-space-2 type-code text-tx-2"
  >
    <bdi class="line-clip">{change.path}</bdi>
    <span class="flex items-center gap-space-2">
      {#if meta}
        <span class="num flex gap-space-1">
          <span class="text-label-green">+{stats.added}</span>
          <span class="text-label-red">−{stats.removed}</span>
        </span>
      {/if}
      <IconMaximize class="size-icon-md flex-none" />
    </span>
  </span>
  <span class="flex min-w-0 flex-col pb-space-2" data-slot="lines">
    {#each lines as line, i (i)}
      <span
        class={[
          "flex min-w-0 gap-space-2 border-s-2 px-space-3 type-code",
          line.sign === "+"
            ? "border-label-green bg-label-green-tint text-tx"
            : "border-label-red bg-label-red-tint text-tx-2",
        ]}
        ><span
          class={[
            "flex-none",
            line.sign === "+" ? "text-label-green" : "text-label-red",
          ]}>{line.sign}</span
        ><span class="min-w-0 truncate whitespace-pre"
          >{line.text.trimEnd()}</span
        ></span
      >
    {/each}
  </span>
</button>

{#if full}
  <DiffModal
    filePath={change.path}
    newContent={change.after}
    oldContent={change.before}
    onClose={() => {
      full = false;
    }}
  />
{/if}
