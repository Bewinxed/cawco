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
    !!recap.reply;
</script>

<script lang="ts">
  /**
   * What happened in this session while the person was away (core
   * `StandingRecap`, hub return-recap.ts), standing over the composer from
   * their return until they put it away or write to the session. It catches
   * them up by itself (RecapRecords): what waits on them, where the
   * session left off, and what it did. Its title, and its Close at the end.
   */
  import type { StandingRecap } from "@cawco/core/return-recap";
  import { commonWords } from "@cawco/core/words/common";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { IconClose } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import RowFault from "../RowFault.svelte";
  import { putRecapAway } from "../return-recap-api";
  import RecapRecords from "./RecapRecords.svelte";
  import { recapFold } from "./recap-fold";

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
    class: "flex max-h-recap-room flex-col overflow-clip p-0",
  })}
  aria-labelledby={titleId}
  data-return-recap={standing.instanceId}
  {@attach recapFold}
>
  <!-- The room the card has, measured: it folds under the last whole row in it (recap-fold.ts). -->
  <div
    aria-hidden="true"
    class="pointer-events-none invisible absolute start-0 top-0 h-recap-room w-0"
    data-recap-room
  ></div>
  <!-- Close stands one step in from the card's top and trailing edges alike,
       the title on its centre line, matching the other composer cards. -->
  <header
    class="flex flex-none items-center gap-space-2 py-space-2 ps-space-4 pe-space-2"
  >
    <h2 class="m-0 min-w-0 flex-auto truncate type-title text-tx" id={titleId}>
      {returnRecapWords.noteKind}
    </h2>
    <BarGlass form="group">
      <BarItem
        icon={IconClose}
        label={commonWords.close}
        onclick={putAway}
        props={{ disabled: closing }}
      />
    </BarGlass>
  </header>
  {#if refused}
    <div class="px-space-4 pb-space-2">
      <RowFault reason={refused} />
    </div>
  {/if}
  <!-- The scroller runs edge-to-edge inside the panel, padded on the card's
       text edge so hover pills and focus rings stand inside it cleanly.
       `no-scrollbar` keeps it from stacking an OS scrollbar inside the
       transcript's own scroller; `kit-edge-fade-block` signals overflow,
       a step long (`fade-len-space-2`), so the last whole row over the fold
       reads whole. -->
  <RecapRecords
    class="kit-edge-fade-block fade-len-space-2 no-scrollbar min-h-0 flex-auto overflow-y-auto overscroll-contain touch-pan-y px-space-4 pb-space-4"
    instanceId={standing.instanceId}
    recap={standing.recap}
    waits={{ rows: waits, onopen, faultOf }}
  />
</section>
