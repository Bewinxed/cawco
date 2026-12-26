<script lang="ts">
  /**
   * A session chip's card (SessionReference's, and every chip drawn for a
   * session): the house hover panel (HoverPanel, chip-panel.svelte.ts)
   * beside the chip, with the session's card (SessionCard: its state, its
   * live tail) and "Open session".
   *
   * The panel renders where it opens, in the top layer (ui/top-layer): a
   * transcript's rows clip and isolate their stacking, so a panel drawn
   * there out of it would be cut off or paint under the panes.
   */
  import type { ChipPanel } from "./chip-panel.svelte";
  import HoverPanel from "./HoverPanel.svelte";
  import { conversationHref } from "./links";
  import SessionCard from "./SessionCard.svelte";
  import { boardStore } from "./stores/board.svelte";
  import { atMoment } from "./transcript/open-at.svelte";

  let {
    at,
    id,
    panelId,
    panel,
    title,
  }: {
    /** The moment its "Open session" opens at, for a link that names one. */
    at?: string;
    /** The session. */
    id: string;
    /** The panel's element id, which the chip's `aria-controls` names. */
    panelId: string;
    panel: ChipPanel;
    /** The session's title, the panel's name. */
    title: string;
  } = $props();
</script>

<HoverPanel
  aria-label={title}
  id={panelId}
  key={panel.open ? id : null}
  onclose={() => panel.close(false)}
  role="dialog"
  side="beside"
  style="--room: var(--spacing-session-card-room); --span: var(--hover-span)"
  watch={panel.open ? id : null}
>
  {#snippet children(shown)}
    <SessionCard
      id={shown}
      open={atMoment(conversationHref(shown, boardStore.instanceIndex), at)}
    />
  {/snippet}
</HoverPanel>
