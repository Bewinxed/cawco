<script lang="ts">
  import { detach } from "@cawco/core/detach";
  /**
   * The rail's session card: resting the pointer on a session row (Working,
   * Finished, a project's sessions) opens the delegate tray's panel
   * (HoverPanel) beside the rail, level with the row, with what the row
   * cannot show: what the session waits on the person for, answered there,
   * or why it failed, and the last thing it said (SessionCard). Moving to
   * the next row glides the one card there; a row crossed on the way to the
   * card, whose controls stand lower than its row, only once rested on, so
   * the pointer never arrives on another session's answers.
   *
   * Rows opt in with `data-hover-session="<instance id>"`. The tray's
   * timings: it opens after a 350ms rest, and closes 300ms after the
   * pointer leaves both the row and the card, so crossing the 4px gap to
   * the card (bridged) keeps it. A mouse only: a finger has no hover.
   *
   * A row the focus is on opens it by the keys that open a tab's details
   * (details-key.ts), never by the focus alone, so walking the list stays
   * quiet. The focus goes into the card and stays in it, as in a tab's
   * details, and Escape gives it back to the row.
   *
   * An open menu, a row's own or any other, has the pointer: the card
   * leaves as one opens, and none opens until it has closed.
   *
   * A card taller than two thirds of the window stands at the window's right
   * instead, clear of the rail, and scrolls past the window's height. That is
   * settled before the pointer is in it: from then on it stays where it is.
   * Out there it waits while the pointer is on its way to it.
   *
   * The card renders where it opens, in the top layer (ui/top-layer): the
   * rail isolates its stacking (Sidebar),
   * so a card drawn there out of it would paint under the panes.
   */
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { opensDetails } from "./details-key";
  import HoverPanel from "./HoverPanel.svelte";
  import SessionCard from "./SessionCard.svelte";
  import { sessionTitle } from "./session-names.svelte";
  import { sessionsStore } from "./stores/sessions.svelte";
  import { readTranscript } from "./stores/transcript-reads.svelte";
  import { focusIsLoose } from "./transcript/composer-stack.svelte";
  import { afterPaint } from "./workspace/warm.svelte";

  /** The rail whose session rows open the card. */
  let { within }: { within: HTMLElement | undefined } = $props();

  const OPEN_AFTER = 350;
  const CLOSE_AFTER = 300;

  let openId = $state<string | null>(null);
  /** The panel's name to a screen reader: its session's. */
  const name = $derived(openId ? sessionTitle(openId) : undefined);
  let gliding = $state(false);
  let place = $state({ x: 0, y: 0, origin: 0 });
  let dwell: ReturnType<typeof setTimeout> | undefined;
  let closing: ReturnType<typeof setTimeout> | undefined;

  const MENU = '[role="menu"]';
  const menuStands = () =>
    document.querySelector(`${MENU}[data-state="open"]`) !== null;

  /**
   * The row the pointer is on starts reading its tail while the open delay
   * runs, so the card mostly opens (or glides) onto a tail already in. It
   * starts once the frame the pointer arrived in has painted, never in the
   * pointer's own task: started there, the read's request and the store it
   * marks loading ran inside the hover's task. A pointer gone on to another
   * row by then reads that row's instead.
   */
  let fetched: string | null = null;
  let reading: (() => void) | undefined;
  function prefetch(id: string): void {
    if (id === fetched) {
      return;
    }
    fetched = id;
    reading?.();
    reading = afterPaint(() => {
      reading = undefined;
      if (fetched === id && !sessionsStore.session(id)?.messages.length) {
        detach(readTranscript(id), "readTranscript");
      }
    });
  }

  /** The card was opened by a key: the focus is in it for as long as it stands. */
  let byKey = false;
  /** What the open card holds. */
  let card: HTMLElement | null = null;
  const takeKeys = () =>
    card
      ?.querySelector<HTMLElement>("[data-session-card]")
      ?.focus({ preventScroll: true });
  /** Tab from the card's last control goes on to its first, and back. */
  function roundKeys(event: KeyboardEvent): void {
    const stops = [
      ...(card?.querySelectorAll<HTMLElement>(
        "a[href], button, input, textarea, [tabindex]"
      ) ?? []),
    ].filter(
      (one) =>
        one.tabIndex >= 0 && !one.matches(":disabled") && one.checkVisibility()
    );
    const [ends, goes] = event.shiftKey
      ? [stops.at(0), stops.at(-1)]
      : [stops.at(-1), stops.at(0)];
    const at = document.activeElement;
    // From the card itself, Tab goes in as the page takes it.
    const out =
      at === ends ||
      stops.length === 0 ||
      (event.shiftKey && at?.hasAttribute("data-session-card"));
    if (out) {
      event.preventDefault();
      goes?.focus();
    }
  }
  const holds = (node: HTMLElement) => {
    card = node;
    if (byKey) {
      takeKeys();
    }
    return () => {
      if (card === node) {
        card = null;
      }
    };
  };
  const panel = () => card?.closest<HTMLElement>("[data-side]") ?? null;

  /** The session whose card stands at the window's right, being too tall for its row's side, and where that starts. */
  let aside = $state.raw<{ id: string; x: number } | null>(null);
  const isAside = $derived(aside !== null && aside.id === openId);
  /** The most of the window's height a card beside its row takes. */
  const TALLEST = 2 / 3;
  /** How long a card at the window's right waits for a pointer that has stopped short of it. */
  const CROSSING = 1000;
  const fitsBeside = frameSize(
    (node: HTMLElement) => node.offsetHeight > window.innerHeight * TALLEST,
    (tall: boolean) => {
      const box = panel();
      const settled =
        box?.matches(":hover") ||
        card?.querySelector("[data-session-card] :focus-visible");
      if (tall && box && openId && !settled) {
        aside = {
          id: openId,
          x: document.documentElement.clientWidth - box.offsetWidth - 8,
        };
      }
    }
  );

  /** The row the open card stands beside. */
  let anchor: HTMLElement | null = null;

  function stand(row: HTMLElement): void {
    const box = row.getBoundingClientRect();
    const rail = within?.getBoundingClientRect();
    place = {
      x: Math.round((rail?.right ?? box.right) + 4),
      y: Math.round(box.top),
      origin: Math.round(box.height / 2),
    };
  }
  function open(row: HTMLElement, id: string): void {
    if (menuStands()) {
      return;
    }
    gliding = openId !== null && openId !== id;
    anchor = row;
    stand(row);
    openId = id;
  }
  function close(): void {
    clearTimeout(dwell);
    clearTimeout(closing);
    openId = null;
    aside = null;
    anchor = null;
    gliding = false;
    byKey = false;
  }
  function hold(): void {
    clearTimeout(closing);
  }
  /**
   * The person is in the card by keys (words being written, an option in
   * focus, the card itself as a key opened it): the pointer wandering off
   * never takes it from them. Escape, a press elsewhere or the focus going
   * on lets it close.
   */
  const answering = (): boolean =>
    Boolean(card?.querySelector(":focus-visible"));
  function release(): void {
    clearTimeout(dwell);
    clearTimeout(closing);
    if (answering()) {
      return;
    }
    closing = setTimeout(close, isAside ? CROSSING : CLOSE_AFTER);
  }
  /**
   * The pointer left the card. When the card drew in from under a pointer
   * that never moved (an answer brought up a shorter one), it stays until
   * the pointer does move.
   */
  function left(event: PointerEvent): void {
    if (event.movementX !== 0 || event.movementY !== 0) {
      release();
      return;
    }
    document.addEventListener(
      "pointermove",
      ({ target }) => {
        if (!(target instanceof Node && panel()?.contains(target))) {
          release();
        }
      },
      { once: true }
    );
  }
  /** In the card, or on its row. */
  const inIt = ({ target }: Event) =>
    target instanceof Node &&
    (panel()?.contains(target) || anchor?.contains(target));
  // A press anywhere else lets the card go.
  $effect(() => {
    if (openId === null) {
      return;
    }
    const presses = (event: PointerEvent) => {
      if (!inIt(event)) {
        close();
      }
    };
    document.addEventListener("pointerdown", presses);
    return () => document.removeEventListener("pointerdown", presses);
  });
  // At the window's right: on its way there the pointer keeps it.
  $effect(() => {
    if (!isAside) {
      return;
    }
    const moves = (event: PointerEvent) => {
      if (!inIt(event)) {
        release();
      }
    };
    document.addEventListener("pointermove", moves, { passive: true });
    return () => document.removeEventListener("pointermove", moves);
  });

  /** Where the pointer was last heard over the rail. */
  let was = { x: 0, y: 0 };
  /** The pointer moves on a line that meets the card beside its row. */
  function headsIn({ clientX: x, clientY: y }: PointerEvent): boolean {
    const box = isAside ? null : panel()?.getBoundingClientRect();
    if (!box || x <= was.x) {
      return false;
    }
    const meets = was.y + ((y - was.y) * (box.left - was.x)) / (x - was.x);
    return meets >= box.top && meets <= box.bottom;
  }

  /** The row crossed and not yet rested on. */
  let crossing: (() => void) | undefined;
  function rest(opens: () => void): void {
    clearTimeout(dwell);
    crossing = opens;
    dwell = setTimeout(() => {
      crossing = undefined;
      opens();
    }, OPEN_AFTER);
  }

  /** The pointer is over `row`, session `id`'s; `heads`, on its way into the open card. */
  function cameOver(row: HTMLElement, id: string, heads: boolean): void {
    hold();
    clearTimeout(dwell);
    crossing = undefined;
    if (id === openId) {
      // A session listed twice (Working, and under its project): the card
      // glides to whichever of its rows the pointer is on.
      if (row !== anchor) {
        gliding = true;
        anchor = row;
        stand(row);
      }
      return;
    }
    prefetch(id);
    // On the way to the card the pointer crosses other rows: one takes the
    // card only once it is rested on.
    if (openId && !(isAside || heads)) {
      open(row, id);
    } else {
      rest(() => open(row, id));
    }
  }

  $effect(() => {
    const root = within;
    if (!root) {
      return;
    }
    const over = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") {
        return;
      }
      const heads = headsIn(event);
      was = { x: event.clientX, y: event.clientY };
      // The card is drawn in the rail: over any part of it, the pointer is in it.
      if (event.target instanceof Node && panel()?.contains(event.target)) {
        clearTimeout(dwell);
        crossing = undefined;
        hold();
        return;
      }
      const row = (
        event.target instanceof Element ? event.target : null
      )?.closest<HTMLElement>("[data-hover-session]");
      const id = row?.dataset.hoverSession;
      // Another row passed over never takes the card an answer is given in.
      if (openId && id !== openId && answering()) {
        return;
      }
      if (!(row && id)) {
        if (openId) {
          release();
        } else {
          clearTimeout(dwell);
        }
        return;
      }
      cameOver(row, id, heads);
    };
    // Still on its way: the row under it is not rested on.
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") {
        return;
      }
      if (crossing && openId && headsIn(event)) {
        rest(crossing);
      }
      was = { x: event.clientX, y: event.clientY };
    };
    const leave = () => release();
    const key = (event: KeyboardEvent) => {
      const row = event.target;
      const id =
        row instanceof HTMLElement ? row.dataset.hoverSession : undefined;
      if (
        !(row instanceof HTMLElement && id && opensDetails(event)) ||
        menuStands()
      ) {
        return;
      }
      event.preventDefault();
      clearTimeout(dwell);
      hold();
      prefetch(id);
      byKey = true;
      if (id === openId) {
        takeKeys();
      } else {
        open(row, id);
      }
    };
    root.addEventListener("keydown", key);
    root.addEventListener("pointerover", over);
    root.addEventListener("pointermove", move, { passive: true });
    root.addEventListener("pointerleave", leave);
    return () => {
      root.removeEventListener("keydown", key);
      root.removeEventListener("pointerover", over);
      root.removeEventListener("pointermove", move);
      root.removeEventListener("pointerleave", leave);
      clearTimeout(dwell);
      clearTimeout(closing);
      reading?.();
    };
  });

  // A menu shown in the top layer (ui/top-layer): heard in capture, since
  // `beforetoggle` does not bubble.
  $effect(() => {
    const shows = (event: ToggleEvent) => {
      if (
        event.newState === "open" &&
        event.target instanceof Element &&
        event.target.querySelector(`:scope > ${MENU}`)
      ) {
        close();
      }
    };
    document.addEventListener("beforetoggle", shows, { capture: true });
    return () =>
      document.removeEventListener("beforetoggle", shows, { capture: true });
  });

  /**
   * The open card keeps to its row as the rail's list scrolls under a
   * resting pointer, a frame at a time and with no glide. A row scrolled out
   * of the list's box closes it, the way the pointer leaving does. Scroll
   * does not bubble, so the one listener captures on the rail.
   */
  const isOpen = $derived(openId !== null);
  $effect(() => {
    const root = within;
    if (!(root && isOpen)) {
      return;
    }
    let frame = 0;
    let gone = false;
    const follow = (event: Event) => {
      const scroller = event.target;
      if (frame || !(scroller instanceof Element)) {
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = 0;
        const row = anchor;
        if (!row || (row.isConnected && !scroller.contains(row))) {
          return;
        }
        const box = row.getBoundingClientRect();
        const view = scroller.getBoundingClientRect();
        const out =
          !row.isConnected || box.bottom <= view.top || box.top >= view.bottom;
        if (out) {
          if (!gone) {
            release();
          }
        } else {
          gliding = false;
          stand(row);
        }
        gone = out;
      });
    };
    root.addEventListener("scroll", follow, { capture: true, passive: true });
    return () => {
      root.removeEventListener("scroll", follow, { capture: true });
      cancelAnimationFrame(frame);
    };
  });
