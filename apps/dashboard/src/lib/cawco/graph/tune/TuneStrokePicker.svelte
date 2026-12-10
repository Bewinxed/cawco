<script lang="ts">
  /**
   * Compact single-row stroke picker for Border and Outline: inline discrete
   * width presets (0, 1, 2, 4 px) beside a colour swatch button that opens an
   * anchored popover with semantic stroke colours, a custom colour well, and a
   * manual width input. Choosing a colour while width is 0 promotes width to
   * `defaultWidth` so the stroke appears immediately.
   */
  import {
    manualStep,
    type TuneStep,
    validManualValue,
  } from "@cawco/core/stage-tune";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconChevronDown } from "#lib/icons.js";
  import type { TuneFieldView } from "./tune-session.svelte";

  let {
    widthView,
    colorView,
    label,
    defaultWidth = "1px",
    onsetWidth,
    onpointWidth,
    onsetColor,
    onpointColor,
  }: {
    colorView: TuneFieldView;
    defaultWidth?: string;
    label: string;
    onpointColor: (token: string | null) => void;
    onpointWidth: (token: string | null) => void;
    onsetColor: (token: string) => void;
    onsetWidth: (token: string) => void;
    widthView: TuneFieldView;
  } = $props();

  const WIDTH_PRESETS = [
    { label: "0", value: "0px" },
    { label: "1", value: "1px" },
    { label: "2", value: "2px" },
    { label: "4", value: "4px" },
  ] as const;

  let open = $state(false);
  let hoveredColor = $state<TuneStep | null>(null);
  let widthDraft = $state("");
  let colorDraft = $state("");

  const widthDisabled = $derived(widthView.stop !== null);
  const colorDisabled = $derived(colorView.stop !== null);

  const pxOf = (raw: string | null | undefined): number => {
    const n = Number.parseFloat(raw ?? "");
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  };

  const committedPx = $derived(
    pxOf(
      widthView.manual ??
        widthView.committed?.value ??
        widthView.off?.value ??
        widthView.value
    )
  );
  const shownPx = $derived(
    pxOf(
      widthView.manual ??
        widthView.step?.value ??
        widthView.off?.value ??
        widthView.value
    )
  );
  const activeColor = $derived(hoveredColor ?? colorView.step);
  const swatchPaint = $derived(
    activeColor?.value ?? colorView.manual ?? colorView.value
  );
  const colorName = $derived(
    activeColor?.name ?? colorView.manual ?? colorView.off?.code ?? ""
  );

  const HEX6 = /^#[0-9a-f]{6}$/iu;
  const widthDraftValid = $derived(
    validManualValue(widthView.property, widthDraft)
  );
  const colorDraftValid = $derived(
    validManualValue(colorView.property, colorDraft)
  );
  const pickerHex = $derived(
    colorDraftValid && HEX6.test(colorDraftValid) ? colorDraftValid : "#2b2926"
  );

  const syncDrafts = () => {
    widthDraft = `${committedPx}px`;
    colorDraft =
      colorView.manual ??
      (HEX6.test(colorView.value) ? colorView.value : "#2b2926");
  };

  const clearPoints = () => {
    hoveredColor = null;
    onpointWidth(null);
    onpointColor(null);
  };

  const ensureVisibleWidth = () => {
    if (committedPx <= 0 && !widthDisabled) {
      onsetWidth(manualStep(defaultWidth));
    }
  };

  const commitWidth = (event: SubmitEvent) => {
    event.preventDefault();
    const valid = validManualValue(widthView.property, widthDraft);
    if (valid === null) {
      return;
    }
    clearPoints();
    onsetWidth(manualStep(valid));
  };

  const commitColor = (event: SubmitEvent) => {
    event.preventDefault();
    const valid = validManualValue(colorView.property, colorDraft);
    if (valid === null) {
      return;
    }
    clearPoints();
    ensureVisibleWidth();
    onsetColor(manualStep(valid));
    open = false;
  };

  const widthKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      return;
    }
    event.stopPropagation();
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const step = event.shiftKey ? 1 : 0.5;
      const delta = (event.key === "ArrowUp" ? 1 : -1) * step;
      const cur = Number.parseFloat(widthDraft);
      const next = Math.max(0, (Number.isFinite(cur) ? cur : 1) + delta);
      widthDraft = `${Math.round(next * 100) / 100}px`;
      const valid = validManualValue(widthView.property, widthDraft);
      if (valid !== null) {
        onpointWidth(manualStep(valid));
      }
    }
  };

  const swatchRing = (selected: boolean) =>
    selected
      ? `ring-2 ${colorView.changed ? "ring-accent" : "ring-tx"} ring-offset-1 ring-offset-bg`
      : "can-hover:hover:ring-2 can-hover:hover:ring-ui-3 ring-offset-1 ring-offset-bg";

  const presetTone = (active: boolean) => {
    if (!active) {
      return "text-tx-2 can-hover:hover:text-tx";
    }
    return widthView.changed
      ? "bg-bg font-medium text-accent ring-1 ring-ui-2"
      : "bg-bg font-medium text-tx ring-1 ring-ui";
  };
