<script lang="ts">
  /**
   * A head's floating group (BarGlass `form="group"`) in a frame of its own
   * (bar-glass.stories.ts), on a head's row of the width asked for, holding
   * stand-in controls with no store read, so the canvas forces every state
   * of each: `three`, a group of three bar items, leading, middle and
   * trailing; `selected`, the same with its middle item on; `counted`, a
   * counted item beside a plain neighbour; `mode`, the mode switch
   * (BarSegments, its three glyphs, `chosen` the chosen one) alone in its
   * glass; `toolbar`, a group of four bar items `c-bar-groups-gap` before
   * the mode switch; `kit`, a kit Button and Toggle standing in one glass;
   * `widths`, a design graph's Width as its View draws it (Adapt, then
   * each of core's `GRAPH_WIDTHS` under its device's glyph), `picked` chosen
   * and `suggested` the story's own, marked while another is chosen.
   */
  import { GRAPH_WIDTHS } from "@cawco/core/stage";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Toggle } from "#lib/components/ui/toggle/index.js";
  import {
    IconAdaptLinear,
    IconChat,
    IconFolder,
    IconInteract,
    IconMonitorLinear,
    IconMore,
    IconPen,
    IconPhoneLinear,
    IconPin,
    IconRefresh,
    IconSearch,
    IconTabletLinear,
    IconTuning,
    IconWideLinear,
  } from "#lib/icons.js";
  import { BarGlass, BarItem, BarSegments } from "./index.js";

  type Mode = "interact" | "comment" | "draw";
  const MODES: readonly {
    value: Mode;
    label: string;
    icon: typeof IconPin;
    keys: string;
  }[] = [
    {
      value: "interact",
      label: "Interact",
      icon: IconInteract,
      keys: "V",
    },
    { value: "comment", label: "Comment", icon: IconPin, keys: "C" },
    { value: "draw", label: "Draw", icon: IconPen, keys: "D" },
  ];

  let {
    width,
    holds,
    count = 3,
    pressed = false,
    chosen = "interact",
    picked = "adapt",
    suggested = null,
  }: {
    /** The frame's width, px. */
    width: number;
    /** What the glass holds. */
    holds:
      "three" | "selected" | "counted" | "mode" | "toolbar" | "kit" | "widths";
    /** The counted item's number (`counted`). */
    count?: number;
    /** The counted item is on (`counted`): a toggle held pressed. */
    pressed?: boolean;
    /** The mode switch's chosen segment (`mode`, `toolbar`). */
    chosen?: Mode;
    /** The Width's chosen width, px, or `adapt` (`widths`). */
    picked?: "adapt" | number;
    /** The story's own width, px, marked while another is chosen (`widths`). */
    suggested?: number | null;
  } = $props();

  const DEVICES = {
    phone: { icon: IconPhoneLinear, name: "Phone" },
    tablet: { icon: IconTabletLinear, name: "Tablet" },
    desk: { icon: IconMonitorLinear, name: "Desktop" },
    wide: { icon: IconWideLinear, name: "Wide" },
  } as const;
  /** The Width's segments, as the design graph's View lists them. */
  const widthSegments = $derived([
    { value: "adapt", icon: IconAdaptLinear, label: "Adapt" },
    ...GRAPH_WIDTHS.map((one) => ({
      value: String(one.value),
      icon: DEVICES[one.device].icon,
      label: `${DEVICES[one.device].name}, ${one.value}`,
      suggested: one.value === suggested,
    })),
  ]);
  // The story's chosen width, until a press picks another.
  let widthValue = $derived(String(picked));

  // The story's chosen mode, until a press picks another (it follows the
  // story's args while mounted: house/follows-props).
  let mode = $derived(chosen);
</script>

{#snippet modes()}
  <BarSegments label="Mode" segments={MODES} bind:value={mode} />
{/snippet}

<div
  class="@container/shell contain-layout w-(--frame-w) bg-bg-2 pbe-space-8"
  style:--frame-w={`${width}px`}
>
  <header
    class="flex h-control-lg items-center justify-end gap-space-1 bg-bg pe-space-3 ps-space-3"
  >
    <span class="me-auto truncate type-label text-tx">index.html</span>
    {#if holds === "mode"}
      {@render modes()}
    {:else if holds === "widths"}
      <BarSegments
        label="Width"
        segments={widthSegments}
        bind:value={widthValue}
      />
    {:else if holds === "toolbar"}
      <div class="flex items-center gap-2">
        <BarGlass form="group">
          <BarItem icon={IconSearch} label="Search" tip={false} />
          <BarItem count={3} icon={IconFolder} label="Files, 3" tip={false} />
          <BarItem icon={IconTuning} label="Inspect" pressed tip={false} />
          <BarItem icon={IconMore} label="More" tip={false} />
        </BarGlass>
        {@render modes()}
      </div>
    {:else}
      <BarGlass form="group">
        {#if holds === "three" || holds === "selected"}
          <BarItem icon={IconSearch} label="Search" tip={false} />
          <BarItem
            icon={IconTuning}
            label="Inspect"
            pressed={holds === "selected"}
            tip={false}
          />
          <BarItem icon={IconRefresh} label="Reload" tip={false} />
        {:else if holds === "counted"}
          <BarItem
            {count}
            icon={IconChat}
            label={`Comments, ${count} open`}
            {pressed}
            tip={false}
          />
          <BarItem icon={IconRefresh} label="Reload" tip={false} />
        {:else}
          <Button aria-label="Reload" size="icon-sm" variant="ghost">
            <IconRefresh />
          </Button>
          <Toggle aria-label="Inspect" size="sm">
            <IconTuning />
          </Toggle>
        {/if}
      </BarGlass>
    {/if}
  </header>
</div>
