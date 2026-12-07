<script lang="ts">
  /**
   * One machine, as a row inside a machine popover: a hued tile carrying the
   * machine's kind, its name, and a meta line led by a presence dot. The row
   * element itself (a toggle button in the new-session picker, a plain item
   * in a rollout popover) belongs to the caller; this is what sits inside it.
   *
   * `line`: the name and the meta on one line, the meta after the name (a
   * project's folder row, where the folder's own facts take the lines
   * under it).
   *
   * `mark`: the machine's own mark in the tile in place of `icon` (its OS
   * mark, OsMark), drawn by the caller in the tile's ink.
   */
  import type { Component, Snippet } from "svelte";
  import { type Fact, Facts } from "#lib/components/ui/facts/index.js";
  import { iconTileVariants } from "#lib/components/ui/icon-tile/index.js";
  import type { MachinePresence } from "./presence.js";

  let {
    icon: Icon,
    mark,
    hue,
    name,
    meta,
    presence,
    ink = false,
    line = false,
    trailing,
  }: {
    icon?: Component;
    /** The machine's own mark, in place of `icon`. */
    mark?: Snippet;
    hue: string;
    name: string;
    /** The facts on its meta line, after the presence dot, each its own element (ui/facts); a missing one is left out. */
    meta: readonly Fact[];
    presence: MachinePresence;
    /** Inverts the tile, for a chosen row. */
    ink?: boolean;
    /** The name and the meta on one line. */
    line?: boolean;
    trailing?: Snippet;
  } = $props();
</script>

<span
  data-slot="tile"
  class={iconTileVariants()}
  data-ink={ink || undefined}
  style:color={ink ? undefined : hue}
  >{#if mark}{@render mark()}{:else if Icon}<Icon
      class="size-icon-16 flex-none"
    />{/if}</span
>
<span
  data-slot="text"
  class="min-w-0 flex-1 data-line:flex data-line:items-center data-line:gap-space-2"
  data-line={line || undefined}
>
  <span data-slot="name" class="block min-w-0 truncate text-tx type-label"
    >{name}</span
  >
  <span
    data-slot="meta"
    class="flex items-center gap-space-2 mark-line text-tx-2 type-meta"
    ><span
      data-slot="dot"
      data-machine-row-away={presence === "away" || undefined}
      class="size-1.5 flex-none rounded-pill bg-tx-2 data-is-away:bg-caution not-data-is-away:data-is-online:bg-success"
      data-box
      data-is-away={presence === "away" || undefined}
      data-is-online={presence === "online" || undefined}
    ></span><Facts
      class="min-w-0"
      facts={meta}
      line="one"
      tone="inherit"
    /></span
  >
</span>
{#if trailing}
  {@render trailing()}
{/if}
