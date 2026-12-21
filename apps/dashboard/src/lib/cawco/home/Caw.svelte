<script lang="ts" module>
  import type { CawStatus } from "@cawco/core/project-conversation";
  import type { Rive } from "@rive-app/canvas";
  import riveWasm from "@rive-app/canvas/rive.wasm?url";
  import { heldFetch } from "#lib/platform/leaving.js";
  import rests from "../../../../../../assets/mascot/loops/rests.json";
  import {
    ARTBOARD,
    BOX,
    drawArtboard,
    type RiveRuntime,
  } from "./caw-artboard";

  /**
   * A New project template card's Caw, with the template's prop: a rest,
   * one drawing held, with no drawn enter, placed inside the artboard's
   * action-safe area (assets/mascot/README.md, Contract). Not a status: a
   * card shows it as a picture (`CawPosePicture`).
   */
  export type CawPose =
    | "template-code"
    | "template-launch"
    | "template-seo"
    | "template-brand"
    | "template-design"
    | "template-social";

  /**
   * His head in the top bar (NeedsCaw): `head-beat`, his needs-you beat;
   * `head-smile`, his ^^ smile, and `head-unsmile`, back out of it. Each opens
   * on the drawing the bar shows before it and lands on the one it shows
   * after (assets/mascot/README.md, Contract). Not statuses.
   */
  export type CawHead = "head-beat" | "head-smile" | "head-unsmile";

  /**
   * Every file Caw is drawn from: a status's, `peek`, `climb`, his ledge
   * peek, a template pose, or the bar's head, none of which is a status
   * (assets/mascot/README.md, Contract).
   */
  export type CawFile = CawStatus | CawPose | CawHead | "peek" | "climb";

  /**
   * Where the ledge runs across peek.riv's 512 still box, as a share of its
   * height from the top: above it all of him that shows, below it only the
   * wing tips that hang in front of the ledge.
   */
  export const LEDGE_LINE = rests.peek.ledgeLine;

  /**
   * The files, as the build emits them: URLs only, so a file is fetched the
   * first time it is shown and never before. The dashboard's own copy of
   * assets/mascot/caw/, written by assets/mascot/scripts/build.mjs, so a new
   * Caw redeploys the dashboard.
   */
  const FILES = import.meta.glob<string>("../../assets/caw/*.riv", {
    query: "?url",
    import: "default",
    eager: true,
  });
  const fileUrl = (status: CawFile): string =>
    FILES[`../../assets/caw/${status}.riv`];

  /** Each file's bytes, fetched once and shared by every Caw. */
  const bytes = new Map<CawFile, Promise<ArrayBuffer>>();
  function fileBytes(status: CawFile): Promise<ArrayBuffer> {
    const cached = bytes.get(status);
    if (cached) {
      return cached;
    }
    const fetched = heldFetch(fileUrl(status)).then((response) => {
      if (!response.ok) {
        throw new Error(`${status}.riv: HTTP ${response.status}`);
      }
      return response.arrayBuffer();
    });
    // A failed fetch is not kept: the next appearance asks again.
    fetched.catch(() => bytes.delete(status));
    bytes.set(status, fetched);
    return fetched;
  }

  /**
   * Rive's web runtime, loaded when Caw is first staged, with its WASM
   * served from this app (the version the package pins) and no CDN: the
   * runtime's default URL and its jsdelivr fallback are both off. Rive
   * ships one build, a webpack UMD (`main` alone, no ESM): its
   * `module.exports` is the module's default.
   */
  let runtime: Promise<typeof import("@rive-app/canvas")> | undefined;
  function riveRuntime() {
    // A load that failed is told, and the next staging asks again.
    runtime ??= import("@rive-app/canvas")
      .then(({ default: rive }) => {
        rive.RuntimeLoader.setWasmUrl(riveWasm);
        rive.RuntimeLoader.setWasmFallbackUrl(null);
        return rive;
      })
      .catch((error: unknown) => {
        runtime = undefined;
        return loadFailed(error);
      });
    return runtime;
  }

  /**
   * What the page's head prefetches: Rive's WASM and the file of the Caw a
   * wait shows. They are needed only once a wait outlasts its grace, so an
   * idle-priority fetch into the HTTP cache is enough; the URLs are hashed and
   * immutable, and they are the very ones the runtime and fileBytes fetch.
   */
  export const PREFETCHES = [riveWasm, fileUrl("loading")];

  /**
   * The action-safe margin, a share of the artboard's side in from each
   * edge, that a template pose's ink sits inside (EBU R95's 3.5%,
   * assets/mascot/scripts/trace_pose.py).
   */
  export const SAFE_MARGIN = 0.035;
  /**
   * How far his acting can reach above his still's box, as a share of its
   * side: the artboard's top, where a status file may draw (a working
   * flourish, a raised wing).
   */
  export const CAW_HEADROOM = BOX.y / BOX.side;

  /**
   * The file's `pixel` for a Caw whose still box spans `devicePixels`: one
   * device pixel in the box's units, so his dark rim is a whole device pixel
   * wide at any size (the file keeps the kit's rim where that is wider).
   */
  function pixelFor(devicePixels: number): number {
    return BOX.side / devicePixels;
  }

  /** Where his still's box goes on a canvas, in that canvas's own pixels. */
  export interface CawBox {
    side: number;
    x: number;
    y: number;
  }

  /**
   * Caw on a canvas the caller owns, for a place too small or too many for
   * a Caw of its own (a mark beside a word, on every row of a list): the
   * same runtime, WASM and file bytes as the component, driven through the
   * runtime's low-level API so the caller decides when he moves and when he
   * is drawn. His still's box is put at `box`; the rest of the artboard
   * draws past it as far as the canvas reaches.
   */
  export interface CawStage {
    dispose: () => void;
    /**
     * His coming in, played once on the runtime's frames. `drawn` is called
     * once its first frame is on the canvas, `landed` in the frame he reaches
     * his still, already drawn. Returns its stop.
     */
    enter: (landed: () => void, drawn?: () => void) => () => void;
    /** His still, drawn once: the scheme's rim settled, nothing left to play. */
    rest: () => void;
  }

  type RiveFile = Awaited<ReturnType<RiveRuntime["load"]>>;
  /**
   * Each file a stage draws from, parsed once and kept for every stage after
   * it: each stage takes its own artboard and view model from it. The bar's
   * head plays a clip on every press of Caw, and parsing its file again each
   * time was work in the frames his panel opens on.
   */
  const parsed = new Map<CawFile, Promise<RiveFile>>();
  function parsedFile(rive: RiveRuntime, status: CawFile): Promise<RiveFile> {
    const cached = parsed.get(status);
    if (cached) {
      return cached;
    }
    const loading = fileBytes(status).then((buffer) =>
      rive.load(new Uint8Array(buffer))
    );
    // A failed load is not kept: the next stage asks again.
    loading.catch(() => parsed.delete(status));
    parsed.set(status, loading);
    return loading;
  }

  export async function stageCaw(
    status: CawFile,
    canvas: HTMLCanvasElement,
    box: CawBox,
    dark: boolean
  ): Promise<CawStage> {
    const rive = await (await riveRuntime()).RuntimeLoader.awaitInstance();
    const file = await parsedFile(rive, status);
    const artboard = file.artboardByName("Caw");
    const machine = new rive.StateMachineInstance(
      artboard.stateMachineByName("CawStates"),
      artboard
    );
    const caw = file.defaultArtboardViewModel(artboard).defaultInstance();
    machine.bindViewModelInstance(caw);
    caw.boolean("dark").value = dark;
    // `box` is in the canvas's own pixels, the device's.
    caw.number("pixel").value = pixelFor(box.side);
    const entered = caw.trigger("entered");
    const renderer = rive.makeRenderer(canvas);
    const unit = box.side / BOX.side;
    const frame = {
      minX: box.x - BOX.x * unit,
      minY: box.y - BOX.y * unit,
      maxX: box.x + (ARTBOARD - BOX.x) * unit,
      maxY: box.y + (ARTBOARD - BOX.y) * unit,
    };
    const draw = () => drawArtboard(rive, renderer, artboard, frame);
    return {
      rest() {
        // With less motion the file holds his still; a second of its clock
        // lets the scheme's rim, which fades in over 200ms, settle.
        caw.boolean("reducedMotion").value = true;
        for (let step = 0; step < 60; step += 1) {
          machine.advanceAndApply(1 / 60);
        }
        draw();
        rive.resolveAnimationFrame();
      },
      enter(landed, drawn) {
        let last: number | undefined;
        let request = rive.requestAnimationFrame(function tick(now) {
          const first = last === undefined;
          machine.advanceAndApply(last === undefined ? 0 : (now - last) / 1000);
          last = now;
          draw();
          if (first) {
            drawn?.();
          }
          if (entered.hasChanged) {
            landed();
            return;
          }
          request = rive.requestAnimationFrame(tick);
        });
        return () => rive.cancelAnimationFrame(request);
      },
      dispose() {
        // The file stays parsed for the next stage (`parsed`). Every
        // instance the runtime made for this stage goes ("Call the
        // `.delete()` API on any instances created from the Rive runtime
        // when they are no longer needed", rive.app/docs/runtimes/web/
        // low-level-api-usage); the view model instance is counted by
        // reference, and is let go as the runtime's own cleanup lets its
        // go (`ViewModelInstance.cleanup`: `_runtimeInstance.unref()`),
        // after the machine bound to it. Its values (`entered`, `dark`,
        // `pixel`) are its own and go with it. Kept, each clip left
        // about 1 KiB on the runtime's heap for good.
        renderer.delete();
        machine.delete();
        caw.unref();
        artboard.delete();
      },
    };
  }
