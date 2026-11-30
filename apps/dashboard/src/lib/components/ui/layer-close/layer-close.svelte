<script lang="ts">
  /**
   * The one Close of a layer that stands over the page (a dialog, a sheet,
   * a drawer): a bare close symbol in a glass group of its own, at the
   * trailing end of the layer's header line, last after its title and any
   * actions (DESIGN.md: a bar's trailing group runs actions on the view,
   * More, the prominent action, Close; HIG, Toolbars: "Group … critical
   * actions like Done, Close, or Save in dedicated … sections"). It takes
   * the layer primitive's own Close props (`props`, from its `child`
   * snippet), so each layer's library closes it,
   * and it says it is open only by the trigger's word (`shows-layer`), never
   * by the open layer it stands in.
   */
  import { commonWords } from "@cawco/core/words/common";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { IconClose } from "#lib/icons.js";

  let {
    props,
    ref = $bindable(null),
  }: {
    /** The layer primitive's Close props (its `child` snippet's). */
    props: Record<string, unknown>;
    /** The Close itself, for what closes the layer by it (a drag down). */
    ref?: HTMLElement | null;
  } = $props();
</script>

<BarGlass form="group">
  <BarItem
    data-slot="layer-close"
    icon={IconClose}
    label={commonWords.close}
    {props}
    bind:ref
  />
</BarGlass>
