<script lang="ts">
  /**
   * Shadow-token picker: one compact recessed row showing a live miniature
   * elevation specimen card and the active token name, opening an anchored
   * popover with `none`, every design-system `--shadow-*` token rendered on its
   * own specimen card, and a manual CSS `box-shadow` input at the top.
   */
  import {
    manualStep,
    type TuneStep,
    validManualValue,
  } from "@cawco/core/stage-tune";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { IconChevronDown, IconTick } from "#lib/icons.js";
  import type { TuneFieldView } from "./tune-session.svelte";

  let {
    view,
    label,
    onset,
    onpoint,
  }: {
    label: string;
    onpoint: (token: string | null) => void;
    onset: (token: string) => void;
    view: TuneFieldView;
  } = $props();

  /** A shadow written as CSS, as the field takes one: its placeholder. */
  const SHADOW_EXAMPLE = "0 4px 12px rgb(0 0 0 / 0.14)";

  interface ShadowOption {
    css: string;
    name: string;
    token: string;
  }

  /** Fallback elevation presets when the project defines no `--shadow-*` scale tokens. */
  const FALLBACK_SHADOWS: readonly ShadowOption[] = [
    {
      name: "xs",
      token: manualStep("0 1px 2px 0 rgb(0 0 0 / 0.06)"),
      css: "0 1px 2px 0 rgb(0 0 0 / 0.06)",
    },
    {
      name: "sm",
      token: manualStep(
        "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)"
      ),
      css: "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
    },
    {
      name: "md",
      token: manualStep(
        "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)"
      ),
      css: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
    },
    {
      name: "lg",
      token: manualStep(
        "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)"
      ),
      css: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
    },
    {
      name: "xl",
      token: manualStep(
        "0 20px 25px -5px rgb(0 0 0 / 0.12), 0 8px 10px -6px rgb(0 0 0 / 0.1)"
      ),
      css: "0 20px 25px -5px rgb(0 0 0 / 0.12), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
    },
  ];

  let open = $state(false);
  let hovered = $state<ShadowOption | null>(null);
  let hoveredNone = $state(false);
  let draft = $state("");

  const disabled = $derived(view.stop !== null);
  const isNone = (val: string | null | undefined) => {
    const t = (val ?? "").trim().toLowerCase();
    return t === "" || t === "none";
  };

  const options = $derived<readonly ShadowOption[]>(
    view.steps.length > 0
      ? view.steps.map((step: TuneStep) => ({
          name: step.name,
          token: step.token,
          css: `var(${step.token})`,
        }))
      : FALLBACK_SHADOWS
  );

  const selectedOption = $derived.by(() => {
    if (view.committed) {
      return options.find((one) => one.token === view.committed?.token) ?? null;
    }
    if (view.manual) {
      const target = manualStep(view.manual);
      return options.find((one) => one.token === target) ?? null;
    }
    return null;
  });

  const noneSelected = $derived(
    !selectedOption &&
      (isNone(view.manual) || (view.manual === null && isNone(view.value)))
  );
  const shown = $derived(hovered ?? selectedOption);
  const shownName = $derived.by(() => {
    if (hoveredNone) {
      return "none";
    }
    if (shown) {
      return shown.name;
    }
    if (noneSelected) {
      return "none";
    }
    return view.manual ? "custom" : view.off?.code || "custom";
  });
  const previewShadow = $derived.by(() => {
    if (hoveredNone) {
      return "none";
    }
    if (shown) {
      return shown.css;
    }
    return view.manual ?? view.value;
  });

  const draftValid = $derived(validManualValue("box-shadow", draft));

  const syncDraft = () => {
    if (view.manual) {
      draft = view.manual;
      return;
    }
    if (view.committed) {
      draft = view.committed.value;
      return;
    }
    draft = isNone(view.value) ? "none" : view.value;
  };

  const labelTone = $derived.by(() => {
    if (hovered || hoveredNone || view.changed) {
      return "text-accent";
    }
    return noneSelected ? "text-tx-2" : "text-tx";
  });

  const optionTone = (selected: boolean, mutedWhenIdle = false) => {
    if (!selected) {
      return mutedWhenIdle ? "text-tx-2" : "text-tx";
    }
    return view.changed ? "font-medium text-accent" : "font-medium text-tx";
  };

  const clearPoint = () => {
    hovered = null;
    hoveredNone = false;
    onpoint(null);
  };

  const previewDraft = () => {
    const valid = validManualValue("box-shadow", draft);
    if (valid !== null) {
      hovered = null;
      hoveredNone = valid === "none";
      onpoint(manualStep(valid));
    }
  };

  const commitDraft = (event: SubmitEvent) => {
    event.preventDefault();
    const valid = validManualValue("box-shadow", draft);
    if (valid === null) {
      return;
    }
    clearPoint();
    onset(manualStep(valid));
    open = false;
  };

  const stepAt = (by: number) => {
    if (disabled || options.length === 0) {
      return;
    }
    const tokens = [manualStep("none"), ...options.map((one) => one.token)];
    const cur = noneSelected
      ? 0
      : Math.max(0, tokens.indexOf(selectedOption?.token ?? ""));
    const next = Math.min(tokens.length - 1, Math.max(0, cur + by));
    const target = tokens[next];
    if (target) {
      onset(target);
    }
  };
