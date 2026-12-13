<script lang="ts">
  /**
   * A session's artifacts as cards (owner: "the artifacts should have a
   * thumbnail and be a masonry or thumbnail view"): each the kit's file
   * card (ArtifactFileCard, ui/file-card), the attachments' own
   * (AttachmentCards), its preview the picture the hub keeps of it, as many
   * columns as the region holds at `--card-min`, in list order, newest first
   * across the top. The one on show is the listbox's selected option, its
   * card tinted. One waiting on the person (core artifact-needs.ts, the
   * hub's `pending`) wears the needs-you dot on its corner, echoing three
   * loops on the list's beat and then still; why it waits is its tooltip's
   * and a reader's.
   *
   * Or, as the person picks in the Artifacts head (files.svelte.ts
   * `artifactsView`), one row each in the attachments' own shape (FilesList):
   * the kind's glyph in the lead column, the name over what waits on the
   * person and its promoted commit, its age at the trailing edge, wearing
   * the list's selection pill when on show. A switch moves each from its
   * card's place to its row's (reflow, `data-flip`), and a press opens it as
   * the card's does.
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
  import { waitWords } from "@cawco/core/words/waits";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import cardBones from "#lib/components/ui/skeleton/bones/files-artifact-card.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { echoBeat } from "#lib/platform/motion/echo.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import ArtifactFileCard from "./ArtifactFileCard.svelte";
  import ArtifactRow from "./ArtifactRow.svelte";
  import type { ArtifactCard, ArtifactsView } from "./files.svelte";

  let {
    cards,
    chosen = null,
    ghosts = 0,
    view = "thumbnails",
    onpick,
  }: {
    cards: ArtifactCard[];
    /** Thumbnails, a card each, or one row each. */
    view?: ArtifactsView;
    /** The artifact on show in the session's panel. */
    chosen?: string | null;
    /** The cards still read: this many wait as their captured skeleton, in the cards' own columns (the list's rows wait as theirs, FilesList). */
    ghosts?: number;
    onpick: (artifact: ArtifactSummary) => void;
  } = $props();

  let box = $state<HTMLDivElement>();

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
     dozen characters beside its glyph; as many columns as hold one, the
     attachments' cards in the same ones (AttachmentCards). The gutter is
     the rows' edges, a card's own edge on the head's glyph's. In the list,
     one column edge to edge, each row's own inset putting its glyph in the
     head's lead column. -->
{#if ghosts > 0}
  <!-- The Claim Of Nothing Rule: the cards still read wait as one card's
       captured bones, a copy a column, in the cards' own columns (laid out
       by the grid itself, so the server's HTML draws them). -->
  <div
    class="px-artifact-cards-gutter pb-space-6"
    style:--card-min="var(--spacing-artifact-card-min)"
  >
    <SkeletonOf
      label={waitWords.artifacts}
      bones={cardBones}
      grid="grid grid-cols-fill-card-min items-start gap-space-2"
      loading
      place="files:artifact-cards"
      typical={{ count: ghosts }}
    />
  </div>
{:else}
  <div
    bind:this={box}
    class={[
      "relative grid pb-space-6",
      view === "list"
        ? "grid-cols-1"
        : "grid-cols-fill-card-min items-start gap-space-2 px-artifact-cards-gutter",
    ]}
    aria-label="Artifacts"
    data-files-cards
    data-files-view={view}
    {onkeydown}
    role="listbox"
    style:--card-min="var(--spacing-artifact-card-min)"
    {@attach view === "list"
      ? highlight({
          rows: "[data-files-card]",
          selected: '[data-files-card][aria-selected="true"]',
          axis: "y",
        })
      : undefined}
    {@attach echoBeat()}
    {@attach reflow()}
  >
    {#each cards as card (card.artifact.id)}
      {@const artifact = card.artifact}
      {#if view === "list"}
        <!-- The row: the attachments' head's lead column holds its glyph. -->
        <button
          aria-selected={artifact.id === chosen}
          class={menuItemVariants({
            class:
              "relative flex min-h-control-lg w-full min-w-0 items-center gap-space-3 ps-lead-pad pe-space-3 text-start text-tx select-none focus-inset",
          })}
          data-artifact={artifact.id}
          data-bones-row
          data-files-card
          data-flip
          data-needs-you={artifact.pending ? "" : undefined}
          onclick={() => onpick(artifact)}
          onfocus={() => {
            reached = artifact.id;
          }}
          role="option"
          tabindex={artifact.id === stop ? 0 : -1}
          title={artifact.title}
          type="button"
        >
          <ArtifactRow {card} />
        </button>
      {:else}
        <ArtifactFileCard
          {card}
          data-artifact={artifact.id}
          data-files-card
          data-flip
          data-needs-you={artifact.pending ? "" : undefined}
          onfocus={() => {
            reached = artifact.id;
          }}
          onpick={() => onpick(artifact)}
          role="option"
          selected={artifact.id === chosen}
          tabindex={artifact.id === stop ? 0 : -1}
        />
      {/if}
    {/each}
  </div>
{/if}
