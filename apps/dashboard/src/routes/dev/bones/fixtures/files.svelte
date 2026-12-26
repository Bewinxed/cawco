<script lang="ts" module>
  import type { Pin } from "@cawco/core/comments/model";
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import type { ArtifactCard } from "#lib/cawco/files/files.svelte.js";

  /** Long past, so every age reads in years: no clock moves the capture. */
  const AT = "2019-03-14T10:00:00.000Z";

  /** An artifact as Files' list shows it: nothing asked of the person, never promoted. */
  const ARTIFACT = {
    id: "art-release-notes",
    name: "hub-release-notes",
    title: "Hub release notes for the December build",
    ask: "Read the notes before the release goes out",
    kind: "page",
    does: "judge",
    createdAt: AT,
    updatedAt: AT,
    shownAt: null,
    madeBy: null,
    pending: null,
    promoted: null,
    sent: false,
    thumbnail: null,
  } as unknown as ArtifactSummary;
  const ARTIFACT_ROWS: ArtifactCard[] = [
    { artifact: ARTIFACT, maker: null, within: null },
    {
      artifact: { ...ARTIFACT, id: "art-release-notes-2" },
      maker: null,
      within: null,
    },
  ];

  /** A comment as the rail shows most: a place, the person's words, the agent's answer. */
  const PIN = {
    id: "pin-1",
    number: 1,
    kind: "comment",
    by: "person",
    at: AT,
    title: "Session card header",
    anchor: { selector: "#session-card", source: null },
    elements: [],
    thread: [
      {
        id: "e-1-1",
        by: "person",
        at: AT,
        text: "The status dot sits a pixel low next to the title, and the title wraps too early on a phone.",
      },
      {
        id: "e-1-2",
        by: "agent",
        at: AT,
        text: "Centred the dot on the title's first line and let the title take the row.",
      },
    ],
  } as unknown as Pin;
  const PINS: Pin[] = [PIN, { ...PIN, id: "pin-2", number: 2 }];
  const BACK = {
    kind: "said",
    by: "agent",
    text: "Centred the dot on the title's first line and let the title take the row.",
    unread: false,
  } as const;
</script>

<script lang="ts">
  /**
   * Files' pieces and the Comments rail's rows, which their screens'
   * skeletons stand for; and the frames an artifact's page stands in (the
   * preview's well, its own tab's card, the inset well a task's stage
   * holds), whose page is anyone's: the page's well marked to take the
   * frame's height.
   */
  import { commentWords } from "@cawco/core/words/comments";
  import ArtifactCards from "#lib/cawco/files/ArtifactCards.svelte";
  import ArtifactFileCard from "#lib/cawco/files/ArtifactFileCard.svelte";
  import PinRow from "#lib/cawco/preview/PinRow.svelte";
  import SideSurface from "#lib/cawco/side/SideSurface.svelte";
  import {
    CAPTURE_PAGE,
    MOCK_PICTURE,
  } from "#lib/components/ui/skeleton/fixtures/skeleton-pieces.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import Piece from "../Piece.svelte";

  const noop = () => undefined;
</script>

<!-- Files' column sets the rows' lead and end room (FilesList). -->
{#snippet filesColumn(rows: import("svelte").Snippet)}
  <div
    style:--lead-pad="var(--lead-glyph-pad)"
    style:--row-end="calc(var(--spacing) * 6 + var(--spacing-items))"
  >
    {@render rows()}
  </div>
{/snippet}

{#snippet artifactRows()}
  <ArtifactCards cards={ARTIFACT_ROWS} onpick={noop} view="list" />
{/snippet}

<Piece name="files-artifact-rows">{@render filesColumn(artifactRows)}</Piece>
<Piece name="files-comment-rows">
  <div class="px-items py-items">
    <ol class="m-0 flex list-none flex-col gap-inside p-0">
      {#each PINS as pin (pin.id)}
        <PinRow
          back={BACK}
          need={null}
          onhover={noop}
          onopen={noop}
          onresolve={noop}
          onretry={noop}
          {pin}
          title="Session card header"
        />
      {/each}
    </ol>
  </div>
</Piece>
<Piece name="files-comment-rows.empty">
  <div class="px-items py-items">
    <p class="m-0 px-items py-items text-tx type-label">
      {commentWords.noneOpen}
    </p>
  </div>
</Piece>

<!-- One file card, alone: the artifacts' and the attachments' skeletons
     draw a copy a column, each column as narrow as `--card-min`. -->
<Piece name="files-artifact-card" narrowest={140}>
  <ArtifactFileCard card={{ artifact: ARTIFACT, maker: null, within: null }} />
</Piece>

<!-- The page to come, edge to edge in the box it will fill: a preview's
     cover in its well, a remote browser's screen, a reply's 16:10 well. -->
{#snippet page()}
  <img
    class="block h-40 w-full object-cover"
    alt={CAPTURE_PAGE.title}
    data-bones-stretch
    src={MOCK_PICTURE}
  />
{/snippet}
<Piece name="files-page">{@render page()}</Piece>

<!-- An artifact on its way in the panel, whatever its kind: a page as most
     read, headings and their paragraphs, so the panel's wait shows a page
     coming. Words alone, edge to edge as the panel is: a picture's bone is a
     bordered box, which stood in the panel as a second container (the owner,
     2026-12-26). -->
<Piece name="files-panel-page">
  <div class="flex flex-col gap-groups p-inset">
    <h1 class="m-0 type-title text-tx">{CAPTURE_PAGE.title}</h1>
    <p class="m-0 type-body text-tx">
      The gate opens at half past seven on Saturdays with two people on it, and
      the early van leaves before then, so its driver holds the second key until
      the first of them arrives.
    </p>
    <h2 class="m-0 type-title text-tx">Sundays and holidays</h2>
    <p class="m-0 type-body text-tx">
      Sundays keep the same hours with one person, who locks the yard at noon
      and leaves the key in the box by the office door.
    </p>
    <h2 class="m-0 type-title text-tx">When the van is late</h2>
    <p class="m-0 type-body text-tx">
      Call the office first, then the driver. Nobody opens the back gate alone,
      and the second key stays in the box until two people are there.
    </p>
  </div>
</Piece>

<!-- A task's stage's artifact: the page in the inset well PreviewPane draws
     it in (`inset`). -->
<Piece name="files-artifact-inset">
  <div class={wellVariants({ flush: true, class: "flex flex-col" })}>
    {@render page()}
  </div>
</Piece>

<!-- An artifact's own tab: the panel's card, its head floating over the
     page under it, no Close (PreviewPane `tab` in SideSurface). -->
<Piece name="files-preview-tab">
  <div class="flex flex-col">
    <SideSurface
      label="Preview"
      of="preview"
      subtitle={ARTIFACT.ask ?? undefined}
      title={ARTIFACT.title}
    >
      <div class="flex flex-col pt-(--side-room)">{@render page()}</div>
    </SideSurface>
  </div>
</Piece>
