<script lang="ts">
  /**
   * A session's artifacts as a masonry of their thumbnails (owner: "the
   * artifacts should have a thumbnail and be a masonry or thumbnail view").
   * Each card is the picture the hub keeps of it (a page's or preview's
   * capture as the pane took it, in the reader's scheme; a canvas's own
   * picture), at its own shape, a tall page held to 3:4 from its top; under
   * it the kind's glyph (ArtifactMenu's), the name giving way first, and a
   * meta line of its age and its promoted commit. One with no picture yet,
   * or whose picture didn't load, stands as its kind's glyph in the well at
   * the pane's 16:10. A search that matched the words on its page shows
   * them under the name, the hit marked as the finder marks it.
   *
   * As many columns as the region holds at `--card-min`, each card going to
   * the column whose foot stands highest, in order, so newest-first reads
   * across the top: one grid of 1px rows, each card spanning its own height
   * and the column gap, packed dense, in list order in the DOM. Every card's shape is
   * known before its picture loads (the hub keeps each picture's size), so
   * nothing moves as they arrive.
   * The one on show wears the list's selection pill (highlight, its grid
   * axis). One waiting on the person (core artifact-needs.ts, the hub's
   * `pending`) wears the needs-you status dot on its picture's top-right
   * corner, the picture cut away round it (DESIGN.md, Status dot), echoing
   * three loops on the list's beat and then still, and says why first on
   * its meta line ("1d · 3 of 9").
   *
   * Or, as the person picks in the Artifacts head (files.svelte.ts
   * `artifactsView`), one row each in the attachments' own shape (FilesList):
   * the kind's glyph in the lead column, the name over what waits on the
   * person and its promoted commit, its age at the trailing edge. A row is
   * the same button its card is, so a switch moves each from its card's place
   * to its row's (reflow, `data-flip`), and a press opens it as the card's
   * does.
   *
   * From the keyboard the cards are one Tab stop with the arrows inside
   * (owner: "Arrow keys inside, one Tab stop: Tab lands on the list once.
   * Up and Down move through the list view, and all four arrows move
   * through thumbnails. Enter opens."; W3C APG, Developing a Keyboard
   * Interface: "the tab and shift + tab keys move focus from one UI
   * component to another while other keys, primarily the arrow keys, move
   * focus inside of components"). They are a single-select listbox of
   * options (APG, Listbox Pattern), the one on show the selected one, with
   * a roving tabindex: Tab enters on the card on show, or the first with
   * none ("If an option is selected before the listbox receives focus,
   * focus is set on the selected option"), and on the last one the arrows
   * reached after. In the list Down and Up move one card; in thumbnails
   * Left and Right do, and Down and Up go to the card under or over it as
   * drawn (the nearest top in its column), so they follow the columns at
   * every width. Home and End go to the first and last; nothing wraps. A
   * card is still its button: Enter and Space open it as a press does.
   * The listbox itself takes no tabindex: the options are its focus, and a
   * `tabindex="-1"` on it takes them out of Tab's order in Chromium 156
   * (HeadlessChrome 156.0.8078.4: Tab from the view switch went past the
   * card holding the roving 0 to the region's "N more").
   */
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { SvelteMap } from "svelte/reactivity";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import cardBones from "#lib/components/ui/skeleton/bones/files-artifact-card.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { echoBeat } from "#lib/platform/motion/echo.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import ArtifactCardBody, { CARD_BOX, shape } from "./ArtifactCardBody.svelte";
  import type { ArtifactCard, ArtifactsView } from "./files.svelte";

  let {
    cards,
    chosen = null,
    ghosts = 0,
    view = "thumbnails",
    onpick,
  }: {
    cards: ArtifactCard[];
    /** The masonry of thumbnails, or one row each. */
    view?: ArtifactsView;
    /** The artifact on show in the session's panel. */
    chosen?: string | null;
    /** The masonry still read: this many cards wait as their captured skeleton, in the masonry's own lanes (the list's rows wait as theirs, FilesList). */
    ghosts?: number;
    onpick: (artifact: ArtifactSummary) => void;
  } = $props();

  /** A card's least width. */
  const CARD_MIN = "calc(var(--spacing) * 37)";
  /** The masonry's inset: the rows' edges, less a card's own inset. */
  const GUTTER =
    "calc((var(--spacing-space-3) - (var(--spacing-row-compact) - var(--spacing-icon-md)) / 2) - var(--spacing-space-1))";

  let box = $state<HTMLDivElement>();
  let width = $state(0);
  let cardMin = $state(1);
  let gap = $state(0);
  $effect(() => {
    if (!box) {
      return;
    }
    const styles = getComputedStyle(box);
    // In px: app.css types it as a length (@property), so it computes to
    // px however it is written.
    cardMin = Number.parseFloat(styles.getPropertyValue("--card-min")) || 1;
    gap = Number.parseFloat(styles.columnGap) || 0;
    // Its width now, so the first frame painted has its columns; a change
    // after it in the next frame (frameObserver: the cards' spans resize
    // the scroller and Files' card above it).
    const region = box;
    // Its laid-out width, unscaled by Files' entrance and unrounded.
    const read = () => {
      width = Number.parseFloat(getComputedStyle(region).inlineSize) || 0;
    };
    read();
    const seen = frameObserver(read);
    seen.observe(region);
    return () => seen.disconnect();
  });
  /** Columns: as many as hold a card at its least width, at least one. */
  const count = $derived(
    width > 0 ? Math.max(1, Math.floor((width + gap) / (cardMin + gap))) : 1
  );
  const columnWidth = $derived(
    width > 0 ? (width - gap * (count - 1)) / count : cardMin
  );
  /** Each card's height as drawn, by id; until drawn, its shape's. */
  const drawn = new SvelteMap<string, number>();
  /** A card's words under its picture, before it is drawn: one line and its meta, two more with a hit. */
  const WORDS_PX = 44;
  const WITHIN_PX = 36;
  const heightOf = (card: ArtifactCard) =>
    drawn.get(card.artifact.id) ??
    columnWidth * shape(card.artifact) +
      WORDS_PX +
      (card.within ? WITHIN_PX : 0);
  /**
   * Each card in list order, to the column whose foot stands highest, with
   * the rows it spans: drawn once, in one grid, so Tab and a screen reader
   * read them newest first across the top, as the eye does.
   */
  const placed = $derived.by(() => {
    const feet = Array.from({ length: count }, () => 0);
    return cards.map((card) => {
      const lane = feet.indexOf(Math.min(...feet));
      // Rows are 1px: a card spans its height and the gap under it, so the
      // gap between cards is the column gap, every time.
      const span = Math.ceil(heightOf(card) + gap);
      feet[lane] += span;
      return { card, lane, span };
    });
  });
  /**
   * Keeps each card's drawn height, so its span is its own: read as it is
   * drawn, and a change after it in the next frame (frameObserver).
   */
  const measured: Attachment<HTMLElement> = (node) => {
    const id = node.dataset.artifact ?? "";
    // Its laid-out border box (a card is border-box), unscaled by Files'
    // entrance and unrounded, as its span is counted in.
    const read = () => {
      // A row's height is no card's: the masonry keeps what it last drew.
      // Read untracked: a switch keeps the card's attachment as it is.
      if (untrack(() => view) === "list") {
        return;
      }
      const height = Number.parseFloat(getComputedStyle(node).blockSize) || 0;
      if (height > 0 && Math.abs((drawn.get(id) ?? 0) - height) > 0.5) {
        drawn.set(id, height);
      }
    };
    read();
    const seen = frameObserver(read);
    seen.observe(node);
    return () => seen.disconnect();
  };

  /* ── The keys ───────────────────────────────────────────────────── */
  /** The card the arrows last reached, while it is listed. */
  let reached = $state<string | null>(null);
  /** The one Tab stop: the card the arrows reached, else the one on show, else the first. */
  const stop = $derived.by(() => {
    const listed = (id: string | null) =>
      id !== null && cards.some((card) => card.artifact.id === id);
    if (listed(reached)) {
      return reached;
    }
    return listed(chosen) ? chosen : (cards[0]?.artifact.id ?? null);
  });

  /** The card under (`down`) or over `from` as drawn: the nearest edge among those whose centre stands within its width. */
  function verticalOf(
    all: HTMLElement[],
    from: HTMLElement,
    down: boolean
  ): HTMLElement | undefined {
    const rect = from.getBoundingClientRect();
    let best: HTMLElement | undefined;
    let nearest = Number.POSITIVE_INFINITY;
    for (const card of all) {
      if (card === from) {
        continue;
      }
      const r = card.getBoundingClientRect();
      const centre = r.left + r.width / 2;
      if (centre <= rect.left || centre >= rect.right) {
        continue;
      }
      const distance = down ? r.top - rect.bottom : rect.top - r.bottom;
      if (distance >= -1 && distance < nearest) {
        best = card;
        nearest = distance;
      }
    }
    return best;
  }

  /** The card a key moves to from `from`, or undefined for a key the cards don't take. */
  function targetOf(
    key: string,
    all: HTMLElement[],
    from: HTMLElement
  ): HTMLElement | undefined {
    const at = all.indexOf(from);
    const step = (by: number) =>
      all[Math.min(all.length - 1, Math.max(0, at + by))];
    const list = view === "list";
    switch (key) {
      case "Home":
        return all[0];
      case "End":
        return all.at(-1);
      case "ArrowDown":
        return list ? step(1) : (verticalOf(all, from, true) ?? from);
      case "ArrowUp":
        return list ? step(-1) : (verticalOf(all, from, false) ?? from);
      case "ArrowRight":
        return list ? undefined : step(1);
      case "ArrowLeft":
        return list ? undefined : step(-1);
      default:
        return;
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    const from =
      event.target instanceof HTMLElement
        ? event.target.closest<HTMLElement>("[data-files-card]")
        : null;
    if (!(from && box)) {
      return;
    }
    const all = [...box.querySelectorAll<HTMLElement>("[data-files-card]")];
    const to = targetOf(event.key, all, from);
    if (!to) {
      return;
    }
    event.preventDefault();
    reached = to.dataset.artifact ?? null;
    to.focus({ preventScroll: true });
    bringIntoView(to);
  }
</script>

<!-- A card's least width: a thumbnail that still reads, and a name of a
     dozen characters beside its glyph. The gutter is the rows' edges, so a
     card's picture lines up with the head's glyph. In the list, one column
     edge to edge, as the attachments' rows stand, each row's own inset
     putting its glyph in the head's lead column. -->
{#if ghosts > 0}
  <!-- The Claim Of Nothing Rule: the cards still read wait as one card's
       captured bones, a copy a lane, in the masonry's own lanes: as many
       as hold a card at `--card-min` (`count`'s rule, laid out by the grid
       itself so the server's HTML draws them). -->
  <div
    class="px-(--gutter) pb-space-6"
    style:--card-min={CARD_MIN}
    style:--gutter={GUTTER}
  >
    <SkeletonOf
      bones={cardBones}
      count={ghosts}
      grid="grid grid-cols-[repeat(auto-fill,minmax(var(--card-min),1fr))] items-start gap-space-2"
      loading
      place="files:artifact-cards"
      typical={{ count: ghosts }}
    />
  </div>
{:else}
  <div
    bind:this={box}
    class={[
      "relative grid gap-x-space-2 pb-space-6",
      view === "list"
        ? "grid-cols-1"
        : "auto-rows-line grid-flow-dense grid-cols-(--lane-tracks) items-box-start px-(--gutter)",
    ]}
    aria-label="Artifacts"
    data-files-cards
    data-files-view={view}
    {onkeydown}
    role="listbox"
    style:--card-min={CARD_MIN}
    style:--gutter={GUTTER}
    style:--lane-tracks="repeat({count}, minmax(0, 1fr))"
    {@attach highlight({
      rows: "[data-files-card]",
      selected: '[data-files-card][aria-selected="true"]',
      axis: view === "list" ? "y" : "xy",
    })}
    {@attach echoBeat()}
    {@attach reflow()}
  >
    {#each placed as { card, lane, span } (card.artifact.id)}
      {@const artifact = card.artifact}
      <!-- mark-line: the picture stands over the words; the caption is the card's mark line.
         The card: the thumbnail and its words on one surface, a space-1 inset
         so the hover ghost and the pill frame the picture; its corner the
         picture's plus that inset (The Concentric Rule). Its one column is
         `minmax(0, 1fr)`, its slot's width: nothing it holds widens it.
         The row: the attachments' row (FilesList), its glyph in the row's
         lead column. One button either way, which a switch slides (data-flip). -->
      <button
        aria-selected={artifact.id === chosen}
        class={view === "list"
          ? menuItemVariants({
              class:
                "relative flex min-h-control-lg w-full min-w-0 items-center gap-space-3 rounded-sm border-none border-current bg-transparent ps-(--lead-pad) pe-space-3 text-start text-tx select-none focus-inset",
            })
          : `select-none col-start-(--lane) row-end-(--span) border-none border-current bg-transparent text-start text-tx focus-inset ${CARD_BOX}`}
        data-artifact={artifact.id}
        data-bones-row={view === "list" || undefined}
        data-files-card
        data-flip
        data-needs-you={artifact.pending ? "" : undefined}
        style:--lane={view === "list" ? undefined : lane + 1}
        style:--span={view === "list" ? undefined : `span ${span}`}
        {@attach measured}
        onclick={() => onpick(artifact)}
        onfocus={() => {
          reached = artifact.id;
        }}
        role="option"
        tabindex={artifact.id === stop ? 0 : -1}
        title={artifact.title}
        type="button"
      >
        <ArtifactCardBody {card} {view} />
      </button>
    {/each}
  </div>
{/if}
