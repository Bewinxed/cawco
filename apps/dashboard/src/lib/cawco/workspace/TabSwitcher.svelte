<script lang="ts">
  /**
   * The phone's tab switcher (tab-switcher.svelte.ts): the tabs open in a
   * group's bar, hung from the bar as the kit's popover, grouped by project
   * under the rail's group heads (SidebarHead), each the rail's own row
   * (SessionRow, compact): the bar's tabs stood on end, on demand. The row
   * under a held finger is lit by the list's pill (highlight), gliding from
   * row to row; a finger held near the list's top or foot scrolls it,
   * faster the nearer the edge.
   *
   * A finger's place is read against the rows' boxes, measured at the
   * first move over the list and again once its arrival's motion has
   * settled, and the scroll's own offset: a move reads no layout and
   * writes nothing but the lit row, and only when it changes.
   */
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { untrack } from "svelte";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { dueText } from "#lib/platform/due-text.svelte.js";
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

  /** The list's box and each row's span down its scroll, read once it stands. */
  let view: DOMRect | null = null;
  let spans: { id: string; top: number; bottom: number }[] = [];
  let scrolled = 0;
  /** Where the finger is, for the edge's scroll. */
  let finger = { x: 0, y: 0 };

  function measure(list: HTMLElement) {
    view = list.getBoundingClientRect();
    scrolled = list.scrollTop;
    const top = view.top - scrolled;
    spans = [...list.querySelectorAll<HTMLElement>("[data-switch-row]")].map(
      (row) => {
        const box = row.getBoundingClientRect();
        return {
          id: row.dataset.switchRow ?? "",
          top: box.top - top,
          bottom: box.bottom - top,
        };
      }
    );
  }

  /** The row under a point, from the measured spans. */
  function rowAt(x: number, y: number): string | null {
    if (!view && scroller) {
      measure(scroller);
    }
    if (
      !view ||
      x < view.left ||
      x > view.right ||
      y < view.top ||
      y > view.bottom
    ) {
      return null;
    }
    const down = y - view.top + scrolled;
    return (
      spans.find((one) => down >= one.top && down < one.bottom)?.id ?? null
    );
  }

  function light(id: string | null) {
    if (switcher.lit !== id) {
      switcher.lit = id;
    }
  }

  // A held finger near the list's top or foot scrolls it, and the row
  // under it is read again as the list moves.
  let frame = 0;
  function edgeScroll() {
    frame = 0;
    if (!(scroller && view && switcher.open && switcher.mode === "held")) {
      return;
    }
    const { x, y } = finger;
    let step = 0;
    if (y > view.bottom - EDGE) {
      step = Math.min(1, (y - (view.bottom - EDGE)) / EDGE) * SCROLL_MAX;
    } else if (y < view.top + EDGE) {
      step = -Math.min(1, (view.top + EDGE - y) / EDGE) * SCROLL_MAX;
    }
    const room = scroller.scrollHeight - scroller.clientHeight;
    const next = Math.min(Math.max(scrolled + step, 0), room);
    if (next === scrolled) {
      return;
    }
    scrolled = next;
    scroller.scrollTop = next;
    light(rowAt(x, Math.min(Math.max(y, view.top + 1), view.bottom - 1)));
    frame = requestAnimationFrame(edgeScroll);
  }

  $effect(() => {
    const list = scroller;
    if (!(switcher.open && list)) {
      return;
    }
    untrack(() => {
      view = null;
      // Its boxes are read again once its arrival has settled: read while
      // it rises, they stood where it was on its way.
      const settled = (event: Event) => {
        if (event.target === list) {
          view = null;
        }
      };
      list.addEventListener("transitionend", settled);
      list.addEventListener("animationend", settled);
      aim.at = (x, y) => {
        finger = { x, y };
        light(rowAt(x, y));
        if (!frame) {
          frame = requestAnimationFrame(edgeScroll);
        }
      };
      const onScroll = () => {
        scrolled = list.scrollTop;
      };
      list.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        list.removeEventListener("transitionend", settled);
        list.removeEventListener("animationend", settled);
        list.removeEventListener("scroll", onScroll);
      };
    });
    return () => {
      aim.at = null;
      cancelAnimationFrame(frame);
      frame = 0;
    };
  });

  const ageOf = (row: SwitchRow) =>
    row.at === 0 ? "" : dueText(row.at, formatAgeShort);

  /** A tap on a row opens it in place, as a lift on it does. */
  function tapRow(id: string, event: MouseEvent) {
    event.preventDefault();
    choose(id);
  }
</script>

<Popover.Root
  onOpenChange={(open) => {
    if (!open) {
      closeSwitcher();
    }
  }}
  open={switcher.open}
>
  <!-- Hung from the bar, the room's width under the phone line; as tall as
       its rows, and scrolling past the room under the bar. It takes the
       focus only when a tap opened it. -->
  <Popover.Content
    align="start"
    aria-label={transcriptWords.openConversations}
    collisionPadding={12}
    customAnchor={switcher.anchor}
    data-slot="tab-switcher"
    fixedSide
    height="available"
    onCloseAutoFocus={(event) => event.preventDefault()}
    onOpenAutoFocus={(event) => {
      if (switcher.mode === "held") {
        event.preventDefault();
      }
    }}
    pad="rows"
    side="bottom"
    sideOffset={4}
    trapFocus={switcher.mode === "tapped"}
    bind:ref={scroller}
  >
    <div class="isolate" {@attach highlight(PILL)}>
      <ul
        class="kit-tree kit-tree-rail flex flex-col select-none touch-callout-none"
      >
        {#each switcher.groups as one (one.id)}
          <li class="not-first:mt-items">
            <SidebarHead label={one.name || transcriptWords.noProject} />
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
                title={item.title}
                trail={ageOf(item)}
              />
            </li>
          {/each}
        {/each}
      </ul>
    </div>
  </Popover.Content>
</Popover.Root>
