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
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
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

  // No step to pick: the swatches aren't drawn, and a typed value still goes.
  const disabled = $derived(view.pending);
  const inline = $derived(view.steps.length <= INLINE_MAX);
  /** Whether the ink is none, where it stands on step `on`, or on the typed value `typed`. */
  const isClear = (on: TuneStep | null, typed: string | null) =>
    allowClear &&
    !on &&
    (isTransparent(typed) || (typed === null && isTransparent(view.value)));
  // The marks are of what he picked, whatever the pointer is on; the name beside them, of what is drawn.
  const clearPicked = $derived(isClear(view.committed, view.typed));
  const clearShown = $derived(isClear(view.step, view.manual));
  /** The colour he typed, which the custom swatch stands for. */
  const customPicked = $derived(isTransparent(view.typed) ? null : view.typed);
  const zero = $derived(
    Number.parseFloat(view.off?.value ?? "") === 0 ||
      isTransparent(view.off?.value) ||
      isTransparent(view.typed)
  );
  const offWarn = $derived(
    !(view.committed || clearPicked) &&
      (customPicked !== null || (view.off?.written && !zero))
  );

  const shown = $derived(hovered ?? view.step);
  const shownName = $derived.by(() => {
    if (hoveredClear) {
      return "none";
    }
    if (shown) {
      return shown.name;
    }
    if (clearShown) {
      return "none";
    }
    return view.manual ?? view.off?.code ?? "";
  });
  const said = $derived(
    view.step
      ? stepSaid(view.step)
      : tuneFaceWords.offStep((view.manual ?? view.off?.code) || view.value)
  );
  const draftValid = $derived(validManualValue(view.property, draft));
  const HEX6 = /^#[0-9a-f]{6}$/iu;
  const pickerHex = $derived(
    draftValid && HEX6.test(draftValid) ? draftValid : "#2b2926"
  );

  const syncDraft = () => {
    draft = customPicked ?? (HEX6.test(view.value) ? view.value : "#2b2926");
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

  /** A swatch's ring, cut from it by the ground it stands on, well or raised (`ring-offset-ground-here`). */
  const swatchRing = (selected: boolean) => {
    const offset = "ring-offset-1 ring-offset-ground-here";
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
      return "type-code text-caution";
    }
    return "text-tx";
  });
</script>

