<script lang="ts">
  /**
   * Words that open Add machine, set in running text ("No machines yet —
   * this lands on the first one that registers."): a link-styled button,
   * its line's height its hit area, as a link's is.
   */
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { connect } from "./installs.svelte";

  let { children }: { children: Snippet } = $props();
</script>

<Button
  aria-haspopup="dialog"
  onclick={(event: MouseEvent & { currentTarget: HTMLElement }) =>
    connect.openNew(event.currentTarget)}
  pad="none"
  size="xs"
  variant="link"
>
  {@render children()}
</Button>
