<script lang="ts">
  /**
   * A session named in written words (`[title](cawco:session/<id>)`, core
   * references.ts), drawn as its chip: the inline chip (ui/chip `inline`)
   * with the session's harness's live mark and its title as the dashboard
   * holds it now.
   * Pressing it opens the session's card beside it (SessionChipPanel).
   */
  import { ChipPanel } from "./chip-panel.svelte";
  import ReferenceFace from "./ReferenceFace.svelte";
  import SessionChipPanel from "./SessionChipPanel.svelte";
  import { sessionLabel } from "./session-name";
  import { sessionAgentMark } from "./session-status";

  /**
   * The session, as the instance index holds it or the hub's names answered
   * it (references.ts `find`, session-names.svelte.ts). The written label
   * goes unused: a session is drawn by its title as it stands now.
   */
  let { id, at }: { id: string; at?: string; label?: string } = $props();

  const panelId = $props.id();
  const title = $derived(sessionLabel(id));
  /** Its harness's live mark; a project's conversation's is Caw (session-status.ts `cawOf`). */
  const agent = $derived(sessionAgentMark(id));

  const panel = new ChipPanel(panelId);
</script>

<!-- The chip stands in a line of text as a word does (ui/chip `inline`),
     and nothing stands between it and the panel's portal, or the line would
     draw a space before the words after it. -->
<ReferenceFace
  {agent}
  aria-controls={panelId}
  aria-expanded={panel.open}
  aria-haspopup="dialog"
  data-session-chip={id}
  onclick={panel.press}
  type="button"
  words={title}
  bind:ref={panel.chip}
/><SessionChipPanel {at} {id} {panel} {panelId} {title} />
