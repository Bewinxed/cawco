<script lang="ts">
  /**
   * The note this session left the person while they were away (core
   * away-note.ts, hub away-notes.ts), a card grown out of the composer on
   * its stack (composer-stack.svelte.ts) from their return until they put
   * it away or write to the session. The session's own words, whole: its
   * `cawco:` links drawn as their chips. Its title, and its Close at the
   * end. The stack's card is its ground; it draws none of its own. As tall
   * as the person sized it by its top edge (StackCard), never under its
   * title and three lines of the note.
   */
  import type { AwayNote } from "@cawco/core/away-note";
  import { awayNoteWords } from "@cawco/core/words/away-note";
  import { commonWords } from "@cawco/core/words/common";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { IconClose } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { putAwayNoteAway } from "../away-note-api";
  import Markdown from "../Markdown.svelte";
  import RowFault from "../RowFault.svelte";
  import { scrollerFloor, stackHold } from "./composer-stack.svelte";

  let {
    note,
    shown = true,
  }: {
    note: AwayNote;
    /** Its parts are up: the card stands whole in front. Behind, they fade under the small form that names it. */
    shown?: boolean;
  } = $props();

  const titleId = $props.id();

  /** The lines of the note that always show. */
  const LINES = 3;
  /** Its card on the composer's stack: the height the person gave it, and its least, told back. */
  const hold = stackHold();
  let card = $state<HTMLElement | null>(null);
  let scroller = $state<HTMLElement | null>(null);
  // Its least: its title, a fault, and its first lines, measured as it or
  // the note changes.
  $effect(() => {
    const [held, node, words] = [hold, card, scroller];
    if (!(held && node && words)) {
      return;
    }
    const measure = () => {
      const style = getComputedStyle(words);
      const line =
        Number.parseFloat(
          getComputedStyle(words.querySelector("p") ?? words).lineHeight
        ) || 0;
      held.floor = scrollerFloor(
        node,
        words,
        Number.parseFloat(style.paddingTop) +
          Number.parseFloat(style.paddingBottom) +
          LINES * line
      );
    };
    measure();
    const sizes = frameObserver(measure);
    sizes.observe(node);
    sizes.observe(words);
    if (words.firstElementChild) {
      sizes.observe(words.firstElementChild);
    }
    return () => sizes.disconnect();
  });
  let closing = $state(false);
  let refused = $state("");

  async function putAway(): Promise<void> {
    closing = true;
    refused = "";
    try {
      await putAwayNoteAway(note);
    } catch (error) {
      refused = failureWords(error);
    } finally {
      closing = false;
    }
  }
</script>

<section
  class={[
    "flex stack-held-recap-room flex-col transition-fade-slide",
    !shown && "opacity-0 motion-safe:translate-y-2",
  ]}
  style:--stack-h={hold?.height}
  bind:this={card}
  aria-labelledby={titleId}
  data-away-note={note.instanceId}
>
  <!-- Close stands one step in from the card's top and trailing edges alike,
       the title on its centre line, matching the other composer cards. -->
  <header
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
    bind:this={scroller}
    class="kit-edge-fade-block fade-len-2 no-scrollbar min-h-0 flex-auto overflow-y-auto overscroll-contain touch-pan-y px-inset pt-inside fold-room-inset"
  >
    <Markdown source={note.note} />
  </div>
</section>
