<script lang="ts">
  /**
   * A PowerPoint deck, one slide at a time (@silurus/ooxml's
   * PptxPresentation, read and drawn in a worker of its own), the slide
   * whole between the viewer's floating head (`--side-room`) and the glass
   * at its foot. One capsule steps the slides, Previous and Next round the
   * slide's place, the arrow keys stepping too, a slide left out of the
   * slideshow saying Hidden beside its place; the other holds Speaker notes
   * and, handed `onEdit`, Edit text.
   *
   * Each opens a card risen over the slide (RisingCard), one at a time, kept
   * open from slide to slide: the slide's notes, or its own lines as the
   * store reads them, each a field that saves its words (TextLineField). A
   * saved line comes back as the deck drawn again, on the same slide with
   * the card still open. Escape puts the card away.
   */
  import type { OfficeSlideLine } from "@cawco/core/office-edit";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { PptxPresentation } from "@silurus/ooxml/pptx";
  import { untrack } from "svelte";
  import { on } from "svelte/events";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import {
    IconArtifactPage,
    IconChevronLeft,
    IconChevronRight,
    IconPen,
  } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import type { FilePlace, ReadOfficeText, SendEdit } from "./file-viewer";
  import RisingCard from "./RisingCard.svelte";
  import TextLineField from "./TextLineField.svelte";

  let {
    bytes,
    onfail,
    ondrawn,
    onEdit,
    readText,
    place = $bindable({}),
  }: {
    bytes: ArrayBuffer;
    /** It could not be drawn: why. */
    onfail: (error: unknown) => void;
    /** It is drawn: the skeleton it stands behind goes. */
    ondrawn: () => void;
    /** Saves a line of a slide's text; none, and the deck only reads. */
    onEdit?: SendEdit;
    /** The deck's lines an edit can change, read when Edit text first opens. */
    readText?: ReadOfficeText;
    /** The slide it opens on, and its card, kept as the person moves. */
    place?: FilePlace;
  } = $props();

  /** Where the person stood when the deck was last drawn: it opens there. */
  const start = untrack(() => ({
    slide: place.slide ?? 0,
    rising: place.rising ?? null,
  }));
  /** Its lines can be edited: the store edits them, and reads them out. */
  const editor = $derived(onEdit && readText ? onEdit : null);

  let deck = $state.raw<PptxPresentation | null>(null);
  let slide = $state(start.slide);
  /** The room the slide stands in. */
  let room = $state({ width: 0, height: 0 });
  let canvas = $state<HTMLCanvasElement>();
  /** The card risen over the slide: its notes, its lines to edit, or none. */
  let rising = $state(
    untrack(() => (start.rising === "text" && !editor ? null : start.rising))
  );
  const editing = $derived(rising === "text");
  /** Each slide's editable lines, read once the card first opens. */
  let lines = $state.raw<OfficeSlideLine[][] | null>(null);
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
    PptxPresentation.load(bytes.slice(0), {
      mode: "worker",
      progressiveLayout: true,
    }).then(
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
          onfail(error);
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
    const drawn = canvas;
    if (!(deck && drawn && width > 0)) {
      return;
    }
    let live = true;
    deck
      .renderSlideToBitmap(slide, { width, dpr: window.devicePixelRatio })
      .then(
        (bitmap) => {
          if (live) {
            drawn.width = bitmap.width;
            drawn.height = bitmap.height;
            drawn.getContext("bitmaprenderer")?.transferFromImageBitmap(bitmap);
            ondrawn();
          } else {
            bitmap.close();
          }
        },
        (error: unknown) => {
          if (live) {
            onfail(error);
          }
        }
      );
    return () => {
      live = false;
    };
  });

  $effect(() => {
    place.slide = slide;
    place.rising = rising;
  });

  $effect(() => {
    if (!(editing && readText) || untrack(() => lines || linesUnread)) {
      return;
    }
    let live = true;
    readText().then(
      (read) => {
        if (live && read.kind === "deck") {
          lines = read.slides;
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

  const keys = (event: KeyboardEvent) => {
    // A key pressed in a field is the field's: its caret moves.
    if (
      event.defaultPrevented ||
      (event.target instanceof HTMLElement &&
        event.target.closest("input, textarea, [contenteditable='true']") &&
        event.key !== "Escape")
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
  <div class="flex min-h-0 flex-1 px-inset pt-side-room pb-bar-band">
    <div
      class={[
        "flex min-h-0 min-w-0 flex-1 justify-center",
        // Under the card its foot is covered: the slide keeps to the top.
        rising ? "items-start" : "items-center",
      ]}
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
          "block aspect-(--slide-ratio) w-file-page rounded-xs ring-1 ring-image-edge",
          hidden && "opacity-50",
        ]}
        aria-label={fileCardWords.slideOf(slide + 1, slides)}
        data-slot="slide"
        role="img"
        style:--slide-ratio={1 / ratio}
        style:--file-page-width="{width}px"
      ></canvas>
    </div>
  </div>
  {#if rising}
    <RisingCard
      id="deck-rising"
      label={rising === "notes" ? fileCardWords.notes : fileCardWords.slideText}
    >
      {#if rising === "notes"}
        {#if notes}
          <p
            class="m-0 type-body whitespace-pre-wrap wrap-anywhere text-tx"
            data-slot="notes-text"
          >
            {notes}
          </p>
        {:else}
          <EmptyState
            icon={IconArtifactPage}
            inline
            title={fileCardWords.noNotes}
          />
        {/if}
      {:else if linesUnread}
        <p class="m-0 type-meta text-danger" role="alert">{linesUnread}</p>
      {:else if !lines}
        <p class="m-0 flex items-center gap-items type-meta text-tx-2">
          <Spinner aria-hidden="true" />{fileCardWords.readingText}
        </p>
      {:else if shown.length === 0}
        <EmptyState icon={IconPen} inline title={fileCardWords.noText} />
      {:else if editor}
        {const send = $derived(editor)}
        <div class="flex flex-col gap-groups">
          {#each shown as group (`${slide}:${group.shape}`)}
            <section class="flex flex-col gap-items">
              {#if group.name}
                <h3 class="m-0 type-meta text-tx-2">{group.name}</h3>
              {/if}
              <ul class="m-0 flex list-none flex-col gap-items p-0">
                {#each group.lines as line (`${slide}:${line.shape}:${line.paragraph}:${line.text}`)}
                  <li>
                    <TextLineField
                      edit={(next) => ({
                        kind: "pptx-text",
                        slide,
                        shape: line.shape,
                        paragraph: line.paragraph,
                        was: line.text,
                        text: next,
                      })}
                      label={group.name || fileCardWords.slideText}
                      onEdit={send}
                      ontyping={(by) => {
                        place.typing = (place.typing ?? 0) + by;
                      }}
                      text={line.text}
                    />
                  </li>
                {/each}
              </ul>
            </section>
          {/each}
        </div>
      {/if}
    </RisingCard>
  {/if}
  <!-- The deck's glass over the ground's leading foot, as the head's glass
       stands in its room (the same inset), each group one capsule. -->
  <div
    class="absolute start-items bottom-items z-2 flex flex-wrap items-center gap-items"
    data-slot="deck-tools"
  >
    <BarGlass form="group">
      <BarItem
        aria-disabled={slide === 0 || undefined}
        data-slot="previous-slide"
        icon={IconChevronLeft}
        label={fileCardWords.previousSlide}
        onclick={() => step(-1)}
      />
      <span
        class="flex flex-none gap-items self-center px-inside type-meta num whitespace-nowrap text-tx"
        data-slot="slide-at"
        >{#if slides > 0}<span>{fileCardWords.slideOf(slide + 1, slides)}</span
          >{/if}{#if hidden}<span class="text-tx-2" data-slot="hidden"
            >{fileCardWords.hidden}</span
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
    <BarGlass form="group">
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
