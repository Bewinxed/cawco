<script lang="ts">
  /**
   * The top bar's glass (bar-glass's surface brief, "The top bar's glass,
   * Caw's head and its cards"; its phone form, that brief's "The phone's
   * glass", the owner's pick in decisions/caw-phone-shape): one group on
   * the bar's control height, a capsule of the panel's glass holding the
   * bar's borderless items concentric inside it, Caw's head last at the
   * edge. Under the desk line it is Caw's own glass, standing the bar's
   * phone margin (`c-bar-phone-edge`, the Shell's trailing pad) in from the
   * screen's trailing edge, as the sidebar toggle's glyph stands from the
   * leading one: square on its trailing side and round on its leading one,
   * edged all round, its centre on the tabs' centre line as the toggle's
   * glyph's is (on a page with no tabs, the line the two share).
   *
   * Its form follows the shell, not the window: the phone form answers to
   * the `shell` container (`@max-desk/shell`, the shell's root, as wide as
   * the window), so a frame of any width draws the form its own width
   * would. It knows nothing of the stores: what it holds arrives as
   * `children` (the bar's controls) and `head` (Caw's head). A host's own attributes land on the
   * glass's element: a primitive's list props (a tablist's role, its id and
   * ref, so the glass is the list and each segment one of its items), a
   * label, `data-` marks.
   *
   * `form="group"` is the same capsule as a head's trailing group (The
   * Title Bars Follow Liquid Glass Rule: "Each group is one capsule of the
   * panel's glass … the top bar's trailing group its recipe"): the capsule
   * and its items at every width, with no Caw tab.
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
    head,
    children,
    form = "bar",
    ...attributes
  }: Omit<HTMLAttributes<HTMLDivElement>, "children" | "class"> & {
    /** Caw's head, last in the group, at the edge (the top bar's; a group has none). */
    head?: Snippet;
    /**
     * `bar`: the top bar's trailing group, Caw's tab under the shell's desk
     * line. `group`: the same capsule at every width, a head's floating
     * group of bare symbols (a project's head), with no tab.
     */
    form?: "bar" | "group" | "title";
    /** The bar's controls ahead of the head (Files, Jump, the machines). */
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
     before it painted over it, leaving its glyph at a tenth of its ink. Caw, the phone group's
     one item, is the glass's whole box there. -->
<div
  {...attributes}
  data-slot="tools"
  class={[
    "group/tools relative isolate glass-row before:absolute before:inset-0 before:-z-1 before:rounded-inherit before:glass-ground before:edge-flow before:glass-backdrop before:pointer-events-none contrast-more:before:edge-ink-tx-2 contrast-more:before:backdrop-filter-none reduced-transparency:before:edge-ink-tx-2 reduced-transparency:before:backdrop-filter-none",
    // A title's words may take two lines on a phone (ArtifactMenu): its
    // ground grows with them.
    form === "title" ? "before:hidden min-h-control-md" : "h-control-md",
    // The top bar's glass says the room above it to the window's top
    // (`--bar-room`: centred in the bar on a desk, `--tools-top` down on a
    // phone), where a counted item's badge stops its lift (BarItem).
    form === "bar" &&
      "[--bar-room:var(--spacing-top-bar-glass)] @max-desk/shell:[--bar-room:var(--tools-top)] @max-desk/shell:self-start @max-desk/shell:h-control-sm @max-desk/shell:mt-tools-top @max-desk/shell:p-0 @max-desk/shell:rounded-tools-round @max-desk/shell:rounded-e-none @max-desk/shell:[&_[data-bar-item]]:rounded-e-none @max-desk/shell:[&_[data-bar-item]]:w-control-sm @max-desk/shell:[&_[data-bar-item]]:min-w-control-sm @max-desk/shell:[&_[data-bar-item]]:h-control-sm",
  ]}
  {@attach (glass) => (form === "title" ? undefined : placeItems(glass))}
  data-bar-group={form === "bar" ? "" : undefined}
  data-glass={form === "title" ? undefined : ""}
  style:--tools-top={"var(--spacing-bar-glass-tools-top)"}
  style:--tools-round="var(--spacing-bar-glass-tools-round)"
>
  {@render children?.()}
  {@render head?.()}
</div>
<GlideTip tether={glide} />
