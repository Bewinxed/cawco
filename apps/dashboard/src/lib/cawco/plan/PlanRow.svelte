<script lang="ts">
  /**
   * A row of the plan's card (theme.css `plan-row`): a link where it has a
   * way of its own, a button where a press does something, else words that
   * stand, which no pointer lights. One a chip brought the person to is lit
   * whichever it is.
   */
  import type { Snippet } from "svelte";
  import type { ClassValue, HTMLAttributes } from "svelte/elements";

  let {
    children,
    class: className,
    href,
    lit = false,
    onpress,
    outside = false,
    ...rest
  }: Omit<HTMLAttributes<HTMLElement>, "class" | "onclick"> & {
    children: Snippet;
    class?: ClassValue;
    href?: string;
    /** A chip brought the person to it. */
    lit?: boolean;
    onpress?: () => void;
    /** Its way leads out of CawCo. */
    outside?: boolean;
  } = $props();

  const tag = $derived.by(() => {
    if (href !== undefined) {
      return "a";
    }
    return onpress ? "button" : "div";
  });
</script>

<svelte:element
  this={tag}
  {...rest}
  data-flip
  class={["plan-row", tag !== "div" && "press-tint focus-inset", className]}
  data-row-lit={lit || (tag === "div" ? "false" : undefined)}
  {href}
  onclick={onpress}
  rel={outside ? "noreferrer" : undefined}
  target={outside ? "_blank" : undefined}
  type={tag === "button" ? "button" : undefined}
>
  {@render children()}
</svelte:element>