</script>

{#snippet look(id: string)}
  <!-- biome-ignore lint/a11y/noStaticElementInteractions: it hears the focus leaving and Escape for the card; what is pressed in it are the card's own controls -->
  <div
    onfocusout={() => {
      clearTimeout(closing);
      closing = setTimeout(() => {
        // A control that went busy as it was pressed dropped the focus on
        // the page: a card opened by a key takes it back.
        if (byKey && focusIsLoose(document.activeElement)) {
          takeKeys();
        } else if (!(panel()?.matches(":hover") || answering())) {
          close();
        }
      }, CLOSE_AFTER);
    }}
    onkeydown={(event) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.stopPropagation();
        const row = anchor;
        close();
        row?.focus();
      } else if (event.key === "Tab" && byKey) {
        roundKeys(event);
      }
    }}
    role="presentation"
    {@attach holds}
    {@attach fitsBeside}
  >
    <SessionCard {id} />
  </div>
{/snippet}

<HoverPanel
  aria-label={name}
  children={look}
  {gliding}
  key={isAside ? null : openId}
  onclose={close}
  onpointerenter={hold}
  onpointerleave={left}
  role="dialog"
  side="right"
  style="--x: {place.x}px; --y: {place.y}px; --origin: {place.origin}px; --room: var(--spacing-session-card-room)"
  watch={isAside ? null : openId}
/>
<!-- Too tall to stand beside its row: at the window's right. -->
<HoverPanel
  aria-label={name}
  children={look}
  key={isAside ? openId : null}
  onclose={close}
  onpointerenter={hold}
  onpointerleave={left}
  role="dialog"
  side="right"
  style="--x: {aside?.x ??
    0}px; --y: var(--spacing-session-card-aside); --origin: 0px; --room: var(--spacing-session-card-aside-room)"
  watch={isAside ? openId : null}
/>
