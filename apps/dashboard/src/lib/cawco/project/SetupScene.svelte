<script lang="ts">
  /**
   * A project's board before it is set up, with no setup under way: Caw off,
   * or a project made without him, or a setup left long ago. The house
   * empty state as a short block alone in open room, centred as one block
   * (DESIGN.md's The Alignment Rule): the board's plate with no stages cut
   * in it, his live seat beside it where he can start, "Not set up yet",
   * what fills the board, and the one way to start (Set it up with Caw), or
   * none where he can't start. Once he sets it up, his draft takes the board's place as the
   * board it becomes (SetupDraft).
   */
  import { setupWords } from "@cawco/core/words/onboarding";
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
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

{#snippet action()}
  {#if act.kind === "ask"}
    <Button label={setupWords.askSetup} onclick={act.ask} variant="outline" />
  {/if}
{/snippet}

<div
  data-slot="setup-scene"
  class="flex h-full min-h-0 w-full flex-auto flex-col items-center justify-center px-space-4 pt-space-6 pb-space-4"
>
  <!-- A short block alone in open room, centred as one block; its words
       on one start edge under the figure. -->
  <div class="flex w-full max-w-measure justify-center">
    <EmptyState
      caw={seat}
      line={setupWords.notSetUpLine}
      scene="setup"
      title={setupWords.notSetUp}
      {action}
    />
  </div>
</div>
