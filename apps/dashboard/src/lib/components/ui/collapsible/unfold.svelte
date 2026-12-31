<script lang="ts" module>
  import type { TransitionConfig } from "svelte/transition";
  import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { opensFromNothing } from "./opens.js";

  /**
   * The gap `node` brings to the column it stands in, handed to the fold,
   * which gives it back while it is shut: no stylesheet reads its parent's.
   * A flex column's alone, which a margin takes back; a grid's stands
   * between its tracks whatever its items' margins, and so does a wrapping
   * row's between its lines, no line being shorter than nothing: that row
   * gives it back itself (design.css `folds-line-*`).
   */
  function handGap(node: HTMLElement): void {
    const column = node.parentElement;
    let gap = 0;
    if (column && column.childElementCount > 1) {
      const { display, flexDirection, rowGap } = getComputedStyle(column);
      gap =
        display.includes("flex") && flexDirection.startsWith("column")
          ? Number.parseFloat(rowGap) || 0
          : 0;
    }
    node.style.setProperty("--fold-gap", `${gap}px`);
  }
  const handed = (node: HTMLElement): boolean =>
    node.style.getPropertyValue("--fold-gap") !== "";

  /** How long Svelte keeps it: as long as the stylesheet's fold runs (design.css `fold`). */
  const stays = (token: "--duration-base" | "--duration-slow") => ({
    duration: motionOk.current ? dur(token) : 0,
  });

  /**
   * It comes: it opens from nothing, once its gap is known. Turned back on
   * its way out, it stands in the page already and goes on from where it is.
   * With `goes`, for a row that folds on a track of its own too (design.css
   * `folds-away`).
   */
  export function comes(node: HTMLElement, on = true): TransitionConfig {
    if (!on) {
      return { duration: 0 };
    }
    if (!handed(node)) {
      opensFromNothing(node, () => handGap(node));
    }
    return stays("--duration-slow");
  }

  /**
   * It goes: Svelte makes it `inert`, on which it shuts, and takes it out
   * once it has. A row that flew out of its list has shut behind that
   * already (`data-flown`).
   */
  export function goes(node: HTMLElement, on = true): TransitionConfig {
    if (!on || node.hasAttribute("data-flown")) {
      return { duration: 0 };
    }
    if (!handed(node)) {
      handGap(node);
    }
    return stays("--duration-base");
  }
</script>

<script lang="ts">
  /**
   * What an `{#if}` or an `{#each}` puts in and takes away, folding open and
   * shut on the kit's one fold (design.css `fold`): the root of the block,
   * round what comes and goes. Svelte keeps it in the page while it shuts,
   * its content as it last was; the stylesheet moves it both ways, and a
   * change part way turns it back from where it is drawn. One in the page as
   * its parent mounts stands open. In a line of a mark and its words it is a
   * box (`data-box`), its words' room their own.
   *
   * `listed`: it stands in a `reflow` list (motion/rows), under a row that
   * is a box of it (`data-flip="box"`), and is a row of that list
   * (`data-flip`): it is in the layout or out of it at once, so the list
   * reads one change and moves it as it moves every row: uncovered as it
   * comes, a copy of it closing where it stood as it goes, the row's edge
   * travelling on a clip and the rows after it sliding on transforms.
   * Folded on its own track there, it laid the list out on every frame, and
   * every row under it was painted again.
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";

  let {
    as = "div",
    class: className,
    comesIn = true,
    goesOut = true,
    enters = false,
    inline = false,
    listed = false,
    children,
    ...rest
  }: Omit<HTMLAttributes<HTMLElement>, "class"> & {
    /** Its element: a `span` where it stands in a line of words. */
    as?: "div" | "span";
    /** Its place in what holds it (a grid's columns, a flex line's basis, the room round it), never a look or a padding: those are its content's, which folds. */
    class?: string;
    /** It folds open as it comes; else it is there at once. */
    comesIn?: boolean;
    /** It folds shut as it goes; else it is gone at once. */
    goesOut?: boolean;
    /** It opens with the parent that mounts it too. */
    enters?: boolean;
    /** It stands in a line of words, on their baseline. */
    inline?: boolean;
    /** Its `reflow` list makes its room, rather than its own fold. */
    listed?: boolean;
    children: Snippet;
  } = $props();

  /** Mounted by its parent, which plays no intro of Svelte's. */
  const withParent = (node: HTMLElement) => {
    comes(node);
  };
</script>

<svelte:element
  this={as}
  data-slot={listed ? "listed" : "fold"}
  {...rest}
  class={listed ? className : cn("fold", className)}
  data-box={!listed || undefined}
  data-flip={listed ? "" : undefined}
  data-inline={(inline && !listed) || undefined}
  data-open={!listed || undefined}
  {@attach enters && !listed ? withParent : undefined}
  in:comes={comesIn && !listed}
  out:goes={goesOut && !listed}
>
  <svelte:element this={as} data-slot="fold-clip"
    >{@render children()}</svelte:element
  >
</svelte:element>
