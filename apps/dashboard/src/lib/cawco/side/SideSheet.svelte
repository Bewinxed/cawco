<script lang="ts">
  import { sideWords } from "@cawco/core/words/side";
  import { type Snippet, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  /**
   * What stands beside a conversation on a phone, and in a desk's pane
   * under the phone breakpoint (SideSplit): its preview, a task stood beside it (a task or
   * to-do chip pressed in its transcript: tasks/beside.svelte.ts), or both
   * under the switch in the card's head. A sheet over the transcript and
   * the composer, down to the screen's foot, so the page has the composer's
   * room too. While it is open on a phone it covers the composer (the owner:
   * "the preview and drawer should cover the composer"): it never stands on
   * it, and the composer under it is inert, out of reach of a finger, a key
   * or a screen reader, until the sheet closes, its draft and the
   * transcript's place kept as they were. Each card closes what it holds
   * from its own header; with nothing left the sheet goes.
   */
  import {
    PHONE_HELD_QUERY,
    PHONE_QUERY,
  } from "#lib/hooks/is-mobile.svelte.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { softKeyboard } from "#lib/platform/keyboard.svelte.js";
  import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { restand, type Stops } from "#lib/platform/motion/drag.svelte.js";
  import { holdSkipped } from "#lib/platform/motion/rest.js";
  import { land, waiting } from "#lib/platform/motion/share.svelte.js";
  import { moveInto } from "#lib/platform/move-node.js";
  import { hold } from "#lib/platform/page-marks.js";
  import { track } from "#lib/platform/track.js";
  import { closePeeks } from "../HoverPanel.svelte";
  import { lightbox } from "../lightbox/lightbox-state.svelte";
  import { previewsStore, takePress } from "../stores/previews.svelte";
  import { besideAsked } from "../tasks/beside.svelte";
  import {
    composerStackOf,
    focusIsLoose,
  } from "../transcript/composer-stack.svelte";
  import { goesWith, hasSetOut, underWay } from "../transcript/move-clock";
  import { slots } from "../workspace/dock.svelte";

  let {
    instanceId,
    open,
    away,
    onclosed,
    content,
    onkeyescape,
    whole = false,
    children,
  }: {
    instanceId: string;
    open: boolean;
    /** Its conversation's tab is off screen: closed, it is hidden at once, so it never slides over the tab in front. */
    away: boolean;
    /** Closed and done sliding down (bits-ui's `onOpenChangeComplete`). */
    onclosed: () => void;
    content?: HTMLElement;
    /** Escape inside the sheet, past the lightbox: what it holds handles it. */
    onkeyescape?: (event: KeyboardEvent) => void;
    /** No conversation stands under it (a decision page's over its project): it opens whole, covering what it stands over until it is closed. */
    whole?: boolean;
    children: Snippet;
  } = $props();
  /**
   * Closed with its slide down over, or never opened: not drawn. Each open
   * starts it over; a close that started in front slides the sheet down
   * whole, and bits-ui's word that it finished (`onOpenChangeComplete`)
   * hides it.
   */
  let everOpen = false;
  let settled = $derived.by(() => {
    if (open) {
      everOpen = true;
      return false;
    }
    return !everOpen;
  });
  /**
   * How the sheet arrives, decided once as it mounts. It settles on its
   * open stop (on a phone over the composer; in a desk's narrow pane on
   * it, the lower one). Opened by its card's
   * Preview button in the transcript, it comes out of the card
   * (motion/share.svelte.ts, clipped open from the card's box over
   * --duration-slow on --ease-drawer) standing still at that stop: its own
   * rise is skipped for that one open (`stands`), so the two never move the
   * sheet at once. Opened any other way (an agent showing a preview, or an
   * address followed to one), it rises from the bottom edge.
   */
  /**
   * The composer's column: the pill and what stands in it over the pill
   * (attachments, a line about a send). Its top is the pill's room's; its
   * foot is what the composer's stack measures what it draws from.
   */
  const PILL = ':scope > [data-slot="composer"]';
  /**
   * The sheet folded to its tab: as tall as its grabber's touch area
   * (Drawer.Grab, below), the one part of it a finger
   * needs. An ask raised on the composer (a question, a permission) is the
   * reader's to answer, and the sheet standing over it hid it: while it is
   * up the sheet folds to its tab on the ask card's top, and
   * opens again to the height it had once the ask is gone. Opened from the
   * tab, or by a press on what the card itself names (a page in a question, a
   * chip in the away note), it stands over the card whole: what the person
   * opened last is in front, and closing it, or pulling it down to its tab,
   * uncovers the card as it was.
   */
  const TAB = 44;
  const DRAWN = { opacityProperty: true, visibilityProperty: true };
  /**
   * The composer's top as drawn, where it lands: the highest thing it
   * draws, as its stack publishes it (ComposerStack `reach`: the pill, the
   * tray row while something stands in it, the stack's cards (the ask, the
   * away note) and the offer), off the column's foot; with `pill`, the column's own top.
   * Neither while the column is not drawn (faded to nothing, as it rises in).
   */
  function drawnTop(composer: HTMLElement, pill = false): number {
    const column = composer.querySelector<HTMLElement>(PILL);
    if (!column?.checkVisibility(DRAWN)) {
      return Number.POSITIVE_INFINITY;
    }
    const box = column.getBoundingClientRect();
    const reach = composerStackOf(composer)?.reach;
    return pill || reach === undefined ? box.top : box.bottom - reach;
  }
  const share = untrack(() => `preview:${instanceId}`);
  let fromButton = untrack(() => waiting(share));
  /**
   * The sheet's stops, lowest first. The host reaches
   * the screen's foot, and each stop is a height shown over that foot: the
   * sheet's ground runs under the home indicator, and what it holds keeps
   * clear of it (`--safe-bottom`).
   *
   * - `open`, where it opens on a phone: its floor the screen's foot, over
   *   the composer, its chips, its suggestions and the plan's ring. Its top
   *   is measured from the pill alone (`pillRoom`, `abovePill`): the pill's
   *   room above where the sheet would stand on the pill. What the covered
   *   composer shows over its pill comes and goes under the sheet (the
   *   suggestions filling their row as a turn ends, a delegate's chip in the
   *   tray row), and counted, each moved the sheet and the page in it 90px
   *   while the person read it (decision-pages (q)). Read once, as the sheet
   *   first stands open, and kept while it is (`pillFixed`): a late change
   *   in the pill itself moves no open sheet either.
   * - `lower`, where it opens in a desk's pane under the phone breakpoint, and while an
   *   ask is up: its floor the composer's drawn top, 60% of the visible
   *   height or all the room above the composer. The composer's room under
   *   it is clipped off the host, so the sheet stands on the composer and
   *   never floats over its empty rows. A phone has no such stop: there
   *   the sheet covers the composer.
   * - `full`: the whole host, its floor the screen's foot (the pane's, on a desk).
   * - `tab`, while an ask is up (TAB, below).
   *
   * While an ask is up the tab stands on the ask's card, clipped as
   * `lower` is, and `open` and `full` stand over the card and the composer,
   * in a desk's narrow pane too: over a tall card no room was left, and the
   * preview pressed in it opened behind it.
   */
  type Stop = "tab" | "lower" | "open" | "full";
  /**
   * The sheet covers the composer on a phone only (DESIGN.md's phone
   * breakpoint, 640px): in a desk's pane under the phone breakpoint a mouse writes in the
   * composer at any moment, and every stop stands on it there, opening on
   * `lower`, but for what is opened from a card on the composer.
   */
  const covers = new MediaQuery(PHONE_QUERY);
  const phoneHeld = new MediaQuery(PHONE_HELD_QUERY);
  /**
   * What the host stands in: the whole screen on a phone; on a desk its own
   * conversation's pane, from under the tab strip to the pane's foot, so the
   * rail and the other panes stay in sight and in reach beside it, and it
   * goes with the pane as a divider or the rail moves it. Asked of the
   * conversation's slot, which changes as its tab goes to another group.
   */
  const ownPane = $derived(
    covers.current || phoneHeld.current
      ? null
      : (slots.get(instanceId) ?? content)?.closest<HTMLElement>(
          '[data-slot="under-strip"]'
        )
  );
  /** The host goes where it stands, and what it holds with it, its page kept (`moveInto`). */
  function standsThere(node: HTMLElement): () => void {
    $effect(() => {
      moveInto(ownPane ?? document.body, node);
    });
    return () => node.remove();
  }
  /** The stop asked for, by the sheet's holder or a hand. */
  let asked = $state<Stop>("open");
  let viewportHeight = $state(0);
  /** The host's height: from its top (the safe area's; the pane's on a desk) to the screen's foot, or the pane's. */
  let hostHeight = $state(0);
  /** The room above the composer's drawn top, from the safe area's top. */
  let aboveComposer = $state(0);
  /** The composer's room: from its drawn top to the screen's foot. */
  let composerRoom = $state(0);
  /** The room above the pill's top, from the safe area's top: a phone's `open` stop. */
  let abovePill = $state(0);
  /** The pill's room: from its top to the home indicator's. */
  let pillRoom = $state(0);
  /** The home indicator's room at the screen's foot. */
  let footRoom = $state(0);
  /**
   * A phone's open stop as its sheet first stood: the pill's room and the
   * room above it, read from the first frame the sheet stands in with the
   * pill drawn, and kept while the sheet is open. A pill that settled later
   * moved an open sheet and the page in it: on a cold load the frame stood
   * at 317 (519 tall) and jumped to 266 (570) a few steps on, with no
   * keyboard up (cockpit's Mac WebKit run of the live dashboard at
   * 390×844). Read again only as the window takes another size (a rotation,
   * a resized window, a keyboard that resizes the layout), and as the sheet
   * opens anew.
   */
  let pillFixed: {
    abovePill: number;
    pillRoom: number;
    viewportHeight: number;
    width: number;
  } | null = null;
  $effect(() => {
    if (!open) {
      pillFixed = null;
    }
  });
  /** The pill's room and the room above it, kept as the sheet first stood on a phone (`pillFixed`), else read now, down by what a keyboard has it `lifted`. */
  function placePill(
    composer: HTMLElement | null | undefined,
    composerTop: number,
    lifted: number,
    floor: number,
    safeTop: number
  ) {
    const kept =
      covers.current &&
      pillFixed?.width === innerWidth &&
      pillFixed.viewportHeight === viewportHeight;
    if (kept && pillFixed) {
      ({ abovePill, pillRoom } = pillFixed);
      return;
    }
    const pillTop = composer
      ? Math.round(drawnTop(composer, true) + lifted)
      : composerTop;
    abovePill = Math.min(pillTop, floor) - safeTop;
    pillRoom = floor - Math.min(pillTop, floor);
    if (open && covers.current && Number.isFinite(pillTop)) {
      pillFixed = { abovePill, pillRoom, viewportHeight, width: innerWidth };
    }
  }
  /** A card stands on the composer's stack (ComposerStack `asking`): the sheet is folded to its tab on it, or was opened over it since. */
  let asking = $state(false);
  /** The asks among the cards standing there, by id. */
  let asks = $state.raw<readonly string[]>([]);
  /**
   * How high the card stood that the sheet was opened over, px over the
   * host's foot: the sheet opens as high as that card at least, so nothing
   * of it shows past the sheet, and keeps the height when the card changes
   * or goes under it.
   */
  let cardRoom = $state(0);
  /** How much of the sheet shows at each stop, px over its host's foot. */
  const shown = $derived.by((): Record<Stop, number> => {
    const middle = Math.min(viewportHeight * 0.6, aboveComposer);
    const over =
      footRoom + 2 * pillRoom + Math.min(viewportHeight * 0.6, abovePill);
    return {
      tab: Math.round(composerRoom + TAB),
      lower: Math.min(Math.round(composerRoom + middle), hostHeight),
      open: whole
        ? hostHeight
        : Math.min(
            Math.round(
              Math.max(over, asked === "tab" ? composerRoom : cardRoom)
            ),
            hostHeight
          ),
      full: hostHeight,
    };
  });
  let host = $state<HTMLDivElement>();
  let drawer = $state<HTMLElement | null>(null);
  /**
   * No hover panel opened from the page stands over the open sheet
   * (HoverPanel): the sheet rising, and the focus going into it (into its
   * page's frame, which the window's `blur` hears), put every one away.
   */
  $effect(() => {
    const sheet = drawer;
    if (!(open && sheet)) {
      return;
    }
    untrack(closePeeks);
    const focused = () => {
      if (sheet.contains(document.activeElement)) {
        closePeeks();
      }
    };
    sheet.addEventListener("focusin", closePeeks);
    window.addEventListener("blur", focused);
    return () => {
      sheet.removeEventListener("focusin", closePeeks);
      window.removeEventListener("blur", focused);
    };
  });
  /** The stop the sheet opens at: over the composer on a phone and over a card standing on it, else on the composer. */
  const restStop = (): Stop => (covers.current || asking ? "open" : "lower");
  /** The person takes the sheet to `to`: up from its tab, or as it is opened, it covers the card standing then. */
  function ask(to: Stop): void {
    if (asking && to !== "tab") {
      cardRoom =
        asked === "tab" ? composerRoom : Math.max(cardRoom, composerRoom);
    }
    asked = to;
  }
  /** The stops the sheet has now, lowest first. `open` is the whole host where the room allows no more. */
  const names = $derived.by((): Stop[] => {
    let all: Stop[] = ["lower", "full"];
    if (asking) {
      all = ["tab", "open", "full"];
    } else if (covers.current) {
      all = ["open", "full"];
    }
    return all.filter(
      (name, at) => at === 0 || shown[name] !== shown[all[at - 1]]
    );
  });
  /** The stop the sheet stands at: the one asked for, or what it became under the geometry as it is (`open` gone, the composer's; two as tall, the first). */
  const stop = $derived.by((): Stop => {
    if (names.includes(asked)) {
      return asked;
    }
    if (asked === "open") {
      return "lower";
    }
    return names.find((name) => shown[name] === shown[asked]) ?? restStop();
  });
  const stops: Stops = {
    at: () => names.indexOf(stop),
    choose: (next) => {
      ask(names[next]);
    },
    heights: () => names.map((name) => shown[name]),
    room: () => hostHeight,
  };
  /** Folded to its tab. */
  const atTab = $derived(stop === "tab");
  /** The slide down to the tab is over. */
  let folded = $state(false);
  /**
   * What the sheet holds is drawn nowhere: folded to its tab, which is its
   * grabber alone, once it has slid there (rested as it set out, its page
   * went blank and an empty sheet slid down), or closed unseen (`away`,
   * `settled`). It rests as a pane put away does (PaneLeaf: `content-visibility: hidden`,
   * `data-offscreen`, `holdSkipped`), its page kept loaded: a folded
   * sheet's preview frame ran its canvas's animation-frame loops on, 60 a
   * second, and its cover's loops restyled the page every frame under an
   * ask nobody could see past.
   */
  const resting = $derived(away || settled || (atTab && folded));
  /** The floor stands on the composer: the composer's room is clipped off the host. */
  const onComposer = $derived(
    asking ? atTab : !covers.current || stop === "lower"
  );
  /** How much the floor clips off the host's foot. */
  const clipped = $derived(onComposer ? composerRoom : 0);
  /**
   * How much of the sheet stands below its floor at its snap, clipped by the
   * host: the card is that much shorter (`--sheet-hidden`), so its foot and
   * its well's edge stand above the floor. Folded to its tab it keeps the
   * height it had: nothing of the card shows there, and cut to the tab's
   * room its page was laid out again at another size on the first frame of
   * the slide down and of the slide back up.
   */
  let hiddenWas = 0;
  const hidden = $derived.by(() => {
    if (atTab) {
      return hiddenWas;
    }
    hiddenWas = hostHeight - shown[stop] + clipped;
    return hiddenWas;
  });
  /**
   * The sheet is the screen's foot: open, or still sliding down, with its
   * floor there. Said on the root, so the foot's strip steps aside for its
   * ground (ScreenEdges). What it holds that draws no foot room of its own
   * pads by `--sheet-foot`, the home indicator's room while it is there.
   */
  const atFoot = $derived(!(away || settled || onComposer));
  $effect(() => {
    if (atFoot) {
      return hold("root", "data-kit-sheet", "pane");
    }
  });
  /** The host's clip at `room`: the composer's room off its foot, or none. */
  const insetOf = (room: number) => `inset(0px 0px ${room}px 0px)`;
  /** The sheet's last ride on the ask's card as it changed height ({@link placeOnAsk}). */
  let ride: Animation | null = null;
  /** The run {@link ride} was set to the clock of: the card's outline's, or a keyboard's. */
  let rideClock: Animation | null = null;
  /** The clip's ride beside it. */
  let clipRide: Animation | null = null;
  /** How far below its top the sheet is drawn, px. */
  let drawnAt = 0;
  /** `clipped`, as last drawn. */
  let clippedAt = 0;
  /** The floor's way from one clip to another, over the sheet's way from one place to another. */
  let floorMove: { clip: [number, number]; sheet: [number, number] } | null =
    null;
  const clipTo = (room: number) => {
    clippedAt = room;
    host?.style.setProperty("clip-path", room > 0 ? insetOf(room) : "none");
  };
  /**
   * The floor moves with the sheet: stepping down onto the composer, the
   * clip rises from the screen's foot to the composer's top as the sheet
   * slides; climbing back, it falls again, by the share of its way the sheet
   * has gone in each frame it is drawn in.
   */
  function followFloor(at: number): void {
    drawnAt = at;
    if (!floorMove) {
      return;
    }
    const {
      clip: [from, to],
      sheet: [start, end],
    } = floorMove;
    const gone =
      start === end
        ? 1
        : Math.min(1, Math.max(0, (at - start) / (end - start)));
    clipTo(from + (to - from) * gone);
  }
  /** It rests at its stop. */
  function stood(): void {
    fromButton = false;
    if (floorMove) {
      clipTo(floorMove.clip[1]);
      floorMove = null;
    }
    folded = atTab;
  }
  $effect(() => {
    if (!atTab) {
      folded = false;
    }
  });
  /** Whether the sheet has taken its open stop (set below, once measured).
      Declared ahead of every effect that reads it: a sheet mounted inside a
      flush runs its pre-effects as it is created, and a read of a `let`
      declared further down would land before its declaration. */
  let placed = false;
  /** Where the sheet stood as the ask came up. */
  let beforeAsk: Stop | null = null;
  /** `asking` and `asks`, as last seen. */
  let wasAsking = false;
  let knownAsks: readonly string[] = [];
  /** The asks raised in front of the sheet since it was folded: once none of them stands it goes back, a note left under them or not. */
  let raisedAsks: readonly string[] = [];
  // By its stop, not its pixels: the ask's card has already moved the
  // heights by the time this runs. Before the sheet is placed, so it sets
  // out from where it stands.
  $effect.pre(() => {
    const up = asking;
    const standing = asks;
    untrack(() => {
      const rose = up && !wasAsking;
      const left = !up && wasAsking;
      // One more ask on a card the sheet was opened over is raised as the first is: it stands in front until it is answered.
      const news = standing.filter((id) => !knownAsks.includes(id));
      const answered =
        raisedAsks.length > 0 &&
        !raisedAsks.concat(news).some((id) => standing.includes(id));
      raisedAsks = answered ? [] : raisedAsks.concat(news);
      wasAsking = up;
      knownAsks = standing;
      if (!placed) {
        return;
      }
      if (rose || news.length > 0) {
        if (asked !== "tab") {
          beforeAsk = asked;
          asked = "tab";
        }
        return;
      }
      if (!(left || (answered && beforeAsk !== null))) {
        return;
      }
      // Opened over the card meanwhile, it stays where the person has it.
      if (asked === "tab") {
        asked = beforeAsk ?? restStop();
      }
      beforeAsk = null;
    });
  });
  /**
   * The ask's card took another height under the sheet (the next question,
   * Other's field opened, the away note over it put away): its outline eases
   * there on --ease-drawer (grown.ts), and the sheet standing on it goes with
   * it, on the outline's own clock: its length and its start, read from it,
   * since the sheet hears of it a frame or two in. A keyboard the ask's field
   * is typed in on moves the card the same way as it falls, on the
   * keyboard's clock: the composer's `--safe-bottom` transition (design.css);
   * its rise is taken at once, and so is the sheet's. Any other new
   * geometry (the window) is taken at once:
   * taken so for the card too, the sheet jumped by all the card gained or
   * gave up, and stood off its top while the outline eased. The sheet stands
   * at its new stop from the start, and the ride is drawn over that.
   */
  function placeOnAsk(sheet: HTMLElement): void {
    const from = getComputedStyle(sheet).transform;
    const clipFrom = host ? getComputedStyle(host).clipPath : "none";
    const keys = composerNode
      ?.getAnimations()
      .find(
        (each) =>
          each instanceof CSSTransition &&
          each.transitionProperty === "--safe-bottom"
      );
    const clock = keys ?? stackClock();
    endRide();
    restand(sheet, { cut: true });
    clipTo(clipped);
    // A keyboard's rise is taken in one step (platform/keyboard.svelte.ts
    // "How it gets there"): with no outline easing either, there is no
    // clock to ride, and the sheet stands where the composer already is.
    if (!clock && composerNode?.hasAttribute("data-keyboard-rise")) {
      return;
    }
    const length =
      clock?.effect?.getComputedTiming().duration ?? dur("--duration-base");
    // Another height while it rides that clock: it goes on from where it
    // stands over what is left of it. Set to its start again, it jumped ahead.
    const again = clock !== undefined && clock === rideClock;
    const timing = {
      duration: again
        ? Math.max(0, Number(length) - Number(clock.currentTime))
        : Number(length),
      easing: ease(keys ? "--ease-keyboard" : "--ease-drawer"),
    };
    // CSS can't: it goes on from where it is drawn, on the start and the length of the card's own move.
    const run = sheet.animate(
      { transform: [from, sheet.style.transform] },
      timing
    );
    // CSS can't: it cuts the page where the sheet stands, on the sheet's own clock.
    const floor = host?.animate(
      { clipPath: [clipFrom, insetOf(clipped)] },
      timing
    );
    ride = run;
    clipRide = floor ?? null;
    rideClock = clock ?? null;
    run.onfinish = () => {
      if (ride === run) {
        endRide();
      }
    };
    if (!clock || (again && hasSetOut(clock))) {
      return;
    }
    goesWith(run, clock);
    if (floor) {
      goesWith(floor, clock);
    }
  }
  /** The clock of the move the composer's stack is on, while it runs (ComposerStack `move`). */
  function stackClock(): Animation | undefined {
    const clock = composerStackOf(composerNode)?.move?.clock;
    return clock && underWay(clock) ? clock : undefined;
  }
  function endRide(): void {
    ride?.cancel();
    clipRide?.cancel();
    ride = null;
    clipRide = null;
  }
  const keysRaise = Drawer.wholeOverKeys<Stop>({
    at: () => asked,
    go: (to) => {
      asked = to;
    },
    node: () => drawer,
    whole: "full",
  });
  /** What the sheet was last placed under. */
  let stoodAt: {
    stop: Stop;
    host: number;
    room: number;
    /** The cards it stood on: whether any, and the asks among them. */
    cards: string;
  } | null = null;
  /**
   * The sheet goes to its stop: sliding where the stop is another (a tap on
   * the grabber, an ask come or gone, a preview shown again), at once where
   * the stop stayed and the geometry moved under it, however far a keyboard
   * or a window has taken it, and with the ask's card where that moved it.
   */
  $effect(() => {
    const now = {
      stop,
      host: hostHeight,
      room: composerRoom,
      cards: `${asking} ${asks.join(" ")}`,
    };
    const height = shown[stop];
    const sheet = drawer;
    const floor = clipped;
    if (!(sheet && now.host)) {
      return;
    }
    untrack(() => {
      const was = stoodAt;
      stoodAt = now;
      // A card coming onto the composer's stack or leaving it moves the
      // sheet to its tab or back on the stack's own clock, from where it
      // stands, its page drawn until the ride has landed.
      if (
        was &&
        open &&
        was.stop !== now.stop &&
        was.cards !== now.cards &&
        motionOk.current &&
        stackClock()
      ) {
        placeOnAsk(sheet);
        folded = false;
        const run = ride;
        run?.finished.then(
          () => {
            if (ride === run) {
              folded = atTab;
            }
          },
          () => undefined
        );
        return;
      }
      if (was && open && was.stop !== now.stop && !keysRaise()) {
        endRide();
        floorMove = {
          clip: [clippedAt, floor],
          sheet: [drawnAt, now.host - height],
        };
        restand(sheet);
        return;
      }
      if (
        was?.host === now.host &&
        was.room !== now.room &&
        asking &&
        atTab &&
        motionOk.current
      ) {
        placeOnAsk(sheet);
        return;
      }
      restand(sheet, { cut: true });
      clipTo(floor);
    });
  });
  /** The composer standing over this conversation, once found. */
  let composerNode = $state<HTMLElement>();
  /**
   * On a phone the open sheet covers the composer, and the composer under
   * it is inert: no finger, key or screen reader reaches it behind the
   * page (the owner: "the preview and drawer should cover the composer").
   * An ask raised on the composer is the reader's to answer, so while the
   * sheet is folded to its tab on the ask's card the composer is live; so
   * it is once the sheet closes, its draft as it was. Opened over the card,
   * at any width, the sheet covers it as it does the composer.
   */
  const covering = $derived(
    open && !!composerNode && (asking ? !atTab : covers.current)
  );
  /** What had the focus in the conversation as the sheet came over it. */
  let under: HTMLElement | null = null;
  /** `node` in the conversation the sheet stands over: its pane, the composer in it, and not the sheet. */
  const inPane = (node: Element | null): boolean =>
    !!composerNode?.closest('[data-slot="leaf"]')?.contains(node) &&
    !host?.contains(node);
  /*
   * The focus goes with what stands in front, so it is never in the composer
   * out of reach under the sheet, nor on nothing: onto the sheet as it comes
   * over the composer, whoever opened it, and, as it goes (closed, or down
   * to its tab under a question), back to what had it, else to the card or
   * the composer that stands there (ComposerStack `takeFocus`). A person who
   * has it anywhere else keeps it there.
   */
  $effect(() => {
    const node = composerNode;
    if (!(node && covering)) {
      return;
    }
    const now = document.activeElement;
    under = now instanceof HTMLElement && inPane(now) ? now : null;
    node.inert = true;
    return () => {
      node.inert = false;
      const held = document.activeElement;
      if (focusIsLoose(held) || host?.contains(held)) {
        composerStackOf(node)?.takeFocus(
          under,
          !!held?.matches(":focus-visible")
        );
      }
      under = null;
    };
  });
  $effect(() => {
    const sheet = drawer;
    if (!(covering && sheet)) {
      return;
    }
    untrack(() => {
      const now = document.activeElement;
      if (focusIsLoose(now) || inPane(now)) {
        sheet.focus({ preventScroll: true });
      }
    });
  });
  // The sheet mounts at its open stop, which is known once the composer and
  // the screen's foot have been measured: over the composer on a phone, on
  // it in a desk's narrow pane. With a card up it opens over it where the
  // person's press asked for it, and else waits on it at its tab.
  $effect.pre(() => {
    if (!placed && hostHeight) {
      placed = true;
      untrack(() => {
        ask(takePress(instanceId) || !asking ? restStop() : "tab");
      });
    }
  });
  // A preview shown again, or a task stood beside, brings a folded or
  // pulled-down sheet back to where it rests; under a card on the composer,
  // the person's own press alone does, an agent's show waiting at the tab.
  $effect(() => {
    const request = previewsStore.previewRequests[instanceId];
    const beside = besideAsked(instanceId);
    if ((request !== undefined || beside > 0) && placed) {
      untrack(() => {
        if (takePress(instanceId) || !asking) {
          ask(restStop());
        }
      });
    }
  });
  $effect(() => {
    const node = content;
    // The screen's insets are read off the host: nothing is measured before
    // it is there.
    const frame = host;
    // A sheet whose tab is off screen (`away`) measures nothing and hears
    // nothing: a split's drag resized every off-screen tab's sheet with the
    // pane, and each measured on every frame. Back on screen, it measures
    // afresh as this runs again.
    if (!(node && frame) || away) {
      return;
    }
    // Stood in another place, it is measured there.
    const paneBox = ownPane;
    // The lower stop's floor is the top of the composer standing over this
    // conversation — the tray row and the suggestion row on it — which is
    // its group's composer, drawn outside the pane; the open stop's is the
    // screen's foot it stands on. A conversation that cannot be written to
    // has none: a phone's sheet stands on the pane's own foot, the screen's,
    // and a desk's a step over it, where the composer would have stood.
    const composer = node
      .closest('[data-slot="leaf"]')
      ?.querySelector<HTMLElement>(
        ':scope > [data-slot="under-strip"] > [data-slot="composer-root"] [data-slot="lift"]'
      )?.parentElement;
    composerNode = composer ?? undefined;
    const measure = () => {
      const box = node.getBoundingClientRect();
      const offset = Number.parseFloat(
        getComputedStyle(node).getPropertyValue("--spacing-groups")
      );
      const insets = getComputedStyle(frame);
      const safeTop = paneBox
        ? paneBox.getBoundingClientRect().top
        : Number.parseFloat(insets.top);
      const safeFoot = Number.parseFloat(insets.paddingBottom);
      const paneFoot = covers.current ? safeFoot : offset;
      const drawn = composer ? drawnTop(composer) : box.bottom - paneFoot;
      asking = composerStackOf(composer)?.asking ?? false;
      asks = composerStackOf(composer)?.asks ?? [];
      // The window is the layout viewport, which a keyboard resizes where
      // the viewport says `interactive-widget=resizes-content` (app.html).
      // Resized, it reports its new height a frame before the page is laid
      // out in it, with the composer still below it: a sheet sized from
      // that frame dropped by hundreds of pixels and came back, so it keeps
      // its size until the composer stands in the window again.
      const windowHeight = document.documentElement.clientHeight;
      if (drawn <= 0 || drawn > windowHeight) {
        return;
      }
      viewportHeight = windowHeight;
      // What the sheet holds ends at the screen's foot less the home
      // indicator's room, its ground at the foot itself, and neither at a
      // keyboard's top. The composer's `--safe-bottom` is
      // what a keyboard covers while its field is typed in, eased as the
      // keyboard moves (design.css, platform/keyboard.svelte.ts): read for
      // the floor, it left the sheet as short as the keyboard made it.
      const foot = composer?.offsetParent?.getBoundingClientRect().bottom;
      const stands = composer
        ? Number.parseFloat(
            getComputedStyle(composer).getPropertyValue("--safe-bottom")
          ) || 0
        : safeFoot;
      // Where the composer comes to rest, not where its ride has it: what is
      // left of the ride is the inset it goes to less the one it has.
      const goes = composer?.hasAttribute("data-on-keyboard")
        ? softKeyboard.overlapOver(safeFoot)
        : safeFoot;
      // To the whole px: the two reads differ by a hair on each frame of it.
      const composerTop = Math.round(drawn + stands - goes);
      const floor = Math.max(
        foot === undefined ? composerTop : foot - safeFoot,
        composerTop
      );
      footRoom = safeFoot;
      hostHeight = floor + safeFoot - safeTop;
      aboveComposer = composerTop - safeTop;
      composerRoom = floor + safeFoot - composerTop;
      // The pill's place with no keyboard: a phone's sheet stands over it.
      placePill(composer, composerTop, stands - safeFoot, floor, safeTop);
    };
    // What a measure reads (an ask, the phone's line, the open prop, the
    // kept pill) is read, not watched: this effect stands for the composer
    // and the host alone, and its observers stay as they are.
    untrack(measure);
    // A resize is read in the frame after it too (frameObserver): measured
    // in the observer's callback, the sheet's new height (its host's)
    // resized the pane in it inside that delivery, at a depth the delivery
    // had passed, and the browser reported a ResizeObserver loop. What else
    // moves the composer asks for the same frame (`remeasure`).
    const observer = frameObserver(measure);
    const remeasure = () => observer.request();
    // What the composer's stack publishes (a card come or gone, the height
    // the stack lands at, whether a card stands) is read in the update that
    // changes it: the sheet sets out on the stack's own clock in the frame
    // its cards do. Heard off the page instead (an attribute, a box), it set
    // out two to five frames late, on a clock of its own.
    $effect(() => {
      const stack = composerStackOf(composer);
      track(stack?.asking, stack?.asks, stack?.reach);
      untrack(measure);
    });
    observer.observe(node);
    // The composer's top moves with its parts (a draft growing the pill)
    // and with what it shows on rows it keeps laid out whether or not they
    // show anything: a chip arriving in the tray row, the suggestions
    // filling theirs, another conversation's tray shown, a part stepping
    // aside for an ask (its `visibility` going at the end of its fade), a
    // part rising in or going (its Svelte transition, the pill's `rise`). None
    // of those changes a box's size; each is read in the frame after it. A
    // Svelte transition runs on the Web Animations API, which fires no
    // `transitionend`: its `introend` and `outroend` are the element's own,
    // never bubbling, so they are heard on their way down (`capture`). A sheet
    // that stood while the pill rose in found no part of it drawn, and stood
    // at no height for good. Each part is observed as it comes and let go
    // of as it goes (`observeChildren`).
    if (composer) {
      observer.observeChildren(composer);
    }
    const shows = new MutationObserver(remeasure);
    if (composer) {
      shows.observe(composer, {
        attributeFilter: ["class", "data-on-keyboard"],
        childList: true,
        subtree: true,
      });
      composer.addEventListener("transitionend", remeasure);
      composer.addEventListener("introend", remeasure, { capture: true });
      composer.addEventListener("outroend", remeasure, { capture: true });
    }
    // A keyboard moves the composer its field is typed in: the composer says
    // it is on one (`data-on-keyboard`, above), and each change of the
    // visual viewport is a new place for it to go, known at once, so the
    // sheet is placed for it as the keyboard sets out and not as the
    // composer's ride ends. A keyboard that resizes the layout, a rotation
    // or a resized window moves the composer through the window.
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", remeasure);
    viewport?.addEventListener("scroll", remeasure);
    window.addEventListener("resize", remeasure);
    return () => {
      observer.disconnect();
      shows.disconnect();
      composer?.removeEventListener("transitionend", remeasure);
      composer?.removeEventListener("introend", remeasure, { capture: true });
      composer?.removeEventListener("outroend", remeasure, { capture: true });
      viewport?.removeEventListener("resize", remeasure);
      viewport?.removeEventListener("scroll", remeasure);
      window.removeEventListener("resize", remeasure);
    };
  });
</script>

<!-- Held by its top, as tall as the room down to the screen's foot (its
     height; on the composer, its clip takes the composer's room off its
     foot). A height between a top and a bottom is the fixed layer's container's, which
     WebKit walks through stale sizes for frames while a keyboard resizes the
     web view (Brave): a host held that way grew to 1106px and shrank by the
     keyboard twice in one opening, throwing the sheet down and back.
     Its top (on a phone) and its foot's padding are the screen's insets, which a measure
     reads off it; the sheet, laid over its whole box, stands on neither.
     What stands below the composer is clipped, and the host is no scroll
     container: with `overflow: hidden` a page in the sheet that scrolled
     something into view (an anchor, a focused field) scrolled the host too,
     236px on a phone, throwing the sheet over the whole screen while it was
     still held at the middle stop, so its grabber and its taps no longer
     matched what was drawn. -->
