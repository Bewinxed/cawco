<script lang="ts">
  import type { OfficeSlideLine } from "@cawco/core/file-viewer";
  /**
   * A PowerPoint deck, one slide at a time (@silurus/ooxml's
   * PptxPresentation, drawn on canvas), the slide whole on the card's
   * ground between the head's room and the foot's (`--side-room` each, the
   * card's glass head over its top). Its controls float as glass over the
   * ground's leading foot (DESIGN.md, The Title Bars Follow Liquid Glass
   * Rule), never a bar across it: one capsule steps the slides, Previous
   * and Next round the slide's place ("Slide 3 of 12", in figures that hold
   * their width), the arrow keys stepping too, a slide left out of the
   * slideshow saying Hidden beside its place; the other holds Speaker
   * notes, and, handed `onEdit`, Edit text.
   *
   * Each opens a card risen over the slide just above the glass (as a
   * drawing's map rises over it, DesignGraph), one at a time, kept open
   * from slide to slide: the slide's notes, or its own lines as the store
   * reads them (`readSlideText`: Paper's reading, which the edit finds them
   * by), each a field that saves its words (SlideLineField); the slide's
   * canvas is left as drawn. A saved line comes back as the deck drawn
   * again, on the same slide with the card still open ({@link FilePlace}).
   * Escape puts the card away.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { PptxPresentation } from "@silurus/ooxml/pptx";
  import { untrack } from "svelte";
  import { on } from "svelte/events";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { rise as riseSurface } from "#lib/components/ui/elevated/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import {
    IconArtifactPage,
    IconChevronLeft,
    IconChevronRight,
    IconPen,
  } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { rise } from "#lib/platform/motion/curves.svelte.js";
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
  /** The card risen over the slide: its notes, its lines to edit, or none. */
  const opensOn = (): "notes" | "text" | null => {
    if (start.editing) {
      return "text";
    }
    return start.notes ? "notes" : null;
  };
  let rising = $state(opensOn());
  const editing = $derived(rising === "text");
  /** Its lines can be edited: the store edits them, and reads them out. */
  const editor = $derived(onEdit && readSlideText ? onEdit : null);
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
    place.notes = rising === "notes";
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

  /**
   * One slide on or back, never past the first or the last. A step button
   * with nothing further to step to says so (`aria-disabled`) and keeps
   * the focus, so the arrow keys go on stepping from it.
   */
  const step = (by: number) => {
    slide = Math.min(Math.max(slide + by, 0), Math.max(slides - 1, 0));
  };

  /** The risen card `which` on, or put away when it is the one standing. */
  const toggle = (which: "notes" | "text") => {
    rising = rising === which ? null : which;
  };

  /** Its step on the surface ladder (ui/elevated). */
  const surfaceLevel = riseSurface("panel");

  const keys = (event: KeyboardEvent) => {
    // A key pressed in a field is the field's: its caret moves.
    if (
      event.target instanceof HTMLElement &&
      event.target.closest("input, textarea, [contenteditable='true']")
    ) {
      return;
    }
    if (event.key === "Escape" && rising) {
      event.preventDefault();
      event.stopPropagation();
      rising = null;
    } else if (event.key === "ArrowRight" || event.key === "PageDown") {
      event.preventDefault();
      step(1);
    } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      step(-1);
    }
  };
</script>

<!-- The arrow keys step the slides while the focus is anywhere in the
     deck: on its glass, or in the risen card. -->
<section
  aria-label={fileCardWords.slideOf(slide + 1, slides)}
  class="relative flex min-h-0 flex-1 flex-col"
  data-slot="deck-view"
  {@attach (node) => on(node, "keydown", keys)}
