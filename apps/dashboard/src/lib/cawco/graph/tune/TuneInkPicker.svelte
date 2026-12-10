<script lang="ts">
  /**
   * Colour-token picker in Framer's inspector grammar: short semantic palettes
   * (<= 8 inks) sit inline inside one compact recessed strip with crisp swatches
   * and the active or hovered token name right-aligned; larger palettes open an
   * anchored swatch-grid popover. Hovering or focusing any swatch previews it
   * live on the drawing.
   */
  import {
    manualStep,
    type TuneStep,
    validManualValue,
  } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconChevronDown, IconPlus } from "#lib/icons.js";
  import { stepSaid, type TuneFieldView } from "./tune-session.svelte";

  let {
    view,
    label,
    onset,
    onpoint,
    allowClear = false,
  }: {
    allowClear?: boolean;
    view: TuneFieldView;
    label: string;
    onset: (token: string) => void;
    onpoint: (token: string | null) => void;
  } = $props();

  /** Maximum swatches shown inline before moving into an anchored grid popover. */
  const INLINE_MAX = 8;

  let open = $state(false);
  let customOpen = $state(false);
  let hovered = $state<TuneStep | null>(null);
  let hoveredClear = $state(false);
  let draft = $state("");

  const isTransparent = (val: string | null | undefined) => {
    const t = (val ?? "").trim().toLowerCase();
    return (
      t === "transparent" ||
      t === "rgba(0, 0, 0, 0)" ||
      t === "rgb(0 0 0 / 0)" ||
      t === "none"
    );
  };

  const disabled = $derived(view.stop !== null || view.steps.length === 0);
  const inline = $derived(view.steps.length <= INLINE_MAX);
  const clearActive = $derived(
    allowClear &&
      !view.committed &&
      (isTransparent(view.manual) ||
        (view.manual === null && isTransparent(view.value)))
  );
  const zero = $derived(
    Number.parseFloat(view.off?.value ?? "") === 0 ||
      isTransparent(view.off?.value) ||
      isTransparent(view.manual)
  );
  const offWarn = $derived(
    !(view.step || clearActive) &&
      ((view.manual !== null && !isTransparent(view.manual)) ||
        (view.off?.written && !zero))
  );

  const shown = $derived(hovered ?? view.step);
  const shownName = $derived.by(() => {
    if (hoveredClear) {
      return "none";
    }
    if (shown) {
      return shown.name;
    }
    if (clearActive) {
      return "none";
    }
    return view.manual ?? view.off?.code ?? "";
  });
  const said = $derived(
    view.step
      ? stepSaid(view.step)
      : tuneFaceWords.offStep(view.manual ?? view.off?.code ?? view.value)
  );
  const draftValid = $derived(validManualValue(view.property, draft));
  const HEX6 = /^#[0-9a-f]{6}$/iu;
  const pickerHex = $derived(
    draftValid && HEX6.test(draftValid) ? draftValid : "#2b2926"
  );

  const syncDraft = () => {
    if (view.manual && !isTransparent(view.manual)) {
      draft = view.manual;
      return;
    }
    draft = HEX6.test(view.value) ? view.value : "#2b2926";
  };

  const previewDraft = () => {
    const valid = validManualValue(view.property, draft);
    if (valid !== null) {
      hovered = null;
      hoveredClear = false;
      onpoint(manualStep(valid));
    }
  };

  const commitDraft = (event: SubmitEvent) => {
    event.preventDefault();
    const valid = validManualValue(view.property, draft);
    if (valid === null) {
      return;
    }
    clearPoint();
    onset(manualStep(valid));
    customOpen = false;
    open = false;
  };

  const clearPoint = () => {
    hovered = null;
    hoveredClear = false;
    onpoint(null);
  };

  const swatchKey = (event: KeyboardEvent, index: number) => {
    if (disabled || view.steps.length === 0) {
      return;
    }
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = (index + 1) % view.steps.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = (index - 1 + view.steps.length) % view.steps.length;
    }
    if (next !== null) {
      event.preventDefault();
      const target = view.steps[next];
      if (target) {
        onset(target.token);
      }
    }
  };

  const swatchRing = (selected: boolean, surface: "well" | "raised") => {
    const offset =
      surface === "well"
        ? "ring-offset-1 ring-offset-bg-2"
        : "ring-offset-1 ring-offset-bg";
    if (!selected) {
      return `can-hover:hover:ring-2 can-hover:hover:ring-ui-3 ${offset}`;
    }
    const tone = view.changed ? "ring-accent" : "ring-tx";
    return `ring-2 ${tone} ${offset}`;
  };

  const triggerInk = $derived.by(() => {
    if (hovered || view.changed) {
      return "text-accent";
    }
    if (offWarn) {
      return "type-code leading-sm text-caution";
    }
    return "text-tx";
  });
</script>

