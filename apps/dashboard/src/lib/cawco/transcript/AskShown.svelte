<!--
  The thing a question or one of its options is judged on (core
  ask-card.ts `Shown`), drawn in the ask card: a still or a clip as the hub
  held it (hub ask-shown.ts, read through `shownSourceHere`), a design's
  frame as a press that opens it in the session's panel, a small diagram
  drawn on the house look, or a command or a diff verbatim in the kit's
  code well. A still fits its room at its own ratio; a clip stands in
  CawCo's one player, played as a timing is watched.
-->
<script lang="ts">
  import type { Shown } from "@cawco/core/ask-card";
  import { askWords } from "@cawco/core/words/asks";
  import { Button } from "#lib/components/ui/button/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconMaximize } from "#lib/icons.js";
  import { showArtifact } from "../artifact-api";
  import Diagram from "../decisions/host/Diagram.svelte";
  import MediaPlayer from "../tasks/MediaPlayer.svelte";
  import { type ShownPlace, shownSourceHere } from "./ask-shown";

  let {
    shown,
    place,
    instanceId,
    compact = false,
  }: {
    shown: Shown;
    /** Where it stands in its ask; null for a question the hub holds no copy of (a harness's own). */
    place: ShownPlace | null;
    /** The session that asked: a design opens in its panel. */
    instanceId: string;
    /** Inside an option's tile: as tall as its row lets it. */
    compact?: boolean;
  } = $props();

  const source = shownSourceHere();
  const file = $derived(place ? source(place) : null);
  /** Why a design didn't open, said under its press. */
  let refused = $state<string | null>(null);

  async function openDesign(artifact: string): Promise<void> {
    refused = null;
    try {
      await showArtifact(instanceId, artifact);
    } catch (error) {
      refused = error instanceof Error ? error.message : String(error);
    }
  }
</script>

<!-- A diagram holds no children of its own to draw. -->
{#snippet nothing(_node: unknown)}{/snippet}

{#if "image" in shown && file}
  <img
    alt={shown.alt}
    class={[
      "block h-auto w-full min-w-0 rounded-sm bg-bg-2 object-contain",
      compact ? "aspect-16/9" : "max-h-80",
    ]}
    data-slot="ask-shown-image"
    decoding="async"
    loading="lazy"
    src={file.href}
  />
{:else if "video" in shown && file}
  <!-- CawCo's one player (MediaPlayer): it stands on its last frame, where
       a cut's choice shows, its metadata and that frame alone loaded until
       it is played, and it plays from its start as a timing is watched. -->
  <div class="min-w-0" data-slot="ask-shown-video">
    <MediaPlayer kind="video" name={shown.alt} rest="end" source={file} />
  </div>
{:else if "artifact" in shown}
  <div class="flex min-w-0 flex-col gap-space-1" data-slot="ask-shown-design">
    <Button
      class="self-start"
      icon={IconMaximize}
      label={askWords.openDesign(shown.frame ?? shown.artifact)}
      onclick={() => openDesign(shown.artifact)}
      size="sm"
      variant="neutral"
    />
    {#if refused}
      <p class="type-meta text-danger wrap-anywhere" role="status">
        {refused}
      </p>
    {/if}
  </div>
{:else if "diagram" in shown}
  <Diagram
    block
    props={{ mermaid: shown.diagram, size: "medium" }}
    renderNode={nothing}
    statementId={undefined}
  />
{:else if "code" in shown}
  <pre
    class={wellVariants({
      look: "code",
      pad: "line",
      class:
        "kit-edge-fade-block max-h-80 min-w-0 overflow-auto type-code whitespace-pre-wrap wrap-anywhere text-tx",
    })}
    data-slot="ask-shown-code">{shown.code}</pre>
{/if}
