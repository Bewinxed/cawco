<script lang="ts">
  /**
   * The session's own pane (tsk-710, shaping): one slot beside the
   * conversation for what the session has besides its conversation (the
   * owner, 2026-12-10: "the right pane is a slot that things go to, such as
   * the preview pane … this sessions' files, artifacts, etc … the list of
   * plan tasks todos, relevant prs and delegates"), in the shell's trailing
   * column where Caw's column stood; Caw floats from the bar.
   *
   * On a desk it stands beside the conversation; put away, its switch
   * floats at the conversation's top trailing corner, and a press there
   * opens the pane on that tab, the switch moving into the pane's corner
   * (the owner, 2026-12-12: "the floating bar needs to sit on topright of
   * the transcript, if the right sidebar is closed, opening it opens it and
   * moves the switcher inside the topright of the sidebar"). On a
   * phone it is the house bottom sheet from the conversation's bar, holding
   * the same: a stack of cards, one per kind, each opening in place to
   * fill the pane (SideStack; the owner's pick on the shapes graph).
   */
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import { type Snippet, tick, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { MediaQuery } from "svelte/reactivity";
  import { BarFloat, BarSegments } from "#lib/components/ui/bar-glass/index.js";
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import { DRAWER_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { IconLayersMinimal } from "#lib/icons.js";
  import {
    crossIn,
    dur,
    ease,
    easeDrawer,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import { moveInto } from "#lib/platform/move-node.js";
  import SideStack from "./SideStack.svelte";
  import type { SessionSideData, SideOpened } from "./side-data";
  import { SIDE_GLYPH } from "./side-glyphs";

  let {
    data,
    collapsed = $bindable(false),
    opened = $bindable(null),
    tab = $bindable("preview"),
    page,
    preview,
    onartifact,
  }: {
    data: SessionSideData;
    /** Put away: the desk's strip, the phone's sheet down. */
    collapsed?: boolean;
    /** What fills the pane in place of its cards. */
    opened?: SideOpened;
    /**
     * The pane's tab (the owner's pin on the preview card, 2026-12-12: "this
     * preview should be a top-level thing, the sidebar should have a PREVIEW
     * tab and another tab for the rest"): the preview, live and whole; and
     * the session's other kinds.
     */
    tab?: "preview" | "session";
    /** The page the preview shows, live. */
    page?: Snippet;
    /**
     * The Preview tab: the preview pane, its head the pane's one bar, ending
     * in the switch's room; no Close, the bar's toggle putting the pane
     * away on either tab.
     */
    preview?: Snippet<[{ switcher: Snippet }]>;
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

  type Tab = "preview" | "session";
  const isTab = (value: string): value is Tab =>
    value === "preview" || value === "session";


  /** A segment pressed: the pane opens, or stays open, on that tab. */
  function choose(next: string) {
    if (!isTab(next)) {
      return;
    }
    noteDrawn();
    readFor = collapsed ? false : null;
    tab = next;
    opened = null;
    collapsed = false;
  }

  /*
   * Motion (the owner's pin on the pane, 2026-12-12: "WHERE IS THE FUCKING
   * ANIMATIONS"). Each change is laid out once and then only transforms
   * move, as the sidebar's slide (Shell `toggleRail`): the pane slides in
   * from the window's trailing edge and back out on the shorter exit
   * (DESIGN.md, The Fast Exit Rule); a tab that widens or narrows it slides
   * its leading edge from where it was drawn; the switch glides from the
   * conversation's corner into the pane's and back, the one object moving
   * (DESIGN.md, The One Object Rule); the tab's content cross-fades in.
   * With less motion, nothing slides.
   */
  let aside = $state<HTMLElement>();
  let switchBox = $state<HTMLElement>();
  /** Where the switch waits while no slot stands. */
  let parking = $state<HTMLElement>();

  /**
   * A slot holds the one switch while it stands: moved in as it mounts,
   * and back to its parking as it goes, unless the next slot took it first.
   */
  const holds: Attachment<HTMLElement> = (slot) => {
    if (switchBox) {
      moveInto(slot, switchBox);
    }
    return () => {
      if (switchBox && parking && switchBox.parentElement === slot) {
        moveInto(parking, switchBox);
      }
    };
  };
  /** Where the pane's leading edge and the switch were drawn before a change. */
  let drawnEdge: number | null = null;
  let drawnSwitch: DOMRect | null = null;

  /**
   * Reads where the pane's edge and the switch are drawn, before a change
   * is written: at the press, while the layout is still the last frame's.
   */
  function noteDrawn() {
    drawnEdge = aside?.getBoundingClientRect().left ?? null;
    drawnSwitch = switchBox?.getBoundingClientRect() ?? null;
  }

  // Put away or brought back from outside (the bar's toggle): read before
  // the pane's markup changes. A press here has read it already.
  let readFor: boolean | null = null;
  $effect.pre(() => {
    const now = collapsed;
    untrack(() => {
      if (readFor !== now) {
        noteDrawn();
      }
      readFor = null;
    });
  });

  $effect(() => {
    // biome-ignore lint/complexity/noVoid: read-only dependencies
    void [tab, collapsed];
    const edgeWas = drawnEdge;
    const switchWas = drawnSwitch;
    untrack(() => {
      tick().then(() => {
        if (!motionOk.current) {
          return;
        }
        const timing = {
          duration: dur("--duration-slow"),
          easing: ease("--ease-drawer"),
        };
        if (aside && edgeWas !== null) {
          const off = edgeWas - aside.getBoundingClientRect().left;
          if (Math.abs(off) > 0.5) {
            aside.animate(
              [{ translate: `${off}px 0` }, { translate: "0 0" }],
              timing
            );
          }
        }
        if (switchBox && switchWas) {
          const now = switchBox.getBoundingClientRect();
          const dx = switchWas.right - now.right;
          const dy = switchWas.top - now.top;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            switchBox.animate(
              [{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }],
              timing
            );
          }
        }
      });
    });
  });

  /** The pane coming: in from the window's trailing edge. */
  function paneIn(_node: Element) {
    if (!motionOk.current) {
      return { duration: 0 };
    }
    return {
      duration: dur("--duration-slow"),
      easing: easeDrawer,
      css: (t: number) => `translate: ${(1 - t) * 100}% 0`,
    };
  }

  /**
   * The pane going: out of the flow at once (a negative margin its own
   * width), so the conversation takes the room in one layout, and slid out
   * over it to the trailing edge.
   */
  function paneOut(node: HTMLElement) {
    if (!motionOk.current) {
      return { duration: 0 };
    }
    const { width } = node.getBoundingClientRect();
    node.style.marginInlineStart = `${-width}px`;
    node.style.zIndex = "3";
    return {
      duration: dur("--duration-base"),
      easing: easeDrawer,
      css: (t: number) => `translate: ${(1 - t) * 100}% 0`,
    };
  }
</script>

{#snippet segmentsOf()}
    <BarSegments
    label={words.label}
    onValueChange={choose}
    segments={[
      { value: "preview", label: words.preview, icon: SIDE_GLYPH.preview },
      { value: "session", label: words.session, icon: IconLayersMinimal },
    ]}
    value={collapsed ? "" : tab}
  />
{/snippet}

<!-- A slot the one switch is moved into (`holds`): the preview's head
     ends in it. -->
{#snippet switchSlot()}
  <div class="flex" {@attach holds}></div>
{/snippet}

{#snippet body()}
  <!-- The pane's bar (DESIGN.md, The Title Bars Follow Liquid Glass Rule):
       no row of its own, its glass floating over the pane's top trailing
       corner, the switch there with its symbols (the owner's pin on the
       switch, 2026-12-12: "glass switchers at the top right, floating" …
       "with ICONS"); what the pane holds runs to its top beneath it. -->
  <div
    class="relative flex min-h-0 flex-auto flex-col timeline-scope-transcript-head"
    data-side-tab={tab}
  >
    {#if tab === "preview" && data.preview}
      <div class="flex min-h-0 flex-auto flex-col" in:crossIn>
        {@render preview?.({ switcher: switchSlot })}
      </div>
    {:else}
      <BarFloat tint="bg-bg">
        {#snippet trailing()}
          {@render switchSlot()}
        {/snippet}
      </BarFloat>
      {#if tab === "preview"}
        <p
          class="m-0 px-space-4 pt-bar-float type-label text-tx-2"
          in:crossIn
        >
          {words.noPreview}
        </p>
      {:else}
      <!-- The bar floats: the stack runs from the pane's top, its first
           head on the switch's line (the owner's pin, 2026-12-12: "THE BAR
           ABOVE IS FLOATING SO IT DOESN'T NEED TO PUSH EVERYTHING DOWN"). -->
      <div class="flex min-h-0 flex-auto flex-col" in:crossIn>
        <SideStack
          {data}
          {onartifact}
          {page}
          sheet={phone.current}
          without={["preview"]}
          bind:opened
        />
      </div>
      {/if}
    {/if}
  </div>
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
    <Drawer.Content
      data-session-side
      height="cap"
      pad="none"
      title={words.label}
    >
      <div class={UNDER_HEAD}>
        {@render body()}
      </div>
    </Drawer.Content>
  </Drawer.Root>
{:else if collapsed}
  <!-- No width of its own: the switch hangs in its slot at the
       conversation's top trailing corner. -->
  <div class="relative z-3 w-0 flex-none" data-slot="session-side" data-collapsed>
    <div class="absolute end-bar-inset top-bar-inset">
      {@render switchSlot()}
    </div>
  </div>
{:else}
  <aside
    bind:this={aside}
    aria-label={words.label}
    class={[
      "flex h-full min-w-0 flex-none flex-col border-s border-line",
      // On the preview's tab the pane takes half the screen, the page
      // being what it holds (the owner's pin, 2026-12-12: "when switching
      // to preview mode it's natural that the sidebar needs to be bigger").
      tab === "preview" && data.preview ? "w-1/2" : "w-120",
    ]}
    data-slot="session-side"
    data-tab={tab}
    in:paneIn
    out:paneOut
  >
    {@render body()}
  </aside>
{/if}

<!-- The one switch, mounted once whatever the pane shows (the owner,
     2026-12-12: "why does it look like ur destroying the transcript
     floating button and recreating it on the sidebar instead of having it
     persistent and portaling between the two?"): parked here, and moved
     into the slot that stands (`holds`), the conversation's corner, the
     Session bar or the preview's head, by the DOM's atomic move
     (platform/move-node.ts), so its focus, tooltip and wash carry over. -->
<div bind:this={parking} hidden>
  <div bind:this={switchBox} class="flex" data-slot="tools">
    {@render segmentsOf()}
  </div>
</div>
