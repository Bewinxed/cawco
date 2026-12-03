<script lang="ts">
  /**
   * A project's board before it is set up, with no setup under way: Caw off,
   * or a project made without him, or a setup left long ago. The house
   * empty state, placed as the kit places every panel's empty (ui/empty):
   * the board's plate with no stages cut
   * in it, his live seat beside it where he can start, "Not set up yet",
   * what fills the board, and the one way to start (Set it up with Caw), or
   * none where he can't start. Once he sets it up, his draft takes the board's place as the
   * board it becomes (SetupDraft).
   */
  import { setupWords } from "@cawco/core/words/onboarding";
  import type { Snippet } from "svelte";
  import { EmptyState } from "#lib/components/ui/empty/index.js";

  type Action = { kind: "ask"; ask: () => void } | { kind: "none" };

  let {
    act,
    seat,
  }: {
    /** The board's one action: ask him to set it up, or none. */
    act: Action;
    /** His live seat over the middle; none where he can't start. */
    seat?: Snippet;
  } = $props();
</script>

<EmptyState
  caw={seat}
  line={setupWords.notSetUpLine}
  scene="setup"
  primary={act.kind === "ask"
    ? { label: setupWords.askSetup, onclick: act.ask }
    : undefined}
  title={setupWords.notSetUp}
/>
