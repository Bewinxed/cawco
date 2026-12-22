<script generics="T extends string" lang="ts">
  /**
   * A list's groupings, in the rail's own menu (Recent's, its
   * Older's and Projects'):
   * one surface, a column a level side by side ("Group by", then each "Then
   * by"), a space step between them and each told apart by its heading,
   * stacked on a phone so the menu keeps to the screen. Each column is the kit's tick items: a press on the ticked
   * one clears its level, on another picks it, and a grouping another level
   * holds is greyed there. It stays open while the reader picks, and every
   * pick regroups the list behind it. Area is offered once a project has one
   * (grouping.svelte.ts `menuOf`).
   */
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconSort } from "#lib/icons.js";
  import { type Levels, menuOf } from "./grouping.svelte";

  let {
    label,
    levels,
    options,
    onpick,
    onopenchange,
  }: {
    /** The button's name ("Group sessions"). */
    label: string;
    /** The levels as they stand, a cleared one `null`: one column each. */
    levels: Levels<T>;
    /** What each level may group by, in the menu's order. */
    options: readonly T[];
    /** A press on `by` in the column of level `at`. */
    onpick: (at: number, by: T) => void;
    /** The menu opened or closed: the list it regroups reads its rows ahead (motion/share `regroupPrimer`). */
    onopenchange?: (open: boolean) => void;
  } = $props();

  const WORD: Record<string, string> = {
    day: sidebarWords.byDay,
    project: sidebarWords.byProject,
    time: sidebarWords.byTime,
    area: sidebarWords.byArea,
    machine: sidebarWords.byMachine,
  };
  const menu = $derived(menuOf(levels, options));
</script>

<DropdownMenu.Root onOpenChange={onopenchange}>
  <Tip {label}>
    {#snippet children(tip)}
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button
            {...tip}
            {...props}
            aria-label={label}
            data-group-menu
            size="icon-xs"
            variant="ghost"
          >
            <IconSort />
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
    <div
      class="grid w-max min-w-full grid-flow-col auto-cols-fr gap-x-items max-desk:w-auto max-desk:grid-flow-row"
    >
      {#each menu.columns as at, place (at)}
        <DropdownMenu.Group>
          <DropdownMenu.GroupHeading
            >{place === 0
              ? sidebarWords.groupBy
              : sidebarWords.thenBy}</DropdownMenu.GroupHeading
          >
          {#each menu.options as option (option)}
            <DropdownMenu.CheckboxItem
              checked={levels[at] === option}
              closeOnSelect={false}
              disabled={levels.some(
                (other, where) => where !== at && other === option
              )}
              onCheckedChange={() => onpick(at, option)}
              >{WORD[option]}</DropdownMenu.CheckboxItem
            >
          {/each}
        </DropdownMenu.Group>
      {/each}
    </div>
  </DropdownMenu.Content>
</DropdownMenu.Root>
