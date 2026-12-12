<script lang="ts">
  /**
   * An item standing bare on the desk's top bar beside the session tabs (a
   * word action, Ask Caw): the tabs' own height (`--spacing-top-bar-item`,
   * fluid-tabs strips' `--strip-item`), centred on the bar as they are, words in
   * the muted ink at the body size, the kit's quiet ghost button under the
   * pointer. What waits behind it is counted after its words in the
   * attention ink, inside its height. Every item the bar holds outside a
   * glass is this one, so the bar's row keeps one height and one centre.
   * It stands on the bar's floor as the tabs do, a tab's shape (its top
   * corners round, its foot square), its fill ending on the bar's line, a
   * pixel above it, never over it.
   */
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";

  let {
    label,
    count = 0,
    controls,
    opens,
    onclick,
  }: {
    label: string;
    /** What waits behind it, said after its words while above 0. */
    count?: number;
    /** The id of what it opens. */
    controls?: string;
    /** The glass card it opens (bar-glass `Card`), which hangs from it on a desk. */
    opens?: string;
    onclick: () => void;
  } = $props();
</script>

<Button
  aria-controls={controls}
  class="mb-px"
  data-glass-opens={opens}
  aria-label={count > 0 ? `${label}, ${count}` : label}
  {onclick}
  shape="tab"
  size="sm"
  tone="quiet"
  variant="ghost"
>
  <span>{label}</span>
  {#if count > 0}
    <Badge size="tally" variant="attn-count">{count}</Badge>
  {/if}
</Button>
