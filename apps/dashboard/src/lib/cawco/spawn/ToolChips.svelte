<script lang="ts" module>
  import type { EffortLevel, HarnessKind } from "@cawco/core/harness/kinds";
  import { EFFORT_LEVELS, harnessName } from "@cawco/core/harness/kinds";
  import type { PermissionMode } from "@cawco/core/harness/modes";
  import { spawnWords } from "@cawco/core/words/spawn";

  /** Why the effort chip offers no level, in the chip's words and its title's. */
  export interface EffortOff {
    label: string;
    reason: string;
  }

  /** A model with no effort scale: nothing to pick, and the chip says so. */
  export const NO_EFFORT_MODEL: EffortOff = {
    label: spawnWords.effort.none,
    reason: spawnWords.effort.noneWhy,
  };

  /** A harness that can neither report nor change effort. */
  export const effortNotExposed = (harness: HarnessKind): EffortOff => ({
    label: spawnWords.effort.notExposed,
    reason: spawnWords.effort.notExposedWhy(harnessName(harness)),
  });

  /** The run settings that ride on a model: its effort and the session's permission mode. */
  export interface ModelTools {
    effort: EffortLevel | null;
    /**
     * Set when the chip cannot show a level: the harness has no effort, the
     * session sends none, or it has not been read yet. Absent with an empty
     * {@link efforts} and no {@link effort} reads as {@link NO_EFFORT_MODEL}.
     */
    effortOff?: EffortOff | null;
    efforts: EffortLevel[];
    /** The harness the modes are described for. */
    harness: HarnessKind | undefined;
    modes: { value: PermissionMode; disabled: boolean; reason?: string }[];
    oneffort: (level: EffortLevel) => void;
    onpermission: (mode: PermissionMode) => unknown;
    permission: PermissionMode | null;
    /** Switching into Full Send restarts the running session in place. */
    restartsOnFullSend?: boolean;
  }
</script>

