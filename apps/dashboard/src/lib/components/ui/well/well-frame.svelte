<script lang="ts">
  /**
   * The kit's wells (Well) in a frame of their own (their states file's),
   * each holding what the product cuts it for, on the page and in a card,
   * so its step down reads against both grounds.
   */
  import CopyButton from "#lib/components/ui/copy-button/copy-button.svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import Well from "./well.svelte";

  let {
    look = "well",
  }: {
    /** The well it shows: what it holds, a line and its act, code, a lane of cards, a bar, a picture, a run of parts. */
    look?: "well" | "line" | "code" | "lane" | "bar" | "picture" | "run";
  } = $props();

  const OUTPUT = `$ bun run check
golar tsc -b (24 projects) · 21.1s · ok
biome check (every file) · 8.4s · ok`;
</script>

{#snippet well()}
  {#if look === "well"}
    <Well class="flex flex-col gap-space-1">
      <p class="m-0 type-label text-tx">build-box stopped answering</p>
      <p class="m-0 type-meta text-tx-2">Last heard from 4 min ago (timeout)</p>
    </Well>
  {:else if look === "line"}
    <Well class="flex min-w-0 items-center gap-space-2" pad="line">
      <code class="min-w-0 flex-1 truncate type-code text-tx"
        >cawco pair --hub studio-mac.tailnet:3455</code
      >
      <CopyButton size="xs" text="cawco pair --hub studio-mac.tailnet:3455"
        >Copy</CopyButton
      >
    </Well>
  {:else if look === "code"}
    <Well as="pre" class="whitespace-pre-wrap" look="code">{OUTPUT}</Well>
  {:else if look === "lane"}
    <Well as="section" class="flex flex-col gap-space-1" look="lane">
      <p class="m-0 px-space-2 py-space-1 type-label text-tx-2">
        In review · 2
      </p>
      {#each ["Fix the tray chip overflow", "Move usage onto the ladder"] as task (task)}
        <Elevated
          class="px-space-3 pt-space-2 pb-space-3 type-label"
          look="inset"
        >
          {task}
        </Elevated>
      {/each}
    </Well>
  {:else if look === "bar"}
    <Well class="flex items-center gap-space-3" look="bar">
      <span class="min-w-0 flex-1 type-label text-tx"
        >Draft · 3 stages, 9 tasks</span
      >
      <span class="type-meta text-tx-2">Not saved</span>
    </Well>
  {:else if look === "picture"}
    <Well
      class="grid aspect-16/10 place-items-center type-meta text-tx-2"
      flush
    >
      Preview not drawn yet
    </Well>
  {:else}
    <div>
      {#each ["Make the board's cards one step up", "And the wells one step down", "Keep the chips as they are"] as words, index (words)}
        <Well
          class="px-space-3 py-space-2 type-body"
          data-grouped={index > 0 || undefined}
          data-runs-on={index < 2 || undefined}
          look="run">{words}</Well
        >
      {/each}
    </div>
  {/if}
{/snippet}

<!-- One column no wider than the frame (`grid-cols-1`, a 0 floor): an
     auto column took the panel's least width, its line's whole command,
     and both wells ran past the frame at 390. -->
<div class="grid w-phone max-w-full grid-cols-1 gap-space-3 bg-bg p-space-4">
  {@render well()}
  <Elevated look="panel">
    {@render well()}
  </Elevated>
</div>
