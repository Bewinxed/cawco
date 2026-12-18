<script lang="ts" module>
  import type { ArtifactKind } from "@cawco/core/artifact-kinds";
  import type { Component } from "svelte";
  import {
    IconArtifactCanvas,
    IconArtifactPage,
    IconArtifactSheet,
    IconGlobe,
    IconWindow,
  } from "#lib/icons.js";

  // ArtifactMenu's GLYPHS.
  const GLYPHS: Record<ArtifactKind, Component> = {
    page: IconArtifactPage,
    canvas: IconArtifactCanvas,
    preview: IconWindow,
    component: IconArtifactSheet,
    browser: IconGlobe,
  };
</script>

<script lang="ts">
  import { reasonShort } from "@cawco/core/artifact-needs";
  import { shortSha } from "@cawco/core/short-id";
  /**
   * An artifact as Files shows it, a card or a row: the kit's file card
   * (ui/file-card), its preview the picture the hub keeps of it (a page's
   * or preview's capture in the reader's scheme, a canvas's own picture)
   * from its top, or its kind's glyph in the well where it has none or its
   * picture didn't load. Its name and age; what waits on the person a mark,
   * said to a reader and in its tooltip with its promoted commit, and under
   * a row's name in short; under the name the words a search matched. One
   * a session of the conversation's tree made names that session by its
   * chip (the reference chip, a span inside the card's control), and its
   * tooltip and a reader say it. Its
   * own component so its skeleton's bones are captured from one card alone
   * (/dev/bones, `files-artifact-card`).
   */
  import { reasonLine } from "@cawco/core/words/artifact-needs";
  import { artifactWords } from "@cawco/core/words/artifacts";
  import { FileCard } from "#lib/components/ui/file-card/index.js";
  import { theme } from "#lib/theme.svelte.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import { thumbnailUrl } from "../artifact-api";
  import ReferenceFace from "../ReferenceFace.svelte";
  import { sessionLabel } from "../session-name";
  import { sessionAgentMark } from "../session-status";
  import type { ArtifactCard } from "./files.svelte";

  let {
    card,
    view,
    selected,
    onpick,
    ...rest
  }: {
    card: ArtifactCard;
    view?: "card" | "row";
    /** On show in the session's panel, as the listbox's selected option. */
    selected?: boolean;
    onpick?: () => void;
    role?: "option";
    tabindex?: number;
    onfocus?: () => void;
    [key: `data-${string}`]: unknown;
  } = $props();

  const artifact = $derived(card.artifact);
  const Glyph = $derived(GLYPHS[artifact.kind]);
  const age = $derived(formatAgeShort(Date.parse(artifact.createdAt)));
  /** Its picture didn't load: the card is its glyph in the well. */
  let broken = $state(false);
  /** The session that made it, when another of the conversation's tree did: its name as it stands now. */
  const maker = $derived(
    card.maker === null
      ? null
      : { id: card.maker, name: sessionLabel(card.maker) }
  );
  /** What the card leaves off, for its tooltip and a reader: who made it, what waits on the person, and its promoted commit. */
  const facts = $derived(
    [
      maker ? artifactWords.madeBy(maker.name) : null,
      artifact.pending
        ? `${artifactWords.waitingOnYou}: ${reasonLine(artifact.pending.pending)}`
        : null,
      artifact.promoted
        ? artifactWords.promoted(shortSha(artifact.promoted.commit))
        : null,
    ].filter((fact) => fact !== null)
  );
  /** The same, in a row's few words. */
  const short = $derived(
    [
      artifact.pending?.pending[0]
        ? reasonShort(artifact.pending.pending[0])
        : null,
      artifact.promoted
        ? artifactWords.promoted(shortSha(artifact.promoted.commit))
        : null,
    ].filter((fact) => fact !== null)
  );
</script>

<!-- The words on its page round the hit, the hit in strong ink as the
     finder marks it (FindRow `.reason`). -->
{#snippet within()}
  “{#each card.within ?? [] as part, j (j)}{#if part.matched}<mark
        class="bg-transparent font-medium text-tx">{part.text}</mark
      >{:else}{part.text}{/if}{/each}”
{/snippet}

{#snippet by()}
  {#if maker}
    <ReferenceFace
      agent={sessionAgentMark(maker.id)}
      aria-hidden="true"
      as="span"
      class="type-meta"
      data-maker={maker.id}
      words={maker.name}
    />
  {/if}
{/snippet}

<FileCard
  {age}
  below={card.within ? within : undefined}
  by={maker ? by : undefined}
  facts={short}
  glyph={Glyph}
  label={[artifact.title, ...facts].join(", ")}
  name={artifact.title}
  needs={!!artifact.pending}
  onclick={() => onpick?.()}
  {selected}
  title={[artifact.title, ...facts].join("\n")}
  {view}
  {...rest}
>
  {#snippet preview()}
    {#if artifact.thumbnail && !broken}
      <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: a picture that fails to load stands as its kind's glyph. -->
      <img
        alt=""
        class="my-auto h-auto w-full flex-none"
        decoding="async"
        loading="lazy"
        onerror={() => {
          broken = true;
        }}
        src={thumbnailUrl(artifact.id, artifact.thumbnail, theme.resolved)}
      />
    {:else}
      <Glyph aria-hidden="true" class="m-auto size-icon-20 text-tx-2" />
    {/if}
  {/snippet}
</FileCard>
