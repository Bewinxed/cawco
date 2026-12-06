/**
 * A distortion wave over a live element, as a Svelte attachment.
 *
 * Ported from Distortion Waves by Jakub Antalik (MIT, Copyright (c) 2026
 * Jakub Antalik; the licence is packages/distortion-waves/LICENSE): its
 * `controller.ts` at github.com/Jakubantalik/Libraries.dev commit
 * a1b5bde2fb00fcecc4143f0f1d516f3bb5e5759a, over its renderer, model and
 * capture, which @cawco/distortion-waves holds unchanged.
 *
 * The wave runs over one view: it leaves an edge, bends a picture of the
 * element as it crosses, colours its rim, and leaves the element as it was.
 * The attachment reads `settings` in an effect and runs the wave when `out`
 * changes; what follows the wave (the dim behind its front) reads `mode`,
 * `reach` and `covered`, which are runes. Its reduced-motion answer is the
 * house's `motionOk`, and a size change is heard through `frameObserver`. A
 * run takes a fresh picture as it starts, and gives the WebGL context back
 * as it ends, so nothing is held between disconnects.
 *
 * Its renderer, model and capture load only when the first wave goes out
 * (`import()`), so a page that never loses its connection never fetches
 * them.
 */
import { LET_GO } from "@cawco/core/let-go";
import type {
  DotBuffer,
  Front,
  Particle,
  Rect,
  RGB,
  Spot,
  WaveRenderer,
  WaveStyle,
} from "@cawco/distortion-waves";
import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { motionOk } from "#lib/platform/motion/curves.svelte.js";

type Lib = typeof import("@cawco/distortion-waves");

/** The wave's numbers a caller may set, over the vertical wave's own. */
export type WaveNumbers = Partial<
  Omit<WaveStyle, "type" | "palette" | "cornerRadius">
>;

export interface WaveSettings {
  /** Milliseconds back. */
  backMs: number;
  /** The edge it leaves from. */
  from: "top" | "bottom";
  /**
   * Its numbers on a dark page, over `numbers`: what the wave brightens
   * stands out far more on a dark ground than on a light one.
   */
  night?: WaveNumbers;
  /** Its numbers, over the vertical wave's own. */
  numbers: WaveNumbers;
  /** True: the wave goes out over the element and holds there. False: it comes back. */
  out: boolean;
  /** Milliseconds out. */
  outMs: number;
  /**
   * The wave's colour, any CSS colour, read on the element as each run
   * starts: a token's `light-dark()` takes the scheme the element stands
   * in, so the rim lies on a dark page as quietly as on a light one.
   */
  tint: string;
}

/** The front as it crosses: its centre and radii in the element's CSS pixels. */
export interface Reach {
  rx: number;
  ry: number;
  x: number;
  y: number;
}

/**
 * How what follows the wave stands: `rest` where the wave is not running,
 * `wave` while the canvas draws it (`reach` says where the front is),
 * `fade` where there is no wave to draw (motion reduced, or no WebGL 2):
 * the change crosses on opacity alone.
 */
export type WaveMode = "rest" | "wave" | "fade";

interface Geometry {
  bh: number;
  bl: number;
  /** Canvas pixels per CSS pixel. */
  bs: number;
  bt: number;
  bw: number;
  h: number;
  /** CSS pixels per point, and the area in points. */
  k: number;
  radius: number;
  vh: number;
  vw: number;
  /** The padding box, CSS pixels, before any ancestor's transform. */
  w: number;
}

interface Run {
  dur: number;
  ease: (x: number) => number;
  from: number;
  /** The frame time it started at, −1 until its first frame. */
  t0: number;
  to: 0 | 1;
}

/**
 * Where the engine stands: `new` until its first settings, `idle` between
 * runs, `loading` while the renderer, model and capture are fetched, `gone`
 * once it is let go.
 */
type Phase = "new" | "idle" | "loading" | "gone";

/** The library, fetched or not, or refused (no WebGL 2, or the fetch failed): the change then crosses on opacity. */
type Library = { lib: Lib } | "none" | "refused";

/** The picture the lens bends, for the size it was taken at. */
type Picture =
  | { state: "none" }
  | { state: "taking"; epoch: number }
  | { state: "ready"; lensAt: number | null };

