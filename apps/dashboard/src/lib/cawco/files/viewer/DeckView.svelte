<script lang="ts">
  import type { OfficeSlideLine } from "@cawco/core/file-viewer";
  /**
   * A PowerPoint deck, one slide at a time (@silurus/ooxml's
   * PptxPresentation, drawn on canvas to the room under the card's facts,
   * whole): under it the
   * switcher, Previous and Next round the slide's place ("Slide 3 of 12",
   * in figures that hold their width), the arrow keys stepping too; a slide
   * left out of the slideshow says Hidden there. At the foot, its speaker
   * notes, folded until opened, kept open from slide to slide.
   *
   * Handed `onEdit`, the switcher ends in Edit text, which opens a band
   * under it listing the slide's own lines as the store reads them
   * (`readSlideText`: Paper's reading, which the edit finds them by), each a field
   * that saves its words (SlideLineField); the slide's canvas is left as
   * drawn. A saved line comes back as the deck drawn again, on the same
   * slide with the band still open ({@link FilePlace}).
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { PptxPresentation } from "@silurus/ooxml/pptx";
  import { untrack } from "svelte";
  import { on } from "svelte/events";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { Toggle } from "#lib/components/ui/toggle/index.js";
  import { IconChevronLeft, IconChevronRight } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import type { FilePlace, OnOfficeEdit, ReadSlideText } from "./file-viewer";
  import SlideLineField from "./SlideLineField.svelte";

  let {
    bytes,
    onfail,
    onEdit,
    readSlideText,
    place = $bindable({}),
  }: {
    bytes: ArrayBuffer;
    onfail: (why: string) => void;
    /** Saves a line of a slide's text; none, and the deck only reads. */
    onEdit?: OnOfficeEdit;
    /** The deck's editable lines, read when Edit text first opens. */
    readSlideText?: ReadSlideText;
    /** The slide and bands it opens on, kept as the person moves. */
    place?: FilePlace;
  } = $props();

  /** Where the person stood when the deck was last drawn: it opens there. */
  const start = untrack(() => ({
    slide: place.slide ?? 0,
    notes: place.notes ?? false,
    editing: Boolean(onEdit && readSlideText) && (place.editing ?? false),
  }));

  let deck = $state<PptxPresentation | null>(null);
  let slide = $state(start.slide);
  /** The room the slide stands in, inside the region's padding. */
  let room = $state({ width: 0, height: 0 });
  let canvas = $state<HTMLCanvasElement>();
  let notesOpen = $state(start.notes);
  let editing = $state(start.editing);
  /** Each slide's editable lines, read once the band first opens. */
  let lines = $state<OfficeSlideLine[][] | null>(null);
  let linesUnread = $state<string | null>(null);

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
          slide = Math.min(
            Math.max(start.slide, 0),
            Math.max(loaded.slideCount - 1, 0)
          );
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

  $effect(() => {
    place.slide = slide;
    place.notes = notesOpen;
    place.editing = editing;
  });

  $effect(() => {
    if (!(editing && readSlideText) || lines || linesUnread) {
      return;
    }
    let live = true;
    readSlideText().then(
      (read) => {
        if (live) {
          lines = read;
        }
      },
      (error: unknown) => {
        if (live) {
          linesUnread = failureWords(error);
        }
      }
    );
    return () => {
      live = false;
    };
  });

  /** The slide's lines by their shape, each shape's name over its lines. */
  const shown = $derived.by(() => {
    const groups: { shape: number; name: string; lines: OfficeSlideLine[] }[] =
      [];
    for (const line of lines?.[slide] ?? []) {
      const last = groups.at(-1);
      if (last?.shape === line.shape) {
        last.lines.push(line);
      } else {
        groups.push({ shape: line.shape, name: line.name, lines: [line] });
      }
    }
    return groups;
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
    // A key pressed in a field is the field's: its caret moves.
    if (
      event.target instanceof HTMLElement &&
      event.target.closest("input, textarea, [contenteditable='true']")
    ) {
      return;
    }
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
    {#if onEdit && readSlideText}
      <Toggle
        aria-controls="deck-slide-text"
        class="ms-auto"
        data-slot="edit-text"
        bind:pressed={editing}
        size="sm">{fileCardWords.editText}</Toggle
      >
    {/if}
  </div>
  {#if onEdit && readSlideText && editing}
    <div
      class="flex-none border-t border-border-hairline bg-surface-raised"
      data-slot="slide-text"
      id="deck-slide-text"
    >
      {#if linesUnread}
        <p class="m-0 px-space-4 py-space-3 type-meta text-error-11">
          {linesUnread}
        </p>
      {:else if lines && shown.length === 0}
        <p class="m-0 px-space-4 py-space-3 type-meta text-ink-muted">
          {fileCardWords.noText}
        </p>
      {:else if lines}
        <fieldset
          class="m-0 flex max-h-60 min-w-0 flex-col gap-space-3 overflow-y-auto border-0 px-space-4 py-space-3"
        >
          <legend class="sr-only">{fileCardWords.slideText}</legend>
          {#each shown as group (`${slide}:${group.shape}`)}
            <section class="flex flex-col gap-space-1">
              {#if group.name}
                <h3 class="m-0 type-meta text-ink-muted">{group.name}</h3>
              {/if}
              <ul class="m-0 flex list-none flex-col gap-space-2 p-0">
                {#each group.lines as line (`${slide}:${line.shape}:${line.paragraph}:${line.text}`)}
                  <SlideLineField
                    label={group.name || fileCardWords.slideText}
                    {line}
                    {onEdit}
                    {slide}
                  />
                {/each}
              </ul>
            </section>
          {/each}
        </fieldset>
      {/if}
    </div>
  {/if}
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