<div hidden>
  <div
    data-slot="preview-sheet-host"
    class={[
      "pb-host-foot inset-x-0 z-(--layer-sheet) overflow-clip fold-flat pointer-events-none",
      ownPane ? "absolute top-0" : "fixed top-host-top",
    ]}
    data-stop={stop}
    style:height="{hostHeight}px"
    bind:this={host}
    {@attach standsThere}
  ></div>
</div>
{#if host && hostHeight}
  <!-- The kit's bottom sheet: it follows the finger 1:1 from the grabber and
       settles on the stop the finger was taking it to. The
       lowest is the one on the composer, so the page always stands at a
       usable height; the header's Close is how the preview is put away. It
       fills its host (inset 0), so it is `hosted`: the kit does not place it
       on the visible area. -->
  <Drawer.Root
    dismissible={false}
    onOpenChangeComplete={(next) => {
      if (!next) {
        settled = true;
        onclosed();
      }
    }}
    {open}
  >
    <!-- Kept mounted while closed (bits-ui's `forceMount`), so the page in
         it stays loaded while its conversation's tab is off screen. Closed,
         it is not drawn (`closed="unseen"`): at once when its tab went off
         screen (`away`), so it never stands over the tab in front; once its
         slide down is over when it was put away in front (`settled`). -->
    <Drawer.Content
      closed={away || settled ? "unseen" : undefined}
      container={host}
      data-preview-sheet
      forceMount
      handle="[data-sheet-grab]"
      hosted
      modal={false}
      onCloseAutoFocus={(event) => event.preventDefault()}
      onEscapeKeydown={(event) => {
        if (lightbox.current) {
          lightbox.close();
        } else {
          onkeyescape?.(event);
        }
        event.preventDefault();
      }}
      ondrawn={followFloor}
      onstood={stood}
      stands={() => fromButton}
      {stops}
      title={sideWords.label}
      trapFocus={false}
      bind:ref={drawer}
    >
      <!-- One surface: the ground of the card it holds (SideSurface's well,
           the page's frame), so the grabber's strip and the card under it
           read as the sheet itself. On the raised surface the card's well
           stood inside it as a second sheet the page's ground, its own
           corners rounded under the grabber (The Frame Recesses Rule: no
           card in a card). The card fills it from its top, under the
           grabber, which stands over it, and clear of the screen's side
           insets, which the host runs under. -->
      <div
        class={elevatedVariants({
          look: "pane-sheet",
          class: "safe-sides relative flex flex-1 flex-col min-h-0 px-safe",
        })}
        data-floor={onComposer ? "composer" : undefined}
        data-slot="sheet"
        {@attach land(() => share, { mode: "clip" })}
        style="--sheet-hidden: {hidden}px; --sheet-foot: {atFoot
          ? footRoom
          : 0}px"
      >
        <Drawer.Grab
          more={stop !== "full"}
          onpointerdown={endRide}
          onpress={() => {
            const rest = restStop();
            ask(stop === rest ? "full" : rest);
          }}
        />
        <div
          class="relative flex min-h-0 flex-1 flex-col data-rest:content-visibility-hidden"
          data-offscreen={resting || undefined}
          data-rest={resting || undefined}
          {@attach holdSkipped(resting)}
        >
          {@render children()}
        </div>
      </div>
    </Drawer.Content>
  </Drawer.Root>
{/if}
