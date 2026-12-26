<script lang="ts">
  /**
   * The permission mode a run of Caw's starts in, as a setting chip that
   * opens the New session dialog's PermissionSection: in his settings
   * (RunsAs), and in his composer before his conversation has started
   * (ProjectConversation). A mode in effect that nobody set here is drawn
   * muted, its glyph without its hue.
   */
  import type { HarnessKind } from "@cawco/core/harness/kinds";
  import {
    type OfferedMode,
    type PermissionMode,
    permissionModeNamed,
  } from "@cawco/core/harness/modes";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { IconChevronDown as Down, IconShield } from "#lib/icons.js";
  import { permissionModesFor } from "../permission-modes";
  import NsPopover from "../spawn/NsPopover.svelte";
  import PermissionSection from "../spawn/PermissionSection.svelte";
  import { permissionLook } from "../spawn/permission-look";

  let {
    id,
    harness,
    mode,
    label,
    inherited = false,
    glyphOnly = false,
    readonly = false,
    align = "start",
    class: className,
    open = $bindable(false),
    onpick,
    tip,
  }: {
    /** The popover's id. */
    id: string;
    /** The harness the modes are listed for. */
    harness: HarnessKind;
    mode: PermissionMode | null;
    /** The chip's words in place of the mode's name, where it has none to show. */
    label?: string;
    /** Nobody set it here: its value comes from elsewhere. */
    inherited?: boolean;
    /** Its glyph alone, its words read out. */
    glyphOnly?: boolean;
    /** No change can be asked now. */
    readonly?: boolean;
    align?: "start" | "end";
    class?: string;
    open?: boolean;
    onpick: (mode: OfferedMode) => void;
    /** Its tooltip's props (ui/tooltip Tip), for the chip itself: a tooltip round it gives way to the chip's button. */
    tip?: Record<string, unknown>;
  } = $props();

  /** The picker's width, as New session opens it. */
  const MODE_W = 340;
  const look = $derived(mode ? permissionLook(mode, harness) : null);
  const name = $derived(look?.name ?? label ?? spawnWords.unchosenMode);
  /** The modes the harness has (Auto on Claude Code alone), as New session lists them. */
  const modes = $derived(
    permissionModesFor(harness).map((one) => ({
      value: one.value,
      disabled: false,
    }))
  );
  const chip = $derived(
    chipVariants({
      variant: "setting",
      tone: inherited ? "muted" : undefined,
      class: className,
    })
  );
</script>

{#snippet face()}
  {#if look}
    {const Icon = $derived(look.icon)}
    <span
      data-box
      class={[
        "inline-grid flex-none text-(--hue) [&>svg]:size-icon-16",
        inherited && "grayscale opacity-70",
      ]}
      style:--hue={look.hue}><Icon /></span
    >
  {:else}
    <IconShield class="text-tx-2" />
  {/if}
  <span class={glyphOnly ? "sr-only" : undefined} data-slot="chip-label"
    >{name}</span
  >
{/snippet}

{#if readonly}
  <span data-tool data-variant="static" class={chip}>{@render face()}</span>
{:else}
  <NsPopover
    {align}
    {id}
    label={spawnWords.permissionMode(name)}
    onchange={(value) => {
      open = value;
    }}
    {open}
    {tip}
    triggerClass={chip}
    triggerData={{ "data-tool": true }}
    width={MODE_W}
  >
    {#snippet trigger()}
      {@render face()}
      <Down data-slot="chevron" />
    {/snippet}
    <PermissionSection
      embedded
      {harness}
      {modes}
      onchange={(next) => {
        open = false;
        const offered = permissionModeNamed(next);
        if (offered) {
          onpick(offered);
        }
      }}
      value={mode}
    />
  </NsPopover>
{/if}