<div class="min-w-0" data-tune-field={view.key}>
  {#if inline}
    <div
      class={[
        "flex h-row-compact w-full min-w-0 items-center justify-between gap-space-2 rounded-sm border border-transparent bg-bg-2 px-space-2 transition duration-(--duration-slow) ease-out",
        disabled
          ? "pointer-events-none opacity-45"
          : "can-hover:hover:border-ui-2",
        offWarn && "border-caution",
      ]}
      onpointerleave={clearPoint}
    >
      <!-- biome-ignore lint/a11y/useSemanticElements: <fieldset> carries browser-default chrome and flex quirks inside a compact strip -->
      <div
        aria-label={label}
        class="flex flex-none items-center gap-space-1"
        role="group"
      >
        {#if allowClear}
          <Tip label="None">
            {#snippet children(tip)}
              <button
                {...tip}
                aria-label="None"
                aria-pressed={clearActive}
                class={[
                  "focus-inset flex size-icon-16 flex-none cursor-pointer items-center justify-center overflow-hidden rounded-pill border border-ui-2 bg-bg transition duration-(--duration-slow) ease-out",
                  swatchRing(clearActive, "well"),
                ]}
                {disabled}
                onblur={clearPoint}
                onclick={() => {
                  clearPoint();
                  onset(manualStep("transparent"));
                }}
                onfocus={() => {
                  hovered = null;
                  hoveredClear = true;
                  onpoint(manualStep("transparent"));
                }}
                onpointerenter={() => {
                  hovered = null;
                  hoveredClear = true;
                  onpoint(manualStep("transparent"));
                }}
                type="button"
              >
                <span
                  aria-hidden="true"
                  class="block h-px w-full -rotate-45 bg-tx-3"
                ></span>
              </button>
            {/snippet}
          </Tip>
        {/if}
        {#each view.steps as one, index (one.token)}
          {@const selected = view.committed?.token === one.token}
          <Tip label={one.name}>
            {#snippet children(tip)}
              <button
                {...tip}
                aria-label={one.name}
                aria-pressed={selected}
                class={[
                  "focus-inset block size-icon-16 flex-none cursor-pointer rounded-pill border border-ui-2 bg-(--paint) transition duration-(--duration-slow) ease-out",
                  swatchRing(selected, "well"),
                ]}
                data-token={one.token}
                {disabled}
                onblur={clearPoint}
                onclick={() => {
                  clearPoint();
                  if (one.token !== view.committed?.token) {
                    onset(one.token);
                  }
                }}
                onfocus={() => {
                  hovered = one;
                  onpoint(one.token);
                }}
                onkeydown={(event) => swatchKey(event, index)}
                onpointerenter={() => {
                  hovered = one;
                  onpoint(one.token);
                }}
                style:--paint={one.value}
                type="button"
              ></button>
            {/snippet}
          </Tip>
        {/each}
        <Popover.Root
          onOpenChange={(next) => {
            customOpen = next;
            if (next) {
              syncDraft();
            } else {
              clearPoint();
            }
          }}
          open={customOpen}
        >
          <Popover.Trigger {disabled}>
            {#snippet child({ props })}
              <Tip label="Custom colour">
                {#snippet children(tip)}
                  <button
                    {...tip}
                    {...props}
                    aria-label="Custom colour"
                    class={[
                      "focus-inset flex size-icon-16 flex-none cursor-pointer items-center justify-center rounded-pill border border-ui-2 transition duration-(--duration-slow) ease-out",
                      view.manual && !isTransparent(view.manual)
                        ? "bg-(--paint) ring-2 ring-accent ring-offset-1 ring-offset-bg-2"
                        : "bg-bg text-tx-2 can-hover:hover:text-tx",
                    ]}
                    {disabled}
                    style:--paint={view.manual && !isTransparent(view.manual)
                      ? view.manual
                      : "transparent"}
                    type="button"
                  >
                    {#if !(view.manual && !isTransparent(view.manual))}
                      <IconPlus class="size-icon-16" />
                    {/if}
                  </button>
                {/snippet}
              </Tip>
            {/snippet}
          </Popover.Trigger>
          <Popover.Content
            align="end"
            gap="tight"
            ownWidth
            pad="inset"
            side="bottom"
            style="--pop-w: var(--spacing-tune-ink-picker-pop-w)"
            width="room"
          >
            <form class="flex items-center gap-space-1" onsubmit={commitDraft}>
              <input
                aria-label="Pick colour"
                class="h-control-xs w-control-xs flex-none cursor-pointer rounded-sm border border-ui-2 bg-transparent p-0"
                oninput={(event) => {
                  draft = event.currentTarget.value;
                  previewDraft();
                }}
                type="color"
                value={pickerHex}
              />
              <input
                aria-label="Manual colour value"
                autocomplete="off"
                bind:value={draft}
                class={[
                  "focus-inset h-control-xs min-w-0 flex-1 rounded-sm border bg-(--ground-down) shadow-(--sunk) px-space-2 font-mono type-meta text-tx transition duration-(--duration-slow) ease-out",
                  draft.trim() && draftValid === null
                    ? "border-caution"
                    : "border-ui-2 focus:border-accent",
                ]}
                oninput={previewDraft}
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
                disabled={draftValid === null}
                type="submit"
              >
                Set
              </button>
            </form>
          </Popover.Content>
        </Popover.Root>
      </div>

      {#if offWarn && !hovered}
        <Tip label={said}>
          {#snippet children(tip)}
            <span
              {...tip}
              class="flex min-w-0 items-center gap-space-1 type-code leading-sm text-caution"
            >
              <span
                aria-hidden="true"
                class="size-space-1 flex-none rounded-pill bg-caution"
              ></span>
              <span class="truncate">{shownName}</span>
            </span>
          {/snippet}
        </Tip>
      {:else if shownName}
        <span
          class={[
            "min-w-0 truncate type-meta select-none",
            hovered || view.changed ? "text-accent" : "text-tx-3",
          ]}>{shownName}</span
        >
      {/if}
    </div>
  {:else}
    <Popover.Root
      onOpenChange={(next) => {
        open = next;
        if (next) {
          syncDraft();
        } else {
          clearPoint();
        }
      }}
      {open}
    >
      <Popover.Trigger {disabled}>
        {#snippet child({ props })}
          <button
            {...props}
            aria-label="{label}: {said}"
            class={[
              "focus-inset flex h-row-compact w-full min-w-0 cursor-pointer items-center justify-between gap-space-2 rounded-sm border border-transparent bg-bg-2 px-space-2 text-start transition duration-(--duration-slow) ease-out",
              disabled
                ? "pointer-events-none opacity-45"
                : "can-hover:hover:border-ui-2",
              open && "border-ui-2 bg-bg",
              offWarn && "border-caution",
            ]}
            {disabled}
            type="button"
          >
            <span class="flex min-w-0 items-center gap-space-2">
              <span
                aria-hidden="true"
                class="block size-icon-16 flex-none rounded-pill border border-ui-2 bg-(--paint)"
                style:--paint={shown?.value ?? view.value}
              ></span>
              <span class={["min-w-0 truncate type-label", triggerInk]}
                >{shownName}</span
              >
            </span>
            <IconChevronDown
              class={[
                "size-icon-16 flex-none text-tx-3 transition duration-(--duration-slow) ease-out",
                open && "rotate-180 text-tx",
              ]}
            />
          </button>
        {/snippet}
      </Popover.Trigger>

      <Popover.Content
        align="end"
        gap="tight"
        height="capped"
        onpointerleave={clearPoint}
        overflow="scroll"
        ownWidth
        pad="inset"
        side="bottom"
        style="--pop-w: var(--spacing-tune-ink-picker-pop-w)"
        width="room"
      >
        <form
          class="mb-space-1 flex items-center gap-space-1 border-b border-ui pb-space-2"
          onsubmit={commitDraft}
        >
          <input
            aria-label="Pick colour"
            class="h-control-xs w-control-xs flex-none cursor-pointer rounded-sm border border-ui-2 bg-transparent p-0"
            oninput={(event) => {
              draft = event.currentTarget.value;
              previewDraft();
            }}
            type="color"
            value={pickerHex}
          />
          <input
            aria-label="Manual colour value"
            autocomplete="off"
            bind:value={draft}
            class={[
              "focus-inset h-control-xs min-w-0 flex-1 rounded-sm border bg-(--ground-down) shadow-(--sunk) px-space-2 font-mono type-meta text-tx transition duration-(--duration-slow) ease-out",
              draft.trim() && draftValid === null
                ? "border-caution"
                : "border-ui-2 focus:border-accent",
            ]}
            oninput={previewDraft}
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
            disabled={draftValid === null}
            type="submit"
          >
            Set
          </button>
        </form>
        <!-- biome-ignore lint/a11y/useSemanticElements: <fieldset> carries browser-default chrome inside a compact popover grid -->
        <div
          aria-label={label}
          class="flex flex-wrap gap-space-2 p-space-1"
          role="group"
        >
          {#each view.steps as one (one.token)}
            {@const selected = view.committed?.token === one.token}
            <Tip label={one.name}>
              {#snippet children(tip)}
                <button
                  {...tip}
                  aria-label={one.name}
                  aria-pressed={selected}
                  class={[
                    "focus-inset block size-control-xs flex-none cursor-pointer rounded-pill border border-ui-2 bg-(--paint) transition duration-(--duration-slow) ease-out",
                    swatchRing(selected, "raised"),
                  ]}
                  data-token={one.token}
                  onclick={() => {
                    clearPoint();
                    if (one.token !== view.committed?.token) {
                      onset(one.token);
                    }
                    open = false;
                  }}
                  onfocus={() => {
                    hovered = one;
                    onpoint(one.token);
                  }}
                  onpointerenter={() => {
                    hovered = one;
                    onpoint(one.token);
                  }}
                  style:--paint={one.value}
                  type="button"
                ></button>
              {/snippet}
            </Tip>
          {/each}
        </div>
      </Popover.Content>
    </Popover.Root>
  {/if}
</div>
