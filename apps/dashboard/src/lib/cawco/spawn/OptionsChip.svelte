<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  import { buttonVariants } from "#lib/components/ui/button/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  /**
   * Lifetime and context behind one control at the composer row's end, both
   * left at their defaults almost every time. Its popover lists each as its
   * own group of rows (ChoiceRows), with the options the Lifetime and Context
   * chips offer.
   *
   * `look`: a chip that names what is set (`chip`): at the defaults it
   * stands muted and names what it holds; changed, it names each change by
   * its option. Or the composer's icon control beside Attach (`icon`), whose
   * holder shows a change as that setting's own chip in the row.
   *
   * A fork carries its lifetime and a continuation its context, so each
   * group shows only where it is offered (`lifetime`, `context`).
   */
  import {
    IconChevronDown as Down,
    IconSettings as Settings,
  } from "#lib/icons.js";
  import ChoiceRows from "./ChoiceRows.svelte";
  import { CONTEXT } from "./ContextChip.svelte";
  import { LIFETIME } from "./LifetimeChip.svelte";
  import NsPopover from "./NsPopover.svelte";

  let {
    look,
    ephemeral,
    clean,
    onlifetime,
    onclean,
    lifetime = true,
    context = true,
    open,
    onchange,
  }: {
    look: "chip" | "icon";
    ephemeral: boolean;
    clean: boolean;
    onlifetime: (ephemeral: boolean) => void;
    onclean: (clean: boolean) => void;
    /** Lifetime is offered (not a fork's). */
    lifetime?: boolean;
    /** Context is offered (neither a fork's nor a continuation's). */
    context?: boolean;
    open: boolean;
    onchange: (open: boolean) => void;
  } = $props();

  /** Each option picked away from its default, in the popover's order. */
  const changed = $derived([
    ...(lifetime && ephemeral ? [LIFETIME[1]] : []),
    ...(context && clean ? [CONTEXT[1]] : []),
  ]);
  const label = $derived(
    spawnWords.options.chip(
      [
        LIFETIME.find((one) => one.value === ephemeral)?.name,
        CONTEXT.find((one) => one.value === clean)?.name,
      ].join(", ")
    )
  );
  const pick =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      onchange(false);
    };
</script>

<NsPopover
  align={look === "icon" ? "end" : "start"}
  gap={2}
  id="session-options"
  {label}
  {onchange}
  {open}
  rows="[data-fh]"
  triggerClass={look === "icon"
    ? buttonVariants({
        variant: "neutral",
        size: "icon-composer",
        class: "flex-none",
      })
    : chipVariants({
        variant: "setting",
        tone: changed.length ? undefined : "muted",
        class: "min-w-0",
      })}
  triggerData={{ "data-options": true }}
  width={300}
>
  {#snippet trigger()}
    {#if look === "icon"}
      <Settings class="size-icon-20" />
    {:else if changed.length === 0}
      <Settings />
      <span data-slot="chip-label">{spawnWords.options.name}</span>
      <Down data-slot="chevron" />
    {:else}
      {#each changed as option, index (option.name)}
        {@const Icon = option.icon}
        <Icon
          class={["text-(--hue)", index > 0 && "ms-space-1"].join(" ")}
          style={`--hue:${option.hue}`}
        />
        <span data-slot="chip-label">{option.name}</span>
      {/each}
      <Down data-slot="chevron" />
    {/if}
  {/snippet}
  {#if lifetime}
    <p
      data-slot="group-head"
      class="ns-in type-meta m-0 px-space-2 pt-space-1 pb-space-1 text-tx-2"
    >
      {spawnWords.options.lifetime}
    </p>
    <ChoiceRows
      onpick={pick(onlifetime)}
      options={LIFETIME}
      value={ephemeral}
    />
  {/if}
  {#if lifetime && context}
    <div
      data-slot="divider"
      class="ns-in mx-space-1 my-space-1 border-t border-ui"
    ></div>
  {/if}
  {#if context}
    <p
      data-slot="group-head"
      class="ns-in type-meta m-0 px-space-2 pt-space-1 pb-space-1 text-tx-2"
    >
      {spawnWords.options.context}
    </p>
    <ChoiceRows
      from={lifetime ? 2 : 0}
      onpick={pick(onclean)}
      options={CONTEXT}
      value={clean}
    />
  {/if}
</NsPopover>
