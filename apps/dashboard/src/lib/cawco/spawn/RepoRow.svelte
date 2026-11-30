<script lang="ts">
  /** A row of the repository list: the option the combobox walks, its fields on the list's columns. */
  import type { Snippet } from "svelte";
  import { ROW } from "./repo-columns";

  let {
    live = true,
    selected,
    active = false,
    id,
    onpick,
    onhover,
    children,
  }: {
    /** `false`: a picture of a row leaving in a swap, named nothing and answering nothing. */
    live?: boolean;
    /** It is the picked repository. */
    selected: boolean;
    /** The pointer or the arrow keys stand on it. */
    active?: boolean;
    id?: string;
    onpick?: () => void;
    onhover?: () => void;
    children: Snippet;
  } = $props();
</script>

<button
  data-repo-row={live || undefined}
  aria-selected={selected}
  class={ROW}
  data-active={(live && active) || undefined}
  {id}
  onclick={() => {
    if (live) {
      onpick?.();
    }
  }}
  onpointermove={() => {
    if (live) {
      onhover?.();
    }
  }}
  role="option"
  tabindex="-1"
  type="button"
>
  {@render children()}
</button>
