<script lang="ts">
  /**
   * The session's own pane (tsk-710, shaping): one slot beside the
   * conversation for what the session has besides its conversation (the
   * owner, 2026-12-10: "the right pane is a slot that things go to, such as
   * the preview pane … this sessions' files, artifacts, etc … the list of
   * plan tasks todos, relevant prs and delegates"), in the shell's trailing
   * column where Caw's column stood; Caw floats from the bar.
   *
   * On a desk it stands beside the conversation, put away to a strip of
   * glyphs with counts (SideStrip) by the bar's toggle at its edge. On a
   * phone it is the house bottom sheet from the conversation's bar, holding
   * the same. `shape` is the choice being shaped: a tab per kind
   * (SideTabs), or a stack of cards that open in place (SideStack).
   */
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import type { Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import { DRAWER_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import SideStack from "./SideStack.svelte";
  import SideStrip from "./SideStrip.svelte";
  import SideTabs from "./SideTabs.svelte";
  import type { SessionSideData, SideKind, SideOpened } from "./side-data";
  import { SIDE_NAME } from "./side-glyphs";

  let {
    data,
    shape,
    collapsed = $bindable(false),
    tab = $bindable("changes"),
    opened = $bindable(null),
    page,
    onartifact,
  }: {
    data: SessionSideData;
    /** The shape being shaped. */
    shape: "tabs" | "stack";
    /** Put away: the desk's strip, the phone's sheet down. */
    collapsed?: boolean;
    /** The tabs' kind in front. */
    tab?: SideKind;
    /** What fills the pane in place of its kinds. */
    opened?: SideOpened;
    /** The page the preview shows, live. */
    page?: Snippet;
    onartifact: (artifact: ArtifactSummary) => void;
  } = $props();

  const phone = new MediaQuery(DRAWER_QUERY, false);
  /**
   * The sheet's body starts under the kit's floating head, as the drawer
   * says content with a band held still over its scroller does (ui/drawer
   * drawer-content: "starts under the room instead").
   */
  // golar-ignore-next-line house/no-arbitrary-length -- the drawer's own documented room under its floating head (drawer-content.svelte, `--sheet-room`), which no utility names
  const UNDER_HEAD = "flex min-h-0 flex-auto flex-col pt-(--sheet-room)";

  /** The strip's press: the pane opens on that kind. */
  function openOn(kind: SideKind) {
    collapsed = false;
    if (shape === "tabs") {
      tab = kind;
      opened = null;
      return;
    }
    opened =
      kind === "preview" ? { kind: "preview" } : { kind: "kind", of: kind };
  }
</script>

{#snippet body()}
  {#if shape === "tabs"}
    <SideTabs
      compact={phone.current}
      {data}
      {onartifact}
      {page}
      bind:opened
      bind:tab
    />
  {:else}
    <SideStack {data} {onartifact} {page} bind:opened />
  {/if}
{/snippet}

{#if phone.current}
  <Drawer.Root
    bind:open={
      () => !collapsed,
      (open) => {
        collapsed = !open;
      }
    }
    shouldScaleBackground={false}
  >
    <!-- With a tab per kind the sheet's head names the kind in front, its
         tabs their glyphs and figures alone; the stack is the session's. -->
    <Drawer.Content
      data-session-side
      height="cap"
      pad="none"
      title={shape === "tabs" ? SIDE_NAME[tab] : words.label}
    >
      <div class={UNDER_HEAD}>
        {@render body()}
      </div>
    </Drawer.Content>
  </Drawer.Root>
{:else if collapsed}
  <aside
    aria-label={words.label}
    class="flex h-full w-14 flex-none flex-col border-s border-line"
    data-slot="session-side"
    data-collapsed
  >
    <SideStrip {data} onopen={openOn} />
  </aside>
{:else}
  <aside
    aria-label={words.label}
    class="flex h-full w-120 min-w-0 flex-none flex-col border-s border-line"
    data-slot="session-side"
  >
    {@render body()}
  </aside>
{/if}
