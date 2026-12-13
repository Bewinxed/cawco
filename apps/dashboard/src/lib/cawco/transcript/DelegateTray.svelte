<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { FONT_SETS, type FontSet, HOUSE_SET } from "@cawco/core/font-sets";
  import { capHeight, labelWidth } from "@cawco/core/label-width";
  import { OPEN_STANDINGS, pullStanding } from "@cawco/core/session-pulls";
  import { commonWords } from "@cawco/core/words/common";
  import { sessionPullWords } from "@cawco/core/words/session-pulls";
  import type { WorkItemState } from "@cawco/core/work-items";
  /**
   * The delegate tray: one compact chip per child this session has working
   * (its delegates, the sessions it started with `start_session`, and the
   * pull and merge requests it opened and owns, stores/delegates.svelte.ts
   * `trayOf`), in a row standing on the composer, so the
   * reader scrolled far from a child's card still sees what it is doing. A
   * chip enters the first time its card leaves the view (tray.svelte.ts),
   * shows what the child is doing in words and one mark, opens a panel with
   * the detail on hover or press, and leaves on its own once the work is
   * done: a delegate's work item, a started session's turn, a request's
   * merge or close. A request stands while it is open, named by its whole
   * ref (never cut: its chip is as wide as the ref), its state's glyph in
   * its mark cell, failing checks in the failure ink as a stalled
   * delegate's limit is. Work that
   * starts again (a started session's next turn, a delegate's item reopened
   * after it reported) brings its chip back.
   *
   * The chips stand in one row in the order they were made, never
   * reordered as their state changes, and those that do not fit stand
   * behind a "+N" chip at the row's end. A chip whose work ended (done,
   * cancelled or failed) holds for its moment and leaves: a failure is
   * already reported to the parent session, which decides what follows.
   *
   * Pressing "+N" opens the shelf: a floating surface that rises out of the
   * row over the transcript's foot, anchored to the row it was opened from,
   * listing the folded delegates. It is a layer of the dock, out of every
   * flow: the row, the composer and the transcript under it never move for
   * it, by construction (owner: "WHY WOULD ANYTHING THAT COMES OUT OF THE
   * COMPOSER EVEN MOVE THE TRANSCRIPT").
   */
  import { tick, untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import type { TransitionConfig } from "svelte/transition";
  import {
    AgentMark,
    type AgentMarkState,
  } from "#lib/components/ui/agent-mark/index.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { GlyphSwap } from "#lib/components/ui/glyph-swap/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { floatingSurface } from "#lib/components/ui/popover/index.js";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import {
    IconClose,
    IconExternal,
    IconPullRequest,
    IconStop,
  } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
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
  import ChatgptOffer from "../accounts/ChatgptOffer.svelte";
  import { stopWords } from "../accounts/switch.svelte";
  import HoverPanel from "../HoverPanel.svelte";
  import { conversationHref } from "../links";
  import { pressOutside } from "../press-outside";
  import { boardStore } from "../stores/board.svelte";
  import { delegatesStore, type TrayChild } from "../stores/delegates.svelte";
  import { sessionsStore } from "../stores/sessions.svelte";
  import { composerLayerOf } from "./composer-layer.svelte";
  import DelegateTail, { type TailNote } from "./DelegateTail.svelte";
  import { layoutScale } from "./grown";
  import { matchesSession } from "./present";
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

  let {
    parentId,
    held = false,
    away = false,
  }: {
    /** The session whose delegates the tray shows: only those it made. */
    parentId: string;
    /** A swipe is carrying the conversation: the chips wait. */
    held?: boolean;
    /**
     * Another conversation of the pane is the one written to (Composer
     * `showing`): this tray keeps its clock, its holds and its news, and
     * draws no chip once its fade out has ended (`drawn`).
     */
    away?: boolean;
  } = $props();

  /** How long a finished chip stays on screen, counted only while it is seen. */
  const HOLD = 6000;
  /** How long a new delegate's card has to come on screen before its chip simply appears. */
  const SETTLE = 1500;
  /**
   * The row's measures, from its tokens, for the fold (`foldRules`): the
   * widest a delegate's chip stands at its title's width while it says no
   * state (`max-w-60`, its title cut inside it past that), a title's room
   * beside state words (`max-w-12`, `TITLE_BESIDE`), the gap between chips
   * and between a chip's words (`gap-space-2`) and the "+N" chip's width
   * (`w-13`).
   */
  // @limit asked: cawco:artifact/e1fac403-24ca-4672-ae5a-4419bd2ec3e7 (tray-width: chips fit their title up to a cap)
  const CHIP_CAP = 240;
  const GAP = 8;
  const MORE = 52;
  /**
   * A request's chip is as wide as its ref as drawn, which is never cut,
   * and its widest state word (`pullWordsWidth`); the fold counts it, before it is drawn, as the ref's width in the font
   * set's label face at `type-label`'s 14px (core `labelWidth`, the widest
   * a browser draws it), a hair over (`REF_SLACK`: a browser with subpixel
   * positioning sets each glyph to its 1/64px grid, a few hundredths past
   * the fractional sum), beside the chip's room and its mark
   * (`refChrome`). The tray chip (ui/chip `tray`) stands its mark
   * `space-2` in from the start (`not-has-[[data-slot=lead]]:ps-space-2`);
   * the mark box (design.css `mark-box`, `mark-icon`) draws the mark cell
   * 1cap wide (its overhang is negative margin), `--mark-gap` before the
   * words and `--mark-px` after them, each `(row − 1cap) / 2` on the 28px
   * row (`h-row-compact`, its edge 0); 1cap the set's sans's cap height at
   * 14px (core `capHeight`).
   */
  const LABEL = 14;
  const ROW = 28;
  const MARK_START = 8;
  const REF_SLACK = 0.5;
  /**
   * A delegate's title's room beside its state words, in px (`max-w-12`):
   * its first word or so, which with the words of a check ("being checked
   * by Advisor") and "+N" fits a phone's row, 308px at its narrowest.
   */
  const TITLE_BESIDE = 48;
  const refChrome = (set: FontSet): number => {
    const cap = capHeight(set) * LABEL;
    const markPx = (ROW - cap) / 2;
    return MARK_START + cap + markPx + markPx;
  };
  /**
   * A delegate's state words, as its chip says them after its title: what it
   * waits on (queued, a check), or how it ended; null while it simply runs,
   * or for a request's chip, which says its own (`pullNote`). What it waits for is
   * in the few words the hub gives a chip ("behind Fix the tray", "waiting
   * to land"); the whole of it, the files or the landing ahead of it, is its
   * panel's and its row's under "+N" (`waitOf`), and how long its accessible
   * name's.
   */
  const stateNoteOf = (chip: Chip): string | null => {
    const { item, tone } = chip;
    if (item.pull) {
      return null;
    }
    if (item.queued) {
      return item.queued.short;
    }
    if (item.checkQueue) {
      return item.checkQueue.short;
    }
    return tone === "failed" || tone === "cancelled" ? tone : null;
  };
  const DIGIT = /\d/gu;
  /** The widest word a request's chip says where it stands, in `set`'s faces, in px: its words' slot stands to it (`pullNote`). */
  const pullWordsWidth = (set: FontSet): number =>
    Math.max(
      ...OPEN_STANDINGS.map((one) =>
        labelWidth(sessionPullWords.standing[one], LABEL, set)
      )
    ) + REF_SLACK;
  /**
   * A chip's width on the row in `set`'s faces, in px, as the fold counts
   * it: a request's ref whole beside the widest word it can stand at
   * (`pullWordsWidth`), so its chip holds one width as its state moves; a delegate's title up to the cap while it
   * says no state; with state words, its title to `TITLE_BESIDE` and its
   * state words whole (never cut: the chip stands to them, each figure
   * counted as a 0 and drawn tabular, `num`, so a clock's tick never moves
   * the row). `bare`: on a row too narrow for that, its title gives way
   * whole and its mark and state words stand alone ({@link foldStyleOf}).
   */
  const widthOf = (chip: Chip, set: FontSet, bare = false): number => {
    const title = labelWidth(chip.item.title, LABEL, set) + REF_SLACK;
    if (chip.item.pull) {
      return Math.ceil(refChrome(set) + title + GAP + pullWordsWidth(set));
    }
    const note = stateNoteOf(chip);
    if (note === null) {
      return Math.min(CHIP_CAP, Math.ceil(refChrome(set) + title));
    }
    const words = labelWidth(note.replace(DIGIT, "0"), LABEL, set) + REF_SLACK;
    return Math.ceil(
      refChrome(set) + (bare ? 0 : Math.min(title, TITLE_BESIDE) + GAP) + words
    );
  };
  /**
   * Where each font set's fold applies: the page in that set's faces, which
   * app.html names on `<html data-face>` and the font menu turns once its
   * faces have loaded (font-set.svelte.ts); the house set's wherever no
   * other set is named (the stage's page names none). Every set's queries
   * are written, so the fold follows the faces drawn, the server's first
   * paint and a turn to another set alike, with nothing measured.
   */
  const setScope = (set: FontSet): string =>
    set === HOUSE_SET
      ? `:root:not(${FONT_SETS.filter((other) => other !== HOUSE_SET)
          .map((other) => `[data-face="${other}"]`)
          .join(",")})`
      : `:root[data-face="${set}"]`;

  /** A container query's condition that a row is at least `px` wide, or narrower than it (`not`). */
  const atLeast = (px: number, not = false): string =>
    not ? `(not (min-width: ${px}px))` : `(min-width: ${px}px)`;

  /**
   * The container queries that fold a row of chips `widths` wide by its own
   * width, within `range` (its own conditions, joined to each query): as
   * many chips as fit beside "+N", the rest in "+N", and every one where
   * all fit; one "+K" stands for the width that leaves `K` out. The first
   * chip always stands: where it is wider than the row leaves it beside
   * "+N", it stands to that room and its words are cut, so "+N" never
   * stands alone. Written by the server with its HTML, so the row is right
   * at any width from the first paint, and nothing in it is measured; `scoped`
   * the row's selector in the font set's scope (`setScope`) whose faces the
   * widths were read in.
   */
  function foldRules(
    scoped: string,
    widths: readonly number[],
    range: readonly string[]
  ): string {
    const total = widths.length;
    const when = (...conditions: string[]) =>
      `@container tray ${[...range, ...conditions].join(" and ")}`;
    /** The least width for the first `k` chips beside "+N" (or alone, `k` the whole row); the first chip stands at any width. */
    const beside = (k: number) =>
      k === 1 && total > 1
        ? 0
        : widths.slice(0, k).reduce((sum, width) => sum + width + GAP, 0) +
          (k === total ? -GAP : MORE);
    const all = beside(total);
    const rules = [
      `${when(atLeast(all, true))}{${scoped}>[data-fold-chip="0"]{max-width:calc(100% - ${GAP + MORE}px)}}`,
    ];
    for (let i = 1; i < total; i += 1) {
      const least = i === total - 1 ? all : beside(i + 1);
      rules.push(
        `${when(atLeast(least, true))}{${scoped}>[data-fold-chip="${i}"]{display:none}}`
      );
    }
    for (let count = 1; count < total; count += 1) {
      const from = beside(total - count);
      const to = count === 1 ? all : beside(total - count + 1);
      rules.push(
        `${when(atLeast(from), atLeast(to, true))}{${scoped}>[data-fold-more="${count}"]{display:flex}}`
      );
    }
    return rules.join("");
  }

  /**
   * The row's fold (`foldRules`), in each font set's faces and in two widths
   * of row. Where the first chip stands with its title beside "+N" (or the
   * only chip stands whole), every chip stands so. On a narrower row each
   * chip that says its state gives its title way (`data-bare`: `widthOf`
   * bare), so its state words still read whole and more chips stand.
   */
  function foldStyleOf(id: string, inRow: readonly Chip[]): string {
    const rules = [`[data-fold-row="${id}"]>[data-fold-more]{display:none}`];
    for (const set of FONT_SETS) {
      const full = inRow.map((chip) => widthOf(chip, set));
      const bare = inRow.map((chip) => widthOf(chip, set, true));
      const first = full.length > 1 ? (full[0] ?? 0) + GAP + MORE : 0;
      const scoped = `${setScope(set)} [data-fold-row="${id}"]`;
      rules.push(
        foldRules(scoped, full, [atLeast(first)]),
        foldRules(scoped, bare, [atLeast(first, true)]),
        `@container tray ${atLeast(first, true)}{${scoped}>[data-tray-chip][data-bare] [data-slot=title]{display:none}}`
      );
    }
    return rules.join("");
  }

  /**
   * A chip's tone: its work item's state, what the delegate is doing. A
   * delegate never waits on the person itself: what it asks goes to its
   * parent (asks.ts `routedTo: "parent"`), which puts to the person what
   * only they can answer in its own composer, so no chip says "needs you".
   */
  type Tone = WorkItemState;
  /** Each tone a live state, as the kit's live glyph plays it. */
  const TONE_GLYPH = {
    starting: "loading",
    running: "working",
    done: "done",
    failed: "failed",
  } as const satisfies Record<Exclude<Tone, "cancelled">, string>;
  interface Chip {
    entry: Entry;
    item: TrayChild;
    tone: Tone;
  }

  const panelId = $props.id();
  const shelfId = `${panelId}-shelf`;
  /** Delegates that existed before this tray: their chips are simply there. */
  const mountedAt = Date.now();

  const items = $derived(delegatesStore.trayOf(parentId));

  const toChip = (item: TrayChild): Chip => ({
    item,
    tone: item.state,
    entry: entered.get(item.instanceId) ?? "none",
  });

  const chips = $derived(items.filter(inTray).map(toChip));
  /* ---- entering without a flight ------------------------------------- */

  /** When the tray first heard of each item. */
  const known = new Map<string, number>();
  const candidate = (item: TrayChild, now: number): boolean =>
    item.state === "starting" ||
    item.state === "running" ||
    (item.endedAt !== null && now - item.endedAt < HOLD);

  /* ---- the finished chip's hold -------------------------------------- */

  /** How long each finished chip has been on screen, by item id. */
  const shownFor = new SvelteMap<string, number>();
  let hovering = $state(false);
  let focusedKey = $state<string | null>(null);
  let openKey = $state<string | null>(null);
  /** Whether the shelf listing what "+N" holds is open. */
  let shelf = $state(false);

  /**
   * Whether the row is in the page: while its conversation is written to,
   * and through the fade out it plays as another is handed the composer
   * (Composer's slot, `transition-fade-hide`, `--duration-base`). After
   * that it is gone from the page, so the pane's DOM holds only the chips
   * it draws; its clock, holds and news keep on (the script above).
   */
  let leaving = $state(false);
  const drawn = $derived(!away || leaving);
  let shown = untrack(() => !away);
  $effect(() => {
    if (!away) {
      shown = true;
      leaving = false;
      return;
    }
    if (!shown) {
      return;
    }
    shown = false;
    leaving = true;
    const gone = setTimeout(() => {
      leaving = false;
    }, dur("--duration-base"));
    return () => clearTimeout(gone);
  });
  // Away, its panel and its shelf shut: nothing of it stands open unseen.
  $effect(() => {
    if (!drawn) {
      untrack(() => {
        close();
        closeShelf(false);
      });
    }
  });

  /**
   * A delegate whose card has had its chance to be on screen and is not:
   * its chip comes in by itself — faded in if it started while the tray was
   * here, simply there if it was already running when the page loaded.
   */
  function admitWaiting(now: number): void {
    for (const item of items) {
      known.set(item.id, known.get(item.id) ?? now);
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
        admit(item.instanceId, item.createdAt < mountedAt ? "none" : "fade");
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
    const paused = document.hidden || hovering || openKey !== null || shelf;
    for (const { item, tone, entry } of chips) {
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
    copy.style.cssText = `position:fixed;left:${from.left}px;top:${from.top}px;inline-size:${from.width}px;block-size:${from.height}px;margin:0;z-index:var(--layer-flight);pointer-events:none;transform-origin:0 0`;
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
   * A tray keeps the clock only while one of its children waits on time:
   * one still to come into the row (`admitWaiting`, its card given
   * `SETTLE` to come on screen first), a finished one counting out its
   * hold (`holdFinished`), or one at work again after its chip went. A
   * tray whose children are all in the row and at work has nothing a tick
   * could change: kept on the clock, the board's trays of running
   * delegates woke the page four times a second at rest, each tick a flush
   * of its own (iOS 27.2 Simulator). A child turning (it finishes, it comes
   * back, a new one is made) is a change the tray hears, which brings the
   * clock back; it hears the clock from its next tick on, as it would have,
   * whether or not it is seen, so what one shows when it comes back is what
   * it would have shown.
   */
  const finished = (item: TrayChild): boolean =>
    item.state === "done" ||
    item.state === "cancelled" ||
    item.state === "failed";
  const atWork = (item: TrayChild): boolean =>
    item.state === "starting" || item.state === "running";
  const waitsOnTime = (item: TrayChild, now: number): boolean => {
    if (left.has(item.id)) {
      return atWork(item);
    }
    if (entered.has(item.instanceId)) {
      return finished(item);
    }
    // Still to come in: while it may (`candidate`), and its card is off
    // screen, where only a tick lets it in.
    return candidate(item, now) && !cardVisible(item.instanceId);
  };
  // Read again on each tick (`trayBeat`): a child whose time has passed
  // (finished longer ago than its hold) lets the clock go on the next one.
  const ticking = $derived(
    items.some((item) => waitsOnTime(item, trayBeat() ?? Date.now()))
  );
  $effect(() => {
    if (ticking) {
      return joinTrayBeat();
    }
  });
  /** The clock's tick as the tray began to hear it: not its own. */
  let joinedAt: number | null = null;
  $effect(() => {
    if (!ticking) {
      joinedAt = null;
      return;
    }
    const now = trayBeat();
    if (joinedAt === null) {
      joinedAt = now ?? Number.NEGATIVE_INFINITY;
    }
    if (now === null || now <= mountedAt || now <= joinedAt) {
      return;
    }
    untrack(() => {
      admitWaiting(now);
      holdFinished(now);
    });
  });

  /* ---- overflow ------------------------------------------------------ */

  /**
   * THE ROW FOLDS BY ITS OWN WIDTH. Every chip is drawn, and the row's own
   * width, a container query, folds what does not fit into "+N"
   * (`foldRules`): the server's HTML is right at any width, and nothing
   * folds as the page hydrates or measures. Which chips "+N" holds is read
   * off the one the queries show as it is pressed (`folded`), for the shelf.
   */
  const foldId = `${panelId}-fold`;
  const foldStyle = $derived(
    chips.length > 1 ? foldStyleOf(foldId, chips) : ""
  );
  /** Each "+N" the queries may show: one per count, the first chip always standing. */
  const foldCounts = $derived(
    Array.from({ length: Math.max(0, chips.length - 1) }, (_, i) => i + 1)
  );
  /** How many chips the "+N" last pressed held. */
  let folded = $state(0);
  const hidden = $derived(chips.slice(chips.length - folded));
  /** Every chip in the row, in order, then "+N"; those the fold puts away are passed over. */
  const keys = $derived([
    ...chips.map((chip) => chip.item.id),
    ...(chips.length > 1 ? ["more"] : []),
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
  /**
   * What a delegate waits for, whole, for its panel and its row under "+N":
   * the work it is queued behind and the files they share, its machine's
   * pause, the landing ahead of it; null while it waits for nothing.
   */
  const waitOf = (item: TrayChild): string | null => {
    if (item.queued) {
      return item.queued.words;
    }
    return item.checkQueue
      ? `${item.checkQueue.words}, ${span(item.checkQueue.since, minute)}`
      : null;
  };
  const stateWords = (chip: Chip): string => {
    if (chip.item.pull) {
      return sessionPullWords.state(chip.item.pull);
    }
    if (chip.item.queued) {
      return chip.item.queued.short;
    }
    // What its landing waits for, as its chip says it, with how long.
    if (chip.item.checkQueue) {
      return `${chip.item.checkQueue.short}, ${span(chip.item.checkQueue.since, minute)}`;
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
    return chip.tone;
  };
  /** The standings a request's chip says in words: a read not made yet says none, and an empty cell would set the row's baseline (`pullNote`). */
  const PULL_WORDS = OPEN_STANDINGS.filter(
    (one) => sessionPullWords.standing[one] !== ""
  );
  /**
   * A request's ink, by where it stands (core `pullStanding`), on its mark
   * and its word alike: a reviewer's ask for changes waits on the person,
   * failing checks or a failed read fail, running checks are live, an
   * approval is done; waiting for review, a draft and a read not made yet
   * are quiet. A merged or closed one ends as a delegate does (`mark`):
   * the check, a closed one's in quiet ink.
   */
  const PULL_INK: Record<(typeof OPEN_STANDINGS)[number], string> = {
    reading: "text-tx-2",
    unread: "text-danger",
    changes: "text-needs",
    failed: "text-danger",
    draft: "text-tx-2",
    checks: "text-live",
    approved: "text-success",
    review: "text-tx-2",
  };
  const hrefOf = (item: TrayChild) =>
    item.pull?.url ??
    conversationHref(item.instanceId, boardStore.instanceIndex);
  /** Whether a request's chip stands in the failure ink: its checks failed, or the hub could not read it. */
  const pullFailing = (item: TrayChild): boolean =>
    !!item.pull &&
    (item.pull.checks === "red" ||
      (item.pull.state === null && item.pull.problem !== null));

  /* ---- what the tray says out loud ------------------------------------ */

  /** Each chip's last announced tone; a chip seen first is recorded silently at load. */
  const said = new Map<string, Tone>();
  let politeQueue: string[] = [];
  let flush: ReturnType<typeof setTimeout> | undefined;
  /** What a chip's change says, if anything: polite news. */
  const PHRASE: Partial<Record<Tone, string>> = {
    done: "finished",
    failed: "failed",
    cancelled: "was cancelled",
  };
  function newsOf(
    { item, tone, entry }: Chip,
    was: Tone | undefined
  ): { polite?: string } {
    if (was === tone || (was === undefined && entry === "none")) {
      return {};
    }
    if (item.pull) {
      return was === undefined
        ? {}
        : { polite: `${item.title} ${sessionPullWords.state(item.pull)}` };
    }
    const phrase = was === undefined ? "started" : PHRASE[tone];
    return phrase ? { polite: `${item.title} ${phrase}` } : {};
  }
  $effect(() => {
    const now = chips;
    untrack(() => {
      for (const chip of now) {
        const news = newsOf(chip, said.get(chip.item.id));
        said.set(chip.item.id, chip.tone);
        if (news.polite) {
          politeQueue.push(news.polite);
        }
      }
      if (politeQueue.length && !flush) {
        // A burst is said once: every change in it, in one sentence.
        flush = setTimeout(() => {
          trayNews.set(parentId, {
            polite: `${politeQueue.join(". ")}.`,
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
  /** The chip under `key` that stands in the row: the fold draws a "+N" for each count and shows one. */
  const chipEl = (key: string) =>
    [
      ...(root?.querySelectorAll<HTMLElement>(
        `[data-key="${CSS.escape(key)}"]`
      ) ?? []),
    ].find((el) => el.checkVisibility()) ?? null;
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
    // "+N" opens the shelf on a press, never on a rest.
    if (key === "more") {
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
    if (key === "more") {
      close();
      toggleShelf(key, event);
      return;
    }
    // A finished chip whose report is in the transcript takes the reader there.
    const done = chips.find(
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

  function toggleShelf(key: string, event: MouseEvent): void {
    if (shelf) {
      closeShelf(true);
      return;
    }
    if (root) {
      shelfRoom = Math.max(0, roomOver(root));
    }
    layer.take(layerOwner);
    shelf = true;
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
    if (!shelf) {
      return;
    }
    if (refocus || shelfEl?.contains(document.activeElement)) {
      (chipEl(opener) ?? chipEl(keys[0] ?? ""))?.focus();
    }
    shelf = false;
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
    if (shelf && hidden.length === 0) {
      untrack(() => closeShelf(false));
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

  function onshelfkey(event: KeyboardEvent): void {
    if (event.key !== "Escape") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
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
    const move = {
      ArrowRight: { from: at + 1, by: 1 },
      ArrowLeft: { from: at - 1, by: -1 },
      Home: { from: 0, by: 1 },
      End: { from: keys.length - 1, by: -1 },
    }[event.key];
    if (move === undefined) {
      return;
    }
    event.preventDefault();
    // The chips the fold put away are passed over.
    for (let to = move.from; to >= 0 && to < keys.length; to += move.by) {
      const el = chipEl(keys[to] ?? "");
      if (el) {
        current = to;
        el.focus();
        return;
      }
    }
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

  /** The open panel's delegate, whose live tail the panel watches (HoverPanel); a request has none. */
  const openInstance = $derived(
    openChip && !openChip.item.pull ? openChip.item.instanceId : null
  );

  /** The row the tail ends on: the failure. */
  const noteOf = ({ item, tone }: Chip): TailNote | null => {
    if (tone === "failed") {
      return {
        key: "fail",
        kind: "fail",
        text: item.error || "It failed without saying why.",
      };
    }
    return null;
  };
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
    class="mark-icon grid size-icon-16 flex-none place-items-center mark-size-icon-16"
    data-box
    {@attach land(() => (flies ? flightKey(item.instanceId) : undefined))}
  >
    {#if item.pull}
      <!-- A request leads with the pull request's mark while it is open, in
           the ink of where it stands; ended, with the check a finished
           delegate's chip ends on. -->
      {@const standing = pullStanding(item.pull)}
      {#if standing === "merged" || standing === "closed"}
        <LiveDot
          size="md"
          status="done"
          tone={standing === "closed" ? "muted" : undefined}
        />
      {:else}
        <IconPullRequest class="size-icon-16 block {PULL_INK[standing]}" />
      {/if}
    {:else if tone === undefined}
      <AgentMark {agent} size="dot" state="idle" />
    {:else}
      <GlyphSwap shows={markSlotOf(tone)}>
        {#snippet glyph(key: MarkSlot)}
          {#if key === "done"}
            <span class="text-success"><LiveDot size="md" status="done" /></span
            >
          {:else if key === "cancelled"}
            <IconStop class="size-icon-16 block text-tx-2" />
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
  {#if item.pull}
    <Button
      aria-label={sessionPullWords.open(item.title)}
      data-box
      href={item.pull.url}
      icon={IconExternal}
      rel="noopener noreferrer"
      size="icon-xs"
      target="_blank"
      title={sessionPullWords.open(item.title)}
      tone="muted"
      variant="ghost"
    />
  {:else if !item.queued}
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
    <IconStop class="size-icon-16 block" />
  {:else}
    <!-- A state is the kit's live glyph, in its status's own ink. -->
    <LiveDot size="md" status={TONE_GLYPH[tone]} />
  {/if}
{/snippet}

<!-- Where a request stands, in one word in its mark's ink (core
     `pullStanding`): every word it can say stands in one cell, the one it
     says shown, so the chip holds the widest's width (`widthOf`) as its
     state moves; ended, it says nothing more. Its whole state is its
     panel's and its accessible name's. -->
{#snippet pullNote(pull: NonNullable<TrayChild["pull"]>)}
  {@const standing = pullStanding(pull)}
  <span
    data-slot="note"
    class="grid flex-none items-baseline font-normal whitespace-nowrap"
  >
    {#each PULL_WORDS as one (one)}
      <span
        class="col-start-1 row-start-1 {PULL_INK[one]}"
        class:invisible={one !== standing}
        >{sessionPullWords.standing[one]}</span
      >
    {/each}
  </span>
{/snippet}

<!-- A delegate's chip in the row: `at` is its place in the keyboard's order.
     It gives way to the row (`flex-initial min-w-0`), its words cut by an
     ellipsis: a lone chip has no fold (`foldStyle`) and stood at its cap,
     240px, past a phone's row beside the plan and waiting chips (`pe-ring-room`),
     under them. -->
{#snippet chipButton(chip: Chip, at: number)}
  {@const { item, tone, entry } = chip}
  {@const flies = entry === "fly"}
  {@const note = stateNoteOf(chip)}
  <button
    aria-controls={panelId}
    aria-expanded={openKey === item.id}
    aria-label="{item.title}, {stateWords(chip)}"
    class={chipVariants({
      variant: "tray",
      class:
        "group/chip flex-initial min-w-0 max-w-full not-data-pull:not-data-bare:max-w-60 status-failed:text-danger motion-safe:data-fly:not-data-finished:before:animate-fade-in motion-safe:data-fly:not-data-finished:before:anim-dur-fast motion-safe:data-fly:not-data-finished:before:anim-delay-fast motion-reduce:data-fly:animate-fade-in motion-reduce:data-fly:anim-dur-fast data-finished:before:animate-finish",
    })}
    data-tray-chip
    data-fold-chip={at}
    data-delegate-tray-tone={tone}
    data-finished={(tone === "done" && (item.endedAt ?? 0) > mountedAt) ||
      undefined}
    data-flip="pop"
    data-flip-enter={entry === "fade" ? undefined : "own"}
    data-fly={flies || undefined}
    data-key={item.id}
    data-pull={item.pull ? "" : undefined}
    data-bare={note === null ? undefined : ""}
    data-status={chip.item.stalled || pullFailing(item) ? "failed" : tone}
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
  >
    {@render mark(item, flies, tone)}
    <span
      data-chip-words
      aria-hidden="true"
      class="mark-line min-w-0 flex items-baseline gap-space-2 motion-safe:group-data-fly/chip:animate-fade-in motion-safe:group-data-fly/chip:anim-dur-fast motion-safe:group-data-fly/chip:anim-delay-fast"
      data-box
    >
      <!-- A request's ref is its whole name, never cut: it stands at the
           width the browser draws it (no shrink), and the chip stands to
           it. Its width read ahead (`widthOf`) is the fold's alone. -->
      <span
        data-slot="title"
        class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap group-data-bare/chip:max-w-12 group-data-pull/chip:flex-none group-data-pull/chip:overflow-visible"
        >{item.title}</span
      >
      <!-- A delegate's state words read whole, their figures tabular: the
           chip stands to them, its title held to `TITLE_BESIDE` beside them
           and given way first (`widthOf`). -->
      {#if note !== null}
        <span
          data-slot="note"
          class="num min-w-0 font-normal overflow-clip text-ellipsis whitespace-nowrap group-status-cancelled/chip:text-tx-2"
          >{note}</span
        >
      {:else if item.pull}
        {@render pullNote(item.pull)}
      {/if}
    </span>
  </button>
{/snippet}

<!-- A delegate "+N" holds, as a row: what it is doing, for how long. -->
{#snippet moreRow(chip: Chip)}
  {@const { item, tone } = chip}
  {@const wait = waitOf(item)}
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
        class="flex-initial ms-auto type-meta text-tx-2 whitespace-nowrap min-w-0 overflow-clip text-ellipsis status-failed:text-danger"
        data-delegate-tray-tone={tone}
        data-status={chip.item.stalled || pullFailing(item) ? "failed" : tone}
        >{stateWords(chip)}</span
      >
      <!-- A request's state is its mark's, at the row's start. -->
      {#if !item.pull}
        <span
          aria-hidden="true"
          class="flex-none size-icon-16 grid place-items-center text-tx-2 status-done:text-success status-failed:text-danger"
          data-delegate-tray-tone={tone}
          data-box
          data-status={tone}
        >
          {@render glyphOf(tone)}
        </span>
      {/if}
      {@render rowEnd(item)}
    </div>
    {#if wait !== null}
      <!-- The whole of what it waits for: the work ahead of it, the files
           they share. -->
      <p class="m-0 type-meta text-tx-2 wrap-anywhere">{wait}</p>
    {/if}
  </li>
{/snippet}

<svelte:window onkeydown={onwindowkey} />

<!-- Always laid out, so the row's width is known before its first chip. The
     row stops short of the plan's chip at its end (Composer `--ring-room`);
     the shelf over it spans the whole composer. -->
<div data-slot="host" class="pointer-events-none pe-ring-room">
  {#if chips.length && drawn}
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
      <!-- The fold's queries (`foldRules`): written with no `<`, which a
           style's text would escape. -->
      {#if foldStyle}
        <svelte:element this={"style"}>{foldStyle}</svelte:element>
      {/if}
      <!-- biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is toolbar or group (a binding the rule cannot read); both take a label. -->
      <div
        data-fold-row={foldId}
        data-slot="row"
        aria-label="Delegates"
        class="@container/tray flex flex-nowrap items-center gap-space-2 overflow-visible"
        inert={held}
        {onkeydown}
        role={keys.length >= 3 ? "toolbar" : "group"}
        style:--hit-gap-x="var(--spacing-space-2)"
        bind:this={row}
        {@attach reflow()}
      >
        {#each chips as chip, i (chip.item.id)}
          {@render chipButton(chip, i)}
        {/each}
        {#each foldCounts as count (count)}
          <!-- The "+N" the fold's queries show for the width that leaves
               `count` chips out. -->
          <button
            data-fold-more={count}
            data-slot="more"
            aria-controls={shelfId}
            aria-expanded={shelf}
            aria-label="{count} more delegates"
            class={chipVariants({
              variant: "tray",
              class: "flex-none min-w-0 w-13 justify-center num",
            })}
            data-tray-chip
            data-key="more"
            onclick={(event) => {
              folded = count;
              onpress("more", event);
            }}
            onfocus={() => {
              current = chips.length;
            }}
            onmousedown={(event) => event.preventDefault()}
            onpointerenter={() => onchipenter("more")}
            tabindex={current === chips.length ? 0 : -1}
            type="button"
          >
            +{count}
          </button>
        {/each}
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
             (a row leaving) tweens its height (`morph`), up from its foot. -->
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions: Escape inside the shelf is heard on the region, as it passes up from the row's field -->
        <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: Escape inside the shelf is heard on the region; every control in it is its own button or link -->
        <section
          data-slot="shelf"
          aria-label="More delegates"
          class={floatingSurface({
            class:
              "absolute start-0 -end-ring-room bottom-delegate-tray-shelf-foot z-1 flex flex-col max-h-(--shelf-room) p-0 overflow-clip origin-bottom pointer-events-auto",
          })}
          data-side="top"
          data-state="open"
          id={shelfId}
          inert={held}
          onkeydown={onshelfkey}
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
              {hidden.length === 1
                ? "1 more delegate"
                : `${hidden.length} more delegates`}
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
            {#each hidden as chip (chip.item.id)}
              {@render moreRow(chip)}
            {/each}
          </ul>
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
              <!-- A request's state is its mark's and its words below. -->
              {#if !item.pull}
                <span
                  aria-label={stateWords(openChip)}
                  class="flex-none size-icon-16 grid place-items-center text-tx-2 status-done:text-success status-failed:text-danger"
                  data-delegate-tray-tone={tone}
                  data-box
                  data-status={tone}
                  role="img"
                >
                  {@render glyphOf(tone)}
                </span>
              {/if}
              {@render rowEnd(item)}
            </div>
            {#if item.pull}
              <!-- A request's panel: its title as its forge names it, and its
                   state with its review and its checks; its ref heads the panel. -->
              <p class="m-0 type-body text-tx line-clamp-2">
                {item.pull.title || item.pull.url}
              </p>
              <p
                class="m-0 mt-space-1 type-meta text-tx-2 status-failed:text-danger"
                data-status={pullFailing(item) ? "failed" : tone}
              >
                {sessionPullWords.state(item.pull)}
              </p>
            {:else if item.queued}
              <!-- A queued delegate has no session yet: what it waits
                   for, whole, stands where its tail will. -->
              <p class="m-0 type-meta text-tx-2 wrap-anywhere">
                {item.queued.words}
              </p>
            {:else}
              <DelegateTail
                instanceId={item.instanceId}
                note={noteOf(openChip)}
              />
              {#if item.checkQueue}
                <p class="m-0 mt-space-1 type-meta text-tx-2 wrap-anywhere">
                  {waitOf(item)}
                </p>
              {/if}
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
