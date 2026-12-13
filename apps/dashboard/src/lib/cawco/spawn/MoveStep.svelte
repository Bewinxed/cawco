<script lang="ts">
  /**
   * Step 2 of Move & start (the owner's revision of C): the form keeps the
   * chips that say where it runs, and shows what moving does in place of
   * the rest, for the yes its Start (Move it) says. It stands while the
   * hub's estimate still says the move can run; a reload that left it open
   * opens it again once the estimate is read again.
   */
  import { unfold } from "#lib/platform/motion/fold.svelte.js";
  import MoveAskBody from "../move/MoveAsk.svelte";
  import { getDraft } from "./new-session-draft.svelte";

  const draft = getDraft();
  const ask = $derived(draft.step ? draft.estimate?.ask : undefined);
</script>

{#if ask}
  <div data-slot="tray" class="pt-space-2" in:unfold out:unfold>
    <MoveAskBody {ask} />
  </div>
{/if}
