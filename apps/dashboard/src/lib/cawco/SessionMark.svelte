<script lang="ts">
  /**
   * A session's mark: its harness's live mark (ui/agent-mark) playing what
   * the session is doing (session-status.ts `agentState`), standing as the
   * tree mark's face (TreeMark), so the same mark leads every list that
   * names a session and the tree mark keeps what it does for a parent: its
   * deck says there are delegates under it, its hit area opens and folds
   * them, and its children ride out from the deck and back. The mark is
   * never given up for a count or a chevron (`faceAlways`): what the session
   * is doing stays in view at every count, and the switch says how many it
   * opens in its name ("Show 3 delegates"). The tree mark draws no status
   * dot and no echo: the agent mark plays the status itself. The row says
   * the status in its name (session-status.ts `statusWord`). It reads no
   * fleet: what it draws comes in its props.
   */
  import type { CawStatus } from "@cawco/core/project-conversation";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { agentState, cawState } from "./session-mark";
  import TreeMark, { type MarkStatus } from "./TreeMark.svelte";

  let {
    agent,
    status,
    caw = null,
    count = 0,
    open = false,
    ontoggle,
  }: {
    /** The harness it runs on (BoardRow `harness`, session-names `sessionHarness`); null: the neutral mark. */
    agent: string | null;
    status: MarkStatus;
    /** A project conversation's: Caw at what it is doing (session-status.ts `cawOf`). */
    caw?: CawStatus | null;
    /** The delegates under it, at every depth. */
    count?: number;
    /** Its delegates' rows are out. */
    open?: boolean;
    /** Opens and folds them; without it the mark only says the count. */
    ontoggle?: () => void;
  } = $props();
</script>

<!-- The mark in its tile, as the tab's (owner, on the reference layout:
     "add the surrounding container for the avatars"). The deck's cards are
     the tile's own colour (`lift`'s ground one step up, theme.css), so a
     delegate rides out of a card the colour of its own. -->
<TreeMark {count} faceAlways fill="var(--ground-up)" {ontoggle} {open}>
  {#snippet face()}
    <AgentMark
      agent={caw ? "caw" : (agent ?? "")}
      size="dot"
      state={caw ? cawState(caw) : agentState(status)}
    />
  {/snippet}
</TreeMark>
