<!--
  Planted mistakes for the hand-rolled value rules (hand-rolled.mjs and
  shadcn.mjs `styleSums`; scripts/lint/fixtures/expected.txt): a length
  written in a class or read from a variable, a colour at a share the
  component picks, a style that works a length out, and a ladder level
  named by hand or decided in script (a deleted level helper imported and
  called, `data-level` bound from script and written as a literal); beside
  each, the shape each rule must leave alone. A custom property set to one
  token passes it on and stands; one set to a length worked out does not;
  a grid's tracks are no design value (the owner's call, 2026-12-10: the
  rule narrows to lengths and colours).
-->
<script lang="ts">
  import { liftHere, rise } from "#lib/components/ui/elevated/index.js";

  let { x = 0 }: { x?: number } = $props();
  const level = rise();
  liftHere();
</script>

<div class="mx-[calc(var(--spacing-tile-px)+var(--border-w))]"></div>
<div class="[--pop-w:var(--spacing-measure)]"></div>
<div class="w-(--pop-w)"></div>
<div class="pt-(--side-room,0px)"></div>
<div class="w-tile-picture px-tile-px transition-[opacity]"></div>
<div class="bg-accent/20"></div>
<div class="bg-highlight w-1/2"></div>
<div style="--room: calc(var(--spacing) * 90)"></div>
<div style:--top={"clamp(var(--spacing-space-2), 1px, 2px)"}></div>
<div style="--x: {x}px; --room: var(--container-xs)"></div>
<div data-level={level}></div>
<div data-level="2"></div>
<div class="level-pane"></div>
<div class="lift"><div class="recess"></div></div>
<div class="surface steps-up"></div>
<div
  class="[--pop-w:calc(var(--spacing)*80)] grid-cols-[minmax(0,1fr)_auto]"
></div>
<div style:--x={"color-mix(in oklch, var(--color-tx) 40%, transparent)"}></div>
<div style:--x={"var(--ground-clear)"}></div>
