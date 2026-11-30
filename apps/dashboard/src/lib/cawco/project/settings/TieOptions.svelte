<script lang="ts">
  /**
   * One pick of the tie's setup (TasksEnter): its sign-ins, a Linear
   * sign-in's teams, or the GitHub Projects a repository links, as the
   * house's option chips, each its name and, for a sign-in, its account
   * beside it. TasksEnter reads them from the hub and stands this in their
   * captured skeleton (SkeletonOf) while they are read; /dev/bones draws it
   * with mock options.
   */
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";

  let {
    labelledby,
    options,
    value,
    disabled = false,
    onpick,
  }: {
    /** The id of the label that names the pick. */
    labelledby: string;
    /** Each option: its id, its name, and the account it is, for a sign-in. */
    options: { id: string; name: string; account?: string }[];
    /** The option picked, or none. */
    value: string | null;
    disabled?: boolean;
    onpick: (id: string) => void;
  } = $props();
</script>

<OptionGroup
  aria-labelledby={labelledby}
  {disabled}
  value={value === null ? [] : [value]}
>
  {#each options as option (option.id)}
    <OptionGroupItem
      onclick={(event) => {
        event.preventDefault();
        onpick(option.id);
      }}
      value={option.id}
    >
      <span>{option.name}</span>
      {#if option.account !== undefined}
        <span class="text-tx-2 type-meta">{option.account}</span>
      {/if}
    </OptionGroupItem>
  {/each}
</OptionGroup>