<script lang="ts">
  /**
   * Effort and permission as chips that open their pickers on one shared
   * popover surface. Read-only, they are the same chips as plain text.
   */
  import {
    type ChipSize,
    chipVariants,
  } from "#lib/components/ui/chip/index.js";
  import { IconChevronDown as Down, IconShield } from "#lib/icons.js";
  import { crossIn, crossOut } from "#lib/platform/arrives.js";
  import { keepDevicePixel } from "#lib/platform/device-ratio.svelte.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";
  import { inStep } from "#lib/platform/motion/in-step.svelte.js";
  import { restOffscreen } from "#lib/platform/motion/rest.js";
  import { permissionModeWord } from "../permission-modes";
  import EffortPips from "./EffortPips.svelte";
  import NsPopover from "./NsPopover.svelte";
  import NsPopoverGroup from "./NsPopoverGroup.svelte";
  import PermissionSection from "./PermissionSection.svelte";
  import { permissionLook } from "./permission-look";

  /** The permission chip while no mode is chosen. */
  const UNCHOSEN_MODE = spawnWords.unchosenMode;

  let {
    tools,
    id = "session",
    closeOnCommit = false,
    readonly = false,
    size = "regular",
    marks = false,
  }: {
    tools: ModelTools;
    /** Prefix for the chips' popover ids. */
    id?: string;
    /** Apply the effort once the level is let go, then close the picker. */
    closeOnCommit?: boolean;
    readonly?: boolean;
    /** The chips' size: the dialog's, or the session card's `compact` group. */
    size?: ChipSize;
    /**
     * Each chip its mark and one short word (New Session's model rows, where
     * the row is narrow and the chips keep one width from row to row, each as
     * wide as its longest word); else the mark and its whole words, as a
     * session's own chips say them.
     */
    marks?: boolean;
  } = $props();
  let pop = $state<"effort" | "permission" | null>(null);
  /**
   * The mode it runs in: the one chosen, else the harness's own default
   * (Ask first), which is what it starts in when none is sent.
   */
  const shownMode = $derived(
    tools.permission ??
      (tools.modes.some((one) => one.value === "default") ? "default" : null)
  );
  const look = $derived(
    shownMode ? permissionLook(shownMode, tools.harness) : null
  );
  /** A level as the chip says it: "high" is "High". */
  const levelWord = (level: string) =>
    level.charAt(0).toUpperCase() + level.slice(1);
  /** What the effort chip says beside its mark: why it has no level, its level, or the harness's default. */
  const effortLabel = $derived.by(() => {
    if (effortOff) {
      return effortOff.label;
    }
    return tools.effort ? levelWord(tools.effort) : spawnWords.effort.default;
  });

  /**
   * A session or form in Full Send says so on its chip, editable or not, in
   * the consequential grant's warning tint (DESIGN.md, The Consequential
   * Grant Rule): it never reads as a routine setting.
   */
  const fullSend = $derived(tools.permission === "fullSend");
  /** The effort chip is always there; when it has no level, it says why. */
  const effortOff = $derived(
    tools.effortOff ??
      (tools.efforts.length || tools.effort ? null : NO_EFFORT_MODEL)
  );
  /** A scale to pick from, on a chip that can change it. */
  const effortPicker = $derived(
    !(readonly || effortOff) && tools.efforts.length > 0
  );
  /** A setting chip at this row's size; Full Send's in the grant's tone. */
  const chip = $derived(chipVariants({ variant: "setting", size }));
  const permissionChipClass = $derived(
    chipVariants({
      variant: "setting",
      size,
      tone: fullSend ? "grant" : undefined,
    })
  );
  /**
   * The words each short chip can say (`marks`): every level and the
   * harness's default; every mode and none chosen. Each chip holds the
   * longest of its own, so moving between rows never changes its width.
   */
  const EFFORT_WORDS = [
    ...EFFORT_LEVELS.map((level) => spawnWords.effort.short[level]),
    spawnWords.effort.default,
  ];
  const MODE_WORDS = [
    ...Object.values(spawnWords.modeWords),
    spawnWords.unchosenModeWord,
  ];
  const effortWord = $derived(
    tools.effort
      ? spawnWords.effort.short[tools.effort]
      : spawnWords.effort.default
  );
  const modeWord = $derived(
    shownMode ? permissionModeWord(shownMode) : spawnWords.unchosenModeWord
  );
  /** Each level's ink, cool to hot: none, low, medium, high, xhigh, max. */
  const EFFORT_INK = [
    "text-tx-2",
    "text-label-cyan",
    "text-label-green",
    "text-label-yellow",
    "text-label-orange",
    "text-label-red",
  ] as const;
  const step = inStep();
  keepDevicePixel();
  /** How many of the scale's rows a level fills: low one, max all five. */
  const filled = (level: EffortLevel | null) =>
    level ? EFFORT_LEVELS.indexOf(level) + 1 : 0;
  const effortName = $derived(
    effortOff
      ? `${effortOff.label}: ${effortOff.reason}`
      : spawnWords.effort.chip(
          tools.effort ? levelWord(tools.effort) : spawnWords.effort.default
        )
  );
  /** Apply the level now, but keep the picker open while the chip settles on it (--duration-slow). */
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  function commitEffort(level: EffortLevel) {
    tools.oneffort(level);
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      pop = null;
    }, dur("--duration-slow"));
  }
  $effect(() => () => clearTimeout(closeTimer));
</script>

