<script lang="ts">
  /**
   * A value whose steps are named peers, short enough to see whole (a type
   * role, an ink), laid out whole in the field's room as one pick
   * (fuck-dropdowns: "Up to about 7, short → Chips"; each peer with its
   * mark): each type role a chip with its name set at its own size, each
   * ink a swatch (its name in its accessible name and tooltip, and the
   * chosen one's name beside the swatches). The kit's OptionGroup holds
   * them: one tab stop, the arrows move focus, a click, a tap or Space
   * picks. Pointing at a step, or focusing it, draws it on the page
   * (`onpoint`) until the pointer or the focus leaves; never a drag or a
   * scroll through the list. A value written off the steps stands over the
   * list as its class, in the advice ink, with no step chosen.
   */
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconWarningTriangle } from "#lib/icons.js";
  import { stepSaid, type TuneFieldView } from "./tune-session.svelte";

  let {
    view,
    label,
    draw,
    onset,
    onpoint,
  }: {
    view: TuneFieldView;
    /** Its name, said to a reader. */
    label: string;
    /** What its steps are: type roles drawn at their size, or inks drawn as swatches. */
    draw: "type" | "ink";
    /** A step chosen, by its token. */
    onset: (token: string) => void;
    /** A step pointed at or focused, drawn on the page; null when the pointing ends. */
    onpoint: (token: string | null) => void;
  } = $props();

  /** The largest a type role's sample is drawn in its chip, px: the chip's own line holds it. Ours: the kpi role's size, the largest the house has. */
  const SAMPLE_MAX = 24;
  const disabled = $derived(view.stop !== null || view.steps.length === 0);
  /** Written off the steps as nothing at all: no advice, a zero needs none. */
  const zero = $derived(Number.parseFloat(view.off?.value ?? "") === 0);
  const sizeOf = (value: string) =>
    Math.min(Number.parseFloat(value) || 13, SAMPLE_MAX);
  /** A step left by the pointer or the focus: the pointing ends. */
  const leave = () => onpoint(null);
  /** The step an event landed in, by its option's token; null between options. */
  const tokenOf = (target: EventTarget | null): string | null =>
    target instanceof Element
      ? (target.closest<HTMLElement>("[data-token]")?.dataset.token ?? null)
      : null;
</script>

<div class="flex min-w-0 flex-col gap-space-1" data-tune-field={view.key}>
  {#if !view.step && view.off?.written}
    <p
      class={[
        "mark-line m-0 flex min-w-0 items-center gap-space-1 type-meta",
        zero ? "text-ink-muted" : "text-status-attn-ink",
      ]}
    >
      {#if !zero}<IconWarningTriangle
          class="size-icon-sm flex-none"
          data-box
        />{/if}
      <span class="min-w-0 truncate font-mono">{view.off.code}</span>
      <span class="sr-only">{tuneFaceWords.offStep(view.off.code)}</span>
    </p>
  {/if}
  <div class="flex min-w-0 items-center gap-space-3">
    <!-- Pointing and focus are heard on the group, so each option keeps its
         tooltip's own handlers. -->
    <OptionGroup
      aria-label={label}
      bind:value={
        () => (view.step ? [view.step.token] : []),
        (next) => {
          onpoint(null);
          const [token] = next;
          if (token && token !== view.step?.token) {
            onset(token);
          }
        }
      }
      {disabled}
      onfocusin={(event) => onpoint(tokenOf(event.target))}
      onfocusout={leave}
      onpointerleave={leave}
      onpointerover={(event) => onpoint(tokenOf(event.target))}
    >
      {#each view.steps as one (one.token)}
        {#if draw === "ink"}
          <Tip label={one.name}>
            {#snippet children(tip)}
              <OptionGroupItem
                {...tip}
                aria-label={one.name}
                swatch
                data-token={one.token}
                value={one.token}
              >
                <span
                  aria-hidden="true"
                  class="block size-icon-lg rounded-full border border-border-control bg-(--paint)"
                  data-box
                  style:--paint={one.value}
                ></span>
              </OptionGroupItem>
            {/snippet}
          </Tip>
        {:else}
          <OptionGroupItem
            aria-label={stepSaid(one)}
            data-token={one.token}
            value={one.token}
          >
            <span
              class="text-(length:--size) leading-none"
              style:--size="{sizeOf(one.value)}px">{one.name}</span
            >
          </OptionGroupItem>
        {/if}
      {/each}
    </OptionGroup>
    {#if draw === "ink" && view.step}
      <span class="min-w-0 truncate font-mono type-meta text-ink-muted"
        >{view.step.name}</span
      >
    {/if}
  </div>
</div>
