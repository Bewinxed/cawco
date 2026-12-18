<script lang="ts">
  /**
   * A Needs you row's last line where it is one plain line (a watch notice's,
   * a budget's, a pairing's): the kind, then where it is, each a fact of its
   * own (ui/facts) in meta ink, cut with an ellipsis, under the want line
   * (NeedsRow's third row).
   */
  import { type Fact, Facts } from "#lib/components/ui/facts/index.js";

  let { facts }: { facts: readonly Fact[] } = $props();
</script>

<span
  data-slot="meta"
  class="pointer-events-none relative col-start-2 col-end-4 row-3 flex min-w-0 overflow-hidden fold-flat"
  ><Facts class="min-w-0" {facts} line="one" /></span
>