<!-- The level on the status glyphs' 5×5 dot matrix (dot-matrix.ts
     `effortCss`): rows lit from the bottom as far as the level reaches, the
     top lit row blinking on the idle cursor's beat, in the level's own ink;
     none lit where the model has no level. -->
{#snippet effortChip()}
  {const level = $derived(filled(effortOff ? null : tools.effort))}
  <span
    aria-hidden="true"
    class={["dm mark-icon size-icon-16", EFFORT_INK[level]]}
    data-box
    style:--loop-at={step.delay}
    {@attach restOffscreen}
  >
    {#each ["5d", "5"] as grid (grid)}
      <span class="dm-win dm-at-{grid} dm-{grid}-effort-{level}">
        <span class={["dm-strip", level > 0 && "loops"]} {@attach step.keep}
        ></span>
      </span>
    {/each}
  </span>
  {#if marks}
    {@render short(effortWord, EFFORT_WORDS)}
  {:else}
    <span data-slot="chip-label">{effortLabel}</span>
  {/if}
{/snippet}
<!-- One short word, in a box as wide as the longest the chip can say (the
     others stand in it unseen), so the chip keeps its width as it changes. -->
{#snippet short(word: string, words: string[])}
  <span class="grid" data-slot="chip-label">
    {#each words as one (one)}
      <span aria-hidden="true" class="invisible col-start-1 row-start-1"
        >{one}</span
      >
    {/each}
    <span class="col-start-1 row-start-1">{word}</span>
  </span>
{/snippet}
<!-- The level where it can't change here: never a picker. A model with no
     level to show (none on its scale, or a harness that hides it) has no
     chip at all: an unlit scale read as a level of nothing. -->
{#snippet effortStatic()}
  {#if !(marks && effortOff)}
    <span
      data-tool
      aria-disabled={effortOff ? "true" : undefined}
      aria-label={effortName}
      class={chip}
      data-variant="static"
      role="img"
      title={effortName}>{@render effortChip()}</span
    >
  {/if}
{/snippet}
{#snippet permissionChip()}
  {#if look}
    {const Icon = $derived(look.icon)}
    <Icon style={`color:${look.hue}`} />
  {:else}
    <IconShield class="text-tx-2" />
  {/if}
  {#if marks}
    {@render short(modeWord, MODE_WORDS)}
  {:else}
    <span data-slot="chip-label">{look?.name ?? UNCHOSEN_MODE}</span>
  {/if}
{/snippet}

<!-- Read-only and editable cross-fade in place (motion/curves crossIn/crossOut).
     The chips keep the gap of the row they sit in (gap-inherit). -->
<span data-slot="tool-chips" class="relative inline-flex flex-none gap-inherit">
  {#if readonly}
    <span
      data-slot="swap"
      class="inline-flex items-center gap-inherit"
      in:crossIn
      out:crossOut
    >
      {@render effortStatic()}
      {#if tools.modes.length && tools.permission}
        <span
          data-tool
          data-variant="static"
          class={permissionChipClass}
          title={look ? spawnWords.permissionMode(look.name) : undefined}
          >{@render permissionChip()}</span
        >
      {/if}
    </span>
  {:else}
    <span
      data-slot="swap"
      class="inline-flex items-center gap-inherit"
      in:crossIn
      out:crossOut
    >
      {#if !effortPicker}
        {@render effortStatic()}
      {/if}
      <NsPopoverGroup>
        {#if effortPicker}
          <NsPopover
            align="end"
            id={`${id}-effort`}
            label={effortName}
            onchange={(value) => {
              pop = value ? "effort" : null;
            }}
            open={pop === "effort"}
            triggerClass={chip}
            triggerData={{ "data-tool": true, title: effortName }}
            width={300}
          >
            {#snippet trigger()}
              {@render effortChip()}
              {#if !marks}<Down data-slot="chevron" />{/if}
            {/snippet}
            <div class="px-inset py-items">
              <EffortPips
                efforts={tools.efforts}
                embedded
                onchange={tools.oneffort}
                oncommit={closeOnCommit ? commitEffort : undefined}
                value={tools.effort}
              />
            </div>
          </NsPopover>
        {/if}
        <!-- A harness with no modes shows nothing here; one with modes and
             none chosen yet (a form with nothing remembered) says so. -->
        {#if tools.modes.length}
          <NsPopover
            align="end"
            id={`${id}-permission`}
            label={spawnWords.permissionMode(look?.name ?? UNCHOSEN_MODE)}
            onchange={(value) => {
              pop = value ? "permission" : null;
            }}
            open={pop === "permission"}
            triggerClass={permissionChipClass}
            triggerData={{
              "data-tool": true,
              title: spawnWords.permissionMode(look?.name ?? UNCHOSEN_MODE),
            }}
            width={340}
          >
            {#snippet trigger()}
              {@render permissionChip()}
              {#if !marks}<Down data-slot="chevron" />{/if}
            {/snippet}
            <PermissionSection
              embedded
              harness={tools.harness}
              modes={tools.modes}
              onchange={(mode) => {
                pop = null;
                return tools.onpermission(mode);
              }}
              restarts={tools.restartsOnFullSend}
              value={shownMode}
            />
          </NsPopover>
        {/if}
      </NsPopoverGroup>
    </span>
  {/if}
</span>
