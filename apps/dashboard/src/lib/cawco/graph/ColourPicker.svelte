<script lang="ts">
  /**
   * The colour picker of a colour control (DialColour): Ark UI's
   * ColorPicker drawn inline (Zag's machine, maintained by the Chakra team),
   * a saturation and brightness area, hue and opacity sliders, and the
   * platform's eyedropper where the browser has one. A colour picked is
   * written back in the form and precision `value` was written in (dials.ts
   * `colourLike`). Its host places it: in the kit's Popover under the field
   * on a desk, under its row across the face on a phone (Dials).
   */
  import {
    ColorPicker,
    type ColorPickerValueChangeDetails,
    parseColor,
  } from "@ark-ui/svelte/color-picker";
  import { graphWords } from "@cawco/core/words/graph";
  import { buttonVariants } from "#lib/components/ui/button/index.js";
  import { edgeVariants } from "#lib/components/ui/elevated/index.js";
  import { IconPipette } from "#lib/icons.js";
  import { colourLike, rgbaOf } from "./dials";

  const words = graphWords.dials;

  let {
    value,
    wide = false,
    onchange,
    onclose,
  }: {
    value: string;
    /** Across a face (a phone's): its area half as tall as wide, so it and its sliders stand in the drawer. */
    wide?: boolean;
    onchange: (next: string) => void;
    /** Escape on a thumb: the host puts the picker away. */
    onclose: () => void;
  } = $props();

  /** The colour as the picker holds it. */
  const picked = $derived(parseColor(rgbaOf(value)));
  const pick = (details: ColorPickerValueChangeDetails) => {
    const next = colourLike(details.value.toString("rgba"), value);
    if (next !== value) {
      onchange(next);
    }
  };
  /** The browser can take a colour from the screen (Chromium's EyeDropper). */
  const dropper = typeof window !== "undefined" && "EyeDropper" in window;
  /**
   * Zag's thumbs keep Escape to themselves (`stopPropagation`), so the
   * popover never hears it: a thumb's Escape puts the picker away as the
   * popover's own would.
   */
  const close = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      onclose();
    }
  };
  const thumb = edgeVariants({
    rise: "flow",
    class:
      "block size-4 rounded-pill border-2 border-ground-above outline-none focus-halo",
  });
</script>

<ColorPicker.Root
  class="flex flex-col gap-items coarse:gap-groups"
  inline
  onValueChange={pick}
  value={picked}
>
  <ColorPicker.Area
    aria-label={words.area}
    class={["relative w-full touch-none", wide ? "aspect-2/1" : "aspect-4/3"]}
  >
    <ColorPicker.AreaBackground class="size-full rounded-sm" />
    <ColorPicker.AreaThumb
      aria-label={words.area}
      class={thumb}
      onkeydown={close}
    />
  </ColorPicker.Area>
  <div class="flex min-w-0 items-center gap-items">
    {#if dropper}
      <ColorPicker.EyeDropperTrigger
        aria-label={words.eyedropper}
        class={buttonVariants({
          variant: "ghost",
          size: "icon-sm",
          tone: "quiet",
        })}
      >
        <IconPipette />
      </ColorPicker.EyeDropperTrigger>
    {/if}
    <!-- Under a finger each slider takes a touch 44px tall, and the two
         stand apart by what that takes. -->
    <div
      class="flex min-w-0 flex-1 flex-col gap-items px-items coarse:gap-sections"
    >
      <ColorPicker.ChannelSlider
        channel="hue"
        class="hitbox pointer-coarse:hitbox:touch-area relative flex h-3 w-full touch-none items-center"
      >
        <ColorPicker.ChannelSliderTrack
          class={["h-3 w-full rounded-pill", edgeVariants({ rise: "sunk" })]}
        />
        <ColorPicker.ChannelSliderThumb
          aria-label={words.hue}
          class={[thumb, "-translate-x-1/2 -translate-y-1/2"]}
          onkeydown={close}
        />
      </ColorPicker.ChannelSlider>
      <ColorPicker.ChannelSlider
        channel="alpha"
        class="hitbox pointer-coarse:hitbox:touch-area relative flex h-3 w-full touch-none items-center"
      >
        <ColorPicker.TransparencyGrid
          class="absolute inset-0 rounded-pill"
          size="calc(var(--spacing) * 2)"
        />
        <ColorPicker.ChannelSliderTrack
          class={[
            "relative h-3 w-full rounded-pill",
            edgeVariants({ rise: "sunk" }),
          ]}
        />
        <ColorPicker.ChannelSliderThumb
          aria-label={words.alpha}
          class={[thumb, "-translate-x-1/2 -translate-y-1/2"]}
          onkeydown={close}
        />
      </ColorPicker.ChannelSlider>
    </div>
  </div>
</ColorPicker.Root>
