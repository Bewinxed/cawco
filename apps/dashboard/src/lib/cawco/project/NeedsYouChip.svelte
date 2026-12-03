<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconNeedsYou } from "#lib/icons.js";
  /**
   * Needs you, the project page's filter: a bare control, its mark in the
   * attention glyph's spark and its count in the attention ink, never a
   * surface filled in its hue (DESIGN.md, Needs you: "a mark, never a
   * surface … with no card, row, chip or well filled in its hue") and never
   * coral (that is where you act). Pressed, the filter is on: the kit
   * toggle's pressed step (`aria-pressed`). In the view strip
   * (`data-form="compact"`) it is a toolbar item, its glyph and count alone,
   * named in its tooltip. The view strip draws it after its tabs; on a phone
   * the views' bar draws it beside its pill (ViewBar), at the bar's control
   * height. The page leaves it out while nothing needs you.
   */
  import { crossIn, crossOut } from "#lib/platform/motion/curves.svelte.js";

  let {
    count,
    on,
    ontoggle,
  }: {
    count: number;
    /** The filter is on. */
    on: boolean;
    ontoggle: () => void;
  } = $props();
</script>

<!-- Its own box fades in and out as it comes and goes; the button in it
     is the kit's, its pressed step the kit's toggle's (`aria-pressed`). -->
<span class="inline-flex flex-none" in:crossIn out:crossOut>
  <Button
    data-slot="needs"
    aria-label={`Needs you, ${count}`}
    aria-pressed={on}
    look="in-bar"
    onclick={ontoggle}
    size="sm"
    title="Needs you"
    variant="ghost"
  >
    <IconNeedsYou aria-hidden="true" class="text-orange" />
    <!-- In the view strip (`data-form="compact"`) its glyph and count stand
         alone. -->
    <span class="in-form-compact:hidden text-orange">Needs you</span>
    <span data-slot="num" class="num text-orange">{count}</span>
  </Button>
</span>