</script>

<div
  class="flex min-w-0 items-center gap-space-1"
  data-tune-field={widthView.key}
>
  <!-- biome-ignore lint/a11y/useSemanticElements: compact inline segmented control -->
  <div
    aria-label="{label} width"
    class={[
      "flex h-row-compact flex-1 items-center gap-space-1 rounded-sm border border-transparent bg-bg-2 p-space-1 transition duration-(--duration-slow) ease-out",
      widthDisabled && "pointer-events-none opacity-45",
    ]}
    onpointerleave={() => onpointWidth(null)}
    role="group"
  >
    {#each WIDTH_PRESETS as preset (preset.value)}
      {@const presetPx = Number.parseFloat(preset.value)}
      {@const active = Math.abs(committedPx - presetPx) < 0.05}
      <button
        aria-label="{label} {preset.value}"
        aria-pressed={active}
        class={[
          "focus-inset flex h-full min-w-0 flex-1 cursor-pointer items-center justify-center rounded-xs type-meta num transition duration-(--duration-slow) ease-out",
          presetTone(active),
        ]}
        disabled={widthDisabled}
        onblur={() => onpointWidth(null)}
        onclick={() => {
          onpointWidth(null);
          onsetWidth(manualStep(preset.value));
        }}
        onfocus={() => onpointWidth(manualStep(preset.value))}
        onpointerenter={() => onpointWidth(manualStep(preset.value))}
        type="button"
      >
        {preset.label}
      </button>
    {/each}
  </div>

  <Popover.Root
    onOpenChange={(next) => {
      open = next;
      if (next) {
        syncDrafts();
      } else {
        clearPoints();
      }
    }}
    {open}
  >
    <Popover.Trigger disabled={colorDisabled && widthDisabled}>
      {#snippet child({ props })}
        <Tip label={colorName || `${label} colour`}>
          {#snippet children(tip)}
            <button
              {...tip}
              {...props}
              aria-label="{label} colour: {colorName || swatchPaint}"
              class={[
                "focus-inset flex h-row-compact flex-none cursor-pointer items-center gap-space-1 rounded-sm border border-transparent bg-bg-2 px-space-2 transition duration-(--duration-slow) ease-out",
                colorDisabled && widthDisabled
                  ? "pointer-events-none opacity-45"
                  : "can-hover:hover:border-ui-2",
                open && "border-ui-2 bg-bg",
              ]}
              disabled={colorDisabled && widthDisabled}
              type="button"
            >
              <span
                aria-hidden="true"
                class={[
                  "block size-icon-16 flex-none rounded-pill border border-ui-2 bg-(--paint) transition duration-(--duration-slow) ease-out",
                  shownPx <= 0 && "opacity-45",
                ]}
                style:--paint={swatchPaint}
              ></span>
              <IconChevronDown
                class={[
                  "size-icon-16 flex-none text-tx-3 transition duration-(--duration-slow) ease-out",
                  open && "rotate-180 text-tx",
                ]}
              />
            </button>
          {/snippet}
        </Tip>
      {/snippet}
    </Popover.Trigger>

    <Popover.Content
      align="end"
      gap="tight"
      height="capped"
      onpointerleave={clearPoints}
      overflow="scroll"
      ownWidth
      pad="inset"
      side="bottom"
      style="--pop-w: var(--spacing-tune-stroke-picker-pop-w)"
      width="room"
    >
      {#if !widthDisabled}
        <form
          class="mb-space-1 flex items-center gap-space-1 border-b border-ui pb-space-2"
          onsubmit={commitWidth}
        >
          <span class="flex-none type-meta text-tx-2">Width</span>
          <input
            aria-label="Manual {label.toLowerCase()} width"
            autocomplete="off"
            bind:value={widthDraft}
            class={[
              "focus-inset h-control-xs min-w-0 flex-1 rounded-sm border bg-(--ground-down) shadow-(--sunk) px-space-2 font-mono type-meta num text-tx transition duration-(--duration-slow) ease-out",
              widthDraft.trim() && widthDraftValid === null
                ? "border-caution"
                : "border-ui-2 focus:border-accent",
            ]}
            oninput={() => {
              const valid = validManualValue(widthView.property, widthDraft);
              if (valid !== null) {
                onpointWidth(manualStep(valid));
              }
            }}
            onkeydown={widthKey}
            placeholder="1.5px"
            spellcheck="false"
            type="text"
          />
          <button
            class="focus-inset h-control-xs flex-none cursor-pointer rounded-sm bg-highlight px-space-2 type-meta font-medium text-tx transition duration-(--duration-slow) ease-out disabled:pointer-events-none disabled:opacity-40 can-hover:hover:bg-ui"
            disabled={widthDraftValid === null}
            type="submit"
          >
            Set
          </button>
        </form>
      {/if}

      {#if !colorDisabled}
        <form
          class="mb-space-1 flex items-center gap-space-1 border-b border-ui pb-space-2"
          onsubmit={commitColor}
        >
          <input
            aria-label="Pick {label.toLowerCase()} colour"
            class="h-control-xs w-control-xs flex-none cursor-pointer rounded-sm border border-ui-2 bg-transparent p-0"
            oninput={(event) => {
              colorDraft = event.currentTarget.value;
              const valid = validManualValue(colorView.property, colorDraft);
              if (valid !== null) {
                hoveredColor = null;
                onpointColor(manualStep(valid));
              }
            }}
            type="color"
            value={pickerHex}
          />
          <input
            aria-label="Manual {label.toLowerCase()} colour"
            autocomplete="off"
            bind:value={colorDraft}
            class={[
              "focus-inset h-control-xs min-w-0 flex-1 rounded-sm border bg-(--ground-down) shadow-(--sunk) px-space-2 font-mono type-meta text-tx transition duration-(--duration-slow) ease-out",
              colorDraft.trim() && colorDraftValid === null
                ? "border-caution"
                : "border-ui-2 focus:border-accent",
            ]}
            oninput={() => {
              const valid = validManualValue(colorView.property, colorDraft);
              if (valid !== null) {
                hoveredColor = null;
                onpointColor(manualStep(valid));
              }
            }}
            onkeydown={(event) => {
              if (event.key !== "Escape") {
                event.stopPropagation();
              }
            }}
            placeholder="#2b2926"
            spellcheck="false"
            type="text"
          />
          <button
            class="focus-inset h-control-xs flex-none cursor-pointer rounded-sm bg-highlight px-space-2 type-meta font-medium text-tx transition duration-(--duration-slow) ease-out disabled:pointer-events-none disabled:opacity-40 can-hover:hover:bg-ui"
            disabled={colorDraftValid === null}
            type="submit"
          >
            Set
          </button>
        </form>

        <!-- biome-ignore lint/a11y/useSemanticElements: compact swatch group -->
        <div
          aria-label="{label} colours"
          class="flex flex-wrap gap-space-2 p-space-1"
          role="group"
        >
          {#each colorView.steps as one (one.token)}
            {@const selected = colorView.committed?.token === one.token}
            <Tip label={one.name}>
              {#snippet children(tip)}
                <button
                  {...tip}
                  aria-label={one.name}
                  aria-pressed={selected}
                  class={[
                    "focus-inset block size-control-xs flex-none cursor-pointer rounded-pill border border-ui-2 bg-(--paint) transition duration-(--duration-slow) ease-out",
                    swatchRing(selected),
                  ]}
                  data-token={one.token}
                  onclick={() => {
                    clearPoints();
                    ensureVisibleWidth();
                    if (one.token !== colorView.committed?.token) {
                      onsetColor(one.token);
                    }
                    open = false;
                  }}
                  onfocus={() => {
                    hoveredColor = one;
                    onpointColor(one.token);
                  }}
                  onpointerenter={() => {
                    hoveredColor = one;
                    onpointColor(one.token);
                  }}
                  style:--paint={one.value}
                  type="button"
                ></button>
              {/snippet}
            </Tip>
          {/each}
        </div>
      {/if}
    </Popover.Content>
  </Popover.Root>
</div>
