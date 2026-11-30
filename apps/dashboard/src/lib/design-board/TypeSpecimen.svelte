<script lang="ts">
  /**
   * The arrows and symbols a house pair must draw itself, set in the pair
   * the board is in: a line in the sans, one in the display face where the
   * pair sets one (the title and kpi roles), and one in the mono, each with
   * a phrase the product writes with them. A glyph the face lacks still
   * draws, in the face after it in the stack, outlined and named under the
   * line, so a fallback shows rather than hides.
   */
  import { draws, facesOf, type Pair, TODAY } from "./type-pairs/pairs.js";

  let { pair = TODAY }: { pair?: Pair } = $props();

  const GLYPHS = [..."←→↑↓↔↕↖↗↘↙↩↵⌘⇧⌥µ½²"];

  const LINES = [
    {
      role: "sans",
      label: "Sans",
      glyphs: "type-title font-sans",
      phrase: "studio-mac → build-box",
      words: "type-body",
    },
    {
      role: "display",
      label: "Titles",
      glyphs: "type-title",
      phrase: "Deploy the hub to build-box → cloud-runner",
      words: "type-title",
    },
    {
      role: "mono",
      label: "Mono",
      glyphs: "type-title font-(family-name:--font-mono)",
      phrase: "⌘ K · ⇧ ⌘ N · build-box ↵",
      words: "type-code",
    },
  ] as const;

  const faces = $derived(facesOf(pair));
</script>

<div class="flex flex-col gap-space-4">
  {#each LINES as line (line.role)}
    {@const face = faces[line.role]}
    {#if face}
      {@const lacks = GLYPHS.filter((glyph) => !draws(face, glyph))}
      <!-- mark-line: the arrows are the specimen's own text, set as words, not marks beside them -->
      <div class="flex min-w-0 flex-col gap-space-2">
        <p class="text-tx-2 type-meta">{line.label} · {face.short}</p>
        <p
          class={[
            "flex flex-wrap gap-x-space-3 gap-y-space-1 text-tx",
            line.glyphs,
          ]}
        >
          {#each GLYPHS as glyph (glyph)}
            <span
              class={[
                "rounded-xs",
                !draws(face, glyph) && "outline outline-tx-2 outline-dashed",
              ]}>{glyph}</span
            >
          {/each}
        </p>
        <p class={["text-tx", line.words]}>{line.phrase}</p>
        <p class="text-tx-2 type-meta">
          {#if lacks.length > 0}
            Drawn by a fallback face: {lacks.join(" ")}
          {:else}
            Every glyph drawn by {face.short}
          {/if}
        </p>
      </div>
    {/if}
  {/each}
</div>
