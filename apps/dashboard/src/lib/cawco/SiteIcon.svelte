<script lang="ts">
  /**
   * A site a person signs in to, as a tile holds it (ui/icon-tile): its own
   * icon as the hub serves it (core `faviconUrl`), or a key while the hub
   * has none for it.
   */
  import { faviconUrl } from "@cawco/core/tool-presentation";
  import { IconKey } from "#lib/icons.js";
  import { cn } from "#lib/utils.js";

  let {
    host,
    class: className,
  }: {
    host: string | undefined;
    /** Its size, one of the kit's icon sizes. */
    class: string;
  } = $props();

  const icon = $derived(host && faviconUrl(host));
  /** The icon that did not load. */
  let broken = $state<string>();
</script>

{#if icon && icon !== broken}
  <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: onerror is an image-load callback: a site with no icon shows the key -->
  <img
    class={cn("block rounded-xs", className)}
    alt=""
    onerror={() => {
      broken = icon;
    }}
    src={icon}
  />
{:else}
  <IconKey class={cn("text-tx-2", className)} />
{/if}
