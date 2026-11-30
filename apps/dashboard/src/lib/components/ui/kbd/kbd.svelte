<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
  import { tv } from "#lib/utils.js";

  /* A key stands as the neutral badge does (ui/badge): one step above the
     surface it is in (theme.css `lift`: that level's clean ground, the
     ladder's ring, night rim and tightest shadow), in strong ink; on a
     tooltip's inverted ink, one step above that ink (theme.css `tip-key`).
     On a primary button's coral it lies flat in its wash. Its word is
     trimmed to its capitals (design.css `mark-line mark-cap`) and a key's
     symbol (IconKeySymbol, keys.ts) stands at the cap height, so each sits
     centred on its cap whatever the face. */
  const kbdVariants = tv({
    base: "pointer-events-none inline-flex h-icon-lg w-fit min-w-5 select-none items-center justify-center gap-space-1 rounded-xs lift px-space-1 text-tx type-meta [&_svg:not([class*='size-'])]:size-icon-sm",
    variants: {
      /**
       * A key named in a hint (the default): in a tooltip it stands one
       * step above the tooltip's ink (theme.css `tip-key`); in a primary button (ui/button `default`, its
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
       * (the decision host's options, as its Send).
       */
      look: {
        key: "mark-line mark-cap in-data-[slot=tooltip-content]:tip-key group-data-[variant=default]/button:bg-transparent group-data-[variant=default]/button:shadow-none group-data-[variant=default]/button:text-on-accent group-data-[variant=default]/button:inset-ring group-data-[variant=default]/button:inset-ring-on-accent-wash",
        keycap:
          "inline-grid h-space-4 min-w-space-4 flex-none place-items-center font-mono text-tx leading-none group-aria-checked/option:bg-accent group-aria-checked/option:text-on-accent group-aria-pressed/option:bg-accent group-aria-pressed/option:text-on-accent group-data-chosen/option:bg-accent group-data-chosen/option:text-on-accent motion-safe:[transition:background-color_var(--duration-fast)_var(--ease-out),color_var(--duration-fast)_var(--ease-out)]",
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
  import { placeIconCut } from "@cawco/icons/cut";
  import type { HTMLAttributes } from "svelte/elements";
  import { IconKeySymbol } from "#lib/icons.js";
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
          a modifier's or special key's symbol draws as its glyph, read out
          by its name (keys.ts), anything else as its word. */
      name?: string;
    } = $props();

  const named = $derived(name === undefined ? undefined : keyNamed(name));

  // A small piece, a badge's size: an icon among its children is Solar's
  // linear cut (@cawco/icons/cut).
  placeIconCut(() => "linear");
</script>

<!-- mark-line: the key look is the mark line itself (kbdVariants' `mark-line mark-cap`), a keycap's digit stands alone -->
<kbd
  class={cn(kbdVariants({ look, figures, reach }), className)}
  data-slot="kbd"
  bind:this={ref}
  {...restProps}
>
  {#if named}
    <IconKeySymbol class="size-(--icon-cap)" symbol={named.symbol} /><span
      class="sr-only">{named.name}</span
    >
  {:else if name !== undefined}
    <span>{name}</span>
  {:else if look === "keycap"}
    {@render children?.()}
  {:else}
    <span>{@render children?.()}</span>
  {/if}
</kbd>
