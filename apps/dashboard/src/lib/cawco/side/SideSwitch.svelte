<script lang="ts">
  /**
   * The session pane's one switch (Preview, Changes, Library, and Task while
   * one stands beside), in both its forms: its segments, and, where its head
   * has no room for them beside the head's prominent action (SideSurface
   * `data-switch-folded`, head.ts `besideSwitch`), one button, the name of
   * the tab on show and a chevron, opening the tabs as a menu, as a design's
   * directions fold (DesignGraph): its glyph alone is the desktop layout's
   * too, which stands in the same head. The head's mark alone picks the form, so the switch stays
   * one thing mounted once wherever it is moved (SwitchHome), and the head
   * can read either form's width.
   */
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import {
    BarGlass,
    BarItem,
    BarSegments,
  } from "#lib/components/ui/bar-glass/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import {
    IconChevronDown,
    IconFileCode,
    IconFiles,
    IconListCheck,
    IconMonitor,
  } from "#lib/icons.js";
  import type { SideTab } from "../session-side/side-state.svelte";

  let {
    tabs,
    value,
    onchoose,
  }: {
    /** The tabs with something in them, in their order. */
    tabs: readonly SideTab[];
    /** The tab on show; null while the pane is away. */
    value: SideTab | null;
    /** A press chose a tab. */
    onchoose: (tab: SideTab) => void;
  } = $props();

  const GLYPH: Record<SideTab, typeof IconMonitor> = {
    preview: IconMonitor,
    changes: IconFileCode,
    files: IconFiles,
    task: IconListCheck,
  };
  const NAME: Record<SideTab, string> = {
    preview: words.preview,
    changes: words.changes,
    files: words.library,
    task: words.task,
  };
  const choose = (next: string) => {
    const tab = tabs.find((one) => one === next);
    if (tab) {
      onchoose(tab);
    }
  };
  let segments = $state<HTMLElement>();
  let folded = $state<HTMLElement>();
  /** The menu's focus goes back to the switch: to the button that opened it, or, where the tab it chose has room for the segments, to that tab's. */
  const keepFocus = (event: Event) => {
    if (folded?.offsetParent === null) {
      event.preventDefault();
      segments
        ?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
        ?.focus();
    }
  };
</script>

<div bind:this={segments} class="flex in-data-switch-folded:hidden">
  <BarSegments
    label={words.label}
    onValueChange={choose}
    segments={tabs.map((tab) => ({
      value: tab,
      label: NAME[tab],
      icon: GLYPH[tab],
    }))}
    {value}
  />
</div>
{#if value}
  <div bind:this={folded} class="hidden in-data-switch-folded:flex">
    <BarGlass form="group">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            <BarItem form="title" label={NAME[value]} {props} tip={false}>
              <span
                class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-tx type-label"
                >{NAME[value]}</span
              >
              <IconChevronDown aria-hidden="true" class="flex-none text-tx-2" />
            </BarItem>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          align="end"
          aria-label={words.label}
          onCloseAutoFocus={keepFocus}
          width="compact"
        >
          <DropdownMenu.RadioGroup onValueChange={choose} {value}>
            {#each tabs as tab (tab)}
              {const Glyph = $derived(GLYPH[tab])}
              <DropdownMenu.RadioItem value={tab}
                ><Glyph /><span>{NAME[tab]}</span></DropdownMenu.RadioItem
              >
            {/each}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </BarGlass>
  </div>
{/if}
