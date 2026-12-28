<script lang="ts">
  import {
    BROWSER_SCREEN,
    type ListedBrowser,
    type PasskeyQrFrame,
    TAKEOVER_SCALE_MOST,
    type TakeoverFocus,
    type TakeoverLayout,
    type TakeoverPage,
    type TakeoverTouchPoint,
  } from "@cawco/core/browser";
  /**
   * A browser artifact in the panel (Projects spec §5.11, "The view"): the
   * browser's stream, drawn here from the hub's socket (browser-stream.ts),
   * never a page of its own, standing under the panel's floating head as
   * any page not CawCo's own does (its layout is not ours to push down).
   * No band claims a row over it: while the browser is live, where it is
   * and who drives stand in the head after its title (BrowserAddress) on a
   * desk. The stream draws in its screen, one box its wait draws in too.
   * Take over stands in the head only while the stream is drawn here
   * (`viewing`). The local browser's line, on a machine with no container
   * runtime, stands under the stream in every layout.
   * No comments and no ink: nothing the person sees here reaches an agent
   * (§5.11, "Private").
   *
   * Watched (the agent driving), the screen is the stream's own shape:
   * contained and centred in the well on a desk; on a phone's sheet
   * (`addressAtFoot`) at the well's top at its width, where it is
   * right under it, as a phone browser frames a page.
   *
   * Taken over, the page takes the layout of the device the person holds
   * (`form`, the head's switch; a phone starts on the phone's, a desk on
   * the desktop's, on every take-over), and the hands that drive it
   * follow the layout (the takeover pitch, shape A):
   *
   * - **Phone layout on a phone**: the page laid out at the room the panel
   *   has under the head, laid out again as the phone turns, real touch (a drag scrolls and flings, a pinch zooms,
   *   a tap clicks, a finger held still selects the word under it).
   * - **Phone layout at a desk**: the phone's width (core `FORMS.phone`) at
   *   the well's height up to a phone's (`screenHeight`), at 1:1, centred in
   *   a plain card; mouse and wheel.
   * - **Desktop layout on a phone**: the desktop page drawn at a reading
   *   size, opened where its focus stands; one finger pans the picture, two
   *   scroll the page, a pinch zooms the picture, a tap clicks. An overview
   *   in the corner marks the part in view while zoomed past the whole, and
   *   Fit the page shows it whole.
   * - **Desktop layout at a desk**: contained in the well; mouse and wheel.
   *
   * The well's states: waiting (the browser waking, its image building,
   * its stream connecting), drawn as the preview's cover draws a wait, a
   * skeleton of the page to come over its live line; live (the agent
   * driving, the person watching); you have control (the person's pointer,
   * fingers, keys and paste go to the browser; on a touch screen Show
   * keyboard raises the phone's keyboard, its typing read from a field of
   * the view's own, keyboard-sink.ts); and each failure as the house's
   * region fault draws one, Caw over its headline and line, its way out
   * leading: the machine away, the browser that didn't start, the view's
   * link lost or refused, the stream that found no way here (the stream
   * relay's settings), a codec this browser can't play.
   */
  import { FORMS, screenHeight } from "@cawco/core/stage";
  import { typedAddress } from "@cawco/core/web-address";
  import { browserWords } from "@cawco/core/words/browser";
  import { commonWords } from "@cawco/core/words/common";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import {
    Alert,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { screenFrameVariants } from "#lib/components/ui/screen-frame/index.js";
  import pageBones from "#lib/components/ui/skeleton/bones/files-page.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import {
    IsCoarsePointer,
    PHONE_HELD_QUERY,
  } from "#lib/hooks/is-mobile.svelte.js";
  import { IconKeyboardLinear, IconMinimize, IconRefresh } from "#lib/icons.js";
  import { appear } from "#lib/platform/arrives.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { newId } from "#lib/platform/id.js";
  import { softKeyboard } from "#lib/platform/keyboard.svelte.js";
  import { banded, unbanded } from "#lib/platform/motion/carried.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { PAIR_LIFT } from "#lib/platform/motion/pinch.js";
  import { centreOf, type Point, scrub } from "#lib/platform/motion/scrub.js";
  import {
    coastTo,
    integrate,
    Release,
    type Sample,
    sampleAt,
  } from "#lib/platform/motion/spring.js";
  import { store, stored } from "#lib/platform/storage.js";
  import { track } from "#lib/platform/track.js";
  import MonoWell from "../connect/MonoWell.svelte";
  import FaultDetails from "../fault/FaultDetails.svelte";
  import ShowDetails from "../fault/ShowDetails.svelte";
  import { animatedCaw } from "../home/FaultCaw.svelte";
  import {
    activePasskeyQr,
    dismissPasskeyQr,
  } from "../stores/passkey-qr.svelte";
  import { placeOf } from "./address";
  import BrowserAddress from "./BrowserAddress.svelte";
  import { refusePasskeyFromPanel, startFromPanel } from "./browser-acts";
  import {
    type BrowserStream,
    cdpStream,
    nekoStream,
    type StreamState,
    streamUrl,
    type TakeoverStream,
  } from "./browser-stream";
  import CoverState from "./CoverState.svelte";
  import { SINK_PAD, sinkKeyRole, typedBetween } from "./keyboard-sink";
  import PasskeyQr from "./PasskeyQr.svelte";
  import { PasskeyHere } from "./passkey-here.svelte";

  const primary = claimPrimary();

  /** The layout a take-over's page is in: a phone's or the desktop's. */
  type Form = TakeoverLayout["form"];

  let {
    instanceId,
    artifactId,
    browser,
    machine,
    addressAtFoot = false,
    viewing = $bindable(false),
    form = $bindable<Form>("desk"),
    page: held = $bindable<TakeoverPage | null>(null),
    misread = $bindable<string | null>(null),
  }: {
    instanceId: string;
    artifactId: string;
    /** The address floats at the stream's foot (a phone's sheet, whose head has no room for it); else the head holds it. */
    addressAtFoot?: boolean;
    /** The stream is drawn here: there is a page to take over (PreviewPane's Take over). */
    viewing?: boolean;
    /** The layout the page is in while the person holds it (the head's switch); each take-over starts on the device's own. */
    form?: Form;
    /** The held page as its machine says it, for the address in the head; null while nobody holds it, or it is not known yet. */
    page?: TakeoverPage | null;
    /** Why the address typed last opened nothing, until its field is left: said beside the field, by the head's address itself on a phone on its side (BrowserAddress). */
    misread?: string | null;
    /** The browser as the hub lists it; null until its machine reported it. */
    browser: ListedBrowser | null;
    /** The session's machine: its name, and whether the hub reaches it. */
    machine: { machineId: string; name: string; online: boolean };
  } = $props();

  const detailsId = $props.id();
  /** Caw's side on the failure, px: a panel's (RegionFault's `panel` room). */
  const CAW_SIZE = 136;
  const sinkId = `${detailsId}-keys`;

  /** The name a view with none kept takes, one while it stands: a browser that keeps nothing would be given another each time it is asked. */
  const minted = newId();
  /** The view's name for itself on the hub (its `?token`): one neko session per tab and artifact, kept through a reload. */
  const viewer = $derived.by(() => {
    const storeKey = `cawco-browser-viewer:${artifactId}`;
    const kept = stored("session", storeKey);
    if (kept) {
      return kept;
    }
    store("session", storeKey, minted);
    return minted;
  });

  /** Which browser the panel shows: a sign-in's hand-back moves it to another. */
  const shownKey = $derived(browser?.key);
  const mine = $derived(!!browser?.takeover);
  const host = $derived(browser?.host ?? null);
  const live = $derived(browser?.state === "live" && machine.online);
  /**
   * What the well draws: the page's frames (a take-over on either host, the
   * local browser watched) or neko's video (the container host watched).
   */
  const source = $derived.by(() => {
    if (mine || host === "local") {
      return "frames" as const;
    }
    return host === "container" ? ("video" as const) : null;
  });

  let stream: BrowserStream | null = null;
  /** The frames' stream, which takes input: a take-over's, or the local browser's watched. */
  let frames: TakeoverStream | null = null;
  let streamState = $state<StreamState>({ kind: "connecting" });
  /** Each press of a failure's Try again opens the stream again. */
  let again = $state(0);
  let video = $state<HTMLVideoElement>();
  let canvas = $state<HTMLCanvasElement>();
  let overviewCanvas = $state<HTMLCanvasElement>();
  /** The part in view, marked on the overview. */
  let overviewMark = $state<HTMLDivElement>();
  let well = $state<HTMLDivElement>();
  let screenBox = $state<HTMLDivElement>();
  let layer = $state<HTMLDivElement>();
  /** The field the phone's keyboard types into (keyboard-sink.ts), while the person drives. */
  let sink = $state<HTMLTextAreaElement>();
  /** The sink has the focus: the phone's keyboard is up for it. */
  let sinkFocused = $state(false);
  /** What the sink held when its typing was last sent. */
  let sent = SINK_PAD;
  /** A finger, not a cursor: Show keyboard floats at the stream's foot. */
  const coarse = new IsCoarsePointer();
  /** A phone in either hold: a finger, and a screen under the phone line (core `FORMS` tablet) on one side or the other. */
  const phoneScreen = new MediaQuery(PHONE_HELD_QUERY);
  /**
   * The person holds a phone: its sheet (`addressAtFoot`), or a phone turned
   * to landscape, whose panel stands beside the conversation. A phone's
   * page fills the room it has, in either layout, and follows it as the
   * phone turns.
   */
  const handheld = $derived(addressAtFoot || phoneScreen.current);
  const onItsSide = new MediaQuery("(orientation: landscape)");
  /**
   * A phone on its side, where the room left between the head and a
   * keyboard is less than a field is tall: the field the person types into
   * needs the head's room too.
   */
  const sideways = $derived(phoneScreen.current && onItsSide.current);
  let details = $state(false);
  /** A start the hub refused, in its words. */
  let refusal = $state<string | null>(null);
  let starting = $state(false);

  /** A frame's shape before the stream says its own: a desktop screen's 16:10. */
  const SCREEN_RATIO = BROWSER_SCREEN.width / BROWSER_SCREEN.height;
  /** How far a finger may move, px, and still tap or hold rather than pan. */
  const TAP_SLOP = 8;
  /** How far two fingers move apart or together, px, before they pinch; or together, before they scroll. */
  const TWO_SLOP = 12;
  /** A finger held this long without moving is a long press, as a phone's (Android's 500 ms). */
  const HOLD_MS = 500;
  /** The desktop layout on a phone opens at this share of its size: the takeover pitch's measure, where a form's column fits the sheet and its text reads. */
  const READ_SCALE = 0.6;
  /** The desktop layout's picture zooms to this share of its size at most: twice its own. */
  // @limit external: text resizes to 200 percent without loss (WCAG 2.2 SC 1.4.4, https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html)
  const ZOOM_MOST = 2;
  /** A sheet's room changes for a while as it moves between its stops: the page is laid out again once it has stood this long, ms. Our call. */
  const LAYOUT_SETTLE_MS = 200;

  /** The well's frames, counted on its element for whoever reads the engine (the probe kit). */
  function counted(width: number, height: number) {
    if (!well) {
      return;
    }
    well.dataset.frames = String(Number(well.dataset.frames ?? 0) + 1);
    well.dataset.width = String(width);
    well.dataset.height = String(height);
    if (width > 0 && height > 0 && Math.abs(width / height - ratio) > 0.001) {
      ratio = width / height;
    }
    if (
      width > 0 &&
      height > 0 &&
      (width !== framed.w || height !== framed.h)
    ) {
      framed = { w: width, h: height };
    }
    drawOverview();
  }

  /** The stream's own shape, from its frames; a screen's 16:10 until the first. */
  let ratio = $state(SCREEN_RATIO);
  /** The page's size as its frames last drew it, CSS px. */
  let framed = $state<{ w: number; h: number }>({
    w: BROWSER_SCREEN.width,
    h: BROWSER_SCREEN.height,
  });
  /** The well's room for the screen, px: its own box less its padding. */
  let room = $state({ w: 0, h: 0, gap: 0 });
  /** The phone's foot under the screen, px: where it is and its controls. */
  let footH = $state(0);

  // Each take-over starts on the layout of the device taking over: a
  // phone, held either way, on the phone's; a desk on the desktop's.
  let formFor = 0;
  $effect(() => {
    const since = browser?.takeover?.since;
    if (since && since !== formFor) {
      formFor = since;
      form = untrack(() => (handheld ? "phone" : "desk"));
    }
  });

  /** The page's room under the head on a phone's sheet: the well less its foot. */
  const below = $derived(
    Math.max(0, room.h - (addressAtFoot && live ? room.gap + footH : 0))
  );

  /** The phone layout's page as the well has room for it, CSS px: the sheet's room on a phone, a phone's shape at a desk. */
  const phoneRoom = $derived(
    handheld
      ? { w: Math.floor(room.w), h: Math.floor(below) }
      : {
          // @limit measured: a phone's page at a desk is drawn at the phone form's own width (core stage.ts FORMS.phone), or the room when that is narrower
          w: Math.min(FORMS.phone, Math.floor(room.w)),
          h: Math.min(screenHeight(FORMS.phone), Math.floor(room.h)),
        }
  );

  /** The phone's keyboard is up for the sink while the person drives. */
  const keyboardUp = $derived(
    mine && streamState.kind === "live" && sinkFocused
  );

  /**
   * The layout sent: the device's room once it has stood still, and kept
   * while the phone's keyboard is up (the page keeps its size, and the
   * view moves to the field instead).
   */
  let laid = $state<TakeoverLayout | null>(null);
  $effect(() => {
    if (!mine) {
      laid = null;
      return;
    }
    // At a desk the desktop layout is the browser's own viewport: the page
    // stays as it was watched.
    if (form === "desk" && !handheld) {
      if (untrack(() => laid?.form) !== "desk") {
        laid = { form: "desk" };
      }
      return;
    }
    const next = roomLayout();
    if (keyboardUp || !next) {
      return;
    }
    const now = untrack(() => laid);
    // The first layout of a form goes at once; a change waits for the
    // room to stand.
    const wait = now?.form === next.form ? LAYOUT_SETTLE_MS : 0;
    const timer = setTimeout(() => {
      if (!sameLayout(now, next)) {
        laid = next;
      }
    }, wait);
    return () => clearTimeout(timer);
  });

  /**
   * The layout the room asks for: the phone layout at the room's size, or
   * on a phone the desktop layout as tall as the room is at the picture's
   * opening zoom, so the picture fills it; none while there is no room.
   */
  function roomLayout(): TakeoverLayout | null {
    if (form === "desk") {
      return below > 0
        ? { form: "desk", height: Math.floor(below / READ_SCALE) }
        : null;
    }
    const { w, h } = phoneRoom;
    if (w <= 0 || h <= 0) {
      return null;
    }
    return {
      form: "phone",
      width: w,
      height: h,
      scale: Math.min(
        TAKEOVER_SCALE_MOST,
        Math.max(1, Math.round(window.devicePixelRatio))
      ),
      landscape: w > h,
    };
  }

  /** Whether two layouts lay the page out alike. */
  function sameLayout(
    a: TakeoverLayout | null,
    b: TakeoverLayout | null
  ): boolean {
    if (a?.form === "phone" && b?.form === "phone") {
      return (
        a.width === b.width && a.height === b.height && a.scale === b.scale
      );
    }
    return a?.form === "desk" && b?.form === "desk" && a.height === b.height;
  }

  /**
   * The page the desktop layout's picture zooms, CSS px. On a phone, the
   * size its layout lays it out at, from the moment the person picks it:
   * the one sent, else the one about to be (the phone layout's frames
   * still standing would make the whole page seem a phone's, and the
   * picture would open at that page's fit, not the reading zoom). At a
   * desk, the browser's own viewport: the frames' size.
   */
  const page = $derived.by(() => {
    if (!(mine && form === "desk" && handheld)) {
      return framed;
    }
    if (laid?.form === "desk" && laid.height !== undefined) {
      return { w: BROWSER_SCREEN.width, h: laid.height };
    }
    const next = roomLayout();
    return next?.form === "desk" && next.height !== undefined
      ? { w: BROWSER_SCREEN.width, h: next.height }
      : framed;
  });

  // The layout to the daemon: first on every connection (the stream keeps it), and on each change.
  $effect(() => {
    const layout = laid;
    untrack(() => frames?.layout(layout));
  });

  /**
   * The screen: the box the stream draws in, and the one its wait draws in
   * too. Taken over in the phone layout, the page's own size; in the
   * desktop layout on a phone, the sheet's room, the page's picture moved
   * and zoomed in it; else the stream's own shape, contained in the well on
   * a desk and at its width at the well's top on a phone.
   */
  const screen = $derived.by(() => {
    if (mine && form === "phone") {
      return laid?.form === "phone"
        ? { w: laid.width, h: laid.height }
        : phoneRoom;
    }
    if (mine && handheld) {
      return { w: room.w, h: below };
    }
    const w = addressAtFoot
      ? room.w
      : Math.max(0, Math.min(room.w, room.h * ratio));
    return { w, h: w / ratio };
  });

  /** The desktop layout's picture, while the person holds it: its zoom (0, the whole page in the screen) and where it stands, px. */
  let view = $state.raw({ scale: 0, x: 0, y: 0 });
  /** The person moved the picture since the layout opened: where the page's focus stands no longer moves it. */
  let placed = false;
  /** The picture's zoom that shows the whole page across the screen. */
  const fit = $derived(screen.w > 0 ? screen.w / page.w : READ_SCALE);
  /** The picture moves and zooms: the desktop layout, held. */
  const picturing = $derived(mine && form === "desk");
  /** The zoom it is drawn at: from `fit` to {@link ZOOM_MOST}, and a little past either while the fingers hold it there or it springs back. */
  const zoom = $derived(view.scale > 0 ? view.scale : fit);
  /** The page's box: the picture's size and where it stands while it moves, else the screen. */
  const pageBox = $derived(
    picturing
      ? {
          w: page.w * zoom,
          h: page.h * zoom,
          x: view.x,
          y: view.y,
        }
      : { w: screen.w, h: screen.h, x: 0, y: 0 }
  );
  /** Zoomed past the whole page: the overview stands, and Fit the page is offered. */
  const zoomedIn = $derived(picturing && zoom > fit + 0.001);

  /** A zoom the picture rests at: no smaller than the whole page, no larger than {@link ZOOM_MOST}. */
  const restZoom = (scale: number) => Math.max(fit, Math.min(ZOOM_MOST, scale));

  /**
   * Where the picture may stand at zoom `scale`, least and most along each
   * side: on the page; and while it is pinched smaller than the whole page,
   * as far in as that leaves room, so it shrinks about the fingers.
   */
  function bounds(scale: number) {
    const side = (long: number, across: number): readonly [number, number] => [
      -Math.max(0, long * (fit - scale)),
      Math.max(0, long * scale - across),
    ];
    return { x: side(page.w, screen.w), y: side(page.h, screen.h) };
  }

  const within = (value: number, [least, most]: readonly [number, number]) =>
    Math.max(least, Math.min(most, value));

  /** The picture drawn at zoom `scale`, standing at `x`, `y`, wherever that is. */
  function drawView(scale: number, x: number, y: number) {
    if (scale !== view.scale || x !== view.x || y !== view.y) {
      view = { scale, x, y };
    }
  }

  /** The picture at zoom `scale`, standing at `x`, `y`, kept on the page. */
  function setView(scale: number, x: number, y: number) {
    const s = restZoom(scale);
    const most = bounds(s);
    drawView(s, within(x, most.x), within(y, most.y));
  }

  /** The picture where the fingers have taken it: with them on the page, and past its bounds by the house band (motion/carried). */
  function drawHeld(scale: number, hand: Point) {
    const most = bounds(scale);
    drawView(
      scale,
      banded(hand.x, most.x, screen.w),
      banded(hand.y, most.y, screen.h)
    );
  }

  /** Where the fingers are for the picture as it is drawn: `drawHeld` read backwards, so taking it past its bounds never moves it. */
  function handAt(): Point {
    const most = bounds(zoom);
    return { x: unbanded(view.x, most.x), y: unbanded(view.y, most.y) };
  }

  /** The picture's speed under the finger panning it, along each side. */
  const handX = new Release();
  const handY = new Release();
  /** The frame of the coast under way; null while the picture stands. */
  let coasting: number | null = null;

  /** The picture stops where it is drawn; whether it was moving. */
  function catchPicture(): boolean {
    if (coasting === null) {
      return false;
    }
    cancelAnimationFrame(coasting);
    coasting = null;
    return true;
  }
  $effect(() => () => {
    catchPicture();
  });

  /** Where a path from `integrate` to rest at `to` is, by the seconds since it set out. */
  const sideOf = (to: number, path: Sample[]) => (seconds: number) => ({
    at: to + sampleAt(path, seconds).x,
    done: seconds >= (path.at(-1)?.t ?? 0),
  });

  /**
   * One side of the picture let go, from `stands` at `speed` px/ms. On the
   * page, it runs as far on as that speed carries it, or to the edge, and
   * there it stops (motion/spring `coastTo`).
   * Past an edge, it springs back to it at the speed it has, unless that
   * speed carries it back onto the page by itself.
   */
  function runAlong(
    stands: number,
    speed: number,
    most: readonly [number, number]
  ) {
    const { ms, reach, to } = coastTo(stands, speed, most);
    const past = within(stands, most) !== stands;
    if (past && to !== reach) {
      return sideOf(to, integrate(stands - to, speed * 1000));
    }
    if (Math.abs(to - stands) < 1) {
      return () => ({ at: to, done: true });
    }
    const side = sideOf(to, integrate(stands - to, speed * 1000, ms));
    return (seconds: number) => {
      const { at: place, done } = side(seconds);
      return { at: past ? place : within(place, most), done };
    };
  }

  /**
   * The last finger has left the picture: it runs on at `speed` (px/ms along
   * each side) and slows to rest, held to the page's edges, and what stands
   * past its bounds springs back to them. A zoom past its own springs back
   * about `about`, client px, where the finger was. Whatever else moves the
   * picture meanwhile (Fit the page, the overview, the sheet's size) ends it.
   */
  function letGo(speed: Point, about: Point) {
    const { x, y } = view;
    const scale = restZoom(zoom);
    const most = bounds(scale);
    const rests =
      scale === zoom && within(x, most.x) === x && within(y, most.y) === y;
    if (rests && speed.x === 0 && speed.y === 0) {
      return;
    }
    if (!motionOk.current) {
      setView(zoom, x, y);
      return;
    }
    let alongX = runAlong(x, speed.x, most.x);
    let alongY = runAlong(y, speed.y, most.y);
    let zoomTo = (_: number) => ({ at: scale, done: true });
    if (scale !== zoom) {
      // One spring for all three, so the page's point under the finger keeps its place as the zoom comes back.
      const box = screenBox?.getBoundingClientRect();
      const left = about.x - (box?.left ?? 0);
      const top = about.y - (box?.top ?? 0);
      const toX = within(((x + left) * scale) / zoom - left, most.x);
      const toY = within(((y + top) * scale) / zoom - top, most.y);
      alongX = sideOf(toX, integrate(x - toX, speed.x * 1000));
      alongY = sideOf(toY, integrate(y - toY, speed.y * 1000));
      const wide = sideOf(0, integrate(page.w * (zoom - scale), 0));
      zoomTo = (seconds) => {
        const { at: off, done } = wide(seconds);
        return { at: scale + off / page.w, done };
      };
    }
    const from = performance.now();
    let drawn = view;
    const step = (frame: number) => {
      coasting = null;
      if (view !== drawn) {
        return;
      }
      const seconds = Math.max(0, frame - from) / 1000;
      const nowX = alongX(seconds);
      const nowY = alongY(seconds);
      const nowZoom = zoomTo(seconds);
      drawView(nowZoom.at, nowX.at, nowY.at);
      drawn = view;
      if (!(nowX.done && nowY.done && nowZoom.done)) {
        coasting = requestAnimationFrame(step);
      }
    };
    coasting = requestAnimationFrame(step);
  }

  // The desktop layout opens at reading size on a phone, at the page's
  // start until the daemon says where its focus stands; whole at a desk.
  $effect(() => {
    if (!picturing) {
      return;
    }
    untrack(() => {
      placed = false;
      if (handheld) {
        setView(READ_SCALE, 0, 0);
      } else {
        view = { scale: 0, x: 0, y: 0 };
      }
    });
  });

  // The picture stays on the page as the screen or the page changes (the sheet moved, the page laid out again).
  $effect(() => {
    track(screen.w, screen.h, page.w, page.h);
    if (!picturing) {
      return;
    }
    untrack(() => {
      if (view.scale > 0) {
        setView(view.scale, view.x, view.y);
      }
    });
  });

  /** Where the page's focus stands: a desktop layout opened on a phone moves to it, until the person moves it. */
  function focused(focus: TakeoverFocus) {
    if (!(picturing && handheld) || placed) {
      return;
    }
    setView(
      zoom,
      (focus.x + focus.width / 2) * zoom - screen.w / 2,
      (focus.y + focus.height / 2) * zoom - screen.h / 3
    );
  }

  /**
   * Fit the page: the whole page across the screen; and back to reading
   * size as the layout opens, at the page's start until the daemon says
   * where the page's focus stands, then centred on it.
   */
  function fitPage() {
    if (zoomedIn) {
      placed = true;
      setView(fit, 0, 0);
      return;
    }
    placed = false;
    setView(READ_SCALE, 0, 0);
    frames?.askFocus();
  }

  // The stream, while the browser is live: the page's frames (a take-over
  // on either host, the local browser watched) or neko's video (the
  // container host watched). Opened anew as the panel moves to another
  // browser: its address names the artifact, and the hub reads which
  // browser that is as the stream opens.
  $effect(() => {
    track(again, shownKey);
    const kind = source;
    const screenVideo = kind === "video" ? video : undefined;
    const screenCanvas = kind === "video" ? undefined : canvas;
    if (!(live && kind && (screenVideo || screenCanvas))) {
      return;
    }
    const events = {
      state: (next: StreamState) => {
        streamState = next;
      },
    };
    const open = (): BrowserStream | null => {
      if (screenVideo) {
        return nekoStream(
          streamUrl(instanceId, artifactId, "api", viewer),
          screenVideo,
          events
        );
      }
      if (!screenCanvas) {
        return null;
      }
      const made = cdpStream(
        streamUrl(instanceId, artifactId, "cdp", viewer),
        screenCanvas,
        events,
        counted,
        {
          focus: focused,
          page: (next) => {
            held = next;
          },
        }
      );
      made.layout(laid);
      frames = made;
      return made;
    };
    const opened = untrack(open);
    if (!opened) {
      return;
    }
    stream = opened;
    return () => {
      opened.close();
      if (stream === opened) {
        stream = null;
      }
      if (frames === opened) {
        frames = null;
        held = null;
      }
      streamState = { kind: "connecting" };
    };
  });

  // The video's frames, counted as they are presented.
  $effect(() => {
    const playing = video;
    if (!(playing && source === "video")) {
      return;
    }
    let handle = 0;
    const presented = () => {
      handle = playing.requestVideoFrameCallback((_now, frame) => {
        counted(frame.width, frame.height);
        presented();
      });
    };
    presented();
    return () => playing.cancelVideoFrameCallback(handle);
  });

  // The person opened it asleep, or failed at a start before this view: it
  // starts (§5.11, "or when the person opens it"), once per view, so a
  // failure the view shows is this start's, never one an older start left.
  let wokeFor = "";
  $effect(() => {
    const resting = browser?.state === "asleep" || browser?.state === "failed";
    if (!(browser && resting && machine.online) || wokeFor === browser.key) {
      return;
    }
    wokeFor = browser.key;
    untrack(() => start());
  });

  async function start() {
    if (!browser) {
      return;
    }
    starting = true;
    const why = await startFromPanel(browser.key, machine.machineId);
    starting = false;
    // A start that failed on its machine says so in the well, from the row.
    refusal = why && browser?.state !== "failed" ? why : null;
  }

  function tryAgain() {
    details = false;
    refusal = null;
    if (browser?.state === "failed") {
      start();
      return;
    }
    again += 1;
  }

  /** Reload page (the head's glass on a desk, the foot's on a phone): the page loaded again in the layout the person holds. */
  export function reloadPage() {
    if (driving) {
      frames?.reload();
    }
  }

  /** The page before this one (the address's Back). */
  export function goBack() {
    if (driving && held?.back) {
      frames?.back();
    }
  }

  /** The address's field left or changed: what was said of it goes. */
  export function leaveAddress() {
    misread = null;
  }

  /** A typed address opened in the held page; false, and why beside its field, when it is none a browser here opens. */
  export function goTo(typed: string): boolean {
    if (!driving) {
      return false;
    }
    const to = typedAddress(typed);
    if ("refused" in to) {
      misread = browserWords.addressRefused[to.refused];
      return false;
    }
    misread = null;
    frames?.go(to.url);
    return true;
  }

  /** What the agent asked the person to hold it for, and who can use what they sign in to: said the whole while they hold it, so the page's room never moves as they go elsewhere. */
  const asked = $derived.by(() => {
    if (!(mine && browser?.asked)) {
      return null;
    }
    const { origin, share, site } = browser.asked;
    return {
      what: browserWords.askedFor(site ?? placeOf(origin).domain, !!share),
      who: share
        ? browserWords.usedBy(
            share,
            browser.key.startsWith("project:") ? "project" : "projectless"
          )
        : null,
    };
  });

  /** A point on the page in the stream's own pixels, the picture letterboxed in its box. */
  function at(event: { clientX: number; clientY: number }) {
    const size = stream?.size();
    const box = layer?.getBoundingClientRect();
    if (!(size && box && box.width > 0 && box.height > 0)) {
      return null;
    }
    const scale = Math.min(box.width / size.width, box.height / size.height);
    const left = box.left + (box.width - size.width * scale) / 2;
    const top = box.top + (box.height - size.height * scale) / 2;
    const clamp = (value: number, most: number) =>
      Math.max(0, Math.min(Math.round(value), most));
    return {
      x: clamp((event.clientX - left) / scale, size.width),
      y: clamp((event.clientY - top) / scale, size.height),
    };
  }

  // The head offers Take over only while there is a page to take.
  $effect(() => {
    viewing = live && streamState.kind === "live";
  });

  /** Input goes to the browser only while the person holds it and the stream stands. */
  const driving = $derived(mine && streamState.kind === "live");

  /** The fingers on the page, by pointer id: where each is, client px. */
  const fingers = new Map<number, { x: number; y: number }>();
  /**
   * What the fingers are doing: forwarded as touch (the phone layout); a
   * finger held still, its word selected and a mouse button down after it;
   * on the desktop layout's picture, one finger not yet moved (a tap or a
   * hold to come, or `caught`: it stopped the picture running on, and is
   * neither), panning it (`hand`: where the finger has taken it, before
   * its bounds hold it back; `since`: when it was left alone on it by a
   * pinch), two fingers (pinching it or scrolling the page, once they have
   * moved), or two fingers done scrolling and one still down.
   */
  type Gesture =
    | { kind: "touch" }
    | { kind: "select" }
    | { kind: "wait"; caught: boolean }
    | { kind: "pan"; hand: Point; since: number | null }
    | {
        kind: "two";
        mode: "wait" | "pinch" | "scroll";
        dist: number;
        mid: Point;
        last: Point;
        /** As it was taken: the zoom it was drawn at, and the zoom and the place the fingers had it at. */
        from: { drawn: number; hand: Point; scale: number };
      }
    | { kind: "spent" };
  let gesture: Gesture | null = null;
  /** Where the one finger came down, client px: a hold or a tap is one that stayed near it. */
  let downAt = { x: 0, y: 0 };
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  /** Where the last finger came down on the screen, px from its top: the field the phone's keyboard is raised for. */
  let tappedAt = $state(0);

  // Control gone or the stream cut off mid-gesture: the lift is never heard, so the fingers are let go of here and the picture stands on its page.
  $effect(() => {
    if (driving) {
      return;
    }
    untrack(() => {
      fingers.clear();
      gesture = null;
      clearTimeout(holdTimer);
      if (view.scale > 0) {
        setView(view.scale, view.x, view.y);
      }
    });
  });

  /** The fingers, in the stream's pixels. */
  function points(): TakeoverTouchPoint[] {
    const out: TakeoverTouchPoint[] = [];
    for (const [id, client] of fingers) {
      const point = at({ clientX: client.x, clientY: client.y });
      if (point) {
        out.push({ id, ...point });
      }
    }
    return out;
  }

  /** An event's time on the epoch's clock, ms: the phone's own, which the page's fling reads. */
  const timeOf = (event: Event): number =>
    performance.timeOrigin + event.timeStamp;

  /** A finger held still for {@link HOLD_MS}: the word under it selected, and a drag from there selects on. */
  function armHold(point: { x: number; y: number }) {
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      if (
        !frames ||
        fingers.size !== 1 ||
        !(gesture?.kind === "touch" || gesture?.kind === "wait")
      ) {
        return;
      }
      gesture = { kind: "select" };
      frames.hold(point.x, point.y);
    }, HOLD_MS);
  }

  /** The person's input takes the view's focus, or keeps the sink's while the phone's keyboard is up. */
  function takeFocus() {
    // With the keyboard up the sink keeps the focus, so it stays up while
    // the person taps from field to field; what it held was typed where
    // the caret stood before.
    if (keyboardUp) {
      resetSink();
    } else {
      layer?.focus();
    }
  }

  function pointer(
    event: PointerEvent,
    phase: "down" | "move" | "up" | "cancel"
  ) {
    if (!(driving && frames)) {
      return;
    }
    if (event.pointerType === "mouse") {
      mouse(event, phase, frames);
      return;
    }
    if (phase === "down") {
      takeFocus();
      layer?.setPointerCapture(event.pointerId);
      const box = screenBox?.getBoundingClientRect();
      tappedAt = box ? event.clientY - box.top : 0;
    }
    event.preventDefault();
    if (form === "phone") {
      touch(event, phase, frames);
    } else {
      picture(event, phase, frames);
    }
  }

  /** A mouse on the page, in either layout: its moves, presses and releases. */
  function mouse(
    event: PointerEvent,
    phase: "down" | "move" | "up" | "cancel",
    to: TakeoverStream
  ) {
    const point = at(event);
    if (!point || phase === "cancel") {
      return;
    }
    if (phase === "move") {
      to.move(point.x, point.y);
      return;
    }
    if (phase === "down") {
      takeFocus();
      layer?.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    to.button(point.x, point.y, event.button, phase === "down");
  }

  /** The two fingers down: their middle and how far apart they are, client px. */
  function pair(): { mid: { x: number; y: number }; dist: number } {
    const [a, b] = [...fingers.values()];
    if (!(a && b)) {
      return { mid: { x: 0, y: 0 }, dist: 0 };
    }
    return {
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      dist: Math.hypot(a.x - b.x, a.y - b.y),
    };
  }

  /**
   * Fingers on the phone layout's page, which the surface takes whole
   * (`touch-none`, so the phone neither scrolls the panel nor pulls to
   * refresh): each sent as the page's own touch as it comes, every sample
   * of a coalesced move with its own time, so the page scrolls, flings and
   * pinches as a phone's page does. A finger held still is a long press:
   * its touch cancelled, the word under it selected and nothing activated,
   * and a drag from there carries the selection on.
   */
  function touch(
    event: PointerEvent,
    phase: "down" | "move" | "up" | "cancel",
    to: TakeoverStream
  ) {
    if (phase === "down") {
      touchDown(event, to);
    } else if (fingers.has(event.pointerId)) {
      if (phase === "move") {
        touchMove(event, to);
      } else {
        touchLift(event, phase, to);
      }
    }
  }

  function touchDown(event: PointerEvent, to: TakeoverStream) {
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (gesture?.kind === "select") {
      return;
    }
    gesture = { kind: "touch" };
    to.touch("start", points(), timeOf(event));
    clearTimeout(holdTimer);
    const point = at(event);
    if (fingers.size === 1 && point) {
      downAt = { x: event.clientX, y: event.clientY };
      armHold(point);
    }
  }

  function touchMove(event: PointerEvent, to: TakeoverStream) {
    const samples = event.getCoalescedEvents?.() ?? [];
    for (const one of samples.length > 0 ? samples : [event]) {
      fingers.set(event.pointerId, { x: one.clientX, y: one.clientY });
      if (
        Math.hypot(one.clientX - downAt.x, one.clientY - downAt.y) > TAP_SLOP
      ) {
        clearTimeout(holdTimer);
      }
      const point = gesture?.kind === "select" ? at(one) : null;
      if (point) {
        to.select(point.x, point.y);
      } else if (gesture?.kind !== "select") {
        to.touch("move", points(), timeOf(one));
      }
    }
  }

  function touchLift(
    event: PointerEvent,
    phase: "up" | "cancel",
    to: TakeoverStream
  ) {
    fingers.delete(event.pointerId);
    clearTimeout(holdTimer);
    if (gesture?.kind === "select") {
      // The selection stands as the finger lifts: nothing is pressed.
      gesture = fingers.size === 0 ? null : gesture;
      return;
    }
    if (fingers.size > 0) {
      // One finger lifted of several: the page's touch goes on with the rest.
      to.touch("move", points(), timeOf(event));
      return;
    }
    to.touch(phase === "up" ? "end" : "cancel", [], timeOf(event));
    gesture = null;
  }

  /**
   * Fingers on the desktop layout's picture, a desktop page driven by a
   * mouse: as a remote desktop's client takes them (Jump Desktop, Screens,
   * Chrome Remote Desktop), one finger pans the picture and a tap clicks
   * where it lands; two fingers scroll the page, or pinch the picture's
   * zoom, whichever they do first; a finger held still selects the word
   * under it, as on the phone layout.
   */
  function picture(
    event: PointerEvent,
    phase: "down" | "move" | "up" | "cancel",
    to: TakeoverStream
  ) {
    const before = fingers.get(event.pointerId);
    if (phase === "down") {
      pictureDown(event);
    } else if (before) {
      if (phase === "move") {
        pictureMove(event, before, to);
      } else {
        pictureLift(event, phase, to);
      }
    }
  }

  function pictureDown(event: PointerEvent) {
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const caught = catchPicture();
    const point = at(event);
    if (fingers.size === 1) {
      gesture = { kind: "wait", caught };
      downAt = { x: event.clientX, y: event.clientY };
      if (point && !caught) {
        armHold(point);
      }
      return;
    }
    if (fingers.size !== 2) {
      return;
    }
    clearTimeout(holdTimer);
    const { mid, dist } = pair();
    gesture = {
      kind: "two",
      mode: "wait",
      dist,
      mid,
      last: mid,
      from: {
        drawn: zoom,
        hand: handAt(),
        scale: unbanded(zoom, [fit, ZOOM_MOST]),
      },
    };
  }

  function pictureMove(
    event: PointerEvent,
    before: { x: number; y: number },
    to: TakeoverStream
  ) {
    const client = { x: event.clientX, y: event.clientY };
    fingers.set(event.pointerId, client);
    switch (gesture?.kind) {
      case "wait": {
        const dx = client.x - downAt.x;
        const dy = client.y - downAt.y;
        const gone = Math.hypot(dx, dy);
        if (gone > TAP_SLOP) {
          clearTimeout(holdTimer);
          placed = true;
          const taken = panFrom(event.timeStamp, null);
          gesture = taken;
          // From where the finger crossed the slop, so the picture sets out from rest.
          const past = (gone - TAP_SLOP) / gone;
          pan(taken, dx * past, dy * past, event.timeStamp);
        }
        return;
      }
      case "pan":
        pan(gesture, client.x - before.x, client.y - before.y, event.timeStamp);
        return;
      case "select": {
        const point = at(event);
        if (point) {
          to.select(point.x, point.y);
        }
        return;
      }
      case "two":
        twoFingers(gesture, to);
        return;
      // A finger forwarded as touch is the phone layout's; a pair's last
      // finger, or none, moves nothing.
      case "touch":
      case "spent":
      case undefined:
        return;
      default:
        return;
    }
  }

  /** One finger takes the picture where it is drawn; `since` is when a pinch left it there alone, else null. */
  function panFrom(now: number, since: number | null) {
    handX.clear();
    handY.clear();
    handX.push(view.x, now);
    handY.push(view.y, now);
    return { kind: "pan" as const, hand: handAt(), since };
  }

  /** The picture moved under one finger by `dx`, `dy`, client px. */
  function pan(
    { hand }: Extract<Gesture, { kind: "pan" }>,
    dx: number,
    dy: number,
    now: number
  ) {
    hand.x -= dx;
    hand.y -= dy;
    drawHeld(zoom, hand);
    handX.push(view.x, now);
    handY.push(view.y, now);
  }

  function pictureLift(
    event: PointerEvent,
    phase: "up" | "cancel",
    to: TakeoverStream
  ) {
    fingers.delete(event.pointerId);
    clearTimeout(holdTimer);
    const now = event.timeStamp;
    const was = gesture;
    if (fingers.size > 0) {
      // The finger a pinch leaves on the picture pans it on from there.
      gesture =
        fingers.size === 1 && was?.kind === "two" && was.mode === "pinch"
          ? panFrom(now, now)
          : { kind: "spent" };
      return;
    }
    gesture = null;
    const point = at(event);
    if (phase === "up" && was?.kind === "wait" && !was.caught && point) {
      to.button(point.x, point.y, 0, true);
      to.button(point.x, point.y, 0, false);
    }
    const thrown =
      phase === "up" &&
      was?.kind === "pan" &&
      (was.since === null || now - was.since > PAIR_LIFT);
    letGo(
      thrown
        ? { x: handX.velocity(now), y: handY.velocity(now) }
        : { x: 0, y: 0 },
      { x: event.clientX, y: event.clientY }
    );
  }

  /** Two fingers on the desktop layout's picture: they pinch its zoom about their middle, or scroll the page under it. */
  function twoFingers(
    two: Extract<Gesture, { kind: "two" }>,
    to: TakeoverStream
  ) {
    const { mid, dist } = pair();
    if (two.mode === "wait") {
      const spread = dist - two.dist;
      if (Math.abs(spread) > TWO_SLOP) {
        two.mode = "pinch";
        // From the spread at which the slop was crossed, so the picture sets out from its own zoom.
        two.dist += Math.sign(spread) * TWO_SLOP;
        two.mid = mid;
      } else if (Math.hypot(mid.x - two.mid.x, mid.y - two.mid.y) > TWO_SLOP) {
        two.mode = "scroll";
      } else {
        return;
      }
    }
    placed = true;
    if (two.mode === "pinch") {
      pinch(two, mid, dist);
      return;
    }
    const point = at({ clientX: mid.x, clientY: mid.y });
    if (point) {
      // The page follows the fingers: fingers up read the page further down.
      to.wheel(point.x, point.y, {
        deltaMode: 0,
        deltaX: (two.last.x - mid.x) / zoom,
        deltaY: (two.last.y - mid.y) / zoom,
      });
    }
    two.last = mid;
  }

  /** The picture zoomed by the fingers' spread, the page's point under their middle as the pinch began kept under their middle. */
  function pinch(
    two: Extract<Gesture, { kind: "two" }>,
    mid: { x: number; y: number },
    dist: number
  ) {
    const box = screenBox?.getBoundingClientRect();
    if (!(box && two.dist > 0)) {
      return;
    }
    const hand = (two.from.scale * dist) / two.dist;
    const scale = banded(hand, [fit, ZOOM_MOST], hand < fit ? fit : ZOOM_MOST);
    const grown = scale / two.from.drawn;
    drawHeld(scale, {
      x: (two.from.hand.x + two.mid.x - box.left) * grown - (mid.x - box.left),
      y: (two.from.hand.y + two.mid.y - box.top) * grown - (mid.y - box.top),
    });
  }

  function wheel(event: WheelEvent) {
    if (!(driving && frames)) {
      return;
    }
    const point = at(event);
    if (point) {
      event.preventDefault();
      frames.wheel(point.x, point.y, event);
    }
  }

  function key(event: KeyboardEvent, down: boolean) {
    if (!(driving && frames)) {
      return;
    }
    // Every key is the browser's while the person drives it: none reaches
    // the pane's or the app's shortcuts. Ctrl+V stays the browser's own, so
    // its paste event carries the person's text.
    event.stopPropagation();
    const pasting =
      (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v";
    if (!pasting) {
      event.preventDefault();
    }
    frames.key(event, down);
  }

  function paste(event: ClipboardEvent) {
    if (!(driving && frames)) {
      return;
    }
    const text = event.clipboardData?.getData("text/plain") ?? "";
    event.preventDefault();
    if (text) {
      frames.paste(text);
    }
  }

  /** The sink as it stands with nothing typed, its caret at its end. */
  function resetSink() {
    if (!sink) {
      return;
    }
    sink.value = SINK_PAD;
    sent = SINK_PAD;
    sink.setSelectionRange(SINK_PAD.length, SINK_PAD.length);
  }

  /**
   * Show keyboard, inside the person's tap: the sink focused there, where a
   * phone raises its keyboard for it. Without a scroll: the sink stands at
   * the well's top, in view. A phone on its side scrolls to it as to any
   * field: it stands where the person last tapped (`sinkAt`), so the head
   * goes off the top and that place takes its room.
   */
  function toggleKeyboard() {
    if (keyboardUp) {
      sink?.blur();
      return;
    }
    resetSink();
    sink?.focus({ preventScroll: !sideways });
  }

  /**
   * The part of the page's room a person sees while the phone's keyboard is
   * up, px from the room's top. The keyboard shrinks the room where the
   * platform makes it one, and covers its foot where it doesn't (an iPhone:
   * platform/keyboard.svelte.ts), its form bar included.
   */
  const seen = $derived.by(() => {
    const { foot, inset, up } = softKeyboard;
    // `inset` too: a page the platform panned stands elsewhere over the same foot.
    track(inset);
    if (!(keyboardUp && up && well)) {
      return { top: 0, foot: below };
    }
    const { top } = well.getBoundingClientRect();
    return { top: Math.max(0, -top), foot: Math.min(below, foot - top) };
  });

  /**
   * While the phone's keyboard is up the page keeps its size and moves up
   * under the head, so where the person last tapped (the field the keyboard
   * is for) stands in the middle of what they see, px: never past its own
   * foot.
   */
  const keyboardShift = $derived(
    keyboardUp && handheld
      ? Math.max(
          0,
          Math.min(screen.h - seen.foot, tappedAt - (seen.top + seen.foot) / 2)
        )
      : 0
  );

  /** Where the sink stands, px from the well's top: where the person last tapped on a phone on its side, which scrolls to it. */
  const sinkAt = $derived(sideways ? Math.max(0, tappedAt - keyboardShift) : 0);

  /** The keyboard changed the sink: the change typed into the browser. */
  function sinkInput(event: Event) {
    if (!(driving && frames && sink)) {
      return;
    }
    const now = sink.value;
    const typed = typedBetween(sent, now);
    sent = now;
    if (typed.back > 0 || typed.text) {
      frames.type(typed);
    }
    // A composition's field is the IME's until it ends.
    if (event instanceof InputEvent && event.isComposing) {
      return;
    }
    const caret = now.length;
    if (!now.startsWith(SINK_PAD)) {
      resetSink();
    } else if (sink.selectionStart !== caret || sink.selectionEnd !== caret) {
      sink.setSelectionRange(caret, caret);
    }
  }

  /** Enter that would break the sink's line, when no key press said so first: typed as Enter. */
  function sinkBeforeInput(event: InputEvent) {
    if (!(driving && frames)) {
      return;
    }
    const breaks =
      event.inputType === "insertLineBreak" ||
      event.inputType === "insertParagraph";
    // One that can't be cancelled reaches the sink, and its input types it.
    if (breaks && event.cancelable) {
      event.preventDefault();
      frames.type({ back: 0, text: "\n" });
    }
  }

  /** A key in the sink: the sink takes what edits it, the browser the rest (keyboard-sink.ts `sinkKeyRole`). */
  function sinkKey(event: KeyboardEvent, down: boolean) {
    if (!(driving && frames)) {
      return;
    }
    event.stopPropagation();
    const role = sinkKeyRole(event);
    if (role === "field") {
      return;
    }
    if (role === "enter") {
      event.preventDefault();
      if (down) {
        frames.type({ back: 0, text: "\n" });
      }
      return;
    }
    key(event, down);
  }

  /**
   * The overview of the desktop layout's picture: the whole page in small,
   * drawn from each frame as it lands, the part in view marked over it.
   */
  function drawOverview() {
    const small = overviewCanvas;
    if (!(small && canvas && canvas.width > 0 && zoomedIn)) {
      return;
    }
    const width = small.clientWidth * window.devicePixelRatio;
    const height = small.clientHeight * window.devicePixelRatio;
    if (small.width !== width || small.height !== height) {
      small.width = width;
      small.height = height;
    }
    small.getContext("2d")?.drawImage(canvas, 0, 0, width, height);
  }

  // The overview drawn as it stands up, from the frame already drawn.
  $effect(() => {
    if (overviewCanvas && zoomedIn) {
      untrack(drawOverview);
    }
  });

  /**
   * The overview under a pointer: the marked part drags from wherever on it
   * it is taken; a press beside it centres it there.
   */
  const overviewScrub = scrub({
    take: (event) => {
      const map = overviewCanvas;
      const mark = overviewMark?.getBoundingClientRect();
      if (!(map && mark && overviewMark)) {
        return null;
      }
      const was = { placed, view };
      const onMark =
        event.clientX >= mark.left &&
        event.clientX <= mark.right &&
        event.clientY >= mark.top &&
        event.clientY <= mark.bottom;
      return {
        from: onMark ? centreOf(overviewMark) : undefined,
        move: ({ x, y }) => {
          const box = map.getBoundingClientRect();
          placed = true;
          setView(
            zoom,
            ((x - box.left) / Math.max(1, box.width)) * pageBox.w -
              screen.w / 2,
            ((y - box.top) / Math.max(1, box.height)) * pageBox.h - screen.h / 2
          );
        },
        lift: () => undefined,
        cancel: () => {
          ({ placed, view } = was);
        },
      };
    },
  });

  /** An arrow key on the overview: the view moved a quarter of the screen that way. */
  function overviewKey(event: KeyboardEvent) {
    const step = { x: screen.w / 4, y: screen.h / 4 };
    const by: Record<string, { x: number; y: number }> = {
      ArrowLeft: { x: -step.x, y: 0 },
      ArrowRight: { x: step.x, y: 0 },
      ArrowUp: { x: 0, y: -step.y },
      ArrowDown: { x: 0, y: step.y },
    };
    const move = by[event.key];
    if (!move) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    placed = true;
    setView(zoom, view.x + move.x, view.y + move.y);
  }

  /** What the well says when it shows no stream: a wait, or a failure with its way out. */
  const shown = $derived.by(
    ():
      | { kind: "wait"; line: string }
      | {
          kind: "fail";
          title: string;
          line: string;
          /** What the person runs on the machine to put it right, under the line that says so. */
          command?: string;
          details?: string;
          relay?: boolean;
          again: boolean;
        }
      | null => {
      if (!machine.online) {
        return {
          kind: "fail",
          title: browserWords.awayTitle(machine.name),
          line: browserWords.awayLine(machine.name),
          again: false,
        };
      }
      // While this view's own start runs, it is starting, whatever an older start left.
      if (browser?.state === "failed" && !starting) {
        const { next } = browser;
        return {
          kind: "fail",
          title: browser.handBackGaveUp
            ? browserWords.stoppedTitle
            : browserWords.failedTitle,
          line: browser.handBackGaveUp
            ? browserWords.stoppedLine(machine.name)
            : (next?.words ?? browserWords.failedLine(machine.name)),
          ...(next?.command ? { command: next.command } : {}),
          ...(browser.why ? { details: browser.why } : {}),
          again: true,
        };
      }
      if (!live) {
        const progress = browser?.progress;
        return {
          kind: "wait",
          line: progress
            ? browserWords.progress(progress)
            : browserWords.starting,
        };
      }
      switch (streamState.kind) {
        case "connecting":
          return { kind: "wait", line: browserWords.connecting };
        case "lost":
          return {
            kind: "fail",
            title: browserWords.lostTitle,
            line: streamState.over
              ? browserWords.lostOverLine
              : browserWords.lostLine,
            details: streamState.why,
            again: true,
          };
        case "refused":
          return {
            kind: "fail",
            title: browserWords.refusedTitle,
            line: streamState.why,
            again: true,
          };
        case "no-stream":
          return {
            kind: "fail",
            title: browserWords.noStreamTitle,
            line: browserWords.noStreamLine(machine.name),
            relay: true,
            again: true,
          };
        case "no-codec":
          return {
            kind: "fail",
            title: browserWords.noCodecTitle,
            line: browserWords.noCodecLine(streamState.codec),
            again: false,
          };
        case "live":
          return null;
        default:
          return null;
      }
    }
  );

  /** The last failure it said: what draws it is read as it fades out too, when the view already says none. */
  let lastFail: Extract<typeof shown, { kind: "fail" }> | undefined;
  const failed = $derived.by(() => {
    lastFail = shown?.kind === "fail" ? shown : lastFail;
    return lastFail;
  });

  /** The active passkey QR for this browser, while the person holds it. */
  const passkeyQr = $derived(mine ? activePasskeyQr(browser?.key) : null);

  /** What would let a passkey be used here, while the person holds a browser that can't hand them one. */
  const noPasskeys = $derived.by(() => {
    const fault = mine ? browser?.noPasskeys : undefined;
    if (!(fault && browser)) {
      return null;
    }
    return browser.host === "container"
      ? browserWords.noPasskeys.contained
      : browserWords.noPasskeys[fault](machine.name);
  });

  /** This computer's passkeys, as another way to answer it. */
  const passkeyHere = new PasskeyHere(() => passkeyQr);

  /** The card goes at the press; one its machine could not end is said, since the page still waits. */
  async function closePasskey(qr: PasskeyQrFrame) {
    dismissPasskeyQr(qr.key);
    refusal = await refusePasskeyFromPanel(qr.key, qr.machineId);
  }
</script>

<!-- Show keyboard, a bare symbol in a glass: held off the focus, so a press
     that hides the keyboard doesn't first take the focus from the sink
     (noVNC's keepVirtualKeyboard). -->
{#snippet keyboardKey()}
  <BarItem
    icon={IconKeyboardLinear}
    label={keyboardUp ? browserWords.hideKeyboard : browserWords.showKeyboard}
    onclick={toggleKeyboard}
    pressed={keyboardUp}
    props={{
      "aria-controls": sinkId,
      "data-slot": "browser-keyboard",
      onmousedown: (event: MouseEvent) => event.preventDefault(),
    }}
  />
{/snippet}

<!-- Why a typed address opened nothing, beside its field: over the page
     under the head on a desk, right above the address on a phone's sheet. -->
{#snippet misreadHere(why: string)}
  <Alert data-slot="browser-misread" variant="destructive">
    <AlertTitle><span class="text-pretty wrap-anywhere">{why}</span></AlertTitle
    >
  </Alert>
{/snippet}

<section
  aria-label={browserWords.view}
  class="absolute inset-0 flex flex-col min-h-0 pt-side-room"
  data-browser-host={host ?? undefined}
  data-browser-mine={mine || undefined}
  data-slot="browser-view"
>
  <!-- The well: the screen contained in it on a desk, centred; on a
       phone's sheet the screen at its top, at its width, with where it is
       and its controls right under it. Taken over, `data-form` is the
       layout the page is in: at a desk the phone's page stands in a card
       with room round it, its shadow one the room holds whole (the well
       clips what it holds). -->
  <div
    bind:this={well}
    class="relative grid flex-1 min-h-0 place-items-center overflow-hidden fold-flat data-framed:content-start data-framed:justify-items-start data-framed:gap-items data-framed:pb-safe-foot not-data-framed:not-data-fill:data-[form=phone]:p-inset"
    data-form={mine ? form : undefined}
    data-fill={handheld || undefined}
    data-framed={addressAtFoot || undefined}
    data-slot="browser-well"
    data-stream={source ?? undefined}
    data-stream-state={live ? streamState.kind : (browser?.state ?? "unknown")}
    {@attach frameSize(
      (node: HTMLElement) => {
        const style = getComputedStyle(node);
        const px = (value: string) => Number.parseFloat(value) || 0;
        return {
          w:
            node.clientWidth -
            px(style.paddingInlineStart) -
            px(style.paddingInlineEnd),
          h:
            node.clientHeight -
            px(style.paddingBlockStart) -
            px(style.paddingBlockEnd),
          gap: px(style.rowGap),
        };
      },
      (value) => {
        room = value;
      }
    )}
  >
    <!-- The screen: the box the page draws in. The phone layout's page at a
         desk is a plain card (the takeover pitch's frame); on a phone's
         sheet every screen runs to the sheet's edges, in no frame. While the phone's
         keyboard is up the page moves up under the head, so the field the
         person tapped stands over the keyboard. -->
    <div
      bind:this={screenBox}
      class={[
        "relative h-(--screen-h) w-(--screen-w) translate-y-(--keyboard-shift) overflow-hidden fold-flat",
        !(addressAtFoot || handheld) &&
          mine &&
          form === "phone" &&
          screenFrameVariants({ float: true }),
      ]}
      data-slot="browser-screen"
      style:--keyboard-shift="{-keyboardShift}px"
      style:--screen-h="{screen.h}px"
      style:--screen-w="{screen.w}px"
    >
      <!-- The page's picture: the screen's own box, or the desktop layout's
           picture at its zoom, moved under the person's fingers. While the
           stream waits (connecting again as control changes hands) the
           last picture leaves as the wait comes in, so the wait's line
           never stands over a page that is no longer there. -->
      <div
        class="absolute start-0 top-0 h-(--page-h) w-(--page-w) translate-x-(--page-x) translate-y-(--page-y) data-waiting:animate-fade-out data-waiting:anim-delay-loop"
        data-slot="browser-page"
        data-waiting={shown?.kind === "wait" || undefined}
        style:--page-h="{pageBox.h}px"
        style:--page-w="{pageBox.w}px"
        style:--page-x="{-pageBox.x}px"
        style:--page-y="{-pageBox.y}px"
      >
        {#if source === "video"}
          <video
            bind:this={video}
            class="absolute inset-0 size-full object-contain pointer-events-none"
            data-slot="browser-video"
            disablepictureinpicture
            muted
            playsinline
          ></video>
        {:else if source === "frames"}
          <canvas
            bind:this={canvas}
            class="absolute inset-0 size-full object-contain pointer-events-none"
            data-slot="browser-frames"
          ></canvas>
        {/if}
        <!-- The person's input while they hold the browser; the agent's page is only watched otherwise. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -- the remote browser is one application widget (WAI-ARIA `application`): it takes the focus, every key, the pointer and paste while the person drives it. -->
        <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: the remote browser is one application widget, its keys, pointer and paste the person's while they drive it. -->
        <div
          bind:this={layer}
          aria-label={browserWords.view}
          class="absolute inset-0 outline-none data-driving:cursor-default data-driving:touch-none data-driving:select-none data-driving:touch-callout-none"
          data-driving={driving || undefined}
          data-slot="browser-input"
          oncontextmenu={(event) => {
            if (driving) {
              event.preventDefault();
            }
          }}
          onkeydown={(event) => key(event, true)}
          onkeyup={(event) => key(event, false)}
          onmousedown={(event) => {
            if (keyboardUp) {
              event.preventDefault();
            }
          }}
          onpaste={paste}
          onpointercancel={(event) => pointer(event, "cancel")}
          onpointerdown={(event) => pointer(event, "down")}
          onpointermove={(event) => pointer(event, "move")}
          onpointerup={(event) => pointer(event, "up")}
          {@attach (node) => {
            // Not passive: a wheel the browser takes doesn't scroll the panel.
            node.addEventListener("wheel", wheel, { passive: false });
            return () => node.removeEventListener("wheel", wheel);
          }}
          role="application"
          tabindex={driving ? 0 : -1}
        ></div>
      </div>
      {#if shown?.kind === "wait"}
        <!-- A wait as the preview's cover draws one (The Real Wait Rule),
             in the very box the stream will take: unseen for the grace,
             then the screen to come as its bones, the live mark and what
             it waits on in its middle, where the eye already is. -->
        <div
          class="absolute inset-0 grid place-items-center animate-fade-in anim-delay-loop"
          data-slot="browser-wait"
          role="status"
        >
          <div class="absolute inset-0">
            <SkeletonOf
              label={waitWords.page}
              bones={pageBones}
              fill
              loading
              place="files:browser-wait"
            />
          </div>
          <div class="relative px-inset">
            <CoverState waiting={{ line: shown.line }} />
          </div>
        </div>
      {/if}
      {#if zoomedIn}
        <!-- The whole page in small over the picture's corner, the part in
             view marked: a button that moves the view, to where it is
             pressed, or a step at a time by the arrow keys. -->
        <button
          {@attach overviewScrub}
          aria-label={browserWords.overview}
          class={elevatedVariants({
            look: "panel",
            class:
              "absolute end-inset top-inset z-1 aspect-(--page-ratio) w-22 overflow-hidden fold-flat rounded-xs edge-ink-tx-2 p-0",
          })}
          data-slot="browser-overview"
          onkeydown={overviewKey}
          style:--page-ratio={page.w / page.h}
          type="button"
        >
          <canvas bind:this={overviewCanvas} class="absolute inset-0 size-full"
          ></canvas>
          <div
            bind:this={overviewMark}
            class="absolute start-(--view-x) top-(--view-y) h-(--view-h) w-(--view-w) rounded-xs border-2 border-accent"
            style:--view-h="{Math.min(
              /* @limit external: a percentage runs from 0 to 100 */ 100,
              (screen.h / pageBox.h) * 100
            )}%"
            style:--view-w="{Math.min(
              /* @limit external: a percentage runs from 0 to 100 */ 100,
              (screen.w / pageBox.w) * 100
            )}%"
            style:--view-x="{(pageBox.x / pageBox.w) * 100}%"
            style:--view-y="{(pageBox.y / pageBox.h) * 100}%"
          ></div>
        </button>
      {/if}
      {#if driving && coarse.current && !addressAtFoot}
        <!-- On a desk's screen under a finger, Show keyboard floats at the
             screen's trailing foot. -->
        <div
          data-safe-bottom
          class="absolute end-inset bottom-inset z-1 flex pb-safe-bottom"
        >
          <BarGlass form="group">
            {@render keyboardKey()}
          </BarGlass>
        </div>
      {/if}
    </div>
    {#if addressAtFoot && live}
      <!-- Under the page, where a phone browser keeps it: where it is, and
           while the person drives its controls: Fit the page on the
           desktop layout, Reload page, and Show keyboard. -->
      <div
        class="relative flex w-(--screen-w) min-w-0 items-center gap-items px-inset"
        data-slot="browser-foot"
        style:--screen-w="{screen.w}px"
        {@attach frameSize(
          (node: HTMLElement) => node.offsetHeight,
          (value) => {
            footH = value;
          }
        )}
      >
        {#if misread}
          <div class="absolute inset-x-0 bottom-full z-1 p-inset">
            {@render misreadHere(misread)}
          </div>
        {/if}
        <div class={["flex min-w-0 flex-1", mine && "*:flex-1"]}>
          <BrowserAddress
            connecting={streamState.kind !== "live"}
            {mine}
            onback={goBack}
            ongo={goTo}
            onleave={leaveAddress}
            origin={browser?.origin ?? null}
            page={held}
          />
        </div>
        {#if driving}
          <BarGlass form="group">
            {#if picturing}
              <BarItem
                icon={IconMinimize}
                label={browserWords.fitPage}
                onclick={fitPage}
                pressed={!zoomedIn}
                props={{ "data-slot": "browser-fit" }}
              />
            {/if}
            <BarItem
              icon={IconRefresh}
              label={browserWords.reloadPage}
              onclick={reloadPage}
              props={{ "data-slot": "browser-reload" }}
            />
            {#if coarse.current}
              {@render keyboardKey()}
            {/if}
          </BarGlass>
        {/if}
      </div>
    {/if}
    {#if driving}
      <!-- The phone's keyboard types here (keyboard-sink.ts): out of sight
           at the well's top (`sinkAt`), focused by Show keyboard. Autocorrect stays the
           person's; capitals are theirs to type, as on a desk. -->
      <textarea
        bind:this={sink}
        aria-label={browserWords.keyboardField}
        autocapitalize="off"
        autocomplete="off"
        class="absolute top-(--sink-at) left-0 size-px p-0 border-0 opacity-0 resize-none overflow-hidden pointer-events-none text-input-floor"
        data-slot="browser-keys"
        id={sinkId}
        onbeforeinput={sinkBeforeInput}
        onblur={() => {
          sinkFocused = false;
        }}
        onfocus={() => {
          sinkFocused = true;
        }}
        oninput={sinkInput}
        onkeydown={(event) => sinkKey(event, true)}
        onkeyup={(event) => sinkKey(event, false)}
        onpaste={paste}
        style:--sink-at="{sinkAt}px"
        tabindex="-1"
        value={SINK_PAD}
        {@attach () => () => {
          // Gone with the person's control: a focused field removed sends no blur.
          sinkFocused = false;
        }}></textarea>
    {/if}
    {#if misread && !handheld}
      <div class="absolute inset-x-0 top-0 z-1 p-inset">
        {@render misreadHere(misread)}
      </div>
    {/if}
    {#if refusal}
      <div
        class="absolute inset-x-0 bottom-0 p-inset pb-safe-inset"
        data-safe-bottom
        data-slot="browser-refusal"
      >
        <Alert variant="destructive">
          <AlertTitle
            ><span class="text-pretty wrap-anywhere">{refusal}</span
            ></AlertTitle
          >
        </Alert>
      </div>
    {/if}
    {#if passkeyQr && browser?.key}
      <!-- A passkey QR from the browser's page: a card over the stream for
           the person to scan with their phone. -->
      <PasskeyQr
        frame={passkeyQr}
        browserKey={browser.key}
        here={passkeyHere.offer}
        onclose={() => closePasskey(passkeyQr)}
      />
    {/if}
  </div>
  <!-- A failure is the panel's own words, not the browser's page: it runs
       to the card's top under the head and takes its room on its scroller,
       as the panel's other failures do. -->
  {#if shown?.kind === "fail" && failed}
    <!-- A failure as the house's region fault draws one (RegionFault): Caw
         on the axis, the largest thing, over one headline and one line;
         under them the one way out leads on the coral, the others quiet
         under it, Show details last. It runs to the card's top under the
         head and takes its room on its own scroller. -->
    <div
      class="absolute inset-0 z-1 grid place-items-center overflow-y-auto px-inset pt-side-room fold-room-inset ground-here"
      data-slot="browser-down"
      role="alert"
      transition:appear
    >
      <div class="flex w-full max-w-95 min-w-0 flex-col items-center">
        <div class="mb-groups flex-none" data-slot="browser-down-caw">
          {@render animatedCaw({ again: false, head: false, size: CAW_SIZE })}
        </div>
        <h2 class="m-0 text-center text-balance text-tx type-title">
          {failed.title}
        </h2>
        <p
          class="m-0 mt-inside text-center text-pretty text-tx-2 type-body wrap-anywhere"
        >
          {failed.line}
        </p>
        {#if failed.command}
          <div class="mt-items w-full min-w-0">
            <MonoWell
              copy={failed.command}
              copyLabel={commonWords.copyCommand}
              label={failed.line}
              lines={[failed.command]}
              whole
            />
          </div>
        {/if}
        <div class="mt-groups flex flex-col items-center gap-items">
          {#if failed.again}
            <TryAgain
              said={failed.line}
              {primary}
              data-lead
              icon={IconRefresh}
              onclick={tryAgain}
              pending={starting}
              pendingLabel={browserWords.tryingAgain}
            />
          {/if}
          {#if failed.relay}
            <Button
              href="/config/browsers"
              label={browserWords.relaySettings}
              pad="none"
              primary={failed.again ? undefined : primary}
              variant={failed.again ? "link" : "neutral"}
            />
          {/if}
          {#if failed.details}
            <ShowDetails controls={detailsId} bind:shown={details} />
          {/if}
        </div>
        {#if failed.details && details}
          <div class="mt-items w-full min-w-0">
            <FaultDetails details={failed.details} id={detailsId} />
          </div>
        {/if}
      </div>
    </div>
  {/if}
  {#if noPasskeys}
    <div class="flex-none px-inset pt-items" data-slot="browser-no-passkeys">
      <Alert variant="warning">
        <AlertTitle>{browserWords.noPasskeysTitle}</AlertTitle>
        <AlertDescription>{noPasskeys}</AlertDescription>
      </Alert>
    </div>
  {/if}
  {#if asked}
    <!-- Under the page, never over it: the site the person took it over for
         stays said wherever they have gone since. -->
    <p
      class="m-0 flex flex-none flex-wrap gap-x-items px-inset py-items type-meta"
      data-slot="browser-asked"
    >
      <span class="font-medium text-tx wrap-anywhere">{asked.what}</span>
      {#if asked.who}<span class="text-tx-2 text-pretty">{asked.who}</span>{/if}
    </p>
  {/if}
  {#if host === "local"}
    <!-- Content under the stream, never a band over it: why this machine
         shows one page at a time. -->
    <p
      class="m-0 flex-none px-inset py-items text-tx-2 type-meta text-pretty"
      data-slot="browser-local"
    >
      {browserWords.localLine}
    </p>
  {/if}
</section>
