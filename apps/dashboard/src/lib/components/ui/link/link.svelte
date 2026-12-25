<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  const linkVariants = tv({
    base: "rounded-xs focus-inset underline underline-offset-2",
    variants: {
      look: {
        /** The words' own ink, underlined under the pointer or focus. */
        words:
          "decoration-transparent transition-[text-decoration-color] duration-(--duration-fast) ease-out focus-visible:decoration-current can-hover:hover:decoration-current",
        /** As a link in rendered markdown is drawn: accent ink, underlined at rest. */
        written: "text-accent",
      },
    },
    defaultVariants: { look: "words" },
  });

  type LinkLooks = VariantProps<typeof linkVariants>;
</script>

<script lang="ts">
  /**
   * A link set in words (a card's headline opening its conversation): the
   * words keep their own role and ink, so they read as what they say, and
   * the link shows itself as the pointer rests on it or focus reaches it,
   * by an underline on every line it runs to, faded in on the control
   * clock, and focus's ring on its own box (`focus-inset`). One a person or
   * an agent wrote into a sentence reads as a link at rest (`written`). A
   * link that is an act of its own is a Button `link`; a place named in
   * words (a project, a session) is its reference chip.
   */
  import type { Snippet } from "svelte";
  import type { HTMLAnchorAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    href,
    look,
    class: className,
    children,
    ...rest
  }: WithElementRef<Omit<HTMLAnchorAttributes, "href">> &
    LinkLooks & {
      /** Where it goes. */
      href: string;
      children: Snippet;
    } = $props();
</script>

<a
  bind:this={ref}
  class={cn(linkVariants({ look }), className)}
  data-slot="link"
  {href}
  {...rest}>{@render children()}</a
>
