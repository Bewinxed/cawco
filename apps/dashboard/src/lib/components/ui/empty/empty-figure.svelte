<script lang="ts">
  /**
   * An empty state's figure: CawCo's own objects, drawn with the Anatomy
   * kit in its isometric finish, in the state the empty's words say (the
   * board with its columns empty, a session's pane with nothing said),
   * never a machine standing in for the idea. The drawing is made once, at
   * build time (scripts/empty-figures.ts), and comes here whole as its SVG,
   * so the page only shows it. It stands at the size its drawing names
   * (every figure of the set at one scale), never wider than its place.
   * It takes its inks from the ground it stands on (`figure-inks`,
   * theme.css), its one lit part coral; the sheet that paints the kit's
   * parts in them is the build's too (tokens/empty-figure.css, in design.css). Its one moving part runs only
   * while the figure is on screen and motion is allowed; still, it stands
   * at rest, which is what it says.
   */
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";

  let {
    fits = false,
    svg,
  }: {
    /** It gives up height to its place, whole and at its own shape. */
    fits?: boolean;
    /** The figure's whole drawing, as the build makes it. */
    svg: string;
  } = $props();

  let seen = $state(false);

  function watch(node: HTMLElement) {
    const view = new IntersectionObserver(([entry]) => {
      // Seen once, it stays run: the needle settles once, and the loops
      // (`loops`) are held out of view by the house's rest rule.
      seen ||= entry?.isIntersecting ?? false;
      node.toggleAttribute("data-offscreen", !entry?.isIntersecting);
    });
    view.observe(node);
    return () => view.disconnect();
  }
</script>

<!-- The drawing is the build's own markup (scripts/empty-figures.ts), never
     anyone's input. -->
<div
  class="empty-figure figure-inks max-w-full data-fits:h-full data-fits:grid-rows-1 data-fits:[&_.fig-blink]:h-full data-fits:[&_.fig-blink]:grid-rows-1 data-fits:[&_svg]:max-h-full"
  data-fits={fits || undefined}
  data-run={seen && motionOk.current ? "" : undefined}
  {@attach watch}
>
  {@html svg}
</div>
