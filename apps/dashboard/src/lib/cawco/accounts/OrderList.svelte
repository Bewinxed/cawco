<script lang="ts">
  /**
   * Fill-first order: the accounts as rows, dragged by the hand into the
   * order new sessions fill them in. The row under the pointer follows it,
   * the others make room, and let go it springs into its place. Up and down arrows move a focused row a place.
   */
  import type { Account } from "@cawco/core/accounts";
  import { detach } from "@cawco/core/detach";
  import { LET_GO } from "@cawco/core/let-go";
  import { accountsWords } from "@cawco/core/words/accounts";
  import { flushSync, onDestroy, tick } from "svelte";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import {
    banded,
    Carried,
    type Settle,
    unbanded,
  } from "#lib/platform/motion/carried.js";
  import { REFLOW_REREAD, reflow } from "#lib/platform/motion/rows.svelte.js";
  import { Release } from "#lib/platform/motion/spring.js";
  import { accountMark, markColour } from "../mark";
  import AccountName from "./AccountName.svelte";
  import { nameOf } from "./model.svelte";

  let {
    accounts,
    order,
    onchange,
  }: {
    accounts: Account[];
    /** Account ids, first filled first. */
    order: string[];
    onchange: (order: string[]) => void;
  } = $props();

  const words = accountsWords.routingEditor;
  const rows = $derived(
    order
      .map((id) => accounts.find((one) => one.id === id))
      .filter((one): one is Account => one !== undefined)
  );

  let list = $state<HTMLElement | null>(null);
  /** The row in the hand, and the one last let go, over the others until it lands. */
  let held = $state<string | null>(null);
  let landing = $state<string | null>(null);
  /** Hears the pointer that has a row; nothing else takes one meanwhile. */
  let hearing: AbortController | null = null;
  onDestroy(() => hearing?.abort(LET_GO));

  /** Each row's distance from its place in the list. */
  const places = new WeakMap<HTMLElement, Carried>();
  function placeOf(row: HTMLElement): Carried {
    let place = places.get(row);
    if (!place) {
      place = new Carried(row, (y) => ({ translate: `0 ${y}px` }));
      places.set(row, place);
    }
    return place;
  }
  /** Springs a row into its place, and leaves nothing on it there. */
  async function home(row: HTMLElement, start: Settle) {
    if (await placeOf(row).settle(0, start)) {
      row.style.removeProperty("translate");
      return true;
    }
    return false;
  }
  const rowOf = (id: string) =>
    list
      ?.querySelector(`[data-id="${CSS.escape(id)}"]`)
      ?.closest<HTMLElement>('[data-slot="slot"]');

  /**
   * The row follows the pointer from where it is drawn, and the rows it
   * passes make room. Every row moves by its own `translate`, so the list
   * stands as it was until the row is let go; then the order is written
   * once, and each row springs on from where it is drawn. A finger takes a
   * row by its grip alone: anywhere else on it, the page scrolls.
   */
  function grab(
    event: PointerEvent & { currentTarget: HTMLElement },
    id: string
  ) {
    const own = rowOf(id);
    const onGrip =
      event.target instanceof Element &&
      event.target.closest('[data-slot="grip"]') !== null;
    if (
      event.button !== 0 ||
      hearing ||
      !(list && own) ||
      !(onGrip || event.pointerType === "mouse")
    ) {
      return;
    }
    event.preventDefault();
    const slots = order.flatMap((one) => {
      const row = rowOf(one);
      return row ? [{ id: one, row }] : [];
    });
    const from = slots.findIndex((slot) => slot.id === id);
    const step =
      slots.length > 1
        ? slots[1].row.offsetTop - slots[0].row.offsetTop
        : own.offsetHeight;
    const ends = [-from * step, (slots.length - 1 - from) * step] as const;
    const size = list.offsetHeight;
    const mine = placeOf(own);
    const caught = mine.at().x;
    const base = unbanded(caught, ends);
    const hand = new Release();
    const y0 = event.clientY;
    let to = from;

    /** The rows the held one has passed stand a place over, into the one it left. */
    const makeRoom = () => {
      slots.forEach(({ row }, i) => {
        if (i === from) {
          return;
        }
        const over = Number(i < from && i >= to) - Number(i > from && i <= to);
        detach(placeOf(row).settle(over * step), "order-room");
      });
    };
    const follow = (ev: PointerEvent) => {
      const raw = base + ev.clientY - y0;
      const drawn = banded(raw, ends, size);
      mine.stand(drawn);
      hand.push(drawn, ev.timeStamp);
      const next = Math.max(
        0,
        Math.min(slots.length - 1, from + Math.round(raw / step))
      );
      if (next !== to) {
        to = next;
        makeRoom();
      }
    };
    const drop = (ev: PointerEvent) => {
      hearing?.abort(LET_GO);
      hearing = null;
      const lifted = ev.type === "pointerup";
      const were = slots.map(({ row }) => ({
        row,
        top: row.offsetTop,
        ...placeOf(row).at(),
      }));
      const others = order.filter((one) => one !== id);
      const before = slots.filter((slot) => slot.id !== id)[to - 1]?.id;
      others.splice(before ? others.indexOf(before) + 1 : 0, 0, id);
      flushSync(() => {
        held = null;
        landing = id;
        if (lifted && to !== from) {
          onchange(others);
        }
      });
      // The rows are in their new places and drawn where they were: each
      // springs the rest of the way, the dropped one at the hand's speed.
      list?.dispatchEvent(new Event(REFLOW_REREAD));
      const now = were.map(({ row }) => row.offsetTop);
      were.forEach(({ row, top, x, v }, i) => {
        const start = { from: top + x - now[i], v };
        if (row !== own) {
          detach(home(row, start), "order-home");
          return;
        }
        detach(
          home(row, {
            ...start,
            v: lifted ? hand.velocity(ev.timeStamp) : 0,
          }).then((landed) => {
            if (landed && landing === id) {
              landing = null;
            }
          }),
          "order-home"
        );
      });
    };

    mine.stand(caught);
    event.currentTarget.setPointerCapture(event.pointerId);
    held = id;
    hearing = new AbortController();
    const { signal } = hearing;
    const ours = (act: (ev: PointerEvent) => void) => (ev: PointerEvent) => {
      if (ev.pointerId === event.pointerId) {
        act(ev);
      }
    };
    window.addEventListener("pointermove", ours(follow), { signal });
    window.addEventListener("pointerup", ours(drop), { signal });
    window.addEventListener("pointercancel", ours(drop), { signal });
  }

  function nudge(event: KeyboardEvent, id: string) {
    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (by === undefined || hearing) {
      return;
    }
    event.preventDefault();
    const from = order.indexOf(id);
    const to = from + by;
    if (to < 0 || to >= order.length) {
      return;
    }
    const ids = [...order];
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    onchange(ids);
    tick().then(() =>
      list?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus()
    );
  }
