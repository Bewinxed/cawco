<script lang="ts">
  /**
   * A diff's layout, unified or split, as one bar item in the glass of the
   * diff's acts: the inline diff's and the full view's alike, the one
   * choice every diff reads (diff-layout.svelte.ts). On, it draws the diff
   * side by side; its tooltip says what a press does. A phone's width
   * holds no two columns, so it is not drawn there (DESIGN.md's phone
   * breakpoint).
   */
  import { BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { IconColumns } from "#lib/icons.js";
  import { diffLayout } from "./diff-layout.svelte";

  $effect(() => diffLayout.load());

  const split = $derived(diffLayout.style === "split");
</script>

<span class="hidden phone:contents">
  <BarItem
    icon={IconColumns}
    label="Side by side"
    onclick={() => {
      diffLayout.style = split ? "unified" : "split";
    }}
    pressed={split}
    tip={split ? "Show unified" : "Show side by side"}
  />
</span>
