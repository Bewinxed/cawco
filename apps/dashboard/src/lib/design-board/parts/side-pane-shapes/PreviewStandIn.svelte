<script lang="ts">
  /**
   * The session's preview on the pane's Preview tab, as the product draws a
   * preview (PreviewPane): the house's side card (SideSurface) whose head is
   * the pane's one bar, the page's title, Comments, Reload and Open in new
   * tab there by the head's priority rule and the pane's Preview | Session
   * switch's room at its end, no Close (the bar's toggle puts the pane away); the
   * page laid out at the card's own width in its well; the mode switch in
   * the tools over the page's foot (PreviewTools). The owner's pin on the
   * preview, 2026-12-12: "the scaaling in this preview is all wrong also
   * where are teh preview's toolkit?"
   */
  import type { PreviewMode } from "@cawco/core/comments/model";
  import { commentWords } from "@cawco/core/words/comments";
  import { previewWords } from "@cawco/core/words/preview";
  import { sideWords } from "@cawco/core/words/side";
  import type { Snippet } from "svelte";
  import ModeSwitch from "#lib/cawco/preview/ModeSwitch.svelte";
  import PreviewTools from "#lib/cawco/preview/PreviewTools.svelte";
  import { HEAD_PRIORITY, type HeadItem } from "#lib/cawco/side/head.js";
  import SideSurface from "#lib/cawco/side/SideSurface.svelte";
  import { BarItem } from "#lib/components/ui/bar-glass/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { IconChat, IconExternal, IconRefresh } from "#lib/icons.js";
  import SidebarRowsStandIn from "./SidebarRowsStandIn.svelte";

  let {
    title,
    address,
    switcher,
  }: {
    title: string;
    address: string;
    /** The pane's Preview | Session switch, at the head's end. */
    switcher: Snippet;
  } = $props();

  let mode = $state<PreviewMode>("interact");

  const items: HeadItem[] = [
    {
      key: "comments",
      priority: HEAD_PRIORITY.comments,
      bar: commentsBar,
      menu: commentsMenu,
    },
    {
      key: "reload",
      priority: HEAD_PRIORITY.reload,
      bar: reloadBar,
      menu: reloadMenu,
    },
    {
      key: "open",
      priority: HEAD_PRIORITY.open,
      bar: openBar,
      menu: openMenu,
    },
  ];
</script>

{#snippet commentsBar()}
  <BarItem icon={IconChat} label={commentWords.comments} />
{/snippet}
{#snippet commentsMenu()}
  <DropdownMenu.Item><IconChat /><span>{commentWords.comments}</span></DropdownMenu.Item>
{/snippet}
{#snippet reloadBar()}
  <BarItem icon={IconRefresh} label={previewWords.reload} />
{/snippet}
{#snippet reloadMenu()}
  <DropdownMenu.Item><IconRefresh /><span>{previewWords.reload}</span></DropdownMenu.Item>
{/snippet}
{#snippet openBar()}
  <BarItem
    href={address}
    icon={IconExternal}
    label={previewWords.openInNewTab}
    props={{ rel: "noopener", target: "_blank" }}
  />
{/snippet}
{#snippet openMenu()}
  <DropdownMenu.Item
    ><IconExternal /><span>{previewWords.openInNewTab}</span></DropdownMenu.Item
  >
{/snippet}

<SideSurface
  {items}
  label={sideWords.preview}
  {mode}
  of="preview"
  subtitle={address}
  {switcher}
  switcherAt="end"
  {title}
>
  <div class="relative size-full">
    <SidebarRowsStandIn />
    <PreviewTools>
      <ModeSwitch
        {mode}
        onchange={(next) => {
          mode = next;
        }}
      />
    </PreviewTools>
  </div>
</SideSurface>
