<script lang="ts">
  /**
   * A PowerPoint deck, one slide at a time (@silurus/ooxml's
   * PptxPresentation, drawn on canvas to the room under the card's facts,
   * whole): under it the
   * switcher, Previous and Next round the slide's place ("Slide 3 of 12",
   * in figures that hold their width), the arrow keys stepping too; a slide
   * left out of the slideshow says Hidden there. At the foot, its speaker
   * notes, folded until opened, kept open from slide to slide.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { PptxPresentation } from "@silurus/ooxml/pptx";
  import { on } from "svelte/events";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { IconChevronLeft, IconChevronRight } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";

  let {
    bytes,
    onfail,
  }: {
    bytes: ArrayBuffer;
    onfail: (why: string) => void;
  } = $props();

  let deck = $state<PptxPresentation | null>(null);
  let slide = $state(0);
  /** The room the slide stands in, inside the region's padding. */
  let room = $state({ width: 0, height: 0 });
  let canvas = $state<HTMLCanvasElement>();
  let notesOpen = $state(false);

  const slides = $derived(deck?.slideCount ?? 0);
  const hidden = $derived(deck ? deck.isHidden(slide) : false);
  const notes = $derived(deck?.getNotes(slide)?.trim() ?? "");
  const ratio = $derived(deck ? deck.slideHeight / deck.slideWidth : 9 / 16);
  /** The slide's width: the room's, or less where the room is too short for the whole slide. */
  const width = $derived(Math.floor(Math.min(room.width, room.height / ratio)));

  $effect(() => {
    let open: PptxPresentation | null = null;
    let live = true;
    PptxPresentation.load(bytes.slice(0)).then(
      (loaded) => {
        if (live) {
          open = loaded;
          deck = loaded;
          slide = 0;
        } else {
          loaded.destroy();
        }
      },
      (error: unknown) => {
        if (live) {
          onfail(failureWords(error));
        }
      }
    );
    return () => {
      live = false;
      deck = null;
      open?.destroy();
    };
  });

  $effect(() => {
    if (!(deck && canvas && width > 0)) {
      return;
    }
    deck
      .renderSlide(canvas, slide, { width, dpr: window.devicePixelRatio })
      .catch((error: unknown) => onfail(failureWords(error)));
  });

  let previous = $state<HTMLElement | null>(null);
  let next = $state<HTMLElement | null>(null);

  /**
   * One slide on or back. A step button that the step leaves with nothing
   * further to step to goes disabled, and a disabled button drops the focus
   * to the page, where the arrow keys reach no deck: the focus goes to the
   * other step button first, so the keys go on stepping.
   */
  const step = (by: number) => {
    slide = Math.min(Math.max(slide + by, 0), Math.max(slides - 1, 0));
    const focused = document.activeElement;
    if (slide >= slides - 1 && focused === next) {
      previous?.focus();
    } else if (slide === 0 && focused === previous) {
      next?.focus();
    }
  };

  const keys = (event: KeyboardEvent) => {
    if (event.key === "ArrowRight" || event.key === "PageDown") {
      event.preventDefault();
      step(1);
    } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      step(-1);
    }
  };
</script>

<!-- The arrow keys step the slides while the focus is anywhere in the
     deck: on its switcher, or on the slide's scroller. -->
<section
  aria-label={fileCardWords.slideOf(slide + 1, slides)}
  class="flex min-h-0 flex-1 flex-col"
  data-slot="deck-view"
  {@attach (node) => on(node, "keydown", keys)}
>
  <div class="flex min-h-0 flex-1 p-space-5">
    <div
      class="flex min-h-0 min-w-0 flex-1 items-center justify-center"
      {@attach frameSize(
        (node: HTMLElement) => ({
          width: node.clientWidth,
          height: node.clientHeight,
        }),
        (next) => {
          room = next;
        }
      )}
    >
      <canvas
        bind:this={canvas}
        class={[
          "block aspect-(--slide-ratio) w-(--slide-width) rounded-sm bg-surface-raised ring-1 ring-border-hairline",
          hidden && "opacity-50",
        ]}
        aria-label={fileCardWords.slideOf(slide + 1, slides)}
        data-slot="slide"
        role="img"
        style:--slide-ratio={1 / ratio}
        style:--slide-width="{width}px"
      ></canvas>
    </div>
  </div>
  <div
    class="flex flex-none items-center gap-space-2 border-t border-border-hairline bg-surface-raised px-space-3 py-space-2"
    data-slot="slide-switcher"
  >
    <Button
      bind:ref={previous}
      aria-label={fileCardWords.previousSlide}
      disabled={slide === 0}
      onclick={() => step(-1)}
      size="icon-sm"
      variant="ghost"><IconChevronLeft aria-hidden="true" /></Button
    >
    <span class="type-label num text-ink-strong" data-slot="slide-at"
      >{slides > 0 ? fileCardWords.slideOf(slide + 1, slides) : ""}</span
    >
    <Button
      bind:ref={next}
      aria-label={fileCardWords.nextSlide}
      disabled={slide >= slides - 1}
      onclick={() => step(1)}
      size="icon-sm"
      variant="ghost"><IconChevronRight aria-hidden="true" /></Button
    >
    {#if hidden}
      <Badge data-slot="hidden" kind="meta">{fileCardWords.hidden}</Badge>
    {/if}
  </div>
  <Collapsible.Root bind:open={notesOpen}>
    <div
      class="flex-none border-t border-border-hairline bg-surface-raised px-space-3 py-space-1"
      data-slot="notes"
    >
      <Collapsible.Trigger class="group w-full" look="fold">
        <IconChevronRight
          aria-hidden="true"
          class="size-icon-sm flex-none transition-[transform] duration-(--duration-control) ease-out group-state-open:transform-(--chev-turn)"
          style="--chev-turn: rotate(90deg)"
        />
        <span>{fileCardWords.notes}</span>
      </Collapsible.Trigger>
      <Collapsible.Content fade reveal>
        <p
          class={[
            "m-0 max-h-40 max-w-measure overflow-y-auto px-space-2 pt-space-1 pb-space-3 type-body whitespace-pre-wrap",
            notes ? "text-ink-strong" : "text-ink-muted",
          ]}
          data-slot="notes-text"
        >
          {notes || fileCardWords.noNotes}
        </p>
      </Collapsible.Content>
    </div>
  </Collapsible.Root>
</section>
