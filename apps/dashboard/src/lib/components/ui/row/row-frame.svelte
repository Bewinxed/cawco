<script lang="ts">
  /**
   * The kit's Row and RowList in a frame of their own (their states file's):
   * a list's card holding rows of one and two lines, each led by its icon
   * tile and closed by a badge or a switch, as a machine's settings list
   * them; with `withBelow`, a note under the first row's words. A row's name
   * wraps where its box is narrower than it, never cut; its second line,
   * secondary, keeps to one line (`line-clip`), as the product's rows do.
   */
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import { Switch } from "#lib/components/ui/switch/index.js";
  import { IconFolder, IconKey, IconServer } from "#lib/icons.js";
  import { Row, RowList } from "./index.js";

  let { withBelow = false }: { withBelow?: boolean } = $props();
  let synced = $state(true);
</script>

{#snippet note()}
  <span class="block type-meta text-tx-2"
    >4 sessions running, last seen 2 minutes ago</span
  >
{/snippet}

<div
  class="w-full max-w-sm rounded-lg ground-here px-space-3 py-space-2 edge-flat"
>
  <RowList aria-label="Machine settings">
    <Row below={withBelow ? note : undefined}>
      {#snippet lead()}
        <IconTile icon={IconServer} tone="muted" />
      {/snippet}
      <span class="block type-label text-pretty wrap-break-word text-tx"
        >Local workstation</span
      >
      <Facts class="min-w-0" facts={["macOS", "Connected"]} line="one" />
      {#snippet trail()}
        <Badge variant="live"><span>Live</span></Badge>
      {/snippet}
    </Row>
    <Row>
      {#snippet lead()}
        <IconTile icon={IconKey} tone="muted" />
      {/snippet}
      <span class="block type-label text-pretty wrap-break-word text-tx"
        >Anthropic API key</span
      >
      <span class="line-clip type-meta text-tx-2">Used by 3 harnesses</span>
      {#snippet trail()}
        <Badge variant="secondary"><span>Primary</span></Badge>
      {/snippet}
    </Row>
    <Row>
      {#snippet lead()}
        <IconTile icon={IconFolder} tone="muted" />
      {/snippet}
      <span class="block type-label text-pretty wrap-break-word text-tx"
        >Sync workspace directory</span
      >
      {#snippet trail()}
        <Switch aria-label="Sync workspace directory" bind:checked={synced} />
      {/snippet}
    </Row>
  </RowList>
</div>