</script>

<script lang="ts">
  /**
   * Caw, the CawCo crow, at a brand moment: an empty home, a detail area
   * with nothing open yet, a fleet still being read, a hub being reached
   * again. Never in a row, an error or a permission request.
   *
   * Drawn by Rive from his status's file, whose enter and loops play on
   * their own; this only sets the file's `Caw` view model and hears its
   * `entered` (assets/mascot/README.md, Contract). He comes in by his
   * status's drawn enter, or where it has none by a fade up from
   * --press-scale over --duration-slow, and `onentered` says when that has ended,
   * so a place can keep him until then. He goes the same way from any
   * drawing: he holds the one he is on and fades out to --press-scale over
   * --duration-base, so what he stood in for is never under a looping Caw. With
   * `present` off `ongone` says when he has gone; on a status change the
   * new status's file comes in once the old one has, so one file is alive
   * at a time. With less motion there is no enter and no scale: he fades
   * (--duration-base on --ease-out) in, across and out.
   *
   * `size` is the side of his still in px. His acting reaches past it, so
   * the canvases spill over the box unclipped and never take a pointer.
   *
   * With `ledge` he stands behind an edge: the slot is the part of his box
   * above peek.riv's ledge line, so the line sits on the slot's bottom edge.
   * He comes in by peek.riv's own enter, which draws the wing tips that hang
   * in front of the edge, so it is never clipped. Once it has entered he
   * holds its rest while the status is `ready`; any other status's file
   * takes over by the component's own leave and enter. The status files
   * draw nothing below the line: their body is behind the edge. With less
   * motion there is no peek: the status's file, behind the edge, fades in.
   *
   * With `still` each file holds his still once it has entered: the file's
   * `reducedMotion` is written for that Caw alone, as `stageCaw`'s rest does.
   */
  import { untrack } from "svelte";
  import { deviceRatio } from "#lib/platform/device-ratio.svelte.js";
  import { loadFailed } from "#lib/platform/error-report.js";
  import { animate } from "#lib/platform/motion/animate.js";
  import {
    dur,
    ease,
    motionOk,
    numberOf,
  } from "#lib/platform/motion/curves.svelte.js";
  import { watchShown } from "#lib/platform/rendered.js";
  import { theme } from "#lib/theme.svelte.js";

  let {
    status,
    present = true,
    next = [],
    onentered,
    ongone,
    size = 160,
    ledge = false,
    still = false,
  }: {
    status: CawStatus;
    /** He peeks over an edge at the slot's bottom, clipped below it. */
    ledge?: boolean;
    /** Each file holds his still once it has entered. */
    still?: boolean;
    /**
     * Off once the place is done with him: he fades out at once and
     * `ongone` is called. The place keeps him mounted till then.
     */
    present?: boolean;
    /**
     * Called once his first appearance has played to its end, or once his
     * file has failed to load, so whatever waits on him is never stuck.
     */
    onentered?: () => void;
    /** Called once he has left an empty page behind after `present` went off. */
    ongone?: () => void;
    /**
     * The statuses this place can change to. Their files are fetched once
     * Caw is on screen, so a change never waits on the network.
     */
    next?: CawStatus[];
    /** Side of Caw's still in px; the artboard around it draws past it. */
    size?: number;
  } = $props();

  interface Layer {
    canvas?: HTMLCanvasElement;
    /** Its fade, while one runs: in with no drawn enter or with less motion, or out. */
    fade?: Animation;
    /**
     * Whether his file holds his still now (`reducedMotion` as written):
     * held, his loop stops once his still is drawn (`STILL_SETTLES`).
     */
    hold?: (held: boolean) => void;
    id: number;
    /** His enter has ended (at once in a file with none): `still` may hold him. */
    landed: boolean;
    /** Fading out: whatever is asked for next comes in once he has gone. */
    leaving: boolean;
    rive?: Rive;
    shown: boolean;
    status: CawFile;
  }
  /** The Caw on screen and, while less motion fades one status across another, the one over him. */
  let layers = $state<Layer[]>([]);
  let nextId = 0;
  /** His first appearance has been reported. */
  let entered = false;

  /**
   * His scheme is the one he stands in, not only the app's: a pane that
   * sets its own `color-scheme` (the design board's dark column beside its
   * light one) draws him for its ground, or his black ink vanishes on a dark
   * one. Read from where he stands once the app's theme has landed in the
   * page; a place that leaves both open follows the app.
   */
  let host = $state<HTMLDivElement>();
  let dark = $state(untrack(() => theme.resolved === "dark"));
  $effect(() => {
    const app = theme.resolved;
    const node = host;
    if (!node) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      const scheme = getComputedStyle(node).colorScheme.trim();
      dark = scheme === "dark" || (scheme !== "light" && app === "dark");
    });
    return () => cancelAnimationFrame(frame);
  });
  const reducedMotion = $derived(!motionOk.current);

  /**
   * His peek is on: his entrance behind a ledge, then his rest for as long
   * as the place is `ready`. Off with less motion, and for good once a
   * status other than `ready` is asked for after it has entered.
   */
  let peek = untrack(() => ledge && !reducedMotion);
  /** The peek's enter has ended. */
  let peeked = false;
  function fileFor(asked: CawStatus): CawFile {
    if (peek && peeked && asked !== "ready") {
      peek = false;
    }
    return peek ? "peek" : asked;
  }

  /** The peek has entered: a status other than `ready` takes over now. */
  function peekLanded() {
    peeked = true;
    if (present) {
      ask(fileFor(status));
    }
  }

  $effect(() => {
    const asked = status;
    const here = present;
    untrack(() => (here ? ask(fileFor(asked)) : leave()));
  });

  // Every live Caw follows the scheme, the motion setting, his drawn size
  // (the rim's `pixel`), and `still` once he has landed; their state
  // machines do the rest.
  $effect(() => {
    for (const layer of layers) {
      if (layer.rive) {
        const values = valuesFor(layer);
        write(layer.rive, values);
        layer.hold?.(values.reducedMotion);
      }
    }
  });

  /**
   * Seconds of his file's clock a held still runs before his loop stops,
   * as `stageCaw`'s rest gives it: the scheme's rim fades over 200ms. A
   * file that plays or beats keeps its loop running under the still it
   * holds (scene.mjs: the Motion layer's keys win over the Variant layer's
   * loop), so Rive's settling never stops it; paused, he is drawn once.
   */
  const STILL_SETTLES = 1;

  /**
   * The canvas's backing, in device pixels: the artboard's CSS side at the
   * window's ratio. Sized from `size`, not from the canvas's rect as Rive's
   * own resize does: his fade in scales the canvas, and a backing measured
   * mid-fade came out 5% small (53 px for a 56 px canvas at 1x), blurring
   * him and thinning the one-pixel rim `pixel` asks for.
   */
  const backing = $derived(
    Math.round(((size * ARTBOARD) / BOX.side) * deviceRatio.current)
  );

  function sizeBacking(rive: Rive, canvas: HTMLCanvasElement) {
    canvas.width = backing;
    canvas.height = backing;
    rive.resizeToCanvas();
  }

  // A zoom, another display or another size: the canvases' backing follows.
  $effect(() => {
    const side = backing;
    for (const layer of untrack(() => layers)) {
      if (layer.rive && layer.canvas && layer.canvas.width !== side) {
        sizeBacking(layer.rive, layer.canvas);
      }
    }
  });

  function valuesFor(layer: Layer) {
    return {
      dark,
      // His box's side on the backing: the artboard's less the room round it.
      pixel: pixelFor((backing * BOX.side) / ARTBOARD),
      reducedMotion: reducedMotion || (still && layer.landed),
    };
  }

  function layerFor(incoming: CawFile): Layer {
    nextId += 1;
    return {
      id: nextId,
      status: incoming,
      landed: false,
      leaving: false,
      shown: false,
    };
  }

  /**
   * Brings `incoming` on. The first Caw, or one whose file is still on its
   * way, is simply the file for it. A Caw on screen showing another status
   * fades out, and the new status's file comes in once he has gone; with
   * less motion the new one fades in over him.
   */
  function ask(incoming: CawFile) {
    const [current] = layers;
    if (!current?.shown) {
      if (current?.status !== incoming) {
        layers = [layerFor(incoming)];
      }
      return;
    }
    if (current.leaving && !reducedMotion) {
      // Asked for while he fades out: the status comes in once the fade ends.
      return;
    }
    if (reducedMotion) {
      // The Caw on top of those on screen stays under the new one; a file still loading goes.
      const top = layers.findLast((l) => l.shown);
      if (!top) {
        return;
      }
      top.fade?.finish();
      layers = top.status === incoming ? [top] : [top, layerFor(incoming)];
      return;
    }
    if (current.status !== incoming) {
      fadeOut(current);
    }
  }

  /** `present` went off: he fades out from the drawing he is on. */
  function leave() {
    const [current] = layers;
    if (!current?.shown) {
      layers = [];
      ongone?.();
      return;
    }
    layers = [current];
    if (!current.leaving) {
      fadeOut(current);
    }
  }

  /**
   * `layer`'s Caw goes: he holds the drawing he is on and fades out over
   * --duration-base, shrinking to --press-scale, from wherever a fade in had
   * brought him; with less motion the fade alone. Then the status asked
   * for comes in afresh, or with `present` off the page is left empty.
   */
  function fadeOut(layer: Layer) {
    layer.leaving = true;
    layer.rive?.pause();
    endFade(layer.fade);
    const end = reducedMotion
      ? { opacity: 0 }
      : { opacity: 0, transform: `scale(${numberOf("--press-scale")})` };
    layer.fade = animate(layer.canvas, [end], {
      duration: dur("--duration-base"),
      easing: ease("--ease-out"),
      fill: "forwards",
    });
    (layer.fade?.finished ?? Promise.resolve())
      .then(() => {
        layers = present ? [layerFor(fileFor(status))] : [];
        if (!present) {
          ongone?.();
        }
      })
      .catch(() => {
        // Cancelled: the canvas left the page before its fade ended.
      });
  }

  /**
   * Ends a fade that is giving way to his fade out. Where his canvas is
   * drawn, its present values are written into the canvas's style first, so
   * the fade out starts from where he is. `commitStyles()` throws
   * InvalidStateError when "the animation's target element … is not being
   * rendered" (MDN, Animation.commitStyles): a canvas off the page or in a
   * subtree out of the layout, as a transcript's rows are while it renders
   * again. There he is drawn nowhere, so there is nowhere to start from: the
   * fade ends and the fade out runs from the canvas's own style to its end.
   */
  function endFade(fade: Animation | undefined) {
    const target =
      fade?.effect instanceof KeyframeEffect ? fade.effect.target : undefined;
    if (target?.isConnected && target.checkVisibility()) {
      fade?.commitStyles();
    }
    fade?.cancel();
  }

  function write(
    rive: Rive,
    values: { dark: boolean; pixel: number; reducedMotion: boolean }
  ) {
    const caw = rive.viewModelInstance;
    if (!caw) {
      return;
    }
    const darkProperty = caw.boolean("dark");
    const motionProperty = caw.boolean("reducedMotion");
    const pixelProperty = caw.number("pixel");
    if (darkProperty) {
      darkProperty.value = values.dark;
    }
    if (motionProperty) {
      motionProperty.value = values.reducedMotion;
    }
    if (pixelProperty) {
      pixelProperty.value = values.pixel;
    }
  }

  function reportEntered() {
    if (entered) {
      return;
    }
    entered = true;
    onentered?.();
  }

  /** Draws `layer`'s Caw into its canvas once its file is in, then starts him. */
  function mount(layer: Layer) {
    return (canvas: HTMLCanvasElement) => {
      let gone = false;
      let rive: Rive | undefined;
      let shownWatch: { stop: () => void } | undefined;
      const failed = (error?: unknown) => {
        console.error(`Caw ${layer.status} did not load`, error ?? "");
        if (!layers.some((l) => l.shown)) {
          reportEntered();
        }
      };
      /** He is on show (`watchShown`): his loop may draw. */
      let onShow = true;
      /** His file holds his still, and its clock since it was last written. */
      let held = false;
      let heldFor = 0;
      Promise.all([riveRuntime(), fileBytes(layer.status)])
        .then(([{ Rive, Layout, Fit, Alignment }, buffer]) => {
          if (gone) {
            return;
          }
          rive = new Rive({
            canvas,
            buffer,
            stateMachine: "CawStates",
            autoBind: true,
            autoplay: true,
            // His loop runs only while his file has something to animate:
            // once its state machine settles (a rest, once entered) the
            // runtime stops asking for frames, and a write to his view model
            // or a resize wakes it. Without it a rest asked for every frame
            // of the display, each frame a style pass for the page: 60 a
            // second on an idle desk. A held still stops by `hold`.
            enableSettling: true,
            onAdvance: (event) => {
              heldFor += typeof event.data === "number" ? event.data : 0;
              if (held && heldFor >= STILL_SETTLES && rive?.isPlaying) {
                rive.pause();
              }
            },
            layout: new Layout({
              fit: Fit.Contain,
              alignment: Alignment.Center,
            }),
            onLoadError: () => failed(),
            onLoad: () => {
              if (gone || !rive) {
                return;
              }
              sizeBacking(rive, canvas);
              const caw = rive.viewModelInstance;
              layer.landed = !(caw?.boolean("enters")?.value ?? false);
              write(rive, valuesFor(layer));
              caw?.trigger("entered")?.on(() => {
                layer.landed = true;
                reportEntered();
                if (layer.status === "peek") {
                  peekLanded();
                }
              });
              const drawn = rive;
              layer.hold = (holding) => {
                held = holding;
                heldFor = 0;
                // A write to a held still plays it again for its rim's fade;
                // a Caw fading out stays paused on the drawing he holds.
                if (drawn.isPaused && !untrack(() => layer.leaving)) {
                  drawn.play();
                  // `play` starts his loop's drawing; off show it stays stopped.
                  if (!onShow) {
                    drawn.stopRendering();
                  }
                }
              };
              layer.rive = rive;
              // His loop draws only while he is on show: under a
              // conversation, the board's Caw (`content-visibility:
              // hidden`) ran it at the display's rate, 60 to 190 frame
              // callbacks a second at rest on the phone, and in every
              // frame of a swipe. His file plays on from where it would
              // be once he is drawn again.
              shownWatch = watchShown(canvas, (on) => {
                onShow = on;
                if (on) {
                  drawn.startRendering();
                } else {
                  drawn.stopRendering();
                }
              });
              show(layer, canvas);
            },
          });
        })
        .catch(failed);
      return () => {
        gone = true;
        shownWatch?.stop();
        // An animation outlives the element it is on: a fade left running
        // past its canvas resolved, and its `then` read this Caw's props
        // after the place holding him was gone. Cancelled, it takes the
        // fade's own "left the page" path.
        layer.fade?.cancel();
        rive?.cleanup();
      };
    };
  }

  /**
   * Shows `layer`, whose file has begun: his drawn enter is playing, and the
   * file says `entered` at its end. A file with no drawn enter (`enters`
   * off) has him there already, so the canvas fades in from --press-scale
   * over --duration-slow; with less motion every file holds his still and the
   * canvas fades in over --duration-base, across the Caw below.
   */
  function show(layer: Layer, canvas: HTMLCanvasElement) {
    const first = !layers.some((l) => l.shown);
    layer.canvas = canvas;
    layer.shown = true;
    if (first) {
      for (const upcoming of next) {
        fileBytes(upcoming).catch(() => {
          // Fetched again when that status is asked for.
        });
      }
    }
    const enters =
      layer.rive?.viewModelInstance?.boolean("enters")?.value ?? false;
    if (enters && !reducedMotion) {
      return;
    }
    layer.fade = reducedMotion
      ? animate(canvas, [{ opacity: 0 }, { opacity: 1 }], {
          duration: dur("--duration-base"),
          easing: ease("--ease-out"),
        })
      : animate(
          canvas,
          [
            { opacity: 0, transform: `scale(${numberOf("--press-scale")})` },
            { opacity: 1, transform: "none" },
          ],
          { duration: dur("--duration-slow"), easing: ease("--ease-out") }
        );
    layer.fade.finished
      .then(() => {
        layer.fade = undefined;
        layers = layers.filter((l) => l.id >= layer.id);
        reportEntered();
      })
      .catch(() => {
        // Cancelled: he was asked to go, or the canvas left the page, before the fade ended.
      });
  }
