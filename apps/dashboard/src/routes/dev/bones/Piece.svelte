<script lang="ts">
  /**
   * One piece on /dev/bones: its box, which the capture sweeps across every
   * width, holding the piece drawn by its fixture. The bones are written
   * under `name` (`<name>.bones.json`), the name its screen's SkeletonOf
   * gives; a list's empty state is captured as `<name>.empty`.
   *
   * A list's fixture draws two rows alike, each marked `data-bones-row`: its
   * skeleton repeats the first.
   */
  import type { Snippet } from "svelte";

  let { name, children }: { name: string; children: Snippet } = $props();
</script>

<div data-bones-piece={name}>
  <div>{@render children()}</div>
</div>
