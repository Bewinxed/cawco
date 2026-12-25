<script lang="ts">
  /**
   * The note this session left the person while they were away (core
   * away-note.ts, hub away-notes.ts), a card grown out of the composer on
   * its stack (composer-stack.svelte.ts) from their return until they put
   * it away or write to the session. The session's own words, whole: its
   * `cawco:` links drawn as their chips. Its title, and its Close at the
   * end. The stack's card is its ground; it draws none of its own. A note
   * longer than its room folds under its last whole line there and scrolls
   * (stack-floors.ts `foldOf`); or it is as tall as the person sized it by
   * its top edge (StackCard). Never under its title and three lines.
   */
  import type { AwayNote } from "@cawco/core/away-note";
  import { awayNoteWords } from "@cawco/core/words/away-note";
  import { commonWords } from "@cawco/core/words/common";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { IconClose } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { putAwayNoteAway } from "../away-note-api";
  import Markdown from "../Markdown.svelte";
  import RowFault from "../RowFault.svelte";
  import {
    keepScroller,
    partsShown,
    type StackShown,
    stackHold,
  } from "./composer-stack.svelte";

  let {
    note,
    shown = true,
  }: {
    note: AwayNote;
    /** Its parts are up: the card stands whole in front. Behind, they fade under the small form that names it. */
    shown?: StackShown;
  } = $props();

  const titleId = $props.id();

  /** Its card on the composer's stack: the height the person gave it, and its least, told back. */
  const hold = stackHold();
  let card = $state<HTMLElement | null>(null);
  // Its least, its title, a fault, and its first lines (stack-floors.ts
  // `FLOORS.note`), and where it folds.
  $effect(() => (hold && card ? keepScroller(hold, card, "note") : undefined));
  let closing = $state(false);
  let refused = $state("");

  /** Whether the hub took it; refused, the card says why. */
  async function putAway(): Promise<boolean> {
    closing = true;
    refused = "";
    try {
      await putAwayNoteAway(note);
      return true;
    } catch (error) {
      refused = failureWords(error);
      return false;
    } finally {
      closing = false;
    }
  }
  // A hand that pulls the card down puts it away as Close does.
  $effect(() => {
    if (hold) {
      hold.putAway = putAway;
    }
  });
</script>

<section
  class={[
    "flex stack-held-recap-room flex-col transition-fade-slide",
    partsShown(shown),
  ]}
  style:--stack-h={hold?.height}
  style:--stack-floor={hold?.floorLength}
  style:--stack-fold={hold?.foldLength}
  data-floor-of="note"
  bind:this={card}
  aria-labelledby={titleId}
  data-away-note={note.instanceId}
>
  <!-- As tall as its room, which its fold is read against (stack-floors.ts `foldOf`). -->
  <div
    data-fold-room
    aria-hidden="true"
    class="pointer-events-none invisible absolute top-0 h-recap-room"
  ></div>
  <!-- Close stands one step in from the card's top and trailing edges alike,
       the title on its centre line, matching the other composer cards. -->
  <header
    data-sheet-grip
    class="flex flex-none items-center gap-items pt-items pb-inside ps-inset pe-items"
  >
    <h2 class="m-0 min-w-0 flex-auto truncate type-title text-tx" id={titleId}>
      {awayNoteWords.title}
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
    <div class="px-inset pb-items">
      <RowFault reason={refused} />
    </div>
  {/if}
  <!-- The scroller runs edge-to-edge inside the panel, padded on the card's
       text edge, and a step under the header's, so chips and focus rings
       stand inside it cleanly.
       `no-scrollbar` keeps it from stacking an OS scrollbar inside the
       transcript's own scroller; `kit-edge-fade-block` signals overflow, a
       step long (`fade-len-2`). -->
  <div
    data-floor="scroller"
    class="kit-edge-fade-block fade-len-2 no-scrollbar min-h-0 flex-auto overflow-y-auto touch-pan-y px-inset pt-inside fold-room-inset"
  >
    <Markdown source={note.note} />
  </div>
</section>
