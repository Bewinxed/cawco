<script lang="ts" generics="T">
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  /**
   * A composer chip that opens its few options (ChoiceRows) rather than
   * flipping on a click. The setting chips that choose between two ways a
   * session starts (Lifetime, Context) are each this with their options.
   */
  import { IconChevronDown as Down } from "#lib/icons.js";
  import ChoiceRows, { type ChoiceOption } from "./ChoiceRows.svelte";
  import NsPopover from "./NsPopover.svelte";

  let {
    id,
    label,
    options,
    value,
    onpick,
    open,
    onchange,
  }: {
    /** The popover's id, as the form's other chips name theirs. */
    id: string;
    /** The trigger's accessible name, given the chosen option's name. */
    label: (name: string) => string;
    options: readonly ChoiceOption<T>[];
    value: T;
    onpick: (value: T) => void;
    open: boolean;
    onchange: (open: boolean) => void;
  } = $props();
  const current = $derived(
    options.find((option) => option.value === value) ?? options[0]
  );
</script>

<NsPopover
  gap={2}
  {id}
  label={label(current.name)}
  {onchange}
  {open}
  rows="[data-fh]"
  selected={'[aria-pressed="true"]'}
  triggerClass={chipVariants({ variant: "setting" })}
  width={300}
>
  {#snippet trigger()}
    {@const Icon = current.icon}
    {#key current.name}
      <span data-slot="swap" class="ns-in inline-flex items-center gap-space-2">
        <Icon class="size-icon-16 flex-none" style={`color:${current.hue}`} />
        <span data-slot="chip-label">{current.name}</span>
      </span>
    {/key}
    <Down data-slot="chevron" />
  {/snippet}
  <ChoiceRows
    onpick={(next) => {
      onpick(next);
      onchange(false);
    }}
    {options}
    {value}
  />
</NsPopover>
