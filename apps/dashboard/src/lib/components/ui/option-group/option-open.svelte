<script lang="ts" module>
  /** What a picture opens into, large: named for what opens. */
  export interface OptionOpen {
    /** Its name, for the screen reader and in its tooltip ("Open 24px"). */
    label: string;
    open: () => void;
  }
</script>

<script lang="ts">
  /**
   * The one symbol that opens a pick's picture large: beside an option's
   * name (OptionShown), or beside the question of a pick made inside one
   * live drawing (OptionCard). A press on it opens and never picks.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconMaximize } from "#lib/icons.js";

  let { label, open }: OptionOpen = $props();
</script>

<Tip {label}>
  {#snippet children(tip)}
    <Button
      {...tip}
      aria-label={label}
      onclick={(event) => {
        event.stopPropagation();
        open();
      }}
      size="icon-xs"
      tone="quiet"
      variant="ghost"
    >
      <IconMaximize aria-hidden="true" />
    </Button>
  {/snippet}
</Tip>
