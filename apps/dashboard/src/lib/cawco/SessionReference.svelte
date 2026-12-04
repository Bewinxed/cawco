<script lang="ts">
  /**
   * A session named in written words (`[title](cawco:session/<id>)`, core
   * references.ts), drawn as its chip: the inline chip (ui/chip `inline`)
   * with the session's harness's live mark and its title as the dashboard
   * holds it now.
   * Pressing it opens the house hover panel (HoverPanel, chip-panel.svelte.ts)
   * beside it with the session's card (SessionCard: its state, its live
   * tail) and "Open session".
   *
   * The panel is portalled to the body: a transcript's rows clip and
   * isolate their stacking, so a panel drawn inside one would be cut off
   * or paint under the panes.
   */
  import { Portal } from "bits-ui";
  import { ChipPanel } from "./chip-panel.svelte";

  import HoverPanel from "./HoverPanel.svelte";
  import { sessionName } from "./home/home-state.svelte";
  import { conversationHref } from "./links";
  import ReferenceFace, { referenceChipClass } from "./ReferenceFace.svelte";
  import SessionCard from "./SessionCard.svelte";
  import { sessionAgentMark } from "./session-status";
  import { boardStore } from "./stores/board.svelte";

  /**
   * The session, as the instance index holds it or the hub's names answered
   * it (references.ts `find`, session-names.svelte.ts). The written label
   * goes unused: a session is drawn by its title as it stands now.
   */
  let { id }: { id: string; label?: string } = $props();

  const panelId = $props.id();
  const title = $derived(sessionName(id));
  /** Its harness's live mark; a project's conversation's is Caw (session-status.ts `cawOf`). */
  const agent = $derived(sessionAgentMark(id));

  const panel = new ChipPanel(panelId);
</script>

<!-- The chip stands in a line of text as a word does (ui/chip `inline`),
     and nothing stands between it and the panel's portal, or the line would
     draw a space before the words after it. -->
<button
  aria-controls={panelId}
  aria-expanded={panel.open}
  aria-haspopup="dialog"
  class={referenceChipClass(true)}
  data-session-chip={id}
  onclick={panel.press}
  type="button"
  bind:this={panel.chip}
>
  <ReferenceFace {agent} words={title} />
</button><Portal>
  <HoverPanel
    aria-label={title}
    id={panelId}
    key={panel.open ? id : null}
    onclose={() => panel.close(false)}
    role="dialog"
    side="right"
    style="--x: {panel.place.x}px; --y: {panel.place.y}px; --origin: {panel
      .place
      .origin}px; --room: calc(var(--spacing) * 90); --span: calc(100vw - 2 * var(--spacing-space-2))"
    watch={panel.open ? id : null}
  >
    {#snippet children(shown)}
      <SessionCard
        id={shown}
        open={conversationHref(shown, boardStore.instanceIndex)}
      />
    {/snippet}
  </HoverPanel>
</Portal>
