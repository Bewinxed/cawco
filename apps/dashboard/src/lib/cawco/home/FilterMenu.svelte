<script lang="ts">
  /**
   * Recent's filter, beside its groupings, in the same menu (GroupMenu):
   * the kit's tick items, one per kind of row the sidebar's trees may leave
   * out (session-filter.svelte.ts), each an on/off that stays open while
   * the reader flips it. Every flip re-lists Recent and the project trees
   * behind it.
   */
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconFilter, IconFilterLinear } from "#lib/icons.js";
  import { reviewCalls } from "../review-calls.svelte";
  import { type SessionFilter, sessionFilter } from "./session-filter.svelte";

  const SWITCHES: { key: keyof SessionFilter; label: string }[] = [
    { key: "delegates", label: sidebarWords.showDelegates },
    { key: "unattended", label: sidebarWords.showUnattended },
  ];
  const label = sidebarWords.filterSessions;
</script>

<DropdownMenu.Root>
  <Tip {label}>
    {#snippet children(tip)}
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button
            {...tip}
            {...props}
            aria-label={label}
            data-filter-menu
            size="icon-xs"
            variant="ghost"
          >
            {#if reviewCalls.filterGlyph === "line"}
              <IconFilterLinear />
            {:else}
              <IconFilter />
            {/if}
          </Button>
        {/snippet}
      </DropdownMenu.Trigger>
    {/snippet}
  </Tip>
  <DropdownMenu.Content
    align="end"
    class="w-auto"
    onOpenAutoFocus={(event) => event.preventDefault()}
  >
    <DropdownMenu.Group>
      <DropdownMenu.GroupHeading
        >{sidebarWords.filterShow}</DropdownMenu.GroupHeading
      >
      {#each SWITCHES as { key, label: word } (key)}
        <DropdownMenu.CheckboxItem
          checked={sessionFilter[key]}
          closeOnSelect={false}
          onCheckedChange={(on) => sessionFilter.set(key, on)}
          >{word}</DropdownMenu.CheckboxItem
        >
      {/each}
    </DropdownMenu.Group>
  </DropdownMenu.Content>
</DropdownMenu.Root>
