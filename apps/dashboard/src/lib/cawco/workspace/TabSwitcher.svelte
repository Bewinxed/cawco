<script lang="ts">
  /**
   * The phone's tab switcher (tab-switcher.svelte.ts): the tabs open in the
   * held tab's strip, grouped by project, hanging from the strip. Its rows
   * are the rail's own (SessionRow, compact) under the rail's group heads
   * (SidebarHead), so the list reads as the strip's tabs stood on end, on
   * demand. The lit row wears the list's pill (highlight), gliding from row
   * to row under the finger. Each row is a finger's height; a finger held
   * near the list's top or foot scrolls it, faster the nearer the edge.
   *
   * Opened by a tap (the tab's menu, `tapped`) or drawn as a slide has it
   * (`shown`), it is the same list, a tap on a row choosing it.
   */
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { untrack } from "svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { dueText } from "#lib/platform/due-text.svelte.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import { rowHref } from "../links";
  import SessionRow from "../SessionRow.svelte";
  import SidebarHead from "../SidebarHead.svelte";
  import { boardStore } from "../stores/board.svelte";
  import {
    aim,
    choose,
    closeSwitcher,
    type SwitchRow,
    switcher,
  } from "./tab-switcher.svelte";

  /** The lit row's pill, under the rail's own row (its fill a step in from the edge). */
  const PILL = {
    rows: "[data-rail-row]",
    selected: "[data-selected] [data-rail-row]",
    ghost: false,
  };
  /** How near the list's top or foot a held finger scrolls it, px. */
  const EDGE = 56;
  /** The fastest it scrolls, at the very edge, px a frame. */
  const SCROLL_MAX = 14;

  let scroller = $state<HTMLElement | null>(null);

  /**
   * The row under a point, by its laid-out box (not by hit testing, which
   * the list's opening clip would refuse), and only where the list's
   * scroll shows it.
   */
  function rowAt(x: number, y: number): string | null {
    const view = scroller?.getBoundingClientRect();
    if (!view || y < view.top || y > view.bottom) {
      return null;
    }
    for (const one of scroller?.querySelectorAll<HTMLElement>(
      "[data-switch-row]"
    ) ?? []) {
      const r = one.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        return one.dataset.switchRow ?? null;
      }
    }
    return null;
  }

  // A held finger near the list's top or foot scrolls it, faster the
  // nearer the edge, and the row under it is read again as the list moves.
  let frame = 0;
  function edgeScroll() {
    frame = 0;
    const box = scroller?.getBoundingClientRect();
    if (!(scroller && box && switcher.open && switcher.mode === "held")) {
      return;
    }
    const { x, y } = switcher;
    let step = 0;
    if (y > box.bottom - EDGE) {
      step = Math.min(1, (y - (box.bottom - EDGE)) / EDGE) * SCROLL_MAX;
    } else if (y < box.top + EDGE) {
      step = -Math.min(1, (box.top + EDGE - y) / EDGE) * SCROLL_MAX;
    }
    if (step !== 0) {
      scroller.scrollTop += step;
      switcher.lit = rowAt(
        x,
        Math.min(Math.max(y, box.top + 1), box.bottom - 1)
      );
      frame = requestAnimationFrame(edgeScroll);
    }
  }

  $effect(() => {
    if (!switcher.open) {
      return;
    }
    untrack(() => {
      aim.at = (x, y) => {
        switcher.x = x;
        switcher.y = y;
        switcher.lit = rowAt(x, y);
        if (!frame) {
          frame = requestAnimationFrame(edgeScroll);
        }
      };
      if (switcher.mode === "held") {
        aim.at(switcher.x, switcher.y);
      } else if (switcher.lit) {
        // Drawn with a row lit: that row in view.
        const { lit } = switcher;
        requestAnimationFrame(() => {
          const row = scroller?.querySelector(
            `[data-switch-row="${CSS.escape(lit)}"]`
          );
          if (row) {
            bringIntoView(row, { at: "third" });
          }
        });
      }
    });
    return () => {
      aim.at = null;
      cancelAnimationFrame(frame);
      frame = 0;
    };
  });

  /** Shown in the top layer as it mounts, so no strip's clip or stacking holds it. */
  function topLayer(node: HTMLElement) {
    node.showPopover();
    return () => {
      if (node.matches(":popover-open")) {
        node.hidePopover();
      }
    };
  }

  /** A press outside the list a tap opened, or Escape, closes it. */
  function dismiss(node: HTMLElement) {
    const down = (event: PointerEvent) => {
      if (
        switcher.mode !== "held" &&
        event.target instanceof Node &&
        !node.contains(event.target)
      ) {
        closeSwitcher();
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeSwitcher();
      }
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }

  const ageOf = (row: SwitchRow) =>
    row.at === 0 ? "" : dueText(row.at, formatAgeShort);

  /** A tap on a row opens it in place, as the lift does. */
  function tapRow(id: string, event: MouseEvent) {
    event.preventDefault();
    choose(id);
  }
</script>

{#if switcher.open}
  <div
    aria-label={transcriptWords.openConversations}
    class={[
      "tab-switcher fixed m-0 flex flex-col overflow-visible border-0 bg-transparent p-0 text-tx",
      motionOk.current ? "tab-switcher-slide" : "tab-switcher-fade",
    ]}
    data-slot="tab-switcher"
    popover="manual"
    role="dialog"
    style:--from-top="{switcher.from?.bottom ?? 0}px"
    {@attach topLayer}
    {@attach dismiss}
  >
    <Elevated flush>
      <div
        bind:this={scroller}
        data-switch-scroll
        class="switch-scroll isolate overflow-y-auto overscroll-contain fold-flat p-rows"
        {@attach highlight(PILL)}
      >
        <ul class="kit-tree kit-tree-rail flex flex-col">
          {#each switcher.groups as one (one.id)}
            <li class="not-first:mt-items" data-switch-head={one.id}>
              <SidebarHead label={one.name} />
            </li>
            {#each one.rows as item (item.id)}
              {@const instance =
                boardStore.instanceIndex.byId.get(item.id) ?? null}
              <li
                class="kit-tree-row group/menu-sub-item"
                data-selected={switcher.lit === item.id || undefined}
                data-switch-row={item.id}
                onclickcapture={(event) => tapRow(item.id, event)}
              >
                <SessionRow
                  active={item.front}
                  compact
                  href={rowHref(item.id)}
                  {instance}
                  machineId={instance?.machineId ?? ""}
                  quiet={switcher.lit !== item.id}
                  title={item.title}
                  trail={ageOf(item)}
                />
              </li>
            {/each}
          {/each}
        </ul>
      </div>
    </Elevated>
  </div>
{/if}

<style>
  @layer components {
    /* Where it hangs: a step under the strip's foot and in from the
       screen's sides, as tall as its rows, down to the screen's foot above
       the home indicator at most. */
    .tab-switcher {
      inset: calc(var(--from-top) + var(--spacing-inside)) var(--spacing-items)
        auto;
      width: auto;
      -webkit-user-select: none;
      user-select: none;
      -webkit-touch-callout: none;
    }
    .switch-scroll {
      max-height: calc(
        100dvh - var(--from-top) - var(--spacing-inside) -
          var(--spacing-items) - env(safe-area-inset-bottom, 0px)
      );
    }
    /* It comes out from under the strip, its foot first: a clip opening
       down. With less motion it fades in where it stands. */
    .tab-switcher-slide {
      animation: switcher-slide var(--duration-base) var(--ease-out);
    }
    .tab-switcher-fade {
      animation: switcher-fade var(--duration-fast) var(--ease-out);
    }
    /* The hold's fill on its tab (PaneTabs): it runs across the tab at the
       hold's own pace while the finger is still, and stands whole, a step
       stronger, once the hold has armed; let go, it is gone at once. With
       less motion it does not run: it stands whole at the arming. */
    /* css-scope: the fill is PaneTabs' own span, named by its data-slot, drawn by the switcher it arms */
    :global([data-slot="tab"] > [data-slot="hold-fill"]) {
      position: absolute;
      inset: 0;
      z-index: 1;
      pointer-events: none;
      background: var(--color-ui-2);
      clip-path: inset(0 100% 0 0);
      opacity: 0;
      transition:
        clip-path var(--duration-fast) var(--ease-out),
        opacity var(--duration-fast) var(--ease-out),
        background-color var(--duration-fast) var(--ease-out);
    }
    /* css-scope: the same fill, as the hold runs */
    :global(
      [data-slot="tab"][data-holding="pressing"] > [data-slot="hold-fill"]
    ) {
      clip-path: inset(0 0 0 0);
      opacity: 1;
      transition: clip-path var(--arm-ms) linear;
    }
    /* css-scope: the same fill, once the hold has armed */
    :global(
      [data-slot="tab"][data-holding]:not([data-holding="pressing"])
        > [data-slot="hold-fill"]
    ) {
      clip-path: inset(0 0 0 0);
      opacity: 1;
      background: var(--color-ui-3);
    }
    @media (prefers-reduced-motion: reduce) {
      /* css-scope: the same fill, with less motion */
      :global(
        [data-slot="tab"][data-holding="pressing"] > [data-slot="hold-fill"]
      ) {
        opacity: 0;
        transition: none;
      }
    }
  }
  @keyframes switcher-slide {
    from {
      clip-path: inset(0 0 100% 0 round var(--radius-lg));
      translate: 0 calc(-1 * var(--spacing-items));
    }
    to {
      clip-path: inset(0 0 0 0 round var(--radius-lg));
      translate: 0 0;
    }
  }
  @keyframes switcher-fade {
    from {
      opacity: 0;
    }
  }
</style>
