<script lang="ts">
  /**
   * A link set in words (a card's headline opening its conversation): the
   * words keep their own role and ink, so they read as what they say, and
   * the link shows itself as the pointer rests on it or focus reaches it,
   * by an underline on every line it runs to, faded in on the control
   * clock, and focus's ring on its own box (`focus-inset`). A link that
   * must read as one at rest is a Button `link`; a place named in words
   * (a project, a session) is its reference chip.
   */
  import type { Snippet } from "svelte";
  import type { HTMLAnchorAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    href,
    class: className,
    children,
    ...rest
  }: WithElementRef<Omit<HTMLAnchorAttributes, "href">> & {
    /** Where it goes. */
    href: string;
    children: Snippet;
  } = $props();
</script>

<a
  bind:this={ref}
  class={cn(
    "rounded-xs focus-inset underline decoration-transparent underline-offset-2 transition-[text-decoration-color] duration-(--duration-fast) ease-out focus-visible:decoration-current can-hover:hover:decoration-current",
    className
  )}
  data-slot="link"
  {href}
  {...rest}>{@render children()}</a
>
