<script lang="ts">
  /**
   * Type-role picker modeled on Framer's inspector: one compact recessed row
   * showing the active role name and pixel size (arrow keys step right from the
   * row), opening an anchored specimen popover where each role renders at its
   * own scale and previews live on the drawing as the pointer or focus moves.
   */
  import {
    manualStep,
    type TuneStep,
    validManualValue,
  } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconChevronDown, IconTick, IconTypeSize } from "#lib/icons.js";
  import { stepSaid, type TuneFieldView } from "./tune-session.svelte";

  let {
    view,
    label,
    onset,
    onpoint,
    onstep,
  }: {
    view: TuneFieldView;
    label: string;
    onset: (token: string) => void;
    onpoint: (token: string | null) => void;
    onstep: (by: number) => void;
  } = $props();

  const SAMPLE_MIN = 12;
  const SAMPLE_MAX = 20;

  let open = $state(false);
  let hovered = $state<TuneStep | null>(null);
  let draft = $state("");

  const disabled = $derived(view.stop !== null || view.steps.length === 0);
  const zero = $derived(Number.parseFloat(view.off?.value ?? "") === 0);
  const offWarn = $derived(
    !view.step && (view.manual !== null || (view.off?.written && !zero))
  );

  const figureOf = (value: string) => {
    const figure = Number.parseFloat(value);
    return Number.isFinite(figure)
      ? `${Math.round(figure * 100) / 100}`
      : value;
  };
  const samplePx = (value: string) => {
    const figure = Number.parseFloat(value);
    if (!Number.isFinite(figure)) {
      return 13;
    }
    return Math.min(SAMPLE_MAX, Math.max(SAMPLE_MIN, figure));
  };

  const shown = $derived(hovered ?? view.step);
  const shownName = $derived(
    shown?.name ?? view.manual ?? view.off?.code ?? view.value
  );
  const shownPx = $derived(
    shown
      ? figureOf(shown.value)
      : figureOf(view.manual ?? view.off?.value ?? view.value)
  );
  const said = $derived(
    view.step
      ? stepSaid(view.step)
      : tuneFaceWords.offStep(view.manual ?? view.off?.code ?? view.value)
  );
  const draftValid = $derived(validManualValue("font-size", draft));

  const syncDraft = () => {
    const raw = view.manual ?? view.committed?.value ?? view.value;
    const num = Number.parseFloat(raw);
    draft =
      view.manual ??
      (Number.isFinite(num) ? `${Math.round(num * 100) / 100}px` : "");
  };

  const previewDraft = () => {
    const valid = validManualValue("font-size", draft);
    if (valid !== null) {
      hovered = null;
      onpoint(manualStep(valid));
    }
  };

  const commitDraft = (event: SubmitEvent) => {
    event.preventDefault();
    const valid = validManualValue("font-size", draft);
    if (valid === null) {
      return;
    }
    clearPoint();
    onset(manualStep(valid));
    open = false;
  };

  const manualKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      return;
    }
    event.stopPropagation();
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const delta =
        (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 4 : 1);
      const parsed = Number.parseFloat(draft);
      const next = Math.max(1, (Number.isFinite(parsed) ? parsed : 14) + delta);
      draft = `${Math.round(next * 100) / 100}px`;
      previewDraft();
    }
  };

  const clearPoint = () => {
    hovered = null;
    onpoint(null);
  };

  const triggerKey = (event: KeyboardEvent) => {
    if (disabled || open) {
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      onstep(event.key === "ArrowUp" ? 1 : -1);
    }
  };

  const optionTone = (selected: boolean) => {
    if (!selected) {
      return "text-tx";
    }
    return view.changed ? "font-medium text-accent" : "font-medium text-tx";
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
          aria-label="{label}: {said}"
          class={[
            "focus-inset group/well flex h-row-compact w-full min-w-0 items-center justify-between gap-space-2 rounded-sm border border-transparent control control-field px-space-2 text-start transition duration-(--duration-slow) ease-out",
            disabled
              ? "pointer-events-none opacity-45"
              : "cursor-pointer can-hover:hover:border-ui-2",
            open && "border-ui-2",
            offWarn && "border-caution",
          ]}
          {disabled}
          onkeydown={triggerKey}
          type="button"
        >
          <span class="flex min-w-0 items-center gap-space-1">
            <IconTypeSize
              class={[
                "size-icon-16 flex-none transition duration-(--duration-slow) ease-out",
                hovered || view.changed
                  ? "text-accent"
                  : "text-tx-3 group-hover/well:text-tx-2",
              ]}
            />
            {#if offWarn && !hovered}
              <Tip label={said}>
                {#snippet children(tip)}
                  <span
                    {...tip}
                    class="flex min-w-0 items-center gap-space-1 type-code text-caution"
                  >
                    <span
                      aria-hidden="true"
                      class="size-space-1 flex-none rounded-pill bg-caution"
                    ></span>
                    <span class="truncate">{shownName}</span>
                  </span>
                {/snippet}
              </Tip>
            {:else}
              <span
                class={[
                  "min-w-0 truncate type-label",
                  hovered || view.changed ? "text-accent" : "text-tx",
                ]}>{shownName}</span
              >
            {/if}
          </span>
          <span class="flex flex-none items-center gap-space-1">
            <span
              class={["type-meta num", hovered ? "text-accent" : "text-tx-3"]}
              >{shownPx}</span
            >
            <IconChevronDown
              class={[
                "size-icon-16 flex-none text-tx-3 transition duration-(--duration-slow) ease-out",
                open && "rotate-180 text-tx",
              ]}
            />
          </span>
        </button>
      {/snippet}
    </Popover.Trigger>

    <Popover.Content
      align="end"
      gap="none"
      height="capped"
      onOpenAutoFocus={(event) => {
        const current = view.committed?.token;
        if (!current) {
          return;
        }
        const host = event.currentTarget;
        if (!(host instanceof HTMLElement)) {
          return;
        }
        const item = host.querySelector<HTMLElement>(
          `[data-token="${CSS.escape(current)}"]`
        );
        if (item) {
          event.preventDefault();
          item.focus();
        }
      }}
      onpointerleave={clearPoint}
      overflow="scroll"
      ownWidth
      pad="inset"
      side="bottom"
      style="--pop-w: var(--spacing-tune-type-picker-pop-w)"
      width="room"
    >
      <form
        class="mb-space-1 flex items-center gap-space-1 border-b border-ui pb-space-2"
        onsubmit={commitDraft}
      >
        <Input
          aria-label="Manual font size"
          autocomplete="off"
          bind:value={draft}
          aria-invalid={Boolean(draft.trim() && draftValid === null) ||
            undefined}
          area={false}
          class="min-w-0 flex-1"
          face="mono"
          look="cell"
          inputmode="decimal"
          oninput={previewDraft}
          onkeydown={manualKey}
          placeholder="15px"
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
        class="flex flex-col"
        role="listbox"
        {@attach highlight({
          rows: "button",
          selected: "[aria-selected='true']",
        })}
      >
        {#each view.steps as one (one.token)}
          {@const selected = view.committed?.token === one.token}
          <button
            aria-selected={selected}
            class={[
              "press-tint focus-inset flex w-full min-w-0 cursor-pointer items-center justify-between gap-space-2 rounded-sm px-space-2 py-space-1 text-start transition duration-(--duration-slow) ease-out",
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
              if (one.token === view.committed?.token) {
                clearPoint();
                return;
              }
              hovered = one;
              onpoint(one.token);
            }}
            onpointerenter={() => {
              if (one.token === view.committed?.token) {
                clearPoint();
                return;
              }
              hovered = one;
              onpoint(one.token);
            }}
            role="option"
            type="button"
          >
            <span
              class={[
                "min-w-0 truncate type-body text-(length:--sample)",
                optionTone(selected),
              ]}
              style:--sample="{samplePx(one.value)}px">{one.name}</span
            >
            <span class="flex flex-none items-center gap-space-2">
              <span class="type-meta text-tx-3 num">{figureOf(one.value)}</span>
              <span
                class="flex size-icon-16 flex-none items-center justify-center"
              >
                {#if selected}
                  <IconTick
                    class={[
                      "size-icon-16",
                      view.changed ? "text-accent" : "text-tx",
                    ]}
                  />
                {/if}
              </span>
            </span>
          </button>
        {/each}
      </div>
    </Popover.Content>
  </Popover.Root>
</div>
