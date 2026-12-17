<script lang="ts">
  import { sideWords } from "@cawco/core/words/side";
  import { Portal } from "bits-ui";
  import { type Snippet, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { Drawer as Vaul } from "vaul-svelte";
  import { holdStyle } from "#lib/components/ui/drawer/hold-style.js";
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
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { softKeyboard } from "#lib/platform/keyboard.svelte.js";
  import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { holdSkipped } from "#lib/platform/motion/rest.js";
  import { land, waiting } from "#lib/platform/motion/share.svelte.js";
  import { hold } from "#lib/platform/page-marks.js";
  import { closePeeks } from "../HoverPanel.svelte";
  import { lightbox } from "../lightbox/lightbox-state.svelte";
  import { previewsStore } from "../stores/previews.svelte";
  import { besideAsked } from "../tasks/beside.svelte";

  let {
    instanceId,
    open,
    away,
    onclosed,
    content,
    onkeyescape,
    children,
  }: {
    instanceId: string;
    open: boolean;
    /** Its conversation's tab is off screen: closed, it is hidden at once, so it never slides over the tab in front. */
    away: boolean;
    /** Closed and done sliding down (bits-ui's `onOpenChangeComplete`). */
    onclosed: () => void;
    content?: HTMLDivElement;
    /** Escape inside the sheet, past the lightbox: what it holds handles it. */
    onkeyescape?: (event: KeyboardEvent) => void;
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
   * --duration-slow on --ease-drawer) standing still at that snap: vaul's own
   * rise is skipped for that one open, so the two never move the sheet at
   * once. Opened any other way (an agent showing a preview, or an address
   * followed to one), it rises from the bottom edge on vaul's own curve.
   */
  /**
   * The composer's top as drawn: the highest of what it shows. The pill,
   * an ask's card grown out of it, the chips in the tray row, the
   * suggestions while the row holds any, the plan's ring, Caw perched on
   * the pill. Its rows are kept laid out whether they show anything or not
   * (the tray row, the suggestion row: app.css `--tray-row`,
   * `--suggest-room`), and a part steps aside for an ask by `visibility`;
   * counted by their boxes, an empty suggestion row stood the sheet 59px
   * over the delegate chips on a phone. Drawn is what has a box and paints:
   * neither `visibility: hidden` nor faded to nothing.
   */
  const PILL = ':scope > [data-slot="composer"]';
  const COMPOSER_PARTS = [
    PILL,
    '[data-slot="ask"]',
    '[data-slot="suggest"]:has([data-slot="track"])',
    '[data-slot="progress-slot"] > *',
    '[data-slot="perch"]',
  ].join(", ");
  /**
   * The sheet folded to its tab: as tall as its grabber's touch area
   * (`[data-vaul-handle-hitarea]`, below), the one part of it a finger
   * needs. An ask raised on the composer (a question, a permission) is the
   * reader's to answer, and the sheet standing over it hid it: while it is
   * up the sheet folds to its tab on the ask card's top, and
   * opens again to the height it had once the ask is gone. Opened from the
   * tab meanwhile, it stands above the card.
   */
  const TAB = "44px";
  const DRAWN = { opacityProperty: true, visibilityProperty: true };
  function drawnTop(composer: HTMLElement, parts = COMPOSER_PARTS): number {
    let top = Number.POSITIVE_INFINITY;
    for (const part of composer.querySelectorAll<HTMLElement>(parts)) {
      const box = part.getBoundingClientRect();
      if (box.height > 0 && part.checkVisibility(DRAWN)) {
        top = Math.min(top, box.top);
      }
    }
    return top;
  }
  const share = untrack(() => `preview:${instanceId}`);
  const fromButton = untrack(() => waiting(share));
  /**
   * The sheet's stops, vaul's snap points, lowest first. The host reaches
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
   * - `full`: the whole host, its floor the screen's foot.
   * - `tab`, while an ask is up (TAB, below).
   *
   * While an ask is up every stop stands on the ask's card, clipped as
   * `lower` is.
   */
  type Stop = "tab" | "lower" | "open" | "full";
  /**
   * The sheet covers the composer on a phone only (DESIGN.md's phone
   * breakpoint, 640px): in a desk's pane under the phone breakpoint a mouse writes in the
   * composer at any moment, and every stop stands on it there, opening on
   * `lower`.
   */
  const covers = new MediaQuery(PHONE_QUERY);
  let snap = $state<number | string | null>(null);
  let viewportHeight = $state(0);
  /** The host's height: from the safe area's top to the screen's foot. */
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
      ? Math.round(drawnTop(composer, PILL) + lifted)
      : composerTop;
    abovePill = Math.min(pillTop, floor) - safeTop;
    pillRoom = floor - Math.min(pillTop, floor);
    if (open && covers.current && Number.isFinite(pillTop)) {
      pillFixed = { abovePill, pillRoom, viewportHeight, width: innerWidth };
    }
  }
  /** vaul reads a px snap point with parseInt: every one is whole. */
  const px = (height: number) => `${Math.round(height)}px`;
  /** Each stop's snap point, as vaul takes it. */
  const values = $derived.by((): Record<Stop, number | string> => {
    const middle = Math.min(viewportHeight * 0.6, aboveComposer);
    const onIt = composerRoom + middle;
    const over =
      footRoom + 2 * pillRoom + Math.min(viewportHeight * 0.6, abovePill);
    return {
      tab: px(composerRoom + Number.parseFloat(TAB)),
      lower: px(onIt),
      open: Math.round(over) < Math.round(hostHeight) ? px(over) : 1,
      full: 1,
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
  let handleStartY = 0;
  let handleDragged = false;
  async function cycleSnap() {
    if (handleDragged) {
      return;
    }
    // Vaul finishes its pointer-release transaction before accepting a new snap.
    await tick();
    const rest = restStop();
    snap = stop === rest ? values.full : values[rest];
  }
  /** The stop the sheet rests at: over the composer on a phone, else on it. */
  const restStop = (): Stop => (covers.current && !asking ? "open" : "lower");
  let snapPoints = $state<(number | string)[]>([0.6, 1]);
  /** The stop each of `snapPoints` is, in order. */
  let snapStops = $state<Stop[]>([]);
  /** The stop the sheet stands at, as vaul last settled it. */
  const stop = $derived<Stop | null>(
    snap === null ? null : (snapStops[snapPoints.indexOf(snap)] ?? null)
  );
  /** An ask stands on the composer (its `.dock.asking`): the sheet is folded to its tab. */
  let asking = $state(false);
  /**
   * The sheet stands on the ask's card: `asking`, once the sheet itself
   * answers it ({@link movedForAsk}), in the update that moves it. The ask is
   * heard a few frames before the sheet sets out, its snaps worked out again
   * in between, and gone the same way: clipped by `asking`, the sheet lost
   * its lower half while it stood still.
   */
  let onAsk = $state(false);
  /** Folded to its tab, or leaving it with its next snap not set yet (`stop` is none while the snaps are worked out again). */
  const atTab = $derived(stop === "tab" || (onAsk && stop === null));
  /** The slide down to the tab is over ({@link foldLands}). */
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
    onAsk || !covers.current || stop === "lower" || stop === "tab"
  );
  /**
   * The composer's room the floor stands over: taken with the sheet's place
   * on it ({@link stand}), never as it is
   * measured. The sheet takes it some frames later, and clipped ahead of it
   * the sheet stood cut at one floor and placed over another.
   */
  let floorRoom = $state(0);
  /** How much the floor clips off the host's foot. */
  const clipped = $derived(onComposer ? floorRoom : 0);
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
    if (snap === null || atTab) {
      return hiddenWas;
    }
    const visible =
      typeof snap === "number" ? hostHeight * snap : Number.parseFloat(snap);
    hiddenWas = Math.max(0, hostHeight - visible) + clipped;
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
  /** The clip's own run, while the sheet moves between a floor and the other. */
  let clipRun: Animation | null = null;
  /** The sheet's last ride on the ask's card as it changed height ({@link placeOnAsk}). */
  let ride: Animation | null = null;
  /** The run {@link ride} was set to the clock of: the card's outline's, or a keyboard's. */
  let rideClock: Animation | null = null;
  /**
   * What moves the sheet now: vaul's slide to its snap (a CSS transition on
   * its transform), or its ride on the ask's card. Only one still running:
   * an ended one's `finished` is settled already, and waited on again
   * ({@link foldLands}) it would answer at once, for ever.
   */
  const sheetMove = (): Animation | undefined =>
    drawer
      ?.getAnimations()
      .find(
        (each) =>
          each.playState === "running" &&
          (each === ride ||
            (each instanceof CSSTransition &&
              each.transitionProperty === "transform"))
      );
  /** The sheet reached its tab: its move there ran to its end, or none runs. One cut short by another waits for that one. */
  function foldLands(): void {
    if (stop !== "tab") {
      return;
    }
    const move = sheetMove();
    if (move) {
      move.finished.then(foldLands, foldLands);
    } else {
      folded = true;
    }
  }
  $effect(() => {
    if (stop === "tab") {
      tick().then(foldLands);
    } else if (!atTab) {
      folded = false;
    }
  });
  /** `clipped`, the last time it was drawn. */
  let clippedWas: number | null = null;
  /**
   * The floor moves with the sheet: stepping down onto the composer, the
   * clip rises from the screen's foot to the composer's top as vaul slides
   * the sheet; climbing back, it falls again. vaul moves the sheet by a CSS
   * transition on its transform, and the ask's card moves it by a ride
   * ({@link placeOnAsk}), so the clip is run on that move's own clock: its
   * duration, its easing and its start, read from it. A sheet that does not
   * move (a re-place under a new geometry) changes its clip at once, and one
   * whose move is cut short (the keyboard's re-place) takes its clip's end.
   */
  $effect(() => {
    const now = clipped;
    const node = host;
    if (!node) {
      return;
    }
    const before = clippedWas;
    clippedWas = now;
    if (before === null || before === now) {
      return;
    }
    // A clip caught mid-run turns back from where it stands.
    const from = clipRun ? getComputedStyle(node).clipPath : insetOf(before);
    clipRun?.cancel();
    clipRun = null;
    /** Runs the clip with what moves the sheet; whether anything does yet. */
    const runClip = (): boolean => {
      const moving = sheetMove();
      if (!(moving && node.isConnected && clippedWas === now)) {
        return false;
      }
      const timing = moving.effect?.getTiming();
      const [first] =
        moving.effect instanceof KeyframeEffect
          ? moving.effect.getKeyframes()
          : [];
      const run = node.animate(
        [
          { clipPath: from, easing: first?.easing ?? "linear" },
          { clipPath: insetOf(now) },
        ],
        {
          duration: timing?.duration,
          delay: timing?.delay,
          easing: timing?.easing,
        }
      );
      // One clock: the clip starts when the sheet's move does, once that
      // start is known (a transition still pending has none yet).
      if (moving.startTime === null) {
        // A move cut short before it starts rejects `ready` (its cancel
        // finishes the clip below).
        moving.ready.then(
          () => {
            run.startTime = moving.startTime;
          },
          () => undefined
        );
      } else {
        run.startTime = moving.startTime;
      }
      moving.addEventListener("cancel", () => run.finish(), { once: true });
      run.addEventListener("finish", () => {
        if (clipRun === run) {
          clipRun = null;
        }
      });
      clipRun = run;
      return true;
    };
    // vaul sets its slide in this same update, as a rule: waited for, the
    // frame between drew the clip at its end over a sheet still at its start.
    if (!runClip()) {
      tick().then(runClip);
    }
  });
  /** Where the sheet stood as the ask came up. */
  let beforeAsk: Stop | null = null;
  /** A stop the ask's coming or going moves the sheet to, once the snaps hold it. */
  let moveTo: Stop | null = null;
  $effect(() => {
    const up = asking;
    untrack(() => {
      if (!placed) {
        onAsk = up;
        return;
      }
      if (up) {
        // By its stop, not its pixels: the stops are heights in pixels,
        // and the ask's card has already moved them by the time this runs.
        beforeAsk = stop ?? "open";
        moveTo = "tab";
      } else if (beforeAsk !== null) {
        moveTo = beforeAsk;
        beforeAsk = null;
      }
    });
  });
  /**
   * The ask came or went: vaul moves the sheet there on its own curve, from
   * the snaps as they now stand (it moves only to a snap it holds), and its
   * floor with it. Says whether it did.
   */
  function movedForAsk(): boolean {
    onAsk = asking;
    if (moveTo === null) {
      return false;
    }
    const to = moveTo;
    moveTo = null;
    const at = snapStops.indexOf(to);
    if (at === -1) {
      return false;
    }
    snap = snapPoints[at] ?? null;
    return true;
  }
  /**
   * The stops are heights in pixels: the one the sheet stands at keeps its
   * place under the new geometry (`open` gone, the one it became: the whole
   * host, or the composer off a phone, `onlyLower`).
   */
  function keep(
    standing: Stop | null,
    onlyLower: boolean,
    next: Record<Stop, number | string>
  ) {
    if (!standing) {
      return;
    }
    const kept = standing === "open" && onlyLower ? next.lower : next[standing];
    if (snapPoints.includes(kept)) {
      snap = kept;
    }
  }
  /**
   * The sheet stands at its snap at once, its transition held off for the
   * step: as vaul would place it there. The host's height is the one last
   * measured, and the held-off transition is committed by a read of style
   * alone: read off the host's box and the drawer's, it laid the page out
   * in the middle of whatever wrote the style (24ms of a switch to a
   * conversation, at 4x CPU, as a dialog in the sheet closed). A sheet
   * already set for that place keeps its way there, unless `cut`: the
   * transition held off cuts its slide short.
   */
  function placeAtSnap(cut = false): void {
    if (!(drawer && hostHeight && snap !== null)) {
      return;
    }
    const visibleHeight =
      typeof snap === "number" ? hostHeight * snap : Number.parseFloat(snap);
    const at = `translate3d(0px, ${hostHeight - visibleHeight}px, 0px)`;
    if (drawer.style.transform === at && !cut) {
      return;
    }
    const held = drawer.style.transition;
    drawer.style.transition = "none";
    drawer.style.transform = at;
    getComputedStyle(drawer).getPropertyValue("transition-property");
    drawer.style.transition = held;
  }
  /**
   * vaul holds the sheet at its snap by a transform written on its node,
   * and bits-ui writes the node's `style` attribute whole whenever a dialog
   * opens or closes inside the sheet (its `--bits-dialog-nested-count`):
   * the design graph's in-place drawer closing as the inspector opened
   * dropped the transform, and the sheet fell to vaul's first stop while
   * its snap still said full, its card as tall as the full stop, so the
   * inspector's Save stood under the screen's foot. A transform lost that
   * way is put back at the snap the sheet stands at.
   */
  $effect(() => {
    const node = drawer;
    if (!(node && open)) {
      return;
    }
    const held = new MutationObserver(() => {
      if (!node.style.transform) {
        placeAtSnap();
      }
    });
    held.observe(node, { attributeFilter: ["style"] });
    return () => held.disconnect();
  });
  /** The host's height and the composer's room the sheet was last placed under. */
  let stood: { host: number; room: number } | null = null;
  /** The sheet takes its place under the geometry as it now stands, its floor with it. */
  function stand(): void {
    stood = { host: hostHeight, room: composerRoom };
    floorRoom = composerRoom;
  }
  /**
   * The ask's card took another height under the sheet (the next question,
   * Other's field opened, the recap over it put away): its outline eases
   * there on --ease-drawer (grown.ts), and the sheet standing on it goes with
   * it, on the outline's own clock: its length and its start, read from it,
   * since the sheet hears of it a frame or two in. A keyboard the ask's field
   * is typed in on moves the card the same way, on the keyboard's clock: the
   * composer's `--safe-bottom` transition (design.css). Any other new
   * geometry (the window) is taken at once ({@link placeAtSnap}):
   * taken so for the card too, the sheet jumped by all the card gained or
   * gave up, and stood off its top while the outline eased.
   */
  function placeOnAsk(): void {
    const before = stood;
    stand();
    const sheet = drawer;
    const rides =
      before?.host === hostHeight &&
      before.room !== composerRoom &&
      onAsk &&
      motionOk.current;
    if (!(rides && sheet)) {
      placeAtSnap();
      return;
    }
    const keys = composerNode
      ?.getAnimations()
      .find(
        (each) =>
          each instanceof CSSTransition &&
          each.transitionProperty === "--safe-bottom"
      );
    const clock =
      keys ??
      composerNode
        ?.querySelector('[data-slot="grown-halo"]')
        ?.getAnimations({ subtree: true })
        .find((each) => each.playState === "running");
    const from = getComputedStyle(sheet).transform;
    ride?.cancel();
    // vaul slides to the new snap on its own half second: left running under
    // the ride, it was the clip's clock, and what the sheet fell back to as
    // the ride ended.
    placeAtSnap(true);
    const length =
      clock?.effect?.getComputedTiming().duration ?? dur("--duration-base");
    // Another height while it rides that clock: it goes on from where it
    // stands over what is left of it. Set to its start again, it jumped ahead.
    const again = clock !== undefined && clock === rideClock;
    const run = sheet.animate(
      { transform: [from, sheet.style.transform] },
      {
        duration: again
          ? Math.max(0, Number(length) - Number(clock.currentTime))
          : Number(length),
        easing: ease(keys ? "--ease-keyboard" : "--ease-drawer"),
      }
    );
    ride = run;
    rideClock = clock ?? null;
    if (again) {
      return;
    }
    // Its start is known once it is ready, which may be after this.
    clock?.ready.then(
      () => {
        run.startTime = clock.startTime;
      },
      () => undefined
    );
  }
  /** The stops the sheet has now, lowest first, each with its snap point. */
  function stopsNow(
    tabbed: boolean,
    phone: boolean,
    next: Record<Stop, number | string>
  ) {
    let names: Stop[] = ["lower", "full"];
    if (tabbed) {
      names = ["tab", "lower", "full"];
    } else if (phone) {
      names = ["open", "full"];
    }
    // `open` is the whole host where the room allows no more.
    return names.filter((name, at) => {
      const before = names[at - 1];
      return before === undefined || next[name] !== next[before];
    });
  }
  $effect(() => {
    const dimensions = viewportHeight + hostHeight + composerRoom + pillRoom;
    const next = values;
    const tabbed = asking;
    const phone = covers.current;
    if (dimensions) {
      tick().then(async () => {
        const standing = stop;
        const names = stopsNow(tabbed, phone, next);
        snapPoints = names.map((name) => next[name]);
        snapStops = names;
        keep(standing, !(phone || tabbed), next);
        await tick();
        if (movedForAsk()) {
          stand();
          return;
        }
        // Vaul snapshots its initial pixel offsets; geometry changes refresh
        // the current position without changing the user's chosen snap.
        // The sheet steps with the composer it stands on: vaul's half-second
        // ease, run through the stall WebKit's keyboard puts on the page,
        // painted its first frame 40 to 80px along.
        placeOnAsk();
      });
    }
  });
  /** The composer standing over this conversation, once found. */
  let composerNode = $state<HTMLElement>();
  /**
   * On a phone the open sheet covers the composer, and the composer under
   * it is inert: no finger, key or screen reader reaches it behind the
   * page (the owner: "the preview and drawer should cover the composer").
   * An ask raised on the composer is the reader's to answer, so while one
   * is up (the sheet folded to its tab on the ask's card) the composer is
   * live; so it is once the sheet closes, its draft as it was.
   */
  $effect(() => {
    const node = composerNode;
    if (!(node && open && covers.current && !asking)) {
      return;
    }
    node.inert = true;
    return () => {
      node.inert = false;
    };
  });
  // The sheet mounts at its open stop, which is known once the composer and
  // the screen's foot have been measured: over the composer on a phone, on
  // it in a desk's narrow pane.
  let placed = false;
  /** The stop the sheet mounted at. */
  let firstStop: Stop = "open";
  $effect.pre(() => {
    if (!placed && hostHeight) {
      placed = true;
      floorRoom = untrack(() => composerRoom);
      firstStop = untrack(restStop);
      snap = untrack(() => values[firstStop]);
    }
  });
  /** Where vaul starts the sheet: at its snap when it comes out of the button. */
  const initial = $derived.by(() => {
    if (!fromButton) {
      return;
    }
    const at = values[firstStop];
    const shown =
      typeof at === "number" ? hostHeight * at : Number.parseFloat(at);
    return `${hostHeight - shown}px`;
  });
  // Written on the sheet's node, never into its `style`: the host's height
  // moves it, and a rewritten style attribute dropped the transform vaul
  // writes while a finger drags the sheet (ui/drawer hold-style).
  $effect(() => {
    const node = drawer;
    if (!node) {
      return;
    }
    return holdStyle(node, { "--initial-transform": initial ?? null });
  });
  // A preview shown again, or a task stood beside, brings a folded or
  // pulled-down sheet back to where it rests.
  $effect(() => {
    const request = previewsStore.previewRequests[instanceId];
    const asked = besideAsked(instanceId);
    if ((request !== undefined || asked > 0) && placed) {
      untrack(() => {
        snap = values[restStop()];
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
      const safeTop = Number.parseFloat(insets.top);
      const safeFoot = Number.parseFloat(insets.paddingBottom);
      const paneFoot = covers.current ? safeFoot : offset;
      const drawn = composer ? drawnTop(composer) : box.bottom - paneFoot;
      asking = composer?.hasAttribute("data-asking") ?? false;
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
     Its top and its foot's padding are the screen's insets, which a measure
     reads off it; the sheet, laid over its whole box, stands on neither.
     What stands below the composer is clipped, and the host is no scroll
     container: with `overflow: hidden` a page in the sheet that scrolled
     something into view (an anchor, a focused field) scrolled the host too,
     236px on a phone, throwing the sheet over the whole screen while vaul
     still held it at the middle snap, so its grabber and its taps no longer
     matched what was drawn. -->
<Portal
  ><div
    data-slot="preview-sheet-host"
    class="fixed top-host-top pb-host-foot inset-x-0 z-(--layer-sheet) overflow-clip pointer-events-none clip-path-(--host-clip)"
    data-active-snap={stop}
    style:--host-clip={clipped > 0 ? `inset(0 0 ${clipped}px 0)` : "none"}
    style:height="{hostHeight}px"
    bind:this={host}
  ></div></Portal
>
{#if host && hostHeight}
  <!-- The kit's drawer (vaul): its content follows the finger 1:1 from the
       handle and settles on the nearest stop on vaul's own curve. The
       lowest is the one on the composer, so the page always stands at a
       usable height; the header's Close is how the preview is put away, and
       nothing behind it scales. It fills its host (inset 0), so it is
       `hosted`: the kit does not place it on the visible area. -->
  <Drawer.Root
    container={host}
    dismissible={false}
    handleOnly
    modal={false}
    noBodyStyles
    onOpenChangeComplete={(next) => {
      if (!next) {
        settled = true;
        onclosed();
      }
    }}
    {open}
    shouldScaleBackground={false}
    {snapPoints}
    bind:activeSnapPoint={snap}
  >
    <!-- Kept mounted while closed (bits-ui's `forceMount`), so the page in
         it stays loaded while its conversation's tab is off screen. Closed,
         it is not drawn (`closed="unseen"`): at once when its tab went off
         screen (`away`), so it never stands over the tab in front; once its
         slide down is over when it was put away in front (`settled`). -->
    <Drawer.Content
      closed={away || settled ? "unseen" : undefined}
      data-preview-sheet
      forceMount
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
      onOpenAutoFocus={(event) => event.preventDefault()}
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
        <Vaul.Handle
          data-preview-grab
          onclick={cycleSnap}
          onpointerdown={(event) => {
            // The finger has the sheet from here.
            ride?.finish();
            handleStartY = event.clientY;
            handleDragged = false;
          }}
          onpointermove={(event) => {
            if (Math.abs(event.clientY - handleStartY) > 8) {
              handleDragged = true;
            }
          }}
          preventCycle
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
