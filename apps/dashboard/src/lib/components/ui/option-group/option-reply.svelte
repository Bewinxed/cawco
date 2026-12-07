<script lang="ts">
  /**
   * An option group's reply row: the answers in his own words that close a
   * pick (Other, for this choice; Wrong direction, for the whole approach),
   * each the kit's option chip with its mark and keycap, side by side on
   * one row of their own under the options, the group's whole width. In a
   * tiles group its chips never stand as tiles among the options
   * (OptionGroupItem `tile="reply"`); a press opens its caller's field
   * rather than picking.
   */
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import OptionGroupItem from "./option-group-item.svelte";

  let {
    replies,
  }: {
    /** Each answer of his own: its value in the group, its words, its keycap, and its press. */
    replies: {
      digit?: number;
      label: string;
      onclick: (event: MouseEvent) => void;
      value: string;
    }[];
  } = $props();
</script>

<div
  class="col-span-full flex min-w-0 flex-wrap gap-space-2"
  data-slot="option-reply"
>
  {#each replies as reply (reply.value)}
    <OptionGroupItem
      digit={reply.digit}
      onclick={reply.onclick}
      tile="reply"
      value={reply.value}
    >
      <span class="min-w-0 wrap-anywhere text-pretty">{reply.label}</span
      >{#if reply.digit !== undefined}<span
          class="mark-icon coarse:hidden"
          data-box
          ><Kbd aria-hidden="true" data-box look="keycap">{reply.digit}</Kbd
          ></span
        >{/if}
    </OptionGroupItem>
  {/each}
</div>
