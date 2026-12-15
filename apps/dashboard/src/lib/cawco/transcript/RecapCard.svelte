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
    !!recap.worked ||
    !!recap.replies?.length;
</script>

<script lang="ts">
  /**
   * What happened in this session while the person was away (core
   * `StandingRecap`, hub return-recap.ts), standing over the composer from
   * their return until they put it away or write to the session. It catches
   * them up by itself (RecapRecords): what waits on them, then what the
   * session said and did, in order. Its title, and its Close at the end.
   */
  import type { StandingRecap } from "@cawco/core/return-recap";
  import { commonWords } from "@cawco/core/words/common";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import { Button } from "#lib/components/ui/button/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { IconClose } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import RowFault from "../RowFault.svelte";
  import { putRecapAway } from "../return-recap-api";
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
  let closing = $state(false);
  let refused = $state("");

  async function putAway(): Promise<void> {
    closing = true;
    refused = "";
    try {
      await putRecapAway(standing.instanceId, standing.line);
    } catch (error) {
      refused = failureWords(error);
    } finally {
      closing = false;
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
    <h2 class="m-0 min-w-0 flex-auto truncate type-label text-tx" id={titleId}>
      {returnRecapWords.noteKind}
    </h2>
    <Button
      aria-label={commonWords.close}
      disabled={closing}
      icon={IconClose}
      onclick={putAway}
      size="icon-sm"
      variant="ghost"
    />
  </div>
  <RowFault reason={refused} />
  <!-- The scroller reaches the card's foot, and a step past its records on
       the other sides, so a pressed row's ground, a button's ring and a
       finger's area stand inside it and never make it scroll or get cut. -->
  <RecapRecords
    class="kit-edge-fade-block -mx-space-2 -mt-space-1 -mb-space-3 min-h-0 overflow-y-auto overscroll-contain px-space-2 pt-space-1 pb-space-3"
    instanceId={standing.instanceId}
    recap={standing.recap}
    waits={{ rows: waits, onopen, faultOf }}
  />
</section>
