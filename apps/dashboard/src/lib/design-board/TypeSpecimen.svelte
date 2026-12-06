<script lang="ts">
  /**
   * The arrows and symbols the house faces must draw themselves: a line in
   * the sans and one in the mono, each with a phrase the product writes
   * with them. A glyph a face lacks still draws, in the face after it in
   * the stack, outlined and named under the line, so a fallback shows
   * rather than hides. What each face draws is core's measure of the house
   * faces (`bun run faces`).
   */
  import coverage from "@cawco/core/house-faces-coverage";

  /** Whether a face whose code point ranges are `ranges` draws `char` itself. */
  const draws = (ranges: number[][], char: string): boolean => {
    const point = char.codePointAt(0) ?? 0;
    return ranges.some(([from = 0, to = 0]) => point >= from && point <= to);
  };

  /** A face's name as the board says it: its family less the file's "Variable". */
  const VARIABLE = / Variable$/u;
  const nameOf = (family: string) => family.replace(VARIABLE, "");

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
      role: "mono",
      label: "Mono",
      // golar-ignore-next-line house/mono-in-code-role -- the specimen of the mono face itself, at the size it is judged at
      glyphs: "type-title font-(family-name:--font-mono)",
      phrase: "⌘ K · ⇧ ⌘ N · build-box ↵",
      words: "type-code",
    },
  ] as const;
</script>

<div class="flex flex-col gap-space-4">
  {#each LINES as line (line.role)}
    {@const face = coverage.faces[line.role]}
    {@const lacks = GLYPHS.filter((glyph) => !draws(face.ranges, glyph))}
    <!-- mark-line: the arrows are the specimen's own text, set as words, not marks beside them -->
    <div class="flex min-w-0 flex-col gap-space-2">
      <p class="text-tx-2 type-meta">{line.label} · {nameOf(face.family)}</p>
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
              !draws(face.ranges, glyph) &&
                "outline outline-tx-2 outline-dashed",
            ]}>{glyph}</span
          >
        {/each}
      </p>
      <p class={["text-tx", line.words]}>{line.phrase}</p>
      <p class="text-tx-2 type-meta">
        {#if lacks.length > 0}
          Drawn by a fallback face: {lacks.join(" ")}
        {:else}
          Every glyph drawn by {nameOf(face.family)}
        {/if}
      </p>
    </div>
  {/each}
</div>
