<script lang="ts" module>
  import type { Pin } from "@cawco/core/comments/model";
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import type {
    ArtifactCard,
    AttachmentRow,
  } from "#lib/cawco/files/files.svelte.js";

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
    pending: null,
    promoted: null,
    sent: false,
    thumbnail: null,
  } as unknown as ArtifactSummary;
  const ARTIFACT_ROWS: ArtifactCard[] = [
    { artifact: ARTIFACT, within: null },
    { artifact: { ...ARTIFACT, id: "art-release-notes-2" }, within: null },
  ];

  /** An attachment as Files' list shows it: a screenshot the person sent. */
  const ATTACHMENT: AttachmentRow = {
    id: "msg-1:0",
    messageId: "msg-1",
    name: "board-settings-after-the-redesign.png",
    kind: "PNG",
    who: "You",
    at: Date.parse(AT),
    picture: null,
    open: { kind: "file", href: null },
  };
  const ATTACHMENT_ROWS: AttachmentRow[] = [
    ATTACHMENT,
    { ...ATTACHMENT, id: "msg-1:1" },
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
  import ArtifactCardBody, {
    CARD_BOX,
  } from "#lib/cawco/files/ArtifactCardBody.svelte";
  import ArtifactCards from "#lib/cawco/files/ArtifactCards.svelte";
  import AttachmentRows from "#lib/cawco/files/AttachmentRows.svelte";
  import PinRow from "#lib/cawco/preview/PinRow.svelte";
  import SideSurface from "#lib/cawco/side/SideSurface.svelte";
  import {
    CAPTURE_PAGE,
    MOCK_PICTURE,
  } from "#lib/components/ui/skeleton/skeleton-pieces.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import Piece from "../Piece.svelte";

  const noop = () => undefined;
</script>

<!-- Files' column sets the rows' lead and end room (FilesList). -->
{#snippet filesColumn(rows: import("svelte").Snippet)}
  <div
    style:--lead-pad={"calc(var(--spacing-space-3) - (var(--spacing-row-compact) - var(--spacing-icon-md)) / 2)"}
    style:--row-end="calc(var(--spacing-space-6) + var(--spacing-space-2))"
  >
    {@render rows()}
  </div>
{/snippet}

{#snippet artifactRows()}
  <ArtifactCards cards={ARTIFACT_ROWS} onpick={noop} view="list" />
{/snippet}
{#snippet attachmentRows()}
  <AttachmentRows files={ATTACHMENT_ROWS} onopen={noop} onshow={noop} />
{/snippet}

<Piece name="files-artifact-rows">{@render filesColumn(artifactRows)}</Piece>
<Piece name="files-attachment-rows">{@render filesColumn(attachmentRows)}</Piece
>
<Piece name="files-comment-rows">
  <div class="px-space-2 py-space-2">
    <ol class="m-0 flex list-none flex-col gap-space-1 p-0">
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
  <div class="px-space-2 py-space-2">
    <p class="m-0 px-space-2 py-space-3 text-tx type-label">
      {commentWords.noneOpen}
    </p>
  </div>
</Piece>

<!-- One card of the artifacts' masonry, alone: its skeleton draws a copy a
     lane (ArtifactCards' `ghosts`), each lane as narrow as `--card-min`. -->
<Piece name="files-artifact-card" narrowest={148}>
  <div class={CARD_BOX}>
    <ArtifactCardBody
      card={{ artifact: ARTIFACT, within: null }}
      view="thumbnails"
    />
  </div>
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

<!-- A task's stage's artifact: the page in the inset well PreviewPane draws
     it in (`inset`). -->
<Piece name="files-artifact-inset">
  <div class={wellVariants({ flush: true, class: "flex flex-col" })}>
    {@render page()}
  </div>
</Piece>

<!-- An artifact's own tab: the panel's card, its head floating over the
     page under it (PreviewPane in SideSurface). -->
<Piece name="files-preview-pane">
  <div class="flex flex-col">
    <SideSurface
      label="Preview"
      of="preview"
      onclose={noop}
      subtitle={ARTIFACT.ask ?? undefined}
      title={ARTIFACT.title}
    >
      <div class="flex flex-col pt-(--side-room)">{@render page()}</div>
    </SideSurface>
  </div>
</Piece>