</script>

<div
  aria-hidden="true"
  bind:this={host}
  class="relative h-(--height) w-(--side) pointer-events-none select-none"
  style:--artboard="{(size * ARTBOARD) / BOX.side}px"
  style:--height="{ledge ? size * LEDGE_LINE : size}px"
  style:--left="{(-size * BOX.x) / BOX.side}px"
  style:--side="{size}px"
  style:--top="{(-size * BOX.y) / BOX.side}px"
>
  <!-- One per file, the slot's own box and never transformed, so a clip on it
       holds its line while his canvas fades and scales inside. A status
       file behind the edge (`data-behind`): his acting still reaches past
       the box above and to the sides, and nothing of him draws below the
       slot's bottom. peek.riv draws its own wing tips in front of the
       edge. -->
  {#each layers as layer (layer.id)}
    <div
      data-slot="layer"
      data-behind={(ledge && layer.status !== "peek") || undefined}
      class="absolute inset-0 data-behind:clip-path-(--behind-clip)"
      style:--behind-clip={"inset(calc(var(--artboard) * -1) calc(var(--artboard) * -1) 0)"}
    >
      <canvas
        data-caw-shown={layer.shown || undefined}
        class="absolute top-(--top) left-(--left) size-(--artboard) opacity-0 data-caw-shown:opacity-100"
        {@attach mount(layer)}
      ></canvas>
    </div>
  {/each}
</div>
