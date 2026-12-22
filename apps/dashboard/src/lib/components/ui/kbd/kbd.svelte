<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /* A key stands as the neutral badge does (ui/badge): one step above the
     surface it is in (theme.css `lift`: that level's clean ground and the
     edge rule's one step), in strong ink, a tooltip's included. On a primary button's coral
     it lies flat, ringed in its wash (`edge-flat`). Its word is
     trimmed to its capitals (design.css `mark-line mark-cap`), and a key's
     symbol is text too: the house face's own glyph (keys.ts), set in
     `--font-keys` so every font set draws the same, trimmed alike, so each
     sits centred on its cap whatever the face. */
  const kbdVariants = tv({
    base: "pointer-events-none inline-flex h-icon-20 w-fit min-w-5 select-none items-center justify-center gap-inside rounded-xs lift px-inside text-tx type-meta key-face [&_svg:not([class*='size-'])]:size-icon-16",
    variants: {
      /**
       * A key named in a hint (the default): in a primary button (ui/button `default`, its
       * `data-variant`) the button's `on-action` ink straight on the coral,
       * the measured fill (DESIGN.md, The White On Coral Rule: white on that
       * ink at 20% over the coral read 3.33:1), the key drawn by an edge of
       * that ink at 20% inside it, read off its button as the keycap reads
       * its option, so a button that turns primary turns its keys with it.
       *
       * An option chip's keycap digit (DESIGN.md, Option chip: "option
       * chips (30px, 8px radius, keycap digits)"): the code face at the meta
       * size in strong ink (Typography, Code: "code, commands, paths, tool
       * names, keycaps"), on the spacing ladder's 18px; filled vermillion with
       * a white digit when its option is picked (Colors, Chosen option:
       * `action-solid`, `chip-chosen-ink`), read off the option it stands
       * in (`group/option`: ui/chip's `option`, every ui/option-group item):
       * checked, pressed or a record of the pick (`data-chosen`). The fill
       * turns over --duration-fast where motion is welcome. Under a finger
       * an option that names its key with `reach="keyboard"` wears none
       * (the decision host's options, as its Send). It is the option's pick
       * mark, named as such (`data-option-mark`): with Comment on, a press on
       * it picks, and one on the rest of its option comments (preview
       * overlay pick.ts `markAt`), however much the option's control holds.
       */
      look: {
        key: "mark-line mark-cap group-data-[variant=primary]/button:bg-transparent group-data-[variant=primary]/button:edge-flat group-data-[variant=primary]/button:edge-ink-on-accent-wash group-data-[variant=primary]/button:text-on-accent",
        keycap:
          "inline-grid h-4 min-w-4 flex-none place-items-center type-code text-tx leading-none group-aria-checked/option:bg-accent group-aria-checked/option:text-on-accent group-aria-pressed/option:bg-accent group-aria-pressed/option:text-on-accent group-data-chosen/option:bg-accent group-data-chosen/option:text-on-accent motion-safe:[transition:background-color_var(--duration-fast)_var(--ease-out),color_var(--duration-fast)_var(--ease-out)]",
      },
      /** Its figures in tabular widths (DESIGN.md, The Tabular Figure Rule). */
      figures: { tabular: "tabular-nums" },
      /** A key hint, drawn only where there is a keyboard to press it: a
          touch screen (a coarse pointer) has none. */
      reach: { keyboard: "coarse:hidden" },
    },
    defaultVariants: { look: "key" },
  });

  type KbdLooks = VariantProps<typeof kbdVariants>;
</script>

<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";
  import { keyNamed } from "./keys.js";

  let {
    ref = $bindable(null),
    class: className,
    look,
    figures,
    reach,
    name,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> &
    KbdLooks & {
      /** The key it names, as a hint writes it (`⌘`, `Shift`, `K`, `Esc`):
          a modifier's or special key's cap draws as keys.ts names it, read
          out by its name, anything else as its word. */
      name?: string;
    } = $props();

  const named = $derived(name === undefined ? undefined : keyNamed(name));
</script>

<!-- mark-line: the key look is the mark line itself (kbdVariants' `mark-line mark-cap`), a keycap's digit stands alone -->
<kbd
  class={cn(kbdVariants({ look, figures, reach }), className)}
  data-option-mark={look === "keycap" || undefined}
  data-slot="kbd"
  bind:this={ref}
  {...restProps}
>
  {#if named && named.cap === named.name}
    <span>{named.cap}</span>
  {:else if named}
    <span
      aria-hidden="true"
      class="key-glyph"
      style:--key-rise={named.rise ? `${named.rise}em` : undefined}
      >{named.cap}</span
    ><span class="sr-only">{named.name}</span>
  {:else if name !== undefined}
    <span>{name}</span>
  {:else if look === "keycap"}
    {@render children?.()}
  {:else}
    <span>{@render children?.()}</span>
  {/if}
</kbd>
