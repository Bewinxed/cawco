<script lang="ts">
  /**
   * A bar's glass: one capsule of the panel's glass on the bar's control
   * height, holding the bar's borderless items concentric inside it, at
   * every width (DESIGN.md, Alignment: a bar's trailing group). It knows
   * nothing of the stores: what it holds arrives as `children`. A host's own
   * attributes land on the glass's element: a primitive's list props (a
   * tablist's role, its id and ref, so the glass is the list and each
   * segment one of its items), a label, `data-` marks. The shell's top bar
   * holds its items bare, in no glass (Shell).
   *
   * What opens from its items (a menu, a card) is the kit's own float on the
   * item that opened it, and changes nothing here.
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { provideGlide } from "#lib/components/ui/tooltip/glide.js";
  import GlideTip from "#lib/components/ui/tooltip/glide-tip.svelte";
  import { placeItems } from "./place.js";

  let {
    children,
    form = "group",
    ...attributes
  }: Omit<HTMLAttributes<HTMLDivElement>, "children" | "class"> & {
    /** `group`: a capsule of separate controls. `segments`: one segmented control, the glass its list (BarSegments). `title`: a bar's title as a control. */
    form?: "group" | "segments" | "title";
    /** The bar's controls. */
    children?: Snippet;
  } = $props();

  /*
   * `title`: a bar's title as a control (the artifact panel's): the HIG's
   * title is plain text in the bar, so it draws no glass.
   */

  /** Its items' one tooltip, gliding between them (glide.ts). */
  const glide = provideGlide();
</script>

<!-- What stands in the glass takes its contour by where it stands
     (design.css `glass-row`, `glass-at`): the glass marks each item it draws
     leading, middle, trailing or only (`placeItems`), and a BarItem or a
     kit part there (a Button, a Toggle: the `glass-item:` variant,
     `glass-at`; a segmented control in glass is BarSegments, whose
     glass is its list and each segment a BarItem) takes the capsule's radius less
     the pad on the corners facing the glass's ends and `radius-xs` on those
     facing a neighbour. A title draws no glass, so its control keeps its
     own corner. The glass is drawn by a layer under the items (`before:`), never by the
     group itself: a backdrop filter on the group would make it the box
     Caw's fixed drawer is laid out in. The layer stands under every item
     (`before:-z-1` in the group's own stacking context, `isolate`): a kit
     button on a fine pointer is not positioned, and an absolute layer drawn
     before it painted over it, leaving its glyph at a tenth of its ink. Over
     a page or a file (`data-glass-coated` on what holds it) the layer wears
     a second coat (theme.css `glass-coat`). -->
<div
  {...attributes}
  data-slot="tools"
  class={[
    "group/tools relative isolate glass-row before:absolute before:inset-0 before:-z-1 before:rounded-inherit before:glass-ground in-data-glass-coated:before:glass-coat before:edge-flow before:glass-backdrop before:pointer-events-none contrast-more:before:edge-ink-tx-2 contrast-more:before:backdrop-filter-none reduced-transparency:before:edge-ink-tx-2 reduced-transparency:before:backdrop-filter-none",
    // A title draws no glass, so it keeps no inset for one: its words stand
    // on the head's own line.
    // A field in it (a browser's address) has no frame of its own: the
    // glass's edge is the field's, stepping to muted ink with the caret and
    // to danger where what was typed is refused.
    "has-[input:focus]:before:edge-ink-tx-2 has-[input[aria-invalid=true]]:before:edge-ink-danger",
    form === "title" ? "before:hidden min-h-control-md p-0" : "h-control-md",
  ]}
  {@attach (glass) => (form === "title" ? undefined : placeItems(glass))}
  data-glass={{ group: "", segments: "segments", title: undefined }[form]}
>
  {@render children?.()}
</div>
<GlideTip tether={glide} />