>
  <!-- The slide stands whole between the head's room and the foot's, so
       neither glass ever covers it. -->
  <div class="flex min-h-0 flex-1 px-space-4 py-(--side-room)">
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
          "block aspect-(--slide-ratio) w-(--slide-width) rounded-sm bg-bg ring-1 ring-image-edge",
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
  {#if rising}
    <!-- The card risen over the slide, a step clear of the glass's top. -->
    <section
      style:--surface-level={surfaceLevel}
      aria-label={rising === "notes"
        ? fileCardWords.notes
        : fileCardWords.slideText}
      class={[
        floatingSurface({ motion: "pop" }),
        "absolute inset-x-space-2 bottom-(--side-room) z-2 flex max-h-1/2 max-w-measure min-h-0 flex-col overflow-hidden p-0",
      ]}
      data-slot={rising === "notes" ? "notes" : "slide-text"}
      id="deck-rising"
      in:rise={"--duration-slow"}
      out:rise={"--duration-base"}
    >
      {#if rising === "notes" && notes}
        <p
          class="m-0 min-h-0 overflow-y-auto p-space-3 type-body whitespace-pre-wrap text-tx"
          data-slot="notes-text"
        >
          {notes}
        </p>
      {:else if rising === "notes"}
        <div class="p-space-3" data-slot="notes-text">
          <EmptyState
            icon={IconArtifactPage}
            inline
            title={fileCardWords.noNotes}
          />
        </div>
      {:else if linesUnread}
        <p class="m-0 p-space-3 type-meta text-danger">{linesUnread}</p>
      {:else if lines && shown.length === 0}
        <div class="p-space-3">
          <EmptyState icon={IconPen} inline title={fileCardWords.noText} />
        </div>
      {:else if lines && editor}
        {@const edits = editor}
        <fieldset
          class="m-0 flex min-h-0 min-w-0 flex-col gap-space-3 overflow-y-auto border-0 p-space-3"
        >
          <legend class="sr-only">{fileCardWords.slideText}</legend>
          {#each shown as group (`${slide}:${group.shape}`)}
            <section class="flex flex-col gap-space-1">
              {#if group.name}
                <h3 class="m-0 type-meta text-tx-2">{group.name}</h3>
              {/if}
              <ul class="m-0 flex list-none flex-col gap-space-2 p-0">
                {#each group.lines as line (`${slide}:${line.shape}:${line.paragraph}:${line.text}`)}
                  <SlideLineField
                    label={group.name || fileCardWords.slideText}
                    {line}
                    onEdit={edits}
                    {slide}
                  />
                {/each}
              </ul>
            </section>
          {/each}
        </fieldset>
      {/if}
    </section>
  {/if}
  <!-- The deck's glass over the ground's leading foot, as the head's glass
       stands in its room (the same inset), each group one capsule. -->
  <div
    class="absolute start-space-2 bottom-space-2 z-2 flex flex-wrap items-center gap-space-2"
    data-slot="deck-tools"
  >
    <BarGlass flare="end" form="group">
      <BarItem
        aria-disabled={slide === 0 || undefined}
        data-slot="previous-slide"
        icon={IconChevronLeft}
        label={fileCardWords.previousSlide}
        onclick={() => step(-1)}
      />
      <span
        class="flex-none px-space-1 type-meta num whitespace-nowrap text-tx"
        data-slot="slide-at"
        >{slides > 0
          ? fileCardWords.slideOf(slide + 1, slides)
          : ""}{#if hidden}<span class="text-tx-2" data-slot="hidden">
            · {fileCardWords.hidden}</span
          >{/if}</span
      >
      <BarItem
        aria-disabled={slide >= slides - 1 || undefined}
        data-slot="next-slide"
        icon={IconChevronRight}
        label={fileCardWords.nextSlide}
        onclick={() => step(1)}
      />
    </BarGlass>
    <BarGlass flare="end" form="group">
      <BarItem
        aria-controls={rising === "notes" ? "deck-rising" : undefined}
        data-slot="notes-toggle"
        icon={IconArtifactPage}
        label={fileCardWords.notes}
        onclick={() => toggle("notes")}
        pressed={rising === "notes"}
      />
      {#if editor}
        <BarItem
          aria-controls={editing ? "deck-rising" : undefined}
          data-slot="edit-text"
          icon={IconPen}
          label={fileCardWords.editText}
          onclick={() => toggle("text")}
          pressed={editing}
        />
      {/if}
    </BarGlass>
  </div>
</section>
