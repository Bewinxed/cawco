<script lang="ts" module>
  import type { ReturnRecap } from "@cawco/core/return-recap";
  import type { WaitingRow } from "../waiting/rows";

  /**
   * Whether the card has anything to say: what waits is read as it waits
   * now, so a recap of waits alone is over once the person answered them.
   */
  export const recapSays = (
    recap: ReturnRecap,
    waits: readonly WaitingRow[]
  ): boolean =>
    waits.length > 0 ||
    recap.moved.length > 0 ||
    recap.landed.length > 0 ||
    !!recap.worked;
</script>

<script lang="ts">
  import type { StandingRecap } from "@cawco/core/return-recap";
  /**
   * What happened in this session while the person was away (core
   * `StandingRecap`, hub return-recap.ts), standing over the composer from
   * their return until they put it away or write to the session. Its title
   * and what the session did itself on one line, with Catch me up and Close
   * at its end; under it, whole and with nothing to open, its records
   * (RecapRecords): what waits on them is read as it waits now (the list
   * WaitingCard reads, a row's press the same).
   *
   * Catch me up asks the session for one turn, once: pending from the press
   * while that turn runs, gone after, the card standing on.
   */
  import { commonWords } from "@cawco/core/words/common";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import { Button } from "#lib/components/ui/button/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { IconClose } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import RowFault from "../RowFault.svelte";
  import { putRecapAway, wakeFromRecap } from "../return-recap-api";
  import { sessionsState } from "../stores/sessions.svelte";
  import RecapRecords from "./RecapRecords.svelte";

  let {
    standing,
    waits,
    onopen,
    faultOf = () => null,
  }: {
    standing: StandingRecap;
    /** What of the session waits on the person now, as its tray's list has it. */
    waits: WaitingRow[];
    /** Opens what asks a waiting row where it asks. */
    onopen: (row: WaitingRow) => void;
    /** Why a waiting row's last open did not go. */
    faultOf?: (row: WaitingRow) => string | null;
  } = $props();

  const titleId = $props.id();
  const recap = $derived(standing.recap);

  let acting = $state<"wake" | "away" | null>(null);
  let refused = $state("");

  /** The turn Catch me up sent still runs: its send unread, then its session's turn under way with no send after it. */
  const catchingUp = $derived.by(() => {
    const session = sessionsState.sessions[standing.instanceId];
    const blocks = session?.blocks ?? [];
    const at = blocks.findIndex((block) => block.id === recap.woke);
    const sent = blocks[at];
    if (!(recap.woke && sent)) {
      return false;
    }
    // A send drawn after it started any turn under way now.
    const later = blocks
      .slice(at + 1)
      .some((block) => block.state !== undefined);
    return sent.state === "pending" || (session?.busy === true && !later);
  });

  async function act(which: "wake" | "away"): Promise<void> {
    acting = which;
    refused = "";
    try {
      await (which === "wake" ? wakeFromRecap : putRecapAway)(
        standing.instanceId,
        standing.line
      );
    } catch (error) {
      refused = failureWords(error);
    } finally {
      acting = null;
    }
  }
</script>

<section
  class={elevatedVariants({
    look: "panel",
    class:
      "flex max-h-recap-room flex-col gap-space-2 p-space-3 motion-safe:animate-rise-in",
  })}
  aria-labelledby={titleId}
  data-return-recap={standing.instanceId}
>
  <div class="flex items-center gap-space-2">
    <div
      class="flex min-w-0 flex-auto flex-wrap items-baseline gap-x-space-3"
      data-slot="head"
    >
      <!-- Its title and its counts each hold one line; the counts go under
           the title, whole, where the row is too narrow for both. -->
      <h2
        class="m-0 flex-none whitespace-nowrap type-label text-tx"
        id={titleId}
      >
        {returnRecapWords.noteKind}
      </h2>
      {#if recap.worked}
        <Facts
          class="flex-none"
          facts={returnRecapWords.worked(recap.worked)}
          figures="tabular"
          line="one"
        />
      {/if}
    </div>
    <div class="flex flex-none gap-space-2" data-slot="actions">
      {#if !recap.woke || catchingUp}
        <Button
          fit="prompt"
          label={returnRecapWords.wake}
          onclick={() => act("wake")}
          pending={acting === "wake" || catchingUp}
          pendingGlyph="sending"
          size="sm"
        />
      {/if}
      <Button
        aria-label={commonWords.close}
        disabled={acting === "away"}
        icon={IconClose}
        onclick={() => act("away")}
        size="icon-sm"
        variant="ghost"
      />
    </div>
  </div>
  <RowFault reason={refused} />
  <!-- The scroller reaches the card's foot, and a step past its records
       on the other sides, so a finger's area round the last record, and a
       button's ring, stand inside it and never make it scroll or get cut. -->
  <RecapRecords
    class="kit-edge-fade-block -mx-space-1 -mt-space-1 -mb-space-3 min-h-0 overflow-y-auto overscroll-contain px-space-1 pt-space-1 pb-space-3"
    {recap}
    waits={{ rows: waits, onopen, faultOf }}
  />
</section>