</script>

<div class="flex flex-col">
  <p
    data-slot="order-list-label"
    class="type-meta pt-0 pb-items text-tx-2"
    id="order-label"
  >
    {words.order}
  </p>
  <ol
    data-slot="list"
    aria-labelledby="order-label"
    class="flex flex-col gap-items"
    bind:this={list}
    {@attach reflow()}
  >
    {#each rows as account (account.id)}
      <li
        data-slot="slot"
        data-held={held === account.id || undefined}
        data-landing={landing === account.id || undefined}
        class="group relative data-held:z-2 data-landing:z-1"
        data-flip=""
      >
        <button
          data-slot="row"
          aria-label={words.place(
            nameOf(account),
            order.indexOf(account.id) + 1,
            order.length
          )}
          aria-roledescription={words.draggable}
          class={[
            "type-label relative flex min-h-8 w-full cursor-grab items-center gap-items rounded-sm px-items text-start text-tx select-none group-data-held:cursor-grabbing focus-halo coarse:min-h-control-lg",
            // Held, it floats: the float rung's ground, edge and shadow, at
            // the row's own corner and room.
            held === account.id
              ? elevatedVariants({
                  look: "float",
                  class: "rounded-sm p-0 px-items",
                })
              : "bg-ui",
          ]}
          data-id={account.id}
          onkeydown={(event) => nudge(event, account.id)}
          onpointerdown={(event) => grab(event, account.id)}
          type="button"
          style:--c={markColour(accountMark(account.hue))}
        >
          <!-- Under a finger the grip alone drags, its area a thumb wide. -->
          <span
            data-slot="grip"
            aria-hidden="true"
            class="hitbox pointer-coarse:hitbox:touch-area h-4 w-2.5 flex-none touch-none drag-dots"
          ></span>
          <span
            data-slot="dot"
            aria-hidden="true"
            class="size-2 flex-none rounded-pill bg-(--c)"
          ></span>
          <AccountName {account} row />
        </button>
      </li>
    {/each}
  </ol>
</div>
