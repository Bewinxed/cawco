<script lang="ts">
  /**
   * A tree row's share of the nesting lines (design.css `kit-tree-line`,
   * tree-lines.ts): the rail of each level above it whose line runs on past
   * it, then its own elbow, from the gap above it round to its glyph, its
   * own rail on to its next sibling, and the line's start under its glyph,
   * drawn while its first child follows it. Every stroke is the row's own
   * box, placed by layout alone, so it stands, moves and leaves with the
   * row. A stroke's level (`--k`) places it: a level's rail stands under
   * the glyphs of the rows one level up. The fold draws them in and out
   * (motion/branch). A root draws its share of the rail of the heading
   * its tree hangs from too, shown only where the roots hang.
   */
  import type { Line } from "./tree-lines";

  let { line }: { line: Line } = $props();
</script>

<span aria-hidden="true" class="kit-tree-line" data-tree-line>
  {#each line.rails as level (level)}
    <span
      data-line-hang={level === 0 || undefined}
      data-line-level={level}
      data-line-rail
      style:--k={level}
    ></span>
  {/each}
  {#if line.depth === 0}
    <!-- A root's share of the heading's rail it hangs from (design.css
         `kit-tree-hang`): its elbow, and the rail on to the next root. -->
    <span data-line-elbow data-line-hang data-line-level={0} style:--k={0}
    ></span>
    {#if !line.last}
      <span data-line-hang data-line-level={0} data-line-on style:--k={0}
      ></span>
    {/if}
  {:else}
    <span data-line-elbow data-line-level={line.depth} style:--k={line.depth}
    ></span>
    {#if !line.last}
      <span data-line-level={line.depth} data-line-on style:--k={line.depth}
      ></span>
    {/if}
  {/if}
  <span data-line-down style:--k={line.depth + 1}></span>
</span>
