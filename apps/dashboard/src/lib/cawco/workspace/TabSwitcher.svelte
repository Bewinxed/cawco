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
   * It is built once, out of sight, at the bar's first idle moment, and
   * stands built while the bar does, kept shut and at rest out of the top
   * layer (the kit's kept float, floating-body) until a hold arms: then it
   * opens unseen, its rows reordered (keyed, so a row that stays moves),
   * while the finger is still; a slide only shows it, and putting it away
   * shuts it as it hides. Nothing mounts, positions or lays out in the
   * slide's frames, and nothing of it stands in the top layer while no
   * finger holds the bar and the list is not on screen.
   *
   * A finger's place is read against the rows' boxes, measured at the
   * first move over the shown list, and the scroll's own offset: a move
   * reads no layout and writes nothing but the lit row, and only when it
   * changes.
   */
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { untrack } from "svelte";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { dueText } from "#lib/platform/due-text.svelte.js";
  import { whenIdle } from "#lib/platform/idle-build.svelte.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import { rowHref } from "../links";
  import SessionRow from "../SessionRow.svelte";
  import SidebarHead from "../SidebarHead.svelte";
  import { boardStore } from "../stores/board.svelte";
  import {
    aim,
    choose,
    closeSwitcher,
    groupsOf,
    hold,
    type SwitchRow,
    switcher,
    switchRows,
  } from "./tab-switcher.svelte";

  let {
    leafId,
    bar,
  }: {
    /** The group whose bar it hangs from. */
    leafId: string;
    /** The bar. */
    bar: HTMLElement;
  } = $props();

  /** Built, out of sight, once the page is idle after the bar stands. */
  let built = $state(false);
  $effect(() =>
    whenIdle(() => {
      built = true;
    })
  );
  /** It stands on screen. */
  const shown = $derived(switcher.shown && switcher.leafId === leafId);
  /**
   * Open: on screen, or a hold on its bar has armed (its slide, or a rest
   * there, shows it; its tab's menu may stand meanwhile, and a slide turns
   * that into the list).
   */
  const open = $derived(
    shown ||
      (hold.leafId === leafId &&
        (hold.phase === "armed" ||
          hold.phase === "menu" ||
          hold.phase === "switching"))
  );
  /** Its rows: the last hold's read of this bar, else the bar's tabs as it was built. */
  /** The bar's tabs as the list was built: read once, untracked, never on a pulse. */
  const builtRows = $derived(built ? untrack(() => groupsOf(leafId)) : []);
  const groups = $derived(
    switcher.leafId === leafId ? switchRows.groups : builtRows
  );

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
  /** How far the list scrolls, read with its spans. */
  let room = 0;
  /** Where the finger is, for the edge's scroll. */
  let finger = { x: 0, y: 0 };

  function measure(list: HTMLElement) {
    view = list.getBoundingClientRect();
    scrolled = list.scrollTop;
    room = list.scrollHeight - list.clientHeight;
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
    if (!(scroller && view && shown && switcher.mode === "held")) {
      return;
    }
    const { x, y } = finger;
    let step = 0;
    if (y > view.bottom - EDGE) {
      step = Math.min(1, (y - (view.bottom - EDGE)) / EDGE) * SCROLL_MAX;
    } else if (y < view.top + EDGE) {
      step = -Math.min(1, (view.top + EDGE - y) / EDGE) * SCROLL_MAX;
    }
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
    if (!(shown && list)) {
      return;
    }
    untrack(() => {
      view = null;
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
        list.removeEventListener("scroll", onScroll);
      };
    });
    return () => {
      aim.at = null;
      cancelAnimationFrame(frame);
      frame = 0;
    };
  });

  /**
   * The list shown puts itself away: a press outside it (a press on the
   * bar is the bar's own, `holdBar`), Escape, or the page losing the
   * focus. A held finger's lift is the hold's (`holdBar`), a row's tap its
   * own (`tapRow`).
   */
  function dismiss(list: HTMLElement) {
    const away = () => {
      if (shown) {
        closeSwitcher();
      }
    };
    const down = (event: PointerEvent) => {
      if (
        shown &&
        switcher.mode === "tapped" &&
        event.target instanceof Node &&
        !list.contains(event.target) &&
        !bar.contains(event.target)
      ) {
        closeSwitcher();
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        away();
      }
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", away);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", away);
    };
  }

  const ageOf = (row: SwitchRow) =>
    row.at === 0 ? "" : dueText(row.at, formatAgeShort);

  /** A tap on a row opens it in place, as a lift on it does. */
  function tapRow(id: string, event: MouseEvent) {
    event.preventDefault();
    choose(id);
  }
</script>

<!-- Open from a hold's arming until it is put away, whatever the popover
     hears: whether it is seen is `switcher.shown` alone, and every way it
     is put away (a lift, a row, a press outside, Escape, the page left)
     goes through `closeSwitcher` (`dismiss`), as would any close the
     popover asked for, with its own dismissals off. -->
<Popover.Root
  bind:open={
    () => open,
    (next) => {
      if (!next) {
        closeSwitcher();
      }
    }
  }
>
  <!-- Hung from the bar, the room's width under the phone line; as tall as
       its rows, and scrolling past the room under the bar. Kept built
       (`forceMount`) from the idle moment, or from a hold that came first.
       Open and out of sight (`unseen`, which lays nothing out again as it
       flips), it takes no press and no key. It stands and goes at once
       (`motion` none), from a slide or from the tab menu's All open alike.
       It leaves the focus where it was: a finger opened it, on a phone. -->
  {#if built || open}
    <Popover.Content
      align="start"
      aria-label={transcriptWords.openConversations}
      collisionPadding={12}
      customAnchor={bar}
      data-shown={shown || undefined}
      data-slot="tab-switcher"
      escapeKeydownBehavior="ignore"
      fixedSide
      forceMount
      height="available"
      interactOutsideBehavior="ignore"
      motion="none"
      onCloseAutoFocus={(event) => event.preventDefault()}
      onOpenAutoFocus={(event) => event.preventDefault()}
      pad="rows"
      side="bottom"
      sideOffset={4}
      unseen={!shown}
      bind:ref={scroller}
      {@attach dismiss}
    >
      <div class="isolate" {@attach highlight(PILL)}>
        <ul
          class="kit-tree kit-tree-rail flex flex-col select-none touch-callout-none"
        >
          {#each groups as one (one.id)}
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
  {/if}
</Popover.Root>
