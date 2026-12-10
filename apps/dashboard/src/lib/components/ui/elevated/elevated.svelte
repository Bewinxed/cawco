<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * The surfaces on the ladder. A panel (a card) stands in the page's flow
   * and rises one step, edged as a step (`surface-flow`), as does an inset
   * panel, set into another surface's body (an opened form in its section's
   * card, a confirm under its switch, a tile in a dialog), its corner the
   * small one, concentric with the surface round it, and a reply's Preview
   * frame, padded by its own token (`preview-frame`) round what it shows; a
   * float (a
   * popover's or a menu's card, a tray, a bar that hangs over the page), a
   * sheet (a float standing on the screen's foot, its top corners round), a
   * side sheet (a float standing the screen's height along one of its
   * edges, square), a
   * note (a line floating over what it is about: the transcript's catch-up
   * line) and a dialog open over what they come from and rise two, edged as
   * a float (`surface`).
   *
   * A run (`run`) is one part of a run of lifted parts read as one surface
   * (the reader's turns in a transcript, turn/Well): one step above the
   * surface it stands in (theme.css `lift`, as a badge stands), and what
   * stands in it a step above that (`steps-up`). The lift is drawn under
   * its content (`::before`), so a part can open without clipping what
   * lands in it. A
   * later part (`data-grouped`) opens its top, square there; a part another
   * follows (`data-runs-on`) drops its bottom edge and corners; the
   * hairline from the part above is `::after`, across the content's column
   * (`--pad`); a part whose content is away (`data-lifted`) folds its
   * surface away; a chosen part (`data-selected`) lets the selection pill
   * under it show through.
   *
   * `flush`: what it holds runs to its edge and is clipped there (a table,
   * a list of rows, a picture), so it takes no padding of its own.
   * `pad: "tile"`: a tile whose content is a well of its own (the stat
   * tile, DESIGN.md's one card inside a card), a half step in.
   * `pad: "desk"`: a card whose content reads close to its edge on a desk,
   * a half step in there and a whole one on a phone (Home's cards: an ask
   * card and the cards of what is moving pad the same).
   * `pad: "rows"`: a card of rows (ui/row) whose rows bring their own block
   * room, so the card adds only what tops that room up to `desk`'s: its
   * rows' words stand as far from its edges as an ask card's do.
   * `press`: the whole card is one control (a link, a button): it tints
   * under the pointer and the press, and holds still (DESIGN.md, Motion).
   * `bare` (the component's): it stands in a surface of its own that draws
   * its ground, edge and room (a decision in the composer's shell, a fault
   * filling its pane), so it draws none and takes no step.
   *
   * Its level is its recipe's (theme.css `surface-flow` a step up off what
   * holds it, `surface` two): CSS alone, so written on an element the
   * caller must keep as its own (a bits-ui part, a node made in script),
   * the recipe is `elevatedVariants` and nothing more.
   */
  export const elevatedVariants = tv({
    base: "relative",
    variants: {
      look: {
        panel: "surface-flow rounded-lg p-space-4",
        inset: "surface-flow rounded-sm p-space-4",
        preview: "surface-flow rounded-lg preview-frame",
        float: "surface rounded-lg p-space-2",
        dialog: "surface rounded-xl p-space-4",
        sheet: "surface rounded-t-lg",
        /* The side panel as a phone's sheet (SideSheet): its top corners a
           pane's, concentric with the head's glass in them as the panel's
           are beside a page (theme.css `--radius-pane`). */
        "pane-sheet": "surface rounded-t-pane",
        side: "surface rounded-none",
        note: "surface rounded-sm px-space-3 py-space-2",
        /* One step up in its role's ink, as a badge stands (the decisions
           ledger, L10): the lift's ground, edge and ring, its words and
           ring in the `ink-<role>` its caller names beside it (a hub's
           band, a meter's cell at its limit, a turn's mark). */
        tint: "lift lift-tint",
        run: [
          "isolate min-w-0 rounded-sm steps-up data-grouped:rounded-ss-none data-grouped:rounded-se-none data-runs-on:rounded-ee-none data-runs-on:rounded-es-none",
          "data-selected:before:bg-transparent",
          "before:absolute before:inset-0 before:-z-1 before:rounded-sm before:lift motion-safe:before:transition-run-surface theme-flip:before:transition-none data-grouped:before:edge-open-top data-grouped:before:rounded-ss-none data-grouped:before:rounded-se-none data-runs-on:before:edge-open-bottom data-runs-on:before:rounded-ee-none data-runs-on:before:rounded-es-none data-lifted:before:opacity-0",
          "after:absolute after:inset-x-elevated-pad after:-inset-bs-px after:h-px after:bg-ui after:opacity-0 motion-safe:after:transition-[opacity] motion-safe:after:duration-(--duration-slow) motion-safe:after:ease-out theme-flip:after:transition-none not-data-lifted:data-grouped:after:opacity-100 data-lifted:after:opacity-0",
        ],
      },
      pad: {
        tile: "p-space-2",
        desk: "desk:p-space-2",
        rows: "py-space-2 desk:px-space-2 desk:py-0",
      },
      flush: { true: "overflow-clip p-0" },
      press: {
        true: "press-tint select-none transition-[background-color] duration-(--duration-fast) ease-out hover:bg-ui",
      },
    },
    defaultVariants: { look: "float" },
  });

  export type ElevatedLooks = VariantProps<typeof elevatedVariants>;

  /** The elements a surface is written as. */
  export type ElevatedElement =
    | "div"
    | "section"
    | "article"
    | "aside"
    | "header"
    | "figure"
    | "form"
    | "ul"
    | "li"
    | "p"
    | "a"
    | "button";
</script>

<script lang="ts">
  /**
   * A surface on the ladder (theme.css `surface`): its ground and shadow
   * stand above the surface it opens in, and whatever opens inside it rises
   * from it in turn, by its recipe alone.
   */
  import type { Snippet } from "svelte";
  import type {
    HTMLAnchorAttributes,
    HTMLAttributes,
    HTMLButtonAttributes,
  } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    as = "div",
    look = "float",
    pad,
    flush = false,
    press = false,
    bare = false,
    class: className,
    children,
    ...rest
  }: WithElementRef<
    HTMLAttributes<HTMLElement> &
      Pick<HTMLAnchorAttributes, "href"> &
      Pick<HTMLButtonAttributes, "type" | "disabled">
  > &
    ElevatedLooks & {
      /** The element it is written as; a `div` unless the content asks for another. */
      as?: ElevatedElement;
      /** It stands in a surface of its own, which draws it: no surface here. */
      bare?: boolean;
      children: Snippet;
    } = $props();
</script>

<svelte:element
  this={as}
  bind:this={ref}
  data-slot="elevated"
  class={bare
    ? cn("relative", className)
    : cn(elevatedVariants({ look, pad, flush, press }), className)}
  {...rest}
>
  {@render children()}
</svelte:element>