</script>

<div class="min-w-0" data-tune-field={view.key}>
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
          aria-label="{label}: {shownName}"
          class={[
            "focus-inset group/well flex h-row-compact w-full min-w-0 items-center justify-between gap-space-2 rounded-sm border border-transparent control control-field px-space-2 text-start transition duration-(--duration-slow) ease-out",
            disabled
              ? "pointer-events-none opacity-45"
              : "cursor-pointer can-hover:hover:border-ui-2",
            open && "border-ui-2",
          ]}
          {disabled}
          onkeydown={(event) => {
            if (open) {
              return;
            }
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              stepAt(event.key === "ArrowUp" ? -1 : 1);
            }
          }}
          type="button"
        >
          <span class="flex min-w-0 items-center gap-space-2">
            <span
              aria-hidden="true"
              class="block size-icon-16 flex-none rounded-xs inset-ring inset-ring-ui shadow-(--shadow-swatch) transition duration-(--duration-slow) ease-out"
              style:--shadow-swatch={previewShadow}
            ></span>
            <span class={["min-w-0 truncate type-label", labelTone]}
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
      gap="none"
      height="capped"
      onpointerleave={clearPoint}
      overflow="scroll"
      ownWidth
      pad="inset"
      side="bottom"
      style="--pop-w: var(--spacing-tune-shadow-picker-pop-w)"
      width="room"
    >
      <form
        class="mb-space-1 flex items-center gap-space-1 border-b border-ui pb-space-2"
        onsubmit={commitDraft}
      >
        <Input
          aria-label="Manual CSS box-shadow"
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
          placeholder={SHADOW_EXAMPLE}
          spellcheck="false"
          text="meta"
        />
        <button
          class="focus-inset h-control-xs flex-none cursor-pointer rounded-sm bg-highlight px-space-2 type-meta font-medium text-tx transition duration-(--duration-slow) ease-out disabled:pointer-events-none disabled:opacity-40 can-hover:hover:bg-ui"
          disabled={draftValid === null}
          type="submit"
        >
          Set
        </button>
      </form>

      <div
        aria-label={label}
        class="flex flex-col gap-space-1"
        role="listbox"
        {@attach highlight({
          rows: "button",
          selected: "[aria-selected='true']",
        })}
      >
        <button
          aria-selected={noneSelected}
          class={[
            "press-tint focus-inset flex w-full cursor-pointer items-center justify-between gap-space-2 rounded-sm px-space-2 py-space-1 text-start transition duration-(--duration-slow) ease-out",
          ]}
          onclick={() => {
            clearPoint();
            onset(manualStep("none"));
            open = false;
          }}
          onfocus={() => {
            hovered = null;
            hoveredNone = true;
            onpoint(manualStep("none"));
          }}
          onpointerenter={() => {
            hovered = null;
            hoveredNone = true;
            onpoint(manualStep("none"));
          }}
          role="option"
          type="button"
        >
          <span class="flex min-w-0 items-center gap-space-2">
            <span
              aria-hidden="true"
              class="block h-icon-16 w-control-xs flex-none rounded-xs border border-dashed border-ui-2"
            ></span>
            <span
              class={["truncate type-label", optionTone(noneSelected, true)]}
              >none</span
            >
          </span>
          {#if noneSelected}
            <IconTick class="size-icon-16 flex-none text-accent" />
          {/if}
        </button>

        {#each options as one (one.token)}
          {@const selected = selectedOption?.token === one.token}
          <button
            aria-selected={selected}
            class={[
              "press-tint focus-inset flex w-full cursor-pointer items-center justify-between gap-space-2 rounded-sm px-space-2 py-space-1 text-start transition duration-(--duration-slow) ease-out",
            ]}
            data-token={one.token}
            onclick={() => {
              clearPoint();
              if (one.token !== selectedOption?.token) {
                onset(one.token);
              }
              open = false;
            }}
            onfocus={() => {
              hoveredNone = false;
              hovered = one;
              onpoint(one.token);
            }}
            onpointerenter={() => {
              hoveredNone = false;
              hovered = one;
              onpoint(one.token);
            }}
            role="option"
            type="button"
          >
            <span class="flex min-w-0 items-center gap-space-2">
              <span
                aria-hidden="true"
                class="block h-icon-16 w-control-xs flex-none rounded-xs inset-ring inset-ring-ui shadow-(--shadow-swatch)"
                style:--shadow-swatch={one.css}
              ></span>
              <span class={["truncate type-label", optionTone(selected)]}
                >{one.name}</span
              >
            </span>
            {#if selected}
              <IconTick class="size-icon-16 flex-none text-accent" />
            {/if}
          </button>
        {/each}
      </div>
    </Popover.Content>
  </Popover.Root>
</div>
