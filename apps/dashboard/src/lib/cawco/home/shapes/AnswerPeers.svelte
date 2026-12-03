<script lang="ts">
  /**
   * A permission's two answers on its Home row (DESIGN.md, Permissions):
   * Deny and Approve as peers, the same size, type and fill, at opposite
   * ends of their line, told apart by glyph, word and place. A wider grant
   * is never offered here: the row is too little to judge one by, and
   * opening the row is the way to it (JOURNEY.md §1, the attention queue).
   * While its machine is away the answers wait, disabled, and say why.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconClose, IconTick } from "#lib/icons.js";
  import type { ShapeVerdict } from "./home-shape";

  let {
    what,
    held = false,
    onanswer,
  }: {
    /** What is being answered, for each button's accessible name. */
    what: string;
    /** Its machine is away: nothing can be answered until it is back. */
    held?: boolean;
    onanswer: (verdict: ShapeVerdict) => void;
  } = $props();
</script>

<div
  class="relative flex items-center justify-between gap-space-2 pt-space-1"
  data-slot="answers"
>
  <Button
    aria-label="Deny {what}"
    disabled={held}
    onclick={() => onanswer("deny")}
    size="sm"
    title={held ? "Its machine is away" : undefined}
    variant="neutral"
  >
    <IconClose />
    <span>Deny</span>
  </Button>
  <Button
    aria-label="Approve {what}"
    disabled={held}
    onclick={() => onanswer("approve")}
    size="sm"
    title={held ? "Its machine is away" : undefined}
    variant="neutral"
  >
    <IconTick />
    <span>Approve</span>
  </Button>
</div>