<div class="min-w-0" data-tune-field={view.key}>
  {#if inline}
    <InputGroup.Root
      aria-disabled={disabled || undefined}
      class="min-w-0"
      height="compact"
      intent={offWarn ? "caution" : undefined}
      onpointerleave={clearPoint}
    >
      <!-- The swatches hold the strip's first line; the value's name stands
           beside them only where it fits whole, else it wraps to a second
           line the strip clips: it gives way, never cut to a letter. The
           picked swatch's ring and each swatch's tip still name it. -->
      <div
        class="flex h-full min-w-0 flex-1 flex-wrap content-start items-center justify-between gap-x-items overflow-hidden fold-flat px-items"
      >
        <!-- biome-ignore lint/a11y/useSemanticElements: <fieldset> carries browser-default chrome and flex quirks inside a compact strip -->
        <div
          aria-label={label}
          class="flex h-full flex-none items-center gap-inside"
          role="group"
        >
          {#if allowClear}
            <Tip label="None">
              {#snippet children(tip)}
                <button
                  {...tip}
                  aria-label="None"
                  aria-pressed={clearPicked}
                  class={[
                    "focus-inset flex size-icon-16 flex-none cursor-pointer items-center justify-center overflow-hidden fold-flat rounded-pill border border-ui-2 transition duration-(--duration-slow) ease-out",
                    swatchRing(clearPicked),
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
            {const selected = $derived(view.committed?.token === one.token)}
            <Tip label={one.name}>
              {#snippet children(tip)}
                <button
                  {...tip}
                  aria-label={one.name}
                  aria-pressed={selected}
                  class={[
                    "focus-inset block size-icon-16 flex-none cursor-pointer rounded-pill border border-ui-2 bg-(--paint) transition duration-(--duration-slow) ease-out",
                    swatchRing(selected),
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
                        customPicked
                          ? "bg-(--paint) ring-2 ring-accent ring-offset-1 ring-offset-ground-here"
                          : "ground-here text-tx-2 can-hover:hover:text-tx",
                      ]}
                      {disabled}
                      style:--paint={customPicked ?? "transparent"}
                      type="button"
                    >
                      {#if !customPicked}
                        <IconPlus class="size-icon-16" />
                      {/if}
                    </button>
                  {/snippet}
                </Tip>
              {/snippet}
            </Popover.Trigger>
            <Popover.Content
              align="end"
              gap="items"
              ownWidth
              side="bottom"
              style="--pop-w: var(--spacing-tune-ink-picker-pop-w)"
              width="room"
            >
              <form class="flex items-center gap-inside" onsubmit={commitDraft}>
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
                <Input
                  aria-label="Manual colour value"
                  autocomplete="off"
                  bind:value={draft}
                  aria-invalid={Boolean(draft.trim() && draftValid === null) ||
                    undefined}
                  area={false}
                  class="min-w-0 flex-1"
                  face="mono"
                  look="cell"
                  oninput={previewDraft}
                  onkeydown={(event) => {
                    if (event.key !== "Escape") {
                      event.stopPropagation();
                    }
                  }}
                  placeholder="#2b2926"
                  spellcheck="false"
                  text="meta"
                />
                <Button size="xs" disabled={draftValid === null} type="submit">
                  Set
                </Button>
              </form>
            </Popover.Content>
          </Popover.Root>
        </div>

        {#if offWarn && !(hovered || hoveredClear)}
          <Tip label={said}>
            {#snippet children(tip)}
              <span
                {...tip}
                class="flex h-full flex-none items-center gap-inside type-code whitespace-nowrap text-caution"
              >
                <span
                  aria-hidden="true"
                  class="size-1 flex-none rounded-pill bg-caution"
                ></span>
                <span>{shownName}</span>
              </span>
            {/snippet}
          </Tip>
        {:else if shownName}
          <span
            class={[
              "flex h-full flex-none items-center type-meta whitespace-nowrap select-none",
              hovered || view.changed ? "text-accent" : "text-tx-3",
            ]}>{shownName}</span
          >
        {/if}
      </div>
    </InputGroup.Root>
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
          <Button
            {...props}
            align="trigger"
            aria-label="{label}: {said}"
            class="w-full min-w-0"
            {disabled}
            gap="loose"
            intent={offWarn ? "caution" : undefined}
            size="compact"
            variant="field"
          >
            <span class="flex min-w-0 items-center gap-items">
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
          </Button>
        {/snippet}
      </Popover.Trigger>

      <Popover.Content
        align="end"
        gap="items"
        height="capped"
        onpointerleave={clearPoint}
        overflow="scroll"
        ownWidth
        side="bottom"
        style="--pop-w: var(--spacing-tune-ink-picker-pop-w)"
        width="room"
      >
        <form
          class="mb-inside flex items-center gap-inside border-b border-ui pb-items"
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
          <Input
            aria-label="Manual colour value"
            autocomplete="off"
            bind:value={draft}
            aria-invalid={Boolean(draft.trim() && draftValid === null) ||
              undefined}
            area={false}
            class="min-w-0 flex-1"
            face="mono"
            look="cell"
            oninput={previewDraft}
            onkeydown={(event) => {
              if (event.key !== "Escape") {
                event.stopPropagation();
              }
            }}
            placeholder="#2b2926"
            spellcheck="false"
            text="meta"
          />
          <Button size="xs" disabled={draftValid === null} type="submit">
            Set
          </Button>
        </form>
        <!-- biome-ignore lint/a11y/useSemanticElements: <fieldset> carries browser-default chrome inside a compact popover grid -->
        <div aria-label={label} class="flex flex-wrap gap-items" role="group">
          {#each view.steps as one (one.token)}
            {const selected = $derived(view.committed?.token === one.token)}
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