const PHONE_AREA = 393 * 852;
const MAX_PIXELS = 9_000_000;
/** Milliseconds for the lens to ease in when its picture lands after the run began. */
const LENS_IN = 150;
const LINEAR = (x: number): number => x;

/** One pixel to read a colour back through, made once a page. */
let probe: OffscreenCanvasRenderingContext2D | null = null;

/** `colour` as `el` draws it, in sRGB: its variables and `light-dark()` resolved in the element's scheme. */
function rgbOn(el: HTMLElement, colour: string): RGB {
  el.style.color = colour;
  probe ??= new OffscreenCanvas(1, 1).getContext("2d", {
    willReadFrequently: true,
  });
  if (!probe) {
    return [255, 255, 255];
  }
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = getComputedStyle(el).color;
  probe.fillRect(0, 0, 1, 1);
  const [r = 255, g = 255, b = 255] = probe.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(Math.max(v, lo), hi);
const px = (v: string): number => Number.parseFloat(v) || 0;

/** The wave over one element: its runs, its canvas and its picture. It writes what follows it to its `DistortionWave`. */
class Engine {
  readonly #root: HTMLElement;
  readonly #host: DistortionWave;
  readonly #abort = new AbortController();
  /** The element's own `position`, where the engine set one to hold the canvas. */
  readonly #position: string | null;
  readonly #seen;

  #phase: Phase = "new";
  #library: Library = "none";
  #settings: WaveSettings | null = null;
  #want: 0 | 1 = 0;

  #canvas: HTMLCanvasElement | null = null;
  #renderer: WaveRenderer | null = null;
  /** Null until measured, and again once the element changes size. */
  #geom: Geometry | null = null;
  /** Counts size changes: a picture taken at another size is dropped. */
  #epoch = 0;
  #style: WaveStyle | null = null;
  #particles: Particle[] = [];
  #dots: DotBuffer = { data: new Float32Array(0), count: 0 };
  #front: Front | null = null;
  readonly #spot: Spot = { x: 0, y: 0, a: 0 };
  readonly #frame = { floor: 0, gain: 0, round: true, same: true };
  #shot: HTMLCanvasElement | null = null;
  #picture: Picture = { state: "none" };

  /** Progress, 0–1 of the wave's run out. */
  #p = 0;
  #run: Run | null = null;
  #raf = 0;
  #src: Rect = { x: 0, y: 0, w: 1, h: 1 };

  constructor(root: HTMLElement, host: DistortionWave) {
    this.#root = root;
    this.#host = host;
    this.#position =
      getComputedStyle(root).position === "static" ? root.style.position : null;
    if (this.#position !== null) {
      root.style.position = "relative";
    }
    this.#seen = frameObserver(() => {
      this.#geom = null;
      this.#epoch += 1;
    });
    this.#seen.observe(root);
  }

  /** The settings as they now stand; a change of `out` runs the wave. */
  set(settings: WaveSettings): void {
    this.#settings = settings;
    const to = settings.out ? 1 : 0;
    this.#want = to;
    if (this.#phase === "new") {
      // As the element mounts, it stands where it should, with no wave.
      this.#phase = "idle";
      this.#p = to;
      this.#rest(to);
      return;
    }
    this.#go(to);
  }

  destroy(): void {
    if (this.#phase === "gone") {
      return;
    }
    this.#phase = "gone";
    cancelAnimationFrame(this.#raf);
    this.#run = null;
    this.#abort.abort(LET_GO);
    this.#seen.disconnect();
    this.#dropRenderer();
    if (this.#position !== null) {
      this.#root.style.position = this.#position;
    }
  }

  #go(to: 0 | 1): void {
    const resting = this.#run === null;
    if (resting && this.#p === to) {
      return;
    }
    cancelAnimationFrame(this.#raf);
    this.#raf = 0;
    const library = this.#library;
    if (!motionOk.current || library === "refused") {
      this.#fade(to);
      return;
    }
    if (library === "none") {
      this.#load();
      return;
    }
    const { lib } = library;
    const settings = this.#settings;
    if (!(settings && this.#ensureRenderer(lib))) {
      this.#fade(to);
      return;
    }
    const g = this.#measure(lib);
    if (resting) {
      this.#aim(g, settings);
    }
    this.#run = {
      from: this.#p,
      to,
      t0: -1,
      dur: to === 1 ? settings.outMs : settings.backMs,
      ease: to === 1 ? LINEAR : lib.bezierEase(0.22, 1, 0.36, 1),
    };
    if (resting) {
      this.#capture(lib, g);
    }
    if (this.#canvas) {
      this.#canvas.style.display = "block";
    }
    this.#host.mode = "wave";
    this.#raf = requestAnimationFrame(this.#tick);
  }

  /** No wave to draw: the change crosses on opacity, in the house's time. */
  #fade(to: 0 | 1): void {
    this.#run = null;
    this.#p = to;
    this.#host.reach = null;
    this.#host.mode = "fade";
    this.#host.covered = to === 1;
  }

  #rest(to: 0 | 1): void {
    this.#host.reach = null;
    this.#host.mode = "rest";
    this.#host.covered = to === 1;
  }

  /** The renderer, model and capture, fetched as the first wave goes out. */
  #load(): void {
    if (this.#phase === "loading") {
      return;
    }
    this.#phase = "loading";
    import("@cawco/distortion-waves").then(
      (lib) => {
        if (this.#phase === "gone") {
          return;
        }
        this.#phase = "idle";
        this.#library = { lib };
        // Type faces that land later are drawn into the next picture.
        document.fonts.addEventListener(
          "loadingdone",
          () => lib.forgetFonts(),
          { signal: this.#abort.signal }
        );
        this.#go(this.#want);
      },
      () => {
        if (this.#phase === "gone") {
          return;
        }
        this.#phase = "idle";
        this.#library = "refused";
        this.#fade(this.#want);
      }
    );
  }

  readonly #tick = (ts: number): void => {
    this.#raf = 0;
    const run = this.#run;
    const library = this.#library;
    if (!run || typeof library === "string") {
      return;
    }
    if (run.t0 < 0) {
      run.t0 = ts;
    }
    const x = run.dur > 0 ? (ts - run.t0) / run.dur : 1;
    if (x >= 1) {
      this.#finish(run.to);
      return;
    }
    this.#p = run.from + (run.to - run.from) * run.ease(x);
    this.#draw(library.lib, ts);
    this.#raf = requestAnimationFrame(this.#tick);
  };

  #finish(to: 0 | 1): void {
    this.#run = null;
    this.#p = to;
    this.#rest(to);
    // Nothing draws until the next disconnect: give the context back.
    this.#dropRenderer();
  }

  /** One frame of the wave at the run's progress. */
  #draw(lib: Lib, ts: number): void {
    const r = this.#renderer;
    if (!r || r.lost) {
      this.#finish(this.#want);
      return;
    }
    const g = this.#measure(lib);
    const s = this.#style;
    if (!s) {
      return;
    }
    const front = lib.waveFront(
      this.#p,
      this.#src,
      g.vw,
      g.vh,
      s,
      null,
      this.#front ?? undefined
    );
    this.#front = front;
    const picture = this.#picture;
    let gain = 0;
    if (picture.state === "ready") {
      picture.lensAt ??= ts;
      gain = lib.smooth(0, LENS_IN, ts - picture.lensAt);
    }
    r.setSize(g.vw, g.vh);
    r.setBlur(s.blur);
    const lumps = lib.rimLumps(
      this.#p * lib.duration(s),
      g.vw,
      g.vh,
      s.cornerRadius,
      s.rimPulse
    );
    const dots = this.#dots;
    const spot = this.#spot;
    let n = 0;
    if (front.time > 0) {
      for (const part of this.#particles) {
        lib.particleAt(part, front, this.#src, s, spot);
        if (spot.a <= 0.002) {
          continue;
        }
        dots.data[n * 3] = spot.x;
        dots.data[n * 3 + 1] = spot.y;
        dots.data[n * 3 + 2] =
          Math.floor(part.size * 10) + Math.min(spot.a, 0.999);
        n += 1;
      }
    }
    dots.count = n;
    this.#frame.gain = gain;
    r.render(front, s, lumps, dots, this.#frame);
    // The front is an arc pressed across its width (the model's squash):
    // what it has crossed is the ellipse inside it, from the edge of the
    // source it leaves from (the model's launch radius), so nothing is
    // crossed while it gathers there before leaving, or once it is back.
    // Measured from the centre, the gathered front was a disc around the
    // source (~100 px) that held, dimmed, through the last half of the run
    // back, as its curve eases out at the source.
    const launch =
      Math.min(this.#src.w, this.#src.h) / 2 + Math.max(s.launchGap, 0);
    const crossed = front.launched
      ? Math.max(front.radius - launch * (1 - front.moved), 0)
      : 0;
    const radius = crossed * g.k;
    this.#host.reach = {
      x: front.ox * g.k,
      y: front.oy * g.k,
      rx: radius / front.squash,
      ry: radius,
    };
  }

  /** The element's size and corners, read again after it changes size, and the canvas sized to it. */
  #measure(lib: Lib): Geometry {
    const held = this.#geom;
    if (held) {
      return held;
    }
    const root = this.#root;
    const box = root.getBoundingClientRect();
    const cs = getComputedStyle(root);
    const ow = root.offsetWidth;
    let anc = ow > 0 && box.width > 0 ? box.width / ow : 1;
    if (!(anc > 0) || Math.abs(anc - 1) < 0.01) {
      anc = 1;
    }
    const bl = px(cs.borderLeftWidth);
    const bt = px(cs.borderTopWidth);
    const bw = box.width / anc;
    const bh = box.height / anc;
    const w = Math.max(bw - bl - px(cs.borderRightWidth), 1);
    const h = Math.max(bh - bt - px(cs.borderBottomWidth), 1);
    const most = Math.min(bw, bh) / 2;
    const corner = (value: string): number => {
      const [first = ""] = value.split(" ");
      const n = Number.parseFloat(first) || 0;
      return Math.max(
        Math.min(first.endsWith("%") ? (n / 100) * bw : n, most) - bl,
        0
      );
    };
    const corners = [
      corner(cs.borderTopLeftRadius),
      corner(cs.borderTopRightRadius),
      corner(cs.borderBottomRightRadius),
      corner(cs.borderBottomLeftRadius),
    ];
    const k = clamp(Math.sqrt((w * h) / PHONE_AREA), 0.6, 2.2);
    const most2 = this.#renderer?.maxTextureSize || 4096;
    const bs = Math.min(
      (window.devicePixelRatio || 1) * anc,
      Math.sqrt(MAX_PIXELS / (w * h)),
      most2 / w,
      most2 / h
    );
    const g: Geometry = {
      w,
      h,
      bw,
      bh,
      bl,
      bt,
      k,
      vw: w / k,
      vh: h / k,
      bs,
      radius: Math.max(...corners),
    };
    this.#geom = g;
    const canvas = this.#canvas;
    if (canvas) {
      const W = Math.max(1, Math.round(w * bs));
      const H = Math.max(1, Math.round(h * bs));
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      canvas.style.borderRadius = corners.map((c) => `${c}px`).join(" ");
    }
    this.#restyle(lib, g);
    return g;
  }

  #restyle(lib: Lib, g: Geometry): void {
    const settings = this.#settings;
    const canvas = this.#canvas;
    if (!(settings && canvas)) {
      return;
    }
    // The scheme the element stands in, read as its `light-dark()` answers.
    const [ink = 0] = rgbOn(canvas, "light-dark(#000, #fff)");
    const s: WaveStyle = {
      ...lib.defaultStyle("vertical"),
      ...settings.numbers,
      ...(ink > 127 ? settings.night : undefined),
      palette: lib.singlePalette(rgbOn(canvas, settings.tint)),
    };
    s.cornerRadius = g.radius / g.k;
    // Hairline and dots grow with the square root of the scale: twice the
    // area wants a firmer line, not one twice as thick.
    const thin = Math.sqrt(g.k);
    s.hairlineWidth /= thin;
    s.particleSize /= thin;
    this.#style = s;
    this.#particles = lib.makeParticles(s);
    if (this.#dots.data.length < this.#particles.length * 3) {
      this.#dots = {
        data: new Float32Array(this.#particles.length * 3),
        count: 0,
      };
    }
  }

  /** Where the wave leaves from, and comes back to: the middle of its edge, as long as a phone's button. */
  #aim(g: Geometry, settings: WaveSettings): void {
    const { k } = g;
    const len = Math.min(g.w - 48 * k, 345 * k);
    const y = settings.from === "top" ? 24 * k : g.h - 82 * k;
    this.#src = { x: (g.w - len) / 2 / k, y: y / k, w: len / k, h: 58 };
  }

  #ensureRenderer(lib: Lib): WaveRenderer | null {
    if (this.#renderer) {
      return this.#renderer.lost ? null : this.#renderer;
    }
    const canvas = document.createElement("canvas");
    canvas.setAttribute("data-dw-skip", "");
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      zIndex: "1",
      display: "none",
    });
    const renderer = new lib.WaveRenderer(canvas, { alpha: true });
    if (!renderer.ok) {
      this.#library = "refused";
      return null;
    }
    canvas.addEventListener(
      "webglcontextlost",
      (e) => {
        e.preventDefault();
        if (this.#run) {
          this.#finish(this.#run.to);
        }
      },
      { signal: this.#abort.signal }
    );
    this.#root.append(canvas);
    this.#canvas = canvas;
    this.#renderer = renderer;
    this.#geom = null;
    return renderer;
  }

  #dropRenderer(): void {
    const renderer = this.#renderer;
    const canvas = this.#canvas;
    this.#renderer = null;
    this.#canvas = null;
    this.#picture = { state: "none" };
    if (renderer?.ok) {
      renderer.dispose();
      // The canvas is ours alone: give its context back now, rather than
      // when the collector gets to it. Browsers allow only so many.
      canvas
        ?.getContext("webgl2")
        ?.getExtension("WEBGL_lose_context")
        ?.loseContext();
    }
    canvas?.remove();
  }

  /** A picture of the element as it stands, which the lens bends; the colour runs without it until it lands. */
  #capture(lib: Lib, g: Geometry): void {
    const renderer = this.#renderer;
    if (this.#picture.state === "taking" || !renderer) {
      return;
    }
    const root = this.#root;
    const canvas = this.#canvas;
    const epoch = this.#epoch;
    this.#picture = { state: "taking", epoch };
    // The element alone, its padding box at the corner, as it lies when
    // nothing moves or hides it; its corners square, since the canvas is
    // cut to the rounded shape.
    const rootForce: Record<string, string> = {
      "border-radius": "0",
      position: "absolute",
      left: `${-g.bl}px`,
      top: `${-g.bt}px`,
      right: "auto",
      bottom: "auto",
      margin: "0",
      transform: "none",
      opacity: "1",
      visibility: "visible",
      width: `${g.bw}px`,
      height: `${g.bh}px`,
      "box-sizing": "border-box",
    };
    lib
      .snapshot(root, {
        width: g.w,
        height: g.h,
        scale: g.bs,
        background: lib.backgroundOf(root),
        skip: (el) => el === canvas || el.hasAttribute("data-dw-skip"),
        force: (el) => (el === root ? rootForce : undefined),
        into: this.#shot ?? undefined,
      })
      .then(
        (shot) => {
          this.#shot = shot.canvas;
          const s = this.#style;
          const taken = this.#picture;
          if (
            this.#renderer !== renderer ||
            renderer.lost ||
            taken.state !== "taking" ||
            taken.epoch !== this.#epoch ||
            !s
          ) {
            this.#picture = { state: "none" };
            return;
          }
          renderer.setScreen(shot.canvas, g.vw, g.vh, s.blur, "content");
          this.#picture = { state: "ready", lensAt: null };
        },
        () => {
          // No picture: the colour crosses without its lens.
          this.#picture = { state: "none" };
        }
      );
  }
}

/**
 * A distortion wave over the element it is attached to, run by `settings`:
 * `out` sends it over and holds it there, and back. What follows the wave
 * reads `mode`, `reach` and `covered`.
 *
 * ```svelte
 * <div {@attach wave.attach}>…</div>
 * ```
 */
export class DistortionWave {
  /** How what follows the wave stands now. */
  mode = $state<WaveMode>("rest");
  /** The front while it crosses; null when no wave is drawn. */
  reach = $state.raw<Reach | null>(null);
  /** The wave is out, and holds over the element (or is crossing back). */
  covered = $state(false);

  readonly #settings: () => WaveSettings;

  constructor(settings: () => WaveSettings) {
    this.#settings = settings;
  }

  attach: Attachment<HTMLElement> = (root) => {
    const engine = new Engine(root, this);
    $effect(() => {
      const settings = this.#settings();
      untrack(() => engine.set(settings));
    });
    return () => engine.destroy();
  };
}
