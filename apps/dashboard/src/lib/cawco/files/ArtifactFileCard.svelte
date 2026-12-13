<script lang="ts">
  import { shortSha } from "@cawco/core/short-id";
  /**
   * An artifact as Files' thumbnails show it: the kit's file card
   * (ui/file-card), its preview the picture the hub keeps of it (a page's
   * or preview's capture in the reader's scheme, a canvas's own picture)
   * from its top, or its kind's glyph in the well where it has none or its
   * picture didn't load. Its name and age on the card; what waits on the
   * person a mark on its corner, said to a reader and in its tooltip with
   * its promoted commit; under the name the words a search matched. Its
   * own component so its skeleton's bones are captured from one card alone
   * (/dev/bones, `files-artifact-card`).
   */
  import { reasonLine } from "@cawco/core/words/artifact-needs";
  import { artifactWords } from "@cawco/core/words/artifacts";
  import { FileCard } from "#lib/components/ui/file-card/index.js";
  import { theme } from "#lib/theme.svelte.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import { thumbnailUrl } from "../artifact-api";
  import { GLYPHS } from "./ArtifactRow.svelte";
  import type { ArtifactCard } from "./files.svelte";

  let {
    card,
    selected,
    onpick,
    ...rest
  }: {
    card: ArtifactCard;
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
  /** What the card leaves off, for its tooltip and a reader: what waits on the person, and its promoted commit. */
  const facts = $derived(
    [
      artifact.pending
        ? `${artifactWords.waitingOnYou}: ${reasonLine(artifact.pending.pending)}`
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

<FileCard
  {age}
  below={card.within ? within : undefined}
  glyph={Glyph}
  label={[artifact.title, ...facts].join(", ")}
  name={artifact.title}
  needs={!!artifact.pending}
  onclick={() => onpick?.()}
  {selected}
  title={[artifact.title, ...facts].join("\n")}
  {...rest}
>
  {#snippet preview()}
    {#if artifact.thumbnail && !broken}
      <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: a picture that fails to load stands as its kind's glyph. -->
      <img
        alt=""
        class="absolute inset-0 size-full object-cover object-top"
        decoding="async"
        loading="lazy"
        onerror={() => {
          broken = true;
        }}
        src={thumbnailUrl(artifact.id, artifact.thumbnail, theme.resolved)}
      />
    {:else}
      <Glyph aria-hidden="true" class="size-icon-20 text-tx-2" />
    {/if}
  {/snippet}
</FileCard>
