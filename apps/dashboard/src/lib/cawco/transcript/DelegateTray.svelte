<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { commonWords } from "@cawco/core/words/common";
  import type { WorkItemState } from "@cawco/core/work-items";
  /**
   * The delegate tray: one compact chip per child this session has working
   * (its delegates, and the sessions it started with `start_session`,
   * stores/delegates.svelte.ts `trayOf`), in a row standing on the composer, so the
   * reader scrolled far from a child's card still sees what it is doing. A
   * chip enters the first time its card leaves the view (tray.svelte.ts),
   * shows what the child is doing in words and one mark, opens a panel with
   * the detail on hover or press, and leaves on its own once the work is
   * done: a delegate's work item, a started session's turn. Work that
   * starts again (a started session's next turn, a delegate's item reopened
   * after it reported) brings its chip back.
   *
   * The row has two zones. Working delegates stand at its start in the order
   * they were made, never reordered as their state changes, and those that
   * do not fit stand behind a "+N" chip at the zone's end. Failures leave
   * that zone: they stand at the row's end as one chip ("N failed", or the
   * one failure's own chip), so a failure never takes a working slot and is
   * never counted in "+N".
   *
   * Pressing "+N" or the failure chip opens the shelf: a floating surface
   * that rises out of the row over the transcript's foot, anchored to the
   * row it was opened from. It is a layer of the dock, out of every flow:
   * the row, the composer and the transcript under it never move for it,
   * by construction (owner: "WHY WOULD ANYTHING THAT COMES OUT OF THE
   * COMPOSER EVEN MOVE THE TRANSCRIPT"). Folded delegates are listed there; each failure is
   * a row that ends one of three ways: Retry (the same item runs again, and
   * its chip goes back to its place in the row), Replaced by (a later item
   * of this session took its work over) or Dismiss with a reason. Those are
   * a work item's: a started session that failed runs none, so its chip
   * stays in the work zone, says "failed", and leaves as a finished one does.
   */
  import { tick, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { SvelteMap } from "svelte/reactivity";
  import type { TransitionConfig } from "svelte/transition";
  import {
    AgentMark,
    type AgentMarkState,
  } from "#lib/components/ui/agent-mark/index.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { rise } from "#lib/components/ui/elevated/index.js";
  import { GlyphSwap } from "#lib/components/ui/glyph-swap/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { floatingSurface } from "#lib/components/ui/popover/index.js";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import {
    IconChevronDown,
    IconClose,
    IconExternal,
    IconStop,
  } from "#lib/icons.js";
  import { frameObserver, frameSize } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import {
    CURVE,
    dur,
    easeOut,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { popOut } from "#lib/platform/motion/pop.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { land } from "#lib/platform/motion/share.svelte.js";
  import { page } from "$app/state";
  import ChatgptOffer from "../accounts/ChatgptOffer.svelte";
  import { stopWords } from "../accounts/switch.svelte";
  import { age } from "../find/find-rows";
  import HoverPanel from "../HoverPanel.svelte";
  import { conversationHref } from "../links";
  import { pressOutside } from "../press-outside";
  import RowFault from "../RowFault.svelte";
  import { boardStore } from "../stores/board.svelte";
  import { delegatesStore, type TrayChild } from "../stores/delegates.svelte";
  import { needsStore } from "../stores/needs.svelte";
  import { sessionsStore } from "../stores/sessions.svelte";
  import { dismissWorkItem, retryWorkItem } from "../stores/work-items.svelte";
  import { composerLayerOf } from "./composer-layer.svelte";
  import DelegateTail, { type TailNote } from "./DelegateTail.svelte";
  import { layoutScale } from "./grown";
  import { askDetailOf, askShortOf, matchesSession } from "./present";
  import {
    admit,
    cardVisible,
    type Entry,
    entered,
    flightKey,
    inTray,
    joinTrayBeat,
    left,
    TRAY_TICK as TICK,
    trayBeat,
    trayNews,
    trayReveal,
  } from "./tray.svelte";
  import { keptFloor, keptRow, rememberTrayFit } from "./tray-fit";

  let {
    parentId,
    held = false,
    onScreen = true,
  }: {
    /** The session whose delegates the tray shows: only those it made. */
    parentId: string;
    /** A swipe is carrying the conversation: the chips wait. */
    held?: boolean;
    /**
     * It stands on screen: its group shows its conversation, in a pane in
     * view. A tray kept for another conversation of the group, or in a pane
     * put away, reads nothing and counts no chip's hold (`HOLD`).
     */
    onScreen?: boolean;
  } = $props();

  /** How long a finished chip stays on screen, counted only while it is seen. */
  const HOLD = 6000;
  /** How long a new delegate's card has to come on screen before its chip simply appears. */
  const SETTLE = 1500;
  /**
   * The least a chip's floor can be (it shrinks to its floor, its title
   * ellipsised) and the gap after it, for the overflow count; the "+N" chip
   * and its gap. What does not fit at the floor goes into "+N", so the row
   * never passes the composer's edge. A chip's own floor is measured
   * (`floors`): only its title gives way, so a chip with a note ("2
   * questions", "cancelled") cannot be as narrow as one without.
   */
  const CHIP = 120;
  const GAP = 7;
  const MORE = 59;
  /**
   * The fewest characters of its title, and of its state ("queued for the
   * Mac's build slot behind 2 builds, 4m", "2 questions"), a chip in the row
   * shows: cut shorter, either reads as noise, so the chip goes into "+N"
   * instead. A state this short or shorter is shown whole.
   */
  const TITLE_FLOOR = 8;
  const NOTE_FLOOR = 12;
  let ruler: CanvasRenderingContext2D | null = null;
  /** A text's floor as drawn: its first `chars` characters and the ellipsis, in its own face. */
  function textFloor(part: HTMLElement, chars: number): number {
    const text = part.textContent ?? "";
    const style = getComputedStyle(part);
    ruler ??= document.createElement("canvas").getContext("2d");
    if (!ruler) {
      return 0;
    }
    ruler.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const shown = text.length > chars ? `${text.slice(0, chars)}…` : text;
    return Math.ceil(ruler.measureText(shown).width) + 1;
  }

  /**
   * The container queries that fold a row of `total` chips by its width,
   * each at its least floor (`CHIP`), as `fit` would: chip `i` stands while
   * it and those before it fit beside "+N", the last while every chip fits
   * with none; one "+K" stands for the width that leaves `K` out.
   */
  function foldRules(id: string, total: number): string {
    const row = `[data-fold-row="${id}"]`;
    const all = total * CHIP + (total - 1) * GAP;
    /** The least width for `k` chips beside "+N". */
    const beside = (k: number) =>
      k === 0 ? 0 : (k - 1) * GAP + MORE + k * CHIP;
    const rules: string[] = [];
    for (let i = 0; i < total; i += 1) {
      const least = i === total - 1 ? all : beside(i + 1);
      rules.push(
        `@container tray not (min-width: ${least}px){${row}>[data-fold-chip="${i}"]{display:none}}`
      );
    }
    rules.push(`${row}>[data-fold-more]{display:none}`);
    for (let count = 1; count <= total; count += 1) {
      const from = beside(total - count);
      const to = count === 1 ? all : beside(total - count + 1);
      rules.push(
        `@container tray (min-width: ${from}px) and (not (min-width: ${to}px)){${row}>[data-fold-more="${count}"]{display:flex}}`
      );
    }
    return rules.join("");
  }

  /** A chip's tone: its work item's state, or what it waits on (`asked`: an ask put to this session; `needs`: an ask or a card of its own put to you). */
  type Tone = WorkItemState | "asked" | "needs";
  /** Each tone a live state, as the kit's live glyph plays it. */
  const TONE_GLYPH = {
    starting: "loading",
    running: "working",
    asked: "needs",
    needs: "needs",
    done: "done",
    failed: "failed",
  } as const satisfies Record<Exclude<Tone, "cancelled">, string>;
  interface Chip {
    /** Its own artifacts in Needs you (a decision page, a canvas to judge), by title. */
    cards: string[];
    entry: Entry;
    item: TrayChild;
    /** What it waits on: its own question or card (needs you), or the question it put to this session. */
    question: string;
    questions: number;
    tone: Tone;
  }

  const panelId = $props.id();
  const shelfId = `${panelId}-shelf`;
  /** Delegates that existed before this tray: their chips are simply there. */
  const mountedAt = Date.now();

  const items = $derived(delegatesStore.trayOf(parentId));

  const toChip = (item: TrayChild): Chip => {
    const pending = sessionsStore.session(item.instanceId)?.pending ?? [];
    const own = pending.filter((each) => !each.routedTo);
    const routed = pending.filter((each) => each.routedTo === "parent");
    // Its own cards in Needs you wait on you as its own asks do (core
    // `waitsOnYou`): the hub holds its item for them (work-items.ts `onPerson`).
    const cards = needsStore.artifactNeedsOpen.filter(
      (need) => need.instanceId === item.instanceId
    );
    let tone: Tone;
    if (item.state === "failed") {
      tone = "failed";
    } else if (item.state === "cancelled") {
      tone = "cancelled";
    } else if (item.state === "done") {
      tone = "done";
    } else if (own.length > 0 || cards.length > 0) {
      tone = "needs";
    } else if (routed.length > 0) {
      tone = "asked";
    } else if (item.state === "starting") {
      tone = "starting";
    } else {
      tone = "running";
    }
    const [card] = cards;
    let question = "";
    if (own[0]) {
      question = askDetailOf(own[0].toolName, own[0].input);
    } else if (card) {
      question = card.ask || card.title;
    } else if (routed[0]) {
      question = askShortOf(routed[0].toolName, routed[0].input);
    }
    return {
      item,
      tone,
      entry: entered.get(item.instanceId) ?? "none",
      cards: cards.map((one) => one.title),
      questions: own.length,
      question,
    };
  };

  const chips = $derived(items.filter(inTray).map(toChip));
  /** A failed work item: owed a decision (a started session's failure owes none). */
  const owed = (chip: Chip) =>
    chip.tone === "failed" && chip.item.work !== null;
  /** The row's two zones: the work in creation order, and the failures owed a decision. */
  const working = $derived(chips.filter((chip) => !owed(chip)));
  const failures = $derived(chips.filter(owed));
  /** The one failure drawn as its own chip, when it is the only one. */
  const lone = $derived(failures.length === 1 ? failures[0] : null);
  /** The failure chip's key: the lone failure's id, or "failed" for the count. */
  const failKey = $derived(lone ? lone.item.id : "failed");

  /* ---- entering without a flight ------------------------------------- */

  /** When the tray first heard of each item. */
  const known = new Map<string, number>();
  const candidate = (item: TrayChild, now: number): boolean =>
    item.dismissedAt === null &&
    (item.state === "starting" ||
      item.state === "running" ||
      (item.state === "failed" && item.work !== null) ||
      (item.endedAt !== null && now - item.endedAt < HOLD));

  /* ---- the finished chip's hold -------------------------------------- */

  /** How long each finished chip has been on screen, by item id. */
  const shownFor = new SvelteMap<string, number>();
  let hovering = $state(false);
  let focusedKey = $state<string | null>(null);
  let openKey = $state<string | null>(null);
  /** What the shelf lists while it is open: the failures, or what "+N" holds. */
  let shelf = $state<"failed" | "more" | null>(null);

  /**
   * A delegate whose card has had its chance to be on screen and is not:
   * its chip comes in by itself — faded in if it started while the tray was
   * here, simply there if it was already running when the page loaded.
   */
  function admitWaiting(now: number, entry?: "none"): void {
    for (const item of items) {
      // Taken in on coming back (`entry`): one that came while the tray was
      // away has waited since it was made.
      known.set(
        item.id,
        known.get(item.id) ?? (entry ? Math.min(now, item.createdAt) : now)
      );
      // A child at work again after its chip had its hold (a started
      // session's next turn, a delegate's item reopened by a hand-off after
      // it reported): the chip comes back, its hold counted afresh when this
      // run ends.
      if (
        left.has(item.id) &&
        (item.state === "starting" || item.state === "running")
      ) {
        left.delete(item.id);
        shownFor.delete(item.id);
      }
      const waiting =
        !(entered.has(item.instanceId) || left.has(item.id)) &&
        candidate(item, now) &&
        now - (known.get(item.id) ?? now) >= SETTLE;
      if (waiting && !cardVisible(item.instanceId)) {
        admit(
          item.instanceId,
          entry ?? (item.createdAt < mountedAt ? "none" : "fade")
        );
      }
    }
  }

  /**
   * Counts a finished chip's time on screen; paused while it is not being
   * seen, or is being read. A chip that finished while the tray watched,
   * once its check has had LIFT to be seen, flies to its report if that row
   * is in view; otherwise it stays out its hold and goes.
   */
  function holdFinished(now: number): void {
    const paused =
      document.hidden || hovering || openKey !== null || shelf !== null;
    for (const { item, tone, entry } of working) {
      // A started session's failure owes no decision: it holds as a finish does.
      if (!(tone === "done" || tone === "cancelled" || tone === "failed")) {
        continue;
      }
      // At load, one that finished moments ago shows for what is left.
      const start =
        entry === "none" && item.endedAt !== null
          ? Math.max(0, now - item.endedAt)
          : 0;
      const sofar = shownFor.get(item.id) ?? start;
      const next = paused || focusedKey === item.id ? sofar : sofar + TICK;
      shownFor.set(item.id, next);
      const target =
        tone === "done" &&
        next >= LIFT &&
        openKey !== item.id &&
        (item.endedAt ?? 0) > mountedAt
          ? reportInView(item)
          : null;
      if (target) {
        fly(item, target);
      } else if (next >= HOLD) {
        left.add(item.id);
      }
    }
  }

  /* ---- the flight home ------------------------------------------------ */

  /** The seen time a finished chip holds its check before it may fly: the pulse, then a beat. */
  const LIFT = 1000;

  /** The delegate's newest report in this session's transcript. */
  const reportOf = (item: TrayChild) =>
    (sessionsStore.session(parentId)?.messages ?? []).findLast(
      (m) =>
        m.type === "user.peer" &&
        m.metadata?.reportKind !== undefined &&
        matchesSession(m.metadata?.peerSession, item.instanceId)
    );

  /** The report's row, when it is drawn inside its transcript's view, above the composer. */
  function reportInView(item: TrayChild): HTMLElement | null {
    const id = reportOf(item)?.id;
    if (!(id && root)) {
      return null;
    }
    const foot = root.getBoundingClientRect().top;
    for (const row of document.querySelectorAll<HTMLElement>(
      `[data-message="${CSS.escape(id)}"]`
    )) {
      const view = row.closest('[role="log"]')?.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      if (
        view &&
        view.height > 0 &&
        box.height > 0 &&
        box.top >= view.top &&
        box.top + Math.min(box.height, 28) <= Math.min(view.bottom, foot)
      ) {
        return row;
      }
    }
    return null;
  }

  /**
   * The chip lifts off and lands on its report's label line: a copy flies
   * (translate and scale on one clock) while the chip's slot closes, then
   * fades as the row, held clear while it flew, fades in.
   */
  function fly(item: TrayChild, target: HTMLElement): void {
    const chip = chipEl(item.id);
    // A chip folded away behind "+N" has nowhere to lift off from.
    const seen = chip?.checkVisibility({ visibilityProperty: true });
    if (!(chip && seen && motionOk.current)) {
      left.add(item.id);
      target.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: dur("--duration-fast"),
        easing: CURVE.out,
      });
      return;
    }
    const from = chip.getBoundingClientRect();
    const copy = chip.cloneNode(true);
    if (!(copy instanceof HTMLElement)) {
      return;
    }
    for (const name of ["data-key", "data-flip", "data-flip-enter", "id"]) {
      copy.removeAttribute(name);
    }
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    copy.style.cssText = `position:fixed;left:${from.left}px;top:${from.top}px;inline-size:${from.width}px;block-size:${from.height}px;margin:0;z-index:calc(var(--layer-float) + 10);pointer-events:none;transform-origin:0 0`;
    document.body.append(copy);
    chip.style.visibility = "hidden";
    target.style.opacity = "0";
    left.add(item.id);
    detach(
      flight(copy, from, target.getBoundingClientRect(), target),
      "flight"
    );
  }
  async function flight(
    copy: HTMLElement,
    from: DOMRect,
    to: DOMRect,
    target: HTMLElement
  ): Promise<void> {
    const line = Math.min(to.height, 26);
    const scale = Math.min(1, line / from.height);
    const dy = to.top + (line - from.height * scale) / 2 - from.top;
    await copy.animate(
      [
        { transform: "none" },
        {
          transform: `translate(${to.left - from.left}px, ${dy}px) scale(${scale})`,
        },
      ],
      // A flight and a half: the chip travels further than a row moves.
      {
        duration: dur("--duration-slow") * 1.5,
        easing: CURVE.inOut,
        fill: "forwards",
      }
    ).finished;
    const landing = { duration: dur("--duration-fast"), easing: CURVE.out };
    target.style.removeProperty("opacity");
    target.animate([{ opacity: 0 }, { opacity: 1 }], landing);
    await copy.animate([{ opacity: 1 }, { opacity: 0 }], {
      ...landing,
      fill: "forwards",
    }).finished;
    copy.remove();
  }

  /**
   * The tray's beat: the trays' one clock (tray.svelte.ts `trayBeat`) only
   * marks the time, and the tray reads its chips in an effect on that mark.
   * A tray leaving (Composer's keyed fade, on every switch) is paused until
   * its fade ends; a paused tray's effects do not run, so nothing reads its
   * chips once it is on its way out. A tick from before the tray mounted is
   * not its own: its first is the clock's next.
   *
   * Only a tray on screen (`onScreen`) with a child to list keeps the clock
   * or hears it: a tray kept for each conversation of a group, every one
   * in a pane put away, and one whose session made nobody woke four times
   * a second to read chips nobody saw. Shown again, it takes in at once,
   * as already there, the chips whose wait ended while it was away, so it
   * stands as it would have.
   */
  const ticking = $derived(onScreen && items.length > 0);
  $effect(() => {
    if (ticking) {
      return joinTrayBeat();
    }
  });
  let away = false;
  $effect(() => {
    if (!onScreen) {
      away = true;
      return;
    }
    if (away) {
      away = false;
      untrack(() => admitWaiting(Date.now(), "none"));
    }
  });
  $effect(() => {
    if (!ticking) {
      return;
    }
    const now = trayBeat();
    if (now === null || now <= mountedAt) {
      return;
    }
    untrack(() => {
      admitWaiting(now);
      holdFinished(now);
    });
  });

  /* ---- overflow ------------------------------------------------------ */

  /**
   * The row's width, its content box: taken inside the size observer's
   * delivery, where the layout is the one just done and a read costs none,
   * and written in the next frame (frameObserver `read`). Written inside the
   * delivery, the fit swapped chips for "+N" there and resized chips the
   * delivery had passed ("ResizeObserver loop completed with undelivered
   * notifications").
   *
   * The tray is mounted afresh on every tab switch (Composer's `{#key
   * delegatesOf}`): a width read as it mounts laid the page out in the
   * click, with the pane just shown still to be styled, ~1,900 elements in
   * that task. So it is read in its first delivery alone; until that lands
   * the row stands at the width kept for it, or folds by its own width
   * (`unmeasured`).
   */
  /**
   * The fit as last measured here (tray-fit.ts): what the server draws the
   * row to, and what the page draws until it has measured its own, so the
   * row the first paint shows is the one it keeps.
   */
  const keptFit = page.data.trayFit ?? {};
  const narrow = Boolean(page.data.narrow);
  let rowWidth = $state(untrack(() => keptRow(keptFit, parentId, narrow)));
  /** The row's width as measured: drawn, and kept for the server's next render. */
  const measuredRow = (width: number) => {
    rowWidth = width;
    if (width > 0) {
      const px = Math.round(width * 100) / 100;
      rememberTrayFit({
        [`row:${parentId}`]: px,
        [narrow ? "row:phone" : "row:desk"]: px,
      });
    }
  };
  const measureHost: Attachment<HTMLElement> = (node) => {
    let delivered = 0;
    const sized = frameObserver(
      () => {
        measuredRow(delivered);
      },
      {
        read: (entries) => {
          for (const entry of entries) {
            delivered = entry.contentRect.width;
          }
        },
      }
    );
    sized.observe(node);
    return () => sized.disconnect();
  };
  /**
   * Each chip's floor as drawn, by item: what does not give way in it (its
   * mark, its state glyph, its padding and gaps), its title's floor and its
   * state's (`textFloor`), never under CHIP. Both texts give way down to
   * their floors, which each holds as its least width, so a long state
   * ("queued for the Mac's build slot behind …") is cut inside its chip instead
   * of widening it. The fit counts these, and each chip in the row is held
   * to its own, so the count and the row cannot disagree.
   *
   * Counted whole, the state made a queued chip's floor about 400px; held
   * to that, the chip stretched across the row and every chip after it
   * folded into "+N" (owner: "why the delegate chips here show +9 even
   * though there's space for them").
   */
  const floors = new SvelteMap<string, number>();
  const floorOf = (id: string): number =>
    floors.get(id) ?? keptFloor(keptFit, id) ?? CHIP;
  /**
   * Each chip's floor attachment, one per delegate and what its chip says
   * (`words`: its title and its state's words): a chip is a new object on
   * each change of its item, and a new attachment for it tore the old one
   * down and mounted another, measuring the chip again with a forced style
   * and layout pass, in every tray a group keeps built, the hidden ones
   * too, though nothing it draws had changed. What it says changing mounts
   * it again, as before: its parts are found again with it.
   */
  const floorAttachments = new Map<
    string,
    { words: string; attachment: Attachment<HTMLElement> }
  >();
  function floorAttachment(id: string, words: string): Attachment<HTMLElement> {
    const kept = floorAttachments.get(id);
    if (kept?.words === words) {
      return kept.attachment;
    }
    const attachment = measureFloor(id);
    floorAttachments.set(id, { words, attachment });
    return attachment;
  }
  function measureFloor(id: string): Attachment<HTMLElement> {
    return (node) => {
      const title = node.querySelector<HTMLElement>('[data-slot="title"]');
      /** Its texts' floors as drawn (`textFloor`): no layout read. */
      const leastOf = () => {
        const note = node.querySelector<HTMLElement>('[data-slot="note"]');
        return {
          note,
          title: title ? textFloor(title, TITLE_FLOOR) : 0,
          noted: note ? textFloor(note, NOTE_FLOOR) : 0,
        };
      };
      type Least = ReturnType<typeof leastOf>;
      /** Each text held to its floor. */
      const hold = (least: Least) => {
        for (const [part, px] of [
          [title, least.title],
          [least.note, least.noted],
        ] as const) {
          if (part && part.style.minInlineSize !== `${px}px`) {
            part.style.minInlineSize = `${px}px`;
          }
        }
      };
      /** The chip's floor: what does not give way in it, read off its box, and its texts' floors. */
      const floorWith = (least: Least) =>
        Math.max(
          CHIP,
          Math.ceil(
            node.scrollWidth -
              (title?.clientWidth ?? 0) -
              (least.note?.clientWidth ?? 0) +
              least.title +
              least.noted
          )
        );
      const keep = (floor: number) => {
        if (floors.get(id) !== floor) {
          floors.set(id, floor);
          rememberTrayFit({
            [`floor:${id}`]: floor > CHIP ? floor : undefined,
          });
        }
      };
      // Its parts change size with its state (a note arrives, a glyph
      // swaps); the chip's own box may not, held as it is by the row. Read
      // inside the size observer's delivery, on the layout that frame has
      // just done, its first report as it mounts included, and written in
      // the next frame (frameObserver `read`): its floors are written on its
      // parts and the row lays out on them. Taken as it mounted, every chip
      // read its style and laid the page out in the task that mounted it
      // (27% of an 81ms task on a real desk); meanwhile the fit counts the
      // floor kept for it, else the least (tray-fit.ts). Read in the next frame's
      // callbacks instead, each change laid the page out and restyled it
      // there, in every tray a group keeps built, the hidden ones too: a
      // delegate's line moving forced a pass a tray (8% of the script of a
      // 29-tab layout with six sessions at work).
      let write: (() => void) | null = null;
      const watch = frameObserver(
        () => {
          const now = write;
          write = null;
          now?.();
        },
        {
          read: () => {
            const least = leastOf();
            const floor = floorWith(least);
            write = () => {
              hold(least);
              keep(floor);
            };
          },
        }
      );
      for (const part of node.querySelectorAll(
        '[data-slot="mark"], [data-chip-words], [data-slot="note"]'
      )) {
        watch.observe(part);
      }
      watch.observe(node);
      return () => {
        watch.disconnect();
      };
    };
  }
  /**
   * The "N failed" chip's width as drawn: it never gives way. Read as it
   * mounts, and a change in the next frame (frameSize).
   */
  let countWidth = $state(0);
  const measureCount = frameSize(
    (node: HTMLElement) => node.offsetWidth,
    (value) => {
      countWidth = value;
    }
  );
  /** What the failure chip and its gap take from the working zone. */
  const failRoom = $derived(
    failures.length === 0
      ? 0
      : (lone ? floorOf(lone.item.id) : countWidth) + GAP
  );
  /**
   * NOTHING MEASURED, THE ROW FOLDS BY ITS OWN WIDTH. Where no width was
   * kept for this tray (the server's render on a device that never
   * measured one, and the page as it hydrates that), every chip is drawn,
   * and the row's own width, a container query, folds what does not fit
   * into "+N" (`foldRules`), counting each chip at its least floor, as the
   * fit counts an unmeasured one. Once the row is measured the fit draws
   * the same row: the chips the queries showed, and the "+N" they chose.
   * Drawn to no width, the row stood every chip past its end until the page
   * had measured it, and folded them then. Failures take no part: a tray
   * with one is fitted once measured.
   */
  const unmeasured = $derived(
    rowWidth === 0 && failures.length === 0 && working.length > 1
  );
  const foldId = `${panelId}-fold`;
  const foldStyle = $derived(
    unmeasured ? foldRules(foldId, working.length) : ""
  );
  /** Each "+N" the queries may show, while unmeasured: one per count. */
  const foldCounts = $derived(
    unmeasured ? Array.from({ length: working.length }, (_, i) => i + 1) : []
  );
  const fit = $derived.by(() => {
    const total = working.length;
    if (rowWidth === 0) {
      return total;
    }
    const room = rowWidth - failRoom;
    for (let n = total; n >= 1; n -= 1) {
      const hidden = total - n;
      let width = (n - 1) * GAP + (hidden ? MORE : 0);
      for (const chip of working.slice(0, n)) {
        width += floorOf(chip.item.id);
      }
      if (width <= room) {
        return n;
      }
    }
    // Not one chip fits beside "+N" (a phone with failures): "+N" holds
    // them all, so the row still ends inside the composer.
    return 0;
  });
  const shown = $derived(working.slice(0, fit));
  const hidden = $derived(working.slice(fit));
  /** Every chip in the row, in order: the work, "+N", the failure chip. */
  const keys = $derived([
    ...shown.map((chip) => chip.item.id),
    ...(hidden.length ? ["more"] : []),
    ...(failures.length ? [failKey] : []),
  ]);

  /* ---- words ---------------------------------------------------------- */

  let minute = $state(Date.now());
  $effect(() => {
    const clock = setInterval(() => {
      minute = Date.now();
    }, 60_000);
    return () => clearInterval(clock);
  });
  const span = (from: number, to: number): string => {
    const m = Math.floor((to - from) / 60_000);
    if (m < 1) {
      return "<1m";
    }
    return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
  };
  /** An age that is a span ("2h"), not a date ("Oct 3"). */
  const SPAN = /^\d/u;
  /** When it failed, as a failure row says it: "failed 2h ago". */
  const failedWhen = (item: TrayChild): string => {
    const at = age(item.endedAt ?? item.createdAt, minute);
    if (at === "now") {
      return "failed just now";
    }
    return SPAN.test(at) ? `failed ${at} ago` : `failed ${at}`;
  };
  /** Why a queued delegate waits, as its chip says it: held, its kept request unreadable; its machine's pause; or the files it owns. */
  const queuedWords = (item: TrayChild): string => {
    if (!item.queued) {
      return "";
    }
    if (item.queued.unread !== undefined) {
      return "held: request unreadable";
    }
    return item.queued.paused
      ? `queued: ${item.queued.paused}`
      : `queued: owns ${item.queued.owns.join(", ")}`;
  };
  /** What its landing waits for (a shared machine slot, its turn to land), as its chip says it, with how long. */
  const checkQueueWords = (item: TrayChild): string =>
    item.checkQueue
      ? `${item.checkQueue.words}, ${span(item.checkQueue.since, minute)}`
      : "";
  const stateWords = (chip: Chip): string => {
    if (chip.item.queued) {
      return queuedWords(chip.item);
    }
    if (chip.item.checkQueue) {
      return checkQueueWords(chip.item);
    }
    // Its machine is paused: it runs no turn until the pause ends.
    if (chip.item.machinePaused) {
      return chip.item.machinePaused;
    }
    // Its account's limit stopped it: where or when it continues, by itself,
    // and the way out its row says (switch.svelte.ts `stopWords`).
    if (chip.item.stalled) {
      const row = boardStore.instanceIndex.byId.get(chip.item.instanceId);
      return (row && stopWords(row)) ?? chip.item.stalled;
    }
    switch (chip.tone) {
      case "needs":
        return `needs you, ${[
          ...(chip.questions > 0 ? [questionWords(chip.questions)] : []),
          ...chip.cards,
        ].join(", ")}`;
      case "asked":
        return "running, asked this session a question";
      case "cancelled":
      case "done":
      case "failed":
      case "running":
      case "starting":
        break;
    }
    return chip.tone;
  };
  const questionWords = (n: number) =>
    n === 1 ? "1 question" : `${n} questions`;
  const hrefOf = (item: TrayChild) =>
    conversationHref(item.instanceId, boardStore.instanceIndex);

  /* ---- what the tray says out loud ------------------------------------ */

  /** Each chip's last announced tone; a chip seen first is recorded silently at load. */
  const said = new Map<string, Tone>();
  let politeQueue: string[] = [];
  let flush: ReturnType<typeof setTimeout> | undefined;
  /** What a chip's change says, if anything: polite news, or an urgent question. */
  const PHRASE: Partial<Record<Tone, string>> = {
    done: "finished",
    failed: "failed",
    cancelled: "was cancelled",
  };
  function newsOf(
    { item, tone, entry, questions }: Chip,
    was: Tone | undefined
  ): { urgent?: string; polite?: string } {
    if (was === tone || (was === undefined && entry === "none")) {
      return {};
    }
    if (tone === "needs") {
      return {
        urgent:
          questions > 0
            ? `${item.title} has a question`
            : `${item.title} needs you`,
      };
    }
    const phrase = was === undefined ? "started" : PHRASE[tone];
    return phrase ? { polite: `${item.title} ${phrase}` } : {};
  }
  $effect(() => {
    const now = chips;
    untrack(() => {
      let urgent = "";
      for (const chip of now) {
        const news = newsOf(chip, said.get(chip.item.id));
        said.set(chip.item.id, chip.tone);
        urgent = news.urgent ?? urgent;
        if (news.polite) {
          politeQueue.push(news.polite);
        }
      }
      if (urgent) {
        trayNews.set(parentId, {
          polite: trayNews.get(parentId)?.polite ?? "",
          assertive: urgent,
          at: Date.now(),
        });
      }
      if (politeQueue.length && !flush) {
        // A burst is said once: every change in it, in one sentence.
        flush = setTimeout(() => {
          trayNews.set(parentId, {
            polite: `${politeQueue.join(". ")}.`,
            assertive: "",
            at: Date.now(),
          });
          politeQueue = [];
          flush = undefined;
        }, 400);
      }
    });
  });
  $effect(() => () => clearTimeout(flush));

  /* ---- the panel ------------------------------------------------------ */

  let root = $state<HTMLElement>();
  let row = $state<HTMLElement>();
  let pinned = $state(false);
  let gliding = $state(false);
  let place = $state({ x: 0, span: 0, origin: 0, room: 320 });
  let dwell: ReturnType<typeof setTimeout> | undefined;
  let closing: ReturnType<typeof setTimeout> | undefined;

  const fine = () => matchMedia("(hover: hover) and (pointer: fine)").matches;
  const chipEl = (key: string) =>
    root?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`) ?? null;
  /** The room over the tray, up to the top of the composer's dock. */
  const roomOver = (tray: HTMLElement): number => {
    const dock = tray.closest('[data-slot="dock"]') ?? document.documentElement;
    // In the layout's px: the panel may still be rising out of its scale.
    const over =
      tray.getBoundingClientRect().top - dock.getBoundingClientRect().top;
    return over / layoutScale(tray) - 16;
  };

  function open(key: string, pin: boolean): void {
    clearTimeout(dwell);
    clearTimeout(closing);
    const chip = chipEl(key);
    if (!(chip && row && root)) {
      return;
    }
    // The panel stands at its chip; its own width (it sizes to its content)
    // pulls it back inside the row's right edge, in CSS.
    gliding = openKey !== null && openKey !== key;
    place = {
      x: Math.max(0, chip.offsetLeft),
      span: row.clientWidth,
      origin: chip.offsetWidth / 2,
      room: Math.min(320, roomOver(root)),
    };
    openKey = key;
    pinned = pin || pinned;
  }
  function close(): void {
    clearTimeout(dwell);
    clearTimeout(closing);
    openKey = null;
    pinned = false;
    gliding = false;
  }

  // A chip that leaves takes its panel with it.
  $effect(() => {
    if (openKey && !keys.includes(openKey)) {
      untrack(close);
    }
  });

  /** How long the pointer rests on a chip before its panel opens. */
  const DWELL = 350;

  function onchipenter(key: string): void {
    if (!fine()) {
      return;
    }
    clearTimeout(closing);
    clearTimeout(dwell);
    // "+N" and "N failed" open the shelf on a press, never on a rest.
    if (key === "more" || key === "failed") {
      if (openKey !== null && !pinned) {
        close();
      }
      return;
    }
    // A panel already open moves along the row with the pointer.
    if (openKey !== null && !pinned) {
      open(key, false);
    } else if (openKey === null) {
      dwell = setTimeout(() => open(key, false), DWELL);
    }
  }
  function onpress(key: string, event: MouseEvent): void {
    if (key === "more" || key === failKey) {
      close();
      toggleShelf(key === "more" ? "more" : "failed", key, event);
      return;
    }
    // A finished chip whose report is in the transcript takes the reader there.
    const done = working.find(
      (chip) => chip.item.id === key && chip.tone === "done"
    );
    const report = done ? reportOf(done.item)?.id : undefined;
    if (report) {
      close();
      closeShelf(false);
      trayReveal.set(parentId, report);
      return;
    }
    if (openKey === key && pinned) {
      close();
    } else {
      open(key, true);
    }
  }
  function onrootleave(): void {
    hovering = false;
    clearTimeout(dwell);
    if (fine() && openKey !== null && !pinned) {
      closing = setTimeout(close, 300);
    }
  }

  /* ---- the shelf ------------------------------------------------------ */

  let shelfEl = $state<HTMLElement>();
  /** The chip that opened the shelf: focus goes back to it as it shuts. */
  let opener = "";
  /**
   * The room the shelf may rise into, in the layout's px: from the row up
   * to the top of the composer's dock (`roomOver`), read as it opens. What
   * it lists past that scrolls inside it.
   */
  let shelfRoom = $state(320);

  function toggleShelf(
    kind: "failed" | "more",
    key: string,
    event: MouseEvent
  ): void {
    if (shelf === kind) {
      closeShelf(true);
      return;
    }
    if (root) {
      shelfRoom = Math.max(0, roomOver(root));
    }
    layer.take(layerOwner);
    shelf = kind;
    opener = key;
    // Opened from the keys (a click with no pointer), focus goes in with it.
    if (event.detail === 0) {
      tick().then(() =>
        shelfEl
          ?.querySelector<HTMLElement>(
            '[data-slot="srow"] :is(button:not(:disabled), a), [data-slot="shead"] button'
          )
          ?.focus()
      );
    }
  }
  function closeShelf(refocus: boolean): void {
    if (shelf === null) {
      return;
    }
    if (refocus || shelfEl?.contains(document.activeElement)) {
      (chipEl(opener) ?? chipEl(keys[0] ?? ""))?.focus();
    }
    shelf = null;
    allReason = null;
    layer.drop(layerOwner);
  }
  /** The shelf's hold on its pane's composer layer: another taking it (the plan) shuts it. */
  const layerOwner = Symbol("delegate tray shelf");
  const layer = $derived(composerLayerOf(parentId));
  $effect(() => {
    if (shelf && !layer.holds(layerOwner)) {
      untrack(() => closeShelf(false));
    }
  });
  $effect(() => {
    const mine = layer;
    return () => mine.drop(layerOwner);
  });
  // Nothing left to list: the shelf shuts.
  $effect(() => {
    if (
      (shelf === "failed" && failures.length === 0) ||
      (shelf === "more" && hidden.length === 0)
    ) {
      untrack(() => closeShelf(false));
    }
  });
  // The opener changed shape (a lone failure became "2 failed"): focus and
  // the way back follow the chip that stands there now.
  $effect(() => {
    if (shelf === "failed") {
      opener = failKey;
    }
  });
  // An outside press closes a pinned panel, and the shelf.
  $effect(() => {
    if (!(root && ((openKey && pinned) || shelf))) {
      return;
    }
    return pressOutside(root, () => {
      close();
      closeShelf(false);
    });
  });

  /**
   * The list shows four rows on a desk and three on a compact screen, then
   * scrolls inside itself: its height stops at the next row's top.
   */
  function capRows(node: HTMLElement) {
    const take = () => {
      const compact = matchMedia(`${PHONE_QUERY}, (pointer: coarse)`).matches;
      const rows = [
        ...node.querySelectorAll<HTMLElement>(':scope > [data-slot="srow"]'),
      ].filter((one) => !one.inert);
      const next = rows[compact ? 3 : 4];
      const cap = next ? `${next.offsetTop}px` : "";
      if (node.style.maxBlockSize !== cap) {
        node.style.maxBlockSize = cap;
      }
    };
    // Taken now, and a change in the next frame (frameObserver): the cap is
    // the list's height. Rows arriving in a delivery's own writes too. Each
    // row is observed as it comes and let go of as it goes
    // (`observeChildren`): observed again from the answer, every row
    // reported afresh in the next delivery, whose answer observed them
    // again, a frame every frame while the list stood.
    const sizes = frameObserver(take);
    sizes.observeChildren(node);
    const rowsChange = new MutationObserver(() => sizes.request());
    rowsChange.observe(node, { childList: true });
    take();
    return () => {
      sizes.disconnect();
      rowsChange.disconnect();
    };
  }

  /** The failures, newest first. */
  const failedRows = $derived(
    [...failures].sort(
      (a, b) =>
        (b.item.endedAt ?? b.item.createdAt) -
        (a.item.endedAt ?? a.item.createdAt)
    )
  );
  /** The work items of this tray made after `item`: what can have replaced it. */
  const laterThan = (item: TrayChild) =>
    items.filter(
      (other) =>
        other.work !== null &&
        other.id !== item.id &&
        other.createdAt > item.createdAt
    );

  /* ---- a failure's three ways out ------------------------------------- */

  type Act = "retry" | "replace" | "dismiss";
  /** The act each row has under way: its button pending until the hub answers. */
  const acting = new SvelteMap<string, Act>();
  /** A row's refusal, said under it with the way to try again. */
  const faults = new SvelteMap<
    string,
    { again: () => unknown; reason: string }
  >();
  /** The rows whose actions have become the reason field, and what it holds. */
  const reasons = new SvelteMap<string, string>();

  async function act(
    item: TrayChild,
    kind: Act,
    call: () => Promise<void>
  ): Promise<void> {
    if (acting.has(item.id)) {
      return;
    }
    acting.set(item.id, kind);
    faults.delete(item.id);
    try {
      await call();
      reasons.delete(item.id);
    } catch (error) {
      faults.set(item.id, {
        reason: failureWords(error),
        again: () => act(item, kind, call),
      });
    } finally {
      acting.delete(item.id);
    }
  }
  const retry = (item: TrayChild) =>
    act(item, "retry", () => retryWorkItem(item.id));
  const replace = (item: TrayChild, by: string) =>
    act(item, "replace", () => dismissWorkItem(item.id, { replacedBy: by }));
  function dismiss(item: TrayChild): void {
    const reason = (reasons.get(item.id) ?? "").trim();
    if (reason) {
      detach(
        act(item, "dismiss", () => dismissWorkItem(item.id, { reason })),
        "act"
      );
    }
  }
  async function startReason(id: string): Promise<void> {
    reasons.set(id, "");
    await tick();
    shelfEl
      ?.querySelector<HTMLInputElement>(
        `[data-shelf-row="${CSS.escape(id)}"] input`
      )
      ?.focus();
  }
  async function cancelReason(id: string): Promise<void> {
    reasons.delete(id);
    await tick();
    shelfEl
      ?.querySelector<HTMLElement>(
        `[data-shelf-row="${CSS.escape(id)}"] [data-act="dismiss"]`
      )
      ?.focus();
  }

  /** The footer's one reason for every failure listed: null until it is asked for. */
  let allReason = $state<string | null>(null);
  let allPending = $state(false);
  let allField = $state<HTMLInputElement | null>(null);
  async function dismissAll(): Promise<void> {
    const reason = (allReason ?? "").trim();
    if (!reason || allPending) {
      return;
    }
    allPending = true;
    await Promise.all(
      failures.map(({ item }) =>
        act(item, "dismiss", () => dismissWorkItem(item.id, { reason }))
      )
    );
    allPending = false;
    if (failures.length === 0 || faults.size === 0) {
      allReason = null;
    }
  }

  function onshelfkey(event: KeyboardEvent): void {
    if (event.key !== "Escape") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const target = event.target instanceof HTMLElement ? event.target : null;
    const field = target?.closest<HTMLElement>("[data-shelf-row]");
    const id = field?.dataset.shelfRow;
    if (id && reasons.has(id) && event.target instanceof HTMLInputElement) {
      detach(cancelReason(id), "cancelReason");
      return;
    }
    if (allReason !== null && event.target === allField) {
      allReason = null;
      return;
    }
    closeShelf(true);
  }

  /**
   * Escape with the shelf open and focus nowhere in particular (a pointer
   * opened it, and a chip takes no focus from a press): it shuts, and focus
   * goes to its chip.
   */
  function onwindowkey(event: KeyboardEvent): void {
    const at = document.activeElement;
    if (
      event.key === "Escape" &&
      shelf &&
      !event.defaultPrevented &&
      (!at || at === document.body)
    ) {
      event.preventDefault();
      closeShelf(true);
    }
  }

  /* ---- keyboard: one tab stop, arrows between chips ------------------ */

  let current = $state(0);
  $effect(() => {
    if (current > keys.length - 1) {
      current = Math.max(0, keys.length - 1);
    }
  });
  function onkeydown(event: KeyboardEvent): void {
    // Escape closes the panel, then the shelf.
    if (event.key === "Escape" && openKey) {
      event.preventDefault();
      const key = openKey;
      close();
      chipEl(key)?.focus();
      return;
    }
    if (event.key === "Escape" && shelf) {
      event.preventDefault();
      event.stopPropagation();
      closeShelf(true);
      return;
    }
    const target = event.target instanceof HTMLElement ? event.target : null;
    const at = keys.indexOf(
      target?.closest<HTMLElement>("[data-key]")?.dataset.key ?? ""
    );
    if (at < 0) {
      return;
    }
    const to = {
      ArrowRight: Math.min(keys.length - 1, at + 1),
      ArrowLeft: Math.max(0, at - 1),
      Home: 0,
      End: keys.length - 1,
    }[event.key];
    if (to === undefined) {
      return;
    }
    event.preventDefault();
    current = to;
    chipEl(keys[to])?.focus();
  }

  /* ---- motion --------------------------------------------------------- */

  /** The whole row, the first time a chip is in it: fades up, unless every chip was simply there. */
  const quiet = $derived(chips.every((chip) => chip.entry === "none"));

  /**
   * The row comes and goes in the room the composer lays out for it from
   * its first render (app.css `--tray-row`): opacity only, so nothing
   * standing on it moves; the transcript clears that room while a chip
   * stands (SessionPane `trayStands`). Growing its height instead, a first chip
   * arriving after the switch lifted the suggestion row 35px.
   */
  function rowFade(_node: Element): TransitionConfig {
    return {
      duration: quiet ? 0 : dur("--duration-fast"),
      easing: easeOut,
      css: (t) => `opacity: ${t}`,
    };
  }

  /**
   * What a chip's mark cell shows: the harness's live mark in the state it
   * plays, or the check or the stop in its place (`mark`), each giving way
   * to the next on the house's glyph swap (GlyphSwap, design.css
   * `icon-swap`): it slides through its cell and fades, and no glyph scales
   * or blurs (owner, 2026-11-24).
   */
  type MarkSlot = AgentMarkState | "done" | "cancelled";
  const markSlotOf = (tone: Tone): MarkSlot => {
    switch (tone) {
      case "starting":
      case "running":
        return "working";
      case "asked":
      case "needs":
        return "needs";
      case "failed":
        return "failed";
      case "done":
        return "done";
      case "cancelled":
        return "cancelled";
    }
  };
  const openChip = $derived(
    chips.find((chip) => chip.item.id === openKey) ?? null
  );

  /** The open panel's delegate, whose live tail the panel watches (HoverPanel). */
  const openInstance = $derived(openChip?.item.instanceId ?? null);

  /** The row the tail ends on: the question waiting, or the failure. */
  const noteOf = ({ item, tone, question }: Chip): TailNote | null => {
    if (tone === "needs" || tone === "asked") {
      return {
        key: `${tone}:${question}`,
        kind: tone === "needs" ? "ask" : "asked",
        text: question,
      };
    }
    if (tone === "failed") {
      return {
        key: "fail",
        kind: "fail",
        text: item.error || "It failed without saying why.",
      };
    }
    return null;
  };

  /** Its step on the surface ladder (ui/elevated). */
  const surfaceLevel = rise();
</script>

<!-- A delegate's mark: its harness's live mark (ui/agent-mark), playing
     what it does. Given its chip's tone, the cell is the chip's one state
     cell: the live mark while it works, waits or fails, and in its place,
     on the house's glyph swap, the check once it is done or the stop once
     it was cancelled; never a second glyph beside it. -->
{#snippet mark(item: TrayChild, flies: boolean, tone?: Tone)}
  {@const agent =
    boardStore.instanceIndex.byId.get(item.instanceId)?.harness ?? "other"}
  <span
    data-slot="mark"
    aria-hidden="true"
    class="mark-icon grid size-4.5 flex-none place-items-center mark-size-4.5"
    data-box
    {@attach land(() => (flies ? flightKey(item.instanceId) : undefined))}
  >
    {#if tone === undefined}
      <AgentMark {agent} size="dot" state="idle" />
    {:else}
      <GlyphSwap shows={markSlotOf(tone)}>
        {#snippet glyph(key: MarkSlot)}
          {#if key === "done"}
            <span class="text-success"><LiveDot size="md" status="done" /></span
            >
          {:else if key === "cancelled"}
            <IconStop class="size-icon-md block text-tx-2" />
          {:else}
            <AgentMark {agent} size="dot" state={key} />
          {/if}
        {/snippet}
      </GlyphSwap>
    {/if}
  </span>
{/snippet}

<!-- A state's glyph, in the chip's slot or the panel's state cell: 16px
     either way. -->
<!-- A row's end: how long it has run, and its way out to its own view, as
     the delegate card draws it (a queued delegate has no session to open
     until it starts). -->
{#snippet rowEnd(item: TrayChild)}
  <span class="flex-none type-meta text-tx-2 num"
    >{span(item.createdAt, item.endedAt ?? minute)}</span
  >
  {#if !item.queued}
    <Button
      aria-label="Open {item.title} in its own view"
      data-box
      href={hrefOf(item)}
      icon={IconExternal}
      size="icon-xs"
      title="Open {item.title} in its own view"
      tone="muted"
      variant="ghost"
    />
  {/if}
{/snippet}

{#snippet glyphOf(tone: Tone)}
  {#if tone === "cancelled"}
    <IconStop class="size-icon-md block" />
  {:else}
    <!-- A state is the kit's live glyph, in its status's own ink. -->
    <LiveDot size="md" status={TONE_GLYPH[tone]} />
  {/if}
{/snippet}

<!-- A delegate's chip in the row: `at` is its place in the keyboard's order.
     The lone failure's chip stands at the row's end and opens the shelf. -->
{#snippet chipButton(chip: Chip, at: number)}
  {@const { item, tone, entry } = chip}
  {@const flies = entry === "fly"}
  {@const failed = owed(chip)}
  <button
    data-end={failed || undefined}
    aria-controls={failed ? shelfId : panelId}
    aria-expanded={failed ? shelf === "failed" : openKey === item.id}
    aria-label="{item.title}, {stateWords(chip)}"
    class={chipVariants({
      variant: "tray",
      class:
        "group/chip touch-hit flex-initial min-w-30 max-w-56 data-end:ms-auto status-failed:text-danger status-needs:text-caution motion-safe:data-fly:not-data-finished:before:animate-fade-in motion-safe:data-fly:not-data-finished:before:anim-dur-fast motion-safe:data-fly:not-data-finished:before:anim-delay-fast motion-reduce:data-fly:animate-fade-in motion-reduce:data-fly:anim-dur-fast data-finished:before:animate-finish",
    })}
    data-tray-chip
    data-fold-chip={unmeasured ? at : undefined}
    data-delegate-tray-tone={tone}
    data-finished={(tone === "done" && (item.endedAt ?? 0) > mountedAt) ||
      undefined}
    data-flip="pop"
    data-flip-enter={entry === "fade" ? undefined : "own"}
    data-fly={flies || undefined}
    data-key={item.id}
    data-status={chip.item.stalled ? "failed" : tone}
    onblur={() => {
      focusedKey = null;
    }}
    onclick={(event) => onpress(item.id, event)}
    onfocus={() => {
      focusedKey = item.id;
      current = at;
    }}
    onmousedown={(event) => event.preventDefault()}
    onpointerenter={() => onchipenter(item.id)}
    tabindex={current === at ? 0 : -1}
    type="button"
    style:min-inline-size="{floorOf(item.id)}px"
    {@attach floorAttachment(item.id, `${item.title}, ${stateWords(chip)}`)}
  >
    {@render mark(item, flies, tone)}
    <span
      data-chip-words
      aria-hidden="true"
      class="mark-line min-w-0 flex items-baseline gap-space-2 motion-safe:group-data-fly/chip:animate-fade-in motion-safe:group-data-fly/chip:anim-dur-fast motion-safe:group-data-fly/chip:anim-delay-fast"
      data-box
    >
      <span
        data-slot="title"
        class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
        >{item.title}</span
      >
      <!-- The state gives way like the title, to its floor (`measureFloor`),
           cut with an ellipsis inside the chip, before its glyph. -->
      {#if item.queued}
        <span
          data-slot="note"
          class="min-w-0 font-normal overflow-clip text-ellipsis whitespace-nowrap group-status-cancelled/chip:text-tx-2"
          >{queuedWords(item)}</span
        >
      {:else if item.checkQueue}
        <span
          data-slot="note"
          class="min-w-0 font-normal overflow-clip text-ellipsis whitespace-nowrap group-status-cancelled/chip:text-tx-2"
          >{checkQueueWords(item)}</span
        >
      {:else if tone === "needs"}
        <span
          data-slot="note"
          class="min-w-0 font-normal overflow-clip text-ellipsis whitespace-nowrap group-status-cancelled/chip:text-tx-2"
          >{chip.questions > 0
            ? questionWords(chip.questions)
            : chip.cards.join(", ")}</span
        >
      {:else if tone === "failed" || tone === "cancelled"}
        <span
          data-slot="note"
          class="min-w-0 font-normal overflow-clip text-ellipsis whitespace-nowrap group-status-cancelled/chip:text-tx-2"
          >{tone}</span
        >
      {/if}
    </span>
  </button>
{/snippet}

<!-- One failure in the shelf: what failed and when, why, and its three ways
     out; the reason field in their place while a dismissal is being said. -->
{#snippet failRow(chip: Chip)}
  {@const { item } = chip}
  {@const doing = acting.get(item.id)}
  {@const reason = reasons.get(item.id)}
  {@const later = laterThan(item)}
  <!-- Two columns: the mark, and what the row says and offers, the reason
       and the ways out on the title's edge by the grid itself. -->
  <li
    data-slot="srow"
    class="grid grid-cols-auto-fluid items-center gap-x-space-2 gap-y-space-1 py-space-3 px-space-4"
    data-flip
    data-shelf-row={item.id}
  >
    {@render mark(item, false)}
    <div class="mark-line flex items-center gap-space-2 min-w-0">
      <span
        class="flex-initial min-w-0 type-label text-tx overflow-clip text-ellipsis whitespace-nowrap"
        >{item.title}</span
      >
      <span class="flex-none ms-auto type-meta text-tx-2 whitespace-nowrap"
        >{failedWhen(item)}</span
      >
      <Button
        aria-label="Open {item.title} in its own view"
        data-box
        href={hrefOf(item)}
        icon={IconExternal}
        size="icon-xs"
        title="Open {item.title} in its own view"
        tone="muted"
        variant="ghost"
      />
    </div>
    <p
      class="col-start-2 m-0 type-meta text-danger overflow-clip text-ellipsis whitespace-nowrap"
    >
      {item.error || "It failed without saying why."}
    </p>
    {#if reason === undefined}
      <div
        class="col-start-2 flex flex-wrap items-center gap-space-2 mt-space-1"
        style:--hit-gap-x="var(--spacing-space-2)"
      >
        <Button
          label="Retry"
          onclick={() => retry(item)}
          pending={doing === "retry"}
          pendingLabel="Retrying…"
          size="sm"
          variant="neutral"
        />
        {#if later.length}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              {#snippet child({ props })}
                <Button
                  {...props}
                  disabled={doing !== undefined && doing !== "replace"}
                  pending={doing === "replace"}
                  size="sm"
                  variant="ghost"
                  ><span>Replaced by</span><IconChevronDown /></Button
                >
              {/snippet}
            </DropdownMenu.Trigger>
            <!-- In the shelf, not the page's top layer: it opens downward
                 over the shelf's own rows, and a press in it is the shelf's. -->
            <DropdownMenu.Content
              align="start"
              class="w-auto"
              portalProps={{ disabled: true }}
              side="bottom"
            >
              {#each later as other (other.id)}
                <DropdownMenu.Item onSelect={() => replace(item, other.id)}>
                  {@render mark(other, false)}
                  <span
                    class="flex-auto min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
                    >{other.title}</span
                  >
                  <span class="flex-none type-meta font-medium text-tx-2"
                    >{other.state}</span
                  >
                </DropdownMenu.Item>
              {/each}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        {:else}
          <span
            data-slot="nolater"
            class="inline-flex"
            title="No later item to point at yet"
          >
            <Button disabled size="sm" variant="ghost"
              ><span>Replaced by</span><IconChevronDown /></Button
            >
          </span>
        {/if}
        <Button
          data-act="dismiss"
          disabled={doing !== undefined && doing !== "dismiss"}
          label="Dismiss…"
          onclick={() => startReason(item.id)}
          size="sm"
          variant="ghost"
        />
      </div>
    {:else}
      <form
        data-slot="reason"
        class="flex flex-nowrap items-center gap-space-2 mt-space-1 ps-(--sacts-start)"
        onsubmit={(event) => {
          event.preventDefault();
          dismiss(item);
        }}
        style:--hit-gap-x="var(--spacing-space-2)"
      >
        <Input
          aria-label="Why {item.title} is no longer owed"
          bind:value={
            () => reasons.get(item.id) ?? "", (v) => reasons.set(item.id, v)
          }
          class="flex-auto"
          measure="shrink"
          placeholder="Why this is no longer owed"
        />
        <!-- The row reads one control height, the field's 36px (DESIGN.md,
             Inputs and fields), so its buttons take the default size. -->
        <Button
          disabled={!reason.trim()}
          label="Dismiss"
          pending={doing === "dismiss"}
          pendingLabel="Dismissing…"
          type="submit"
          variant="neutral"
        />
        <Button
          label="Cancel"
          onclick={() => cancelReason(item.id)}
          variant="ghost"
        />
      </form>
    {/if}
    <RowFault
      again={faults.get(item.id)?.again}
      reason={faults.get(item.id)?.reason ?? null}
    />
  </li>
{/snippet}

<!-- A delegate "+N" holds, as a row: what it is doing, for how long. -->
{#snippet moreRow(chip: Chip)}
  {@const { item, tone } = chip}
  <li
    data-slot="srow"
    class="flex flex-col gap-space-1 py-space-3 px-space-4"
    data-flip
    data-shelf-row={item.id}
  >
    <div class="mark-line flex items-center gap-space-2 min-w-0">
      {@render mark(item, false)}
      <span
        class="flex-initial min-w-0 type-label text-tx overflow-clip text-ellipsis whitespace-nowrap"
        >{item.title}</span
      >
      <!-- A folded delegate's state gives way before its title does. -->
      <span
        class="flex-initial ms-auto type-meta text-tx-2 whitespace-nowrap min-w-0 overflow-clip text-ellipsis status-needs:text-caution status-failed:text-danger"
        data-delegate-tray-tone={tone}
        data-status={chip.item.stalled ? "failed" : tone}
        >{stateWords(chip)}</span
      >
      <span
        aria-hidden="true"
        class="flex-none size-icon-md grid place-items-center text-tx-2 status-done:text-success status-failed:text-danger status-needs:text-caution"
        data-delegate-tray-tone={tone}
        data-box
        data-status={tone}
      >
        {@render glyphOf(tone)}
      </span>
      {@render rowEnd(item)}
    </div>
  </li>
{/snippet}

<svelte:window onkeydown={onwindowkey} />

<!-- Always laid out, so the row's width is known before its first chip. The
     row stops short of the plan's chip at its end (Composer `--ring-room`);
     the shelf over it spans the whole composer. -->
<div
  data-slot="host"
  class="pointer-events-none pe-(--host-end)"
  style:--host-end="var(--ring-room, 0px)"
  {@attach measureHost}
>
  {#if chips.length}
    <!-- The row of chips, standing a step off the composer's top edge: no
         surface of its own, one line, never wrapping or scrolling sideways.
         Its chip and step are the app's tray tokens, the row the composer
         keeps. The shelf, open, stands over the row, out of its flow. -->
    <div
      data-slot="tray"
      class="relative pb-space-2"
      onpointerenter={() => {
        hovering = true;
        clearTimeout(closing);
      }}
      onpointerleave={onrootleave}
      role="presentation"
      bind:this={root}
      transition:rowFade
    >
      <!-- The fold's queries, while nothing is measured (`unmeasured`):
           written with no `<`, which a style's text would escape. -->
      {#if foldStyle}
        <svelte:element this={"style"}>{foldStyle}</svelte:element>
      {/if}
      <!-- biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is toolbar or group (a binding the rule cannot read); both take a label. -->
      <div
        data-fold-row={unmeasured ? foldId : undefined}
        data-slot="row"
        aria-label="Delegates"
        class={[
          "flex flex-nowrap items-center gap-space-2 overflow-visible",
          unmeasured && "@container/tray",
        ]}
        inert={held}
        {onkeydown}
        role={keys.length >= 3 ? "toolbar" : "group"}
        style:--hit-gap-x="var(--spacing-space-2)"
        bind:this={row}
        {@attach reflow()}
      >
        {#each shown as chip, i (chip.item.id)}
          {@render chipButton(chip, i)}
        {/each}
        {#if hidden.length}
          <button
            data-needs={hidden.some((chip) => chip.tone === "needs") ||
              undefined}
            data-slot="more"
            aria-controls={shelfId}
            aria-expanded={shelf === "more"}
            aria-label="{hidden.length} more delegates"
            class={chipVariants({
              variant: "tray",
              class:
                "touch-hit flex-none min-w-0 w-13 justify-center num data-needs:text-caution",
            })}
            data-tray-chip
            data-flip="pop"
            data-key="more"
            onclick={(event) => onpress("more", event)}
            onfocus={() => {
              current = shown.length;
            }}
            onmousedown={(event) => event.preventDefault()}
            onpointerenter={() => onchipenter("more")}
            tabindex={current === shown.length ? 0 : -1}
            type="button"
          >
            +{hidden.length}
          </button>
        {/if}
        {#each foldCounts as count (count)}
          <!-- The "+N" the fold's queries show for the width that leaves
               `count` chips out, while nothing is measured. -->
          <button
            data-fold-more={count}
            aria-controls={shelfId}
            aria-expanded={shelf === "more"}
            aria-label="{count} more delegates"
            class={chipVariants({
              variant: "tray",
              class: "touch-hit flex-none min-w-0 w-13 justify-center num",
            })}
            data-tray-chip
            onclick={(event) => onpress("more", event)}
            onmousedown={(event) => event.preventDefault()}
            tabindex={-1}
            type="button"
          >
            +{count}
          </button>
        {/each}
        <!-- "N failed": the triangle and the count, whole. -->
        {#if lone}
          {@render chipButton(lone, keys.length - 1)}
        {:else if failures.length}
          <button
            data-delegate-tray-failed
            data-slot="end"
            data-delegate-tray-count
            aria-controls={shelfId}
            aria-expanded={shelf === "failed"}
            aria-label="{failures.length} failed delegates"
            class={chipVariants({
              variant: "tray",
              class:
                "touch-hit flex-none min-w-0 max-w-56 whitespace-nowrap ms-auto text-danger",
            })}
            data-tray-chip
            data-flip="pop"
            data-key="failed"
            onclick={(event) => onpress("failed", event)}
            onfocus={() => {
              current = keys.length - 1;
            }}
            onmousedown={(event) => event.preventDefault()}
            onpointerenter={() => onchipenter("failed")}
            tabindex={current === keys.length - 1 ? 0 : -1}
            type="button"
            {@attach measureCount}
          >
            <span
              data-slot="slot"
              aria-hidden="true"
              class="flex-none size-icon-md grid place-items-center"
              data-box><LiveDot size="md" status="failed" /></span
            >
            <span data-slot="num" class="num">{failures.length} failed</span>
          </button>
        {/if}
      </div>

      {#if shelf}
        <!-- The shelf: the kit's floating surface (`floatingSurface`), the
             `/` menu's family, rising out of the row it was opened from over
             the transcript's foot, a step above the chips and across the
             composer's whole width. Absolute in the dock's layer, in no
             flow: opening and closing it moves nothing, the row, the
             composer and the transcript under it included. It comes in by
             the kit's own `@starting-style` (opacity, translate and scale
             on one transition, --duration-slow on the drawer curve, from its
             bottom edge) and leaves by `popOut` back down into the row
             (--duration-base, The Fast Exit Rule). What it holds changing size
             (a reason field, a row leaving) tweens its height (`morph`),
             up from its foot. -->
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions: Escape inside the shelf is heard on the region, as it passes up from the row's field -->
        <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: Escape inside the shelf (a row's reason field, then the shelf) is heard on the region; every control in it is its own button or field -->
        <section
          data-level={surfaceLevel}
          data-slot="shelf"
          aria-label={shelf === "failed"
            ? "Failed delegates"
            : "More delegates"}
          class={floatingSurface({
            class:
              "absolute start-0 end-(--shelf-end) bottom-(--shelf-foot) z-1 flex flex-col max-h-(--shelf-room) p-0 overflow-clip origin-bottom pointer-events-auto",
          })}
          data-side="top"
          data-state="open"
          id={shelfId}
          inert={held}
          onkeydown={onshelfkey}
          style:--shelf-end="calc(-1 * var(--ring-room, 0px))"
          style:--shelf-foot="calc(100% + var(--spacing-space-2))"
          style:--shelf-room="{shelfRoom}px"
          bind:this={shelfEl}
          {@attach morph({ rows: true })}
          out:popOut={{ side: "top" }}
        >
          <!-- One row with no ground (DESIGN.md, The Title Bars Follow
               Liquid Glass Rule): what the shelf holds, then Close, a bare
               symbol in its glass group. -->
          <header
            data-slot="shead"
            class="flex h-control-lg items-center gap-space-2 pe-space-2 ps-space-4"
          >
            <h2 class="flex-auto min-w-0 m-0 type-label text-tx">
              {#if shelf === "failed"}
                {failures.length === 1
                  ? "1 failure needs a decision"
                  : `${failures.length} failures need a decision`}
              {:else}
                {hidden.length === 1
                  ? "1 more delegate"
                  : `${hidden.length} more delegates`}
              {/if}
            </h2>
            <BarGlass form="group">
              <BarItem
                icon={IconClose}
                label={commonWords.close}
                onclick={() => closeShelf(true)}
              />
            </BarGlass>
          </header>
          <ul
            data-slot="slist"
            class="relative m-0 grid gap-space-1 p-0 list-none overflow-y-auto overscroll-contain"
            {@attach reflow()}
            {@attach capRows}
          >
            {#if shelf === "failed"}
              {#each failedRows as chip (chip.item.id)}
                {@render failRow(chip)}
              {/each}
            {:else}
              {#each hidden as chip (chip.item.id)}
                {@render moreRow(chip)}
              {/each}
            {/if}
          </ul>
          {#if shelf === "failed" && failures.length > 1}
            <footer data-slot="sfoot" class="py-space-2 px-space-4">
              {#if allReason === null}
                <Button
                  label="Dismiss all {failures.length} with one reason…"
                  onclick={async () => {
                    allReason = "";
                    await tick();
                    allField?.focus();
                  }}
                  size="sm"
                  variant="ghost"
                />
              {:else}
                <form
                  data-slot="reason"
                  class="flex flex-nowrap items-center gap-space-2 m-0 p-0"
                  onsubmit={(event) => {
                    event.preventDefault();
                    detach(dismissAll(), "dismissAll");
                  }}
                  style:--hit-gap-x="var(--spacing-space-2)"
                >
                  <Input
                    aria-label="Why all {failures.length} are no longer owed"
                    class="flex-auto"
                    measure="shrink"
                    placeholder="Why these are no longer owed"
                    bind:ref={allField}
                    bind:value={allReason}
                  />
                  <!-- One control height in the row: the field's 36px. -->
                  <Button
                    disabled={!allReason.trim()}
                    label="Dismiss all"
                    pending={allPending}
                    pendingLabel="Dismissing…"
                    type="submit"
                    variant="neutral"
                  />
                  <Button
                    label="Cancel"
                    onclick={() => {
                      allReason = null;
                    }}
                    variant="ghost"
                  />
                </form>
              {/if}
            </footer>
          {/if}
        </section>
      {/if}

      <!-- The house hover panel; its mousedown is swallowed so a phone's
           keyboard stays up (its controls are links and buttons). -->
      <HoverPanel
        fit
        {gliding}
        id={panelId}
        key={openKey}
        onclose={close}
        onmousedown={(event) => event.preventDefault()}
        onpointerenter={() => clearTimeout(dwell)}
        role="presentation"
        side="above"
        style="--origin: {place.origin}px; --rise: 0px; --room: {place.room}px; --span: {place.span}px; --x: {place.x}px"
        watch={openInstance}
      >
        {#snippet children()}
          {#if openChip}
            {@const { item, tone } = openChip}
            {@const stopped = boardStore.instanceIndex.byId.get(
              item.instanceId
            )}
            <!-- The panel's surface, motion and size are the house hover
                 panel's (HoverPanel); what is in it is drawn here. Its head:
                 the mark, the title, and at the end the time it has taken
                 and its state as a glyph. -->
            <div
              class="mark-line flex flex-none items-center gap-space-2 mb-space-2"
            >
              {@render mark(item, false)}
              <span
                class="flex-auto min-w-0 type-label text-tx overflow-clip text-ellipsis whitespace-nowrap"
                >{item.title}</span
              >
              <span
                aria-label={stateWords(openChip)}
                class="flex-none size-icon-md grid place-items-center text-tx-2 status-done:text-success status-failed:text-danger status-needs:text-caution"
                data-delegate-tray-tone={tone}
                data-box
                data-status={tone}
                role="img"
              >
                {@render glyphOf(tone)}
              </span>
              {@render rowEnd(item)}
            </div>
            <DelegateTail
              instanceId={item.instanceId}
              note={noteOf(openChip)}
            />
            {#if tone === "needs"}
              <div
                data-slot="acts"
                class="mt-space-3 flex flex-none gap-space-2"
              >
                <Button href={hrefOf(item)} size="sm" variant="primary"
                  >Open question</Button
                >
              </div>
            {/if}
            <!-- A ChatGPT delegate stopped on its plan: its way on, as its
                 transcript line offers it (ChatgptOffer). -->
            {#if stopped?.stalled?.offer}
              <div data-slot="acts" class="mt-space-3 flex-none">
                <ChatgptOffer
                  instance={stopped}
                  offer={stopped.stalled.offer}
                />
              </div>
            {/if}
          {/if}
        {/snippet}
      </HoverPanel>
    </div>
  {/if}
</div>
