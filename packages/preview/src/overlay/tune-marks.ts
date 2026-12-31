/**
 * High-fidelity on-canvas direct manipulation for Tune (core stage-tune.ts
 * `TUNE_MARK` / `TUNE_GRIP`), rendered inside the overlay's shadow root so the
 * page's own styles never leak in:
 *
 * - Whisper-clean 1px achromatic selection frame at rest with zero handle
 *   clutter obstructing the element's own content.
 * - The chosen element's box drawn as DevTools draws it: its margin and its
 *   padding on every side as tinted bands, each with its figure, whatever
 *   the element's size; a side at 0 draws nothing. The band under the
 *   pointer shows its side's handle and offers Remove for that side.
 * - Progressive proximity reveal: as the pointer approaches a corner, padding
 *   edge, smart-gap lane, or outer margin edge, only that zone's frosted
 *   Liquid Glass handle glides in cleanly. A finger approaches nothing: after
 *   a touch every handle of the chosen element stands until another is
 *   chosen, each with a fingertip's room to press.
 * - Whole-pixel even dimensions and rounded coordinates keep every orb and
 *   pill mathematically centered at 1x and 2x pixel ratios.
 * - Drag any handle to step design-system tokens live with a floating Liquid
 *   Glass / obsidian readout pill; click to open a Liquid Glass token popover
 *   with live curved-corner / proportional-spacing previews and one-click Reset.
 */

import { codedRuns } from "@cawco/core/coded";
import { isA, isShown, MoveWatch, sameBox, styleOf } from "@cawco/core/realm";
import {
  emptyGripStates,
  GRIP_FIELD,
  manualStep,
  type TuneGrip,
  type TuneGripped,
  type TuneGripState,
  type TuneScope,
  type TuneSide,
  type TuneStep,
  validManualValue,
} from "@cawco/core/stage-tune";
import { tuneFaceWords, tuneWords } from "@cawco/core/words/tune";
import { inTop, rectOf } from "./frames";
import { FirstSizeWatch, inLaidOutFrame } from "./laid-out";
import { coveredByFloat, onFloats } from "./top-layer";
import { holdClock } from "./tune-frames";
import { nextTask } from "./tune-slices";

/** Pointer travel in px per design-system step while dragging a handle. */
const STEP_PX = 12;
/** Click vs drag threshold in px: movement under this opens the token popover. */
const CLICK_SLOP = 4;
/** Gap between the element's top edge and its floating capsule, px. */
const TAG_GAP = 6;
/** Viewport inset for clamping floating popovers, px. */
const POP_MARGIN = 12;
/** Pointer proximity radius to progressively reveal a corner or padding handle, px. */
const HANDLE_PROXIMITY = 36;
/** Pointer proximity radius to reveal the outer margin handle below the element, px. */
const MARGIN_PROXIMITY = 28;
/** The side of a handle's own press area, px (`.grip::before`): under a mouse, and under a finger (HIG's smallest target, `[data-touch]`). */
const HANDLE_ROOM = 24;
const FINGER_ROOM = 44;
/** By what step a handle with no room where it belongs is tried further out, px. Ours: finer than any handle is wide. */
const HANDLE_OUT_STEP = 2;
/** The least a label keeps from the window's edges, and a side's figure from the opposite side's, px. */
const LABEL_INSET = 4;
const FIGURE_GAP = 2;

export type GripAction = Omit<TuneGripped, "id">;

/** What the marks draw for the chosen element. */
export interface Marking {
  el: Element;
  grips: Record<TuneGrip, TuneGripState>;
  name: string;
  reach: Element[];
  scope: TuneScope;
  tag: string;
}

type HandleId =
  | "across-l"
  | "across-r"
  | "down-t"
  | "down-b"
  | "corner-tl"
  | "corner-tr"
  | "corner-br"
  | "corner-bl"
  | "gap"
  | "margin";

interface HandleMeta {
  cursor: string;
  grip: TuneGrip;
  id: HandleId;
  /** Direction vector in viewport px that increases the property. */
  inward: { x: number; y: number };
  kind: "across" | "down" | "corner" | "gap" | "margin";
}

interface GapLane {
  radius: number;
  rect: DOMRect;
}

interface GapGeometry {
  axis: "x" | "y";
  lanes: GapLane[];
  primary: { x: number; y: number };
}

interface WashRect {
  radius: string;
  rect: DOMRect;
}

type BoxSide = "top" | "right" | "bottom" | "left";

/** A band of the chosen element's box: one side of its margin or its padding. */
interface Band {
  kind: "margin" | "padding";
  side: BoxSide;
}

const BOX_SIDES: readonly BoxSide[] = ["top", "right", "bottom", "left"];
const BANDS: readonly Band[] = (["margin", "padding"] as const).flatMap(
  (kind) => BOX_SIDES.map((side) => ({ kind, side }))
);

/** The grip a band's side moves, and the handle that shows on it. */
const bandGrip = (band: Band): { grip: TuneGrip; handle: HandleId } => {
  if (band.kind === "margin") {
    return { grip: "margin", handle: "margin" };
  }
  const handles: Record<BoxSide, HandleId> = {
    top: "down-t",
    bottom: "down-b",
    left: "across-l",
    right: "across-r",
  };
  return {
    grip: band.side === "top" || band.side === "bottom" ? "down" : "across",
    handle: handles[band.side],
  };
};

/** Which way a margin side's handle drags to grow it: away from the element. */
const OUTWARD: Record<BoxSide, { x: number; y: number }> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

const HANDLES: readonly HandleMeta[] = [
  {
    id: "across-l",
    grip: "across",
    kind: "across",
    cursor: "ew-resize",
    inward: { x: 1, y: 0 },
  },
  {
    id: "across-r",
    grip: "across",
    kind: "across",
    cursor: "ew-resize",
    inward: { x: -1, y: 0 },
  },
  {
    id: "down-t",
    grip: "down",
    kind: "down",
    cursor: "ns-resize",
    inward: { x: 0, y: 1 },
  },
  {
    id: "down-b",
    grip: "down",
    kind: "down",
    cursor: "ns-resize",
    inward: { x: 0, y: -1 },
  },
  {
    id: "corner-tl",
    grip: "corner",
    kind: "corner",
    cursor: "nwse-resize",
    inward: { x: Math.SQRT1_2, y: Math.SQRT1_2 },
  },
  {
    id: "corner-tr",
    grip: "corner",
    kind: "corner",
    cursor: "nesw-resize",
    inward: { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
  },
  {
    id: "corner-br",
    grip: "corner",
    kind: "corner",
    cursor: "nwse-resize",
    inward: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
  },
  {
    id: "corner-bl",
    grip: "corner",
    kind: "corner",
    cursor: "nesw-resize",
    inward: { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
  },
  {
    id: "gap",
    grip: "gap",
    kind: "gap",
    cursor: "ns-resize",
    inward: { x: 0, y: 1 },
  },
  {
    id: "margin",
    grip: "margin",
    kind: "margin",
    cursor: "ns-resize",
    inward: { x: 0, y: 1 },
  },
];

const SHORT_TITLE: Record<TuneGrip, string> = {
  across: "Padding X",
  down: "Padding Y",
  corner: "Radius",
  gap: "Gap",
  margin: "Margin",
};

const FILE_DIR = /^.*\//u;

const STYLE = `
  .tune {
    position:fixed; inset:0; pointer-events:none; font-family:var(--font-sans);
    --lg-glass:light-dark(rgb(255 255 255 / 0.62), rgb(38 38 40 / 0.68));
    --lg-glass-lens:light-dark(rgb(255 255 255 / 0.34), rgb(255 255 255 / 0.14));
    --lg-glass-lifted:light-dark(rgb(255 255 255 / 0.56), rgb(255 255 255 / 0.24));
    --lg-edge:light-dark(rgb(0 0 0 / 0.16), rgb(255 255 255 / 0.24));
    --lg-rim-hi:light-dark(rgb(255 255 255 / 0.88), rgb(255 255 255 / 0.48));
    --lg-rim-mid:light-dark(rgb(255 255 255 / 0.62), rgb(255 255 255 / 0.24));
    --lg-caustic-dark:light-dark(rgb(0 0 0 / 0.10), rgb(0 0 0 / 0.36));
    --lg-caustic-light:light-dark(rgb(255 255 255 / 0.34), rgb(255 255 255 / 0.16));
    /* The glass's own material, inside its edge: its specular rim, and a
       handle's lens with its caustics. No shadow: what lifts a piece off
       the page is the surface ladder's (--lift-shadow, --float-shadow, the
       house tokens this shadow root carries). */
    --glass-rim:inset 0 0 0 1px var(--lg-rim-mid), inset 0 1.5px 1px var(--lg-rim-hi);
    --glass-rim-lifted:inset 0 0 0 1.5px var(--lg-rim-hi), inset 0 2px 1px var(--lg-rim-hi);
    --glass-lens:var(--glass-rim), inset 1.5px 4px 10px var(--lg-caustic-dark), inset -1.5px -4px 10px var(--lg-caustic-light);
    --glass-lens-lifted:inset 0 0 0 1.5px var(--lg-rim-hi), inset 0 2px 1.5px var(--lg-rim-hi), inset 2px 6px 14px var(--lg-caustic-dark), inset -2px -6px 14px var(--lg-caustic-light);
    --lg-dur:var(--duration-slow, 320ms);
    --lg-ease:var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1));
    --tune-ink:var(--color-tx, light-dark(#171715, #cecdc3));
    --tune-muted:var(--color-tx-2, light-dark(#6f6e69, #b7b5ac));
    --tune-subtle:var(--color-tx-3, light-dark(#878580, #575653));
    --tune-bg:var(--color-bg, light-dark(#f2f2f0, #100f0f));
    --tune-well:var(--color-bg-2, light-dark(#e9e9e7, #1c1b1a));
    --tune-ui:var(--color-ui, light-dark(rgb(0 0 0 / 0.08), rgb(255 255 255 / 0.12)));
    --tune-ui-2:var(--color-ui-2, light-dark(rgb(0 0 0 / 0.14), rgb(255 255 255 / 0.18)));
    --tune-ui-3:var(--color-ui-3, light-dark(rgb(0 0 0 / 0.2), rgb(255 255 255 / 0.25)));
    --tune-caution:var(--color-caution, light-dark(#b26200, #da702c));
    --tune-caution-bg:color-mix(in oklab, var(--tune-caution) 12%, transparent);
    --tune-accent:var(--color-accent, light-dark(#cc4b1f, #e87a4e));
    --tune-type-meta:400 var(--text-sm, 12px) / var(--leading-sm, 16px) var(--font-sans, system-ui, sans-serif);
    --tune-type-label:500 var(--text-base, 14px) / var(--leading-base, 20px) var(--font-sans, system-ui, sans-serif);
  }
  .tune [hidden] { display:none !important; }
  /* A selection drawn once as Tune comes on (warm): drawn, never seen. At 0.001 no pixel of the page moves for it in WebKit, Firefox or Chromium; at 0 a first pick still paid what the warm-up is for. */
  .tune[data-unseen] { opacity:0.001 !important; }
  .warm-target {
    position:fixed; left:32px; top:64px; width:180px; height:56px; box-sizing:border-box;
    padding:10px 14px; margin:8px 12px; border-radius:8px;
    opacity:0; pointer-events:none;
  }
  .tune[data-pressed] * { pointer-events:none !important; }
  .box { position:fixed; top:0; left:0; box-sizing:border-box; pointer-events:none; }

  .hover {
    opacity:0;
    background:light-dark(rgb(28 27 25 / 0.024), rgb(255 255 255 / 0.036));
    box-shadow:0 0 0 1px light-dark(rgb(28 27 25 / 0.08), rgb(255 255 255 / 0.13)),
      inset 0 0 0 1px light-dark(rgb(255 255 255 / 0.55), rgb(255 255 255 / 0.09));
    transition:opacity var(--lg-dur) var(--lg-ease);
  }
  .hover[data-shown="true"] { opacity:1; }
  .hover[data-snap="true"] { transition:none; }

  .reach {
    box-shadow:0 0 0 1px light-dark(rgb(28 27 25 / 0.06), rgb(255 255 255 / 0.10));
    transition:opacity var(--lg-dur) var(--lg-ease);
  }

  .edge {
    opacity:0;
    background:light-dark(rgb(28 27 25 / 0.018), rgb(255 255 255 / 0.028));
    box-shadow:0 0 0 1px light-dark(rgb(28 27 25 / 0.14), rgb(255 255 255 / 0.22)),
      inset 0 0 0 1px light-dark(rgb(255 255 255 / 0.65), rgb(255 255 255 / 0.12));
    transition:opacity var(--lg-dur) var(--lg-ease),
      box-shadow var(--lg-dur) var(--lg-ease);
  }
  .edge[data-shown="true"] { opacity:1; }
  @starting-style { .edge[data-shown="true"] { opacity:0; } }
  .edge[data-snap="true"] { transition:none; }
  .edge[data-engaged="true"] {
    box-shadow:0 0 0 1px light-dark(rgb(28 27 25 / 0.22), rgb(255 255 255 / 0.34)),
      inset 0 0 0 1px light-dark(rgb(255 255 255 / 0.78), rgb(255 255 255 / 0.18));
  }

  .wash-layer {
    position:fixed; inset:0; pointer-events:none;
    opacity:0;
    transition:opacity var(--lg-dur) var(--lg-ease);
  }
  .wash-layer[data-shown="true"] { opacity:1; }
  .wash {
    background-color:var(--tune-ui);
    backdrop-filter:blur(1.5px) saturate(1.2);
    -webkit-backdrop-filter:blur(1.5px) saturate(1.2);
    box-shadow:inset 0 0 0 1px color-mix(in oklab, var(--tune-ink) 9%, transparent),
      inset 0 1px 0 light-dark(rgb(255 255 255 / 0.45), rgb(255 255 255 / 0.08));
  }

  /* The box model: margin and padding each in a tint of their own, the
     figure on each band in the kit's mono face. */
  .box-layer { position:fixed; inset:0; pointer-events:none; }
  .band {
    position:fixed; top:0; left:0; box-sizing:border-box; pointer-events:none;
    display:flex; align-items:center; justify-content:center;
    transition:background-color var(--lg-dur) var(--lg-ease);
  }
  .band[data-kind="padding"] { background:var(--color-label-green-tint, light-dark(rgb(90 160 60 / 0.18), rgb(90 160 60 / 0.26))); }
  .band[data-kind="margin"] { background:var(--color-label-orange-tint, light-dark(rgb(220 120 40 / 0.18), rgb(220 120 40 / 0.26))); }
  .band[data-active="true"][data-kind="padding"] { box-shadow:inset 0 0 0 1px color-mix(in oklab, var(--color-label-green, #5a9a3c) 55%, transparent); }
  .band[data-active="true"][data-kind="margin"] { box-shadow:inset 0 0 0 1px color-mix(in oklab, var(--color-label-orange, #d27a2c) 55%, transparent); }
  /* Each figure beside its band's middle, where its handle shows: padding's
     after it, margin's before it, so the two never meet. */
  .band-chip {
    position:absolute;
    display:inline-flex; align-items:center; gap:2px; padding:0 4px;
    border-radius:var(--radius-xs);
    background:color-mix(in oklab, var(--tune-bg) 86%, transparent);
    color:var(--tune-ink);
    font:400 var(--text-sm, 12px) / var(--leading-sm, 16px) var(--font-mono, ui-monospace, monospace);
    font-variant-numeric:tabular-nums; white-space:nowrap;
  }
  .band-remove {
    display:none; align-items:center; justify-content:center;
    width:var(--spacing-icon-16, 16px); height:var(--spacing-icon-16, 16px);
    padding:0; margin:0; border:0; border-radius:var(--radius-xs);
    background:transparent; color:var(--tune-muted); cursor:pointer;
  }
  .band-remove:hover, .band-remove:focus-visible { background:var(--tune-ui); color:var(--tune-ink); outline:none; }
  .band[data-axis="x"] .band-chip { top:50%; translate:0 -50%; }
  .band[data-axis="y"] .band-chip { left:50%; translate:-50% 0; }
  .band[data-axis="x"][data-kind="padding"] .band-chip { left:calc(50% + 16px); }
  .band[data-axis="x"][data-kind="margin"] .band-chip { right:calc(50% + 16px); }
  .band[data-axis="y"][data-kind="padding"] .band-chip { top:calc(50% + 16px); }
  .band[data-axis="y"][data-kind="margin"] .band-chip { bottom:calc(50% + 16px); }
  .band[data-hover="true"] .band-chip { pointer-events:auto; }
  .band[data-hover="true"] .band-remove[data-offered="true"] { display:inline-flex; }
  .pop-remove {
    border:0; background:transparent; padding:2px 6px; border-radius:var(--radius-xs);
    font:var(--tune-type-meta); font-weight:500; color:var(--tune-ink);
    cursor:pointer;
  }
  .pop-remove:hover { background:var(--tune-ui); }
  .pop-head-acts { display:flex; align-items:center; gap:2px; }

  /* Glisse-grade Liquid Glass surface: translucent body, bright refractive backdrop, multi-layer specular rim */
  .glass {
    border:0;
    background:var(--lg-glass);
    box-shadow:var(--float-shadow),
      0 0 0 0.5px var(--lg-edge),
      var(--glass-rim);
    backdrop-filter:blur(14px) brightness(1.04) saturate(1.7);
    -webkit-backdrop-filter:blur(14px) brightness(1.04) saturate(1.7);
  }
  @media (prefers-reduced-transparency: reduce) {
    .glass { background:var(--tune-bg); box-shadow:var(--float-shadow), 0 0 0 1px var(--tune-ui-3); backdrop-filter:none; -webkit-backdrop-filter:none; }
  }
  @media (prefers-contrast: more) {
    .glass { background:var(--tune-bg); box-shadow:var(--float-shadow), 0 0 0 1px var(--tune-ui-3); }
  }

  .tag {
    position:fixed; top:0; left:0; box-sizing:border-box; pointer-events:none;
    display:flex; align-items:center; gap:var(--spacing-items);
    max-width:min(calc(var(--cawco-rem) * 22), calc(100vw - 24px)); padding:3px 9px;
    border-radius:var(--radius-pill); font:var(--tune-type-meta); white-space:nowrap;
    translate:0 -100%;
    opacity:0;
    transition:opacity var(--lg-dur) var(--lg-ease);
  }
  .tag[data-shown="true"] { opacity:1; }
  .tag[data-below] { translate:none; }
  .tag .name { min-width:0; overflow:hidden; text-overflow:ellipsis; color:var(--tune-ink); font-weight:500; }
  .tag .said { flex:none; color:var(--tune-muted); font-variant-numeric:tabular-nums; }
  .tag .said[data-active] { color:var(--tune-ink); font-weight:500; }

  .pill {
    position:fixed; top:0; left:0; box-sizing:border-box; pointer-events:none;
    display:inline-flex; align-items:center; gap:4px;
    padding:3px 9px; border-radius:var(--radius-pill);
    background:var(--lg-glass); color:var(--tune-ink);
    backdrop-filter:blur(10px) brightness(1.06) saturate(1.7);
    -webkit-backdrop-filter:blur(10px) brightness(1.06) saturate(1.7);
    font:var(--tune-type-meta); font-weight:500; font-variant-numeric:tabular-nums;
    white-space:nowrap;
    box-shadow:var(--float-shadow),
      0 0 0 0.5px var(--lg-edge),
      var(--glass-rim);
    translate:-50% calc(-100% - 12px);
    opacity:0;
    scale:0.94;
    z-index:4;
    transition:left var(--lg-dur) var(--lg-ease),
      top var(--lg-dur) var(--lg-ease),
      opacity var(--lg-dur) var(--lg-ease),
      scale var(--lg-dur) var(--lg-ease),
      background-color var(--lg-dur) var(--lg-ease),
      box-shadow var(--lg-dur) var(--lg-ease);
  }
  .pill[data-shown="true"] { opacity:1; scale:1; }
  .pill[data-instant="true"] {
    transition:opacity var(--lg-dur) var(--lg-ease), scale var(--lg-dur) var(--lg-ease);
  }
  .pill[data-below="true"] { translate:-50% 14px; }
  .pill[data-tone="tune"] {
    background:var(--lg-glass-lifted);
    backdrop-filter:blur(8px) brightness(1.10) saturate(1.85);
    -webkit-backdrop-filter:blur(8px) brightness(1.10) saturate(1.85);
    box-shadow:var(--float-shadow),
      0 0 0 0.5px color-mix(in oklab, var(--tune-ink) 32%, transparent),
      var(--glass-rim-lifted);
  }
  .pill[data-tone="warn"] {
    color:var(--tune-caution);
    box-shadow:var(--float-shadow),
      0 0 0 0.5px color-mix(in oklab, var(--tune-caution) 65%, transparent),
      var(--glass-rim);
  }

  /* Glisse-inspired Liquid Glass handles: clear refractive droplets with specular rim & optical lift */
  .grip {
    position:fixed; top:0; left:0; box-sizing:border-box; padding:0; margin:0;
    pointer-events:none; touch-action:none; border-radius:var(--radius-pill);
    background:var(--lg-glass-lens);
    border:0;
    box-shadow:var(--lift-shadow),
      0 0 0 0.5px var(--lg-edge),
      var(--glass-lens);
    backdrop-filter:blur(2.5px) brightness(1.12) saturate(1.65);
    -webkit-backdrop-filter:blur(2.5px) brightness(1.12) saturate(1.65);
    translate:-50% -50%;
    opacity:0;
    scale:0.6;
    transition:width var(--lg-dur) var(--lg-ease),
      height var(--lg-dur) var(--lg-ease),
      background-color var(--lg-dur) var(--lg-ease),
      opacity var(--lg-dur) var(--lg-ease),
      scale var(--lg-dur) var(--lg-ease),
      box-shadow var(--lg-dur) var(--lg-ease);
  }
  .grip[data-snap="true"] { transition:none; }
  .grip::before {
    content:""; position:absolute; left:50%; top:50%;
    width:24px; height:24px; translate:-50% -50%;
  }
  .tune[data-touch="true"] .grip::before { width:44px; height:44px; }
  .grip::after {
    content:""; position:absolute; left:50%; top:50%;
    width:4px; height:4px; border-radius:var(--radius-pill);
    background:var(--tune-ink);
    translate:-50% -50%;
    opacity:0;
    transition:opacity var(--lg-dur) var(--lg-ease);
    pointer-events:none;
  }
  .grip:focus-visible { pointer-events:auto; opacity:1; scale:1; outline:2px solid var(--tune-accent); outline-offset:2px; }

  .grip[data-kind="across"] { width:6px; height:20px; }
  .grip[data-kind="down"] { width:20px; height:6px; }
  .grip[data-kind="corner"] { width:12px; height:12px; }
  .grip[data-kind="gap"][data-axis="y"] { width:20px; height:6px; }
  .grip[data-kind="gap"][data-axis="x"] { width:6px; height:20px; }
  .grip[data-kind="margin"] { width:20px; height:6px; }
  .grip[data-kind="margin"][data-upright="true"] { width:6px; height:20px; }

  .grip[data-reveal="true"] { pointer-events:auto; opacity:1; scale:1; }
  @starting-style { .grip[data-reveal="true"] { opacity:0; scale:0.6; } }
  .grip[data-changed="true"][data-reveal="true"]::after { opacity:0.85; }

  .grip[data-off="true"][data-reveal="true"] {
    box-shadow:var(--lift-shadow),
      0 0 0 0.75px var(--tune-caution),
      var(--glass-rim);
  }
  .grip[data-pending="true"][data-reveal="true"] { opacity:0.6; }

  /* Optical glass lift on hover, hold, or open popover — stays luminous translucent glass */
  .grip[data-reveal="true"]:hover,
  .grip[data-state="held"],
  .grip[data-open="true"] {
    pointer-events:auto;
    opacity:1;
    scale:1;
    background:var(--lg-glass-lifted);
    backdrop-filter:blur(1.5px) brightness(1.18) saturate(1.85);
    -webkit-backdrop-filter:blur(1.5px) brightness(1.18) saturate(1.85);
    box-shadow:var(--float-shadow),
      0 0 0 0.5px color-mix(in oklab, var(--tune-ink) 32%, transparent),
      var(--glass-lens-lifted);
  }
  .grip[data-state="held"]::after,
  .grip[data-open="true"]::after { opacity:0.9; }
  .grip[data-kind="across"][data-reveal="true"]:hover,
  .grip[data-kind="across"][data-state="held"],
  .grip[data-kind="across"][data-open="true"] { width:6px; height:26px; }
  .grip[data-kind="down"][data-reveal="true"]:hover,
  .grip[data-kind="down"][data-state="held"],
  .grip[data-kind="down"][data-open="true"] { width:26px; height:6px; }
  .grip[data-kind="corner"][data-reveal="true"]:hover,
  .grip[data-kind="corner"][data-state="held"],
  .grip[data-kind="corner"][data-open="true"] { width:14px; height:14px; }
  .grip[data-kind="gap"][data-axis="y"][data-reveal="true"]:hover,
  .grip[data-kind="gap"][data-axis="y"][data-state="held"],
  .grip[data-kind="gap"][data-axis="y"][data-open="true"] { width:26px; height:6px; }
  .grip[data-kind="gap"][data-axis="x"][data-reveal="true"]:hover,
  .grip[data-kind="gap"][data-axis="x"][data-state="held"],
  .grip[data-kind="gap"][data-axis="x"][data-open="true"] { width:6px; height:26px; }
  .grip[data-kind="margin"][data-reveal="true"]:hover,
  .grip[data-kind="margin"][data-state="held"],
  .grip[data-kind="margin"][data-open="true"] { width:26px; height:6px; }
  .grip[data-kind="margin"][data-upright="true"][data-reveal="true"]:hover,
  .grip[data-kind="margin"][data-upright="true"][data-state="held"],
  .grip[data-kind="margin"][data-upright="true"][data-open="true"] { width:6px; height:26px; }

  .pop {
    position:fixed; top:0; left:0; box-sizing:border-box;
    width:214px; max-height:min(350px, calc(100vh - 24px));
    pointer-events:auto; z-index:6;
    border-radius:16px;
    padding:6px;
    display:flex; flex-direction:column; gap:4px;
    color:var(--tune-ink);
    animation:tune-pop-in var(--lg-dur) var(--lg-ease);
  }
  @keyframes tune-pop-in {
    from { opacity:0; transform:scale(0.96) translateY(-3px); }
    to { opacity:1; transform:scale(1) translateY(0); }
  }
  .pop-head {
    display:flex; align-items:center; justify-content:space-between; gap:8px;
    padding:3px 6px 5px;
    border-bottom:1px solid color-mix(in oklab, var(--tune-ui) 75%, transparent);
  }
  .pop-title { font:var(--tune-type-meta); font-weight:500; color:var(--tune-muted); }
  .pop-reset {
    border:0; background:transparent; padding:2px 6px; border-radius:var(--radius-xs);
    font:var(--tune-type-meta); font-weight:500; color:var(--tune-ink);
    cursor:pointer;
  }
  .pop-reset:hover { background:var(--tune-ui); }

  .pop-manual {
    display:flex; align-items:center; gap:4px;
    padding:2px 2px 4px;
    border-bottom:1px solid color-mix(in oklab, var(--tune-ui) 75%, transparent);
  }
  .pop-manual-input {
    flex:1; min-width:0; height:26px; box-sizing:border-box;
    padding:0 8px; border-radius:8px;
    border:1px solid color-mix(in oklab, var(--tune-ui-2) 80%, transparent);
    background:light-dark(rgb(0 0 0 / 0.045), rgb(255 255 255 / 0.07));
    color:var(--tune-ink);
    font:var(--tune-type-meta); font-family:var(--font-mono); font-variant-numeric:tabular-nums;
    outline:none;
    transition:border-color var(--lg-dur) var(--lg-ease), background-color var(--lg-dur) var(--lg-ease);
  }
  .pop-manual-input:focus {
    border-color:var(--tune-ink);
    background:light-dark(rgb(255 255 255 / 0.7), rgb(255 255 255 / 0.12));
  }
  .pop-manual-input[data-invalid="true"] {
    border-color:var(--tune-caution);
  }
  .pop-manual-apply {
    flex:none; height:26px; padding:0 8px; border-radius:8px;
    border:0; background:var(--tune-ui); color:var(--tune-ink);
    font:var(--tune-type-meta); font-weight:500; cursor:pointer;
    transition:background-color var(--lg-dur) var(--lg-ease), opacity var(--lg-dur) var(--lg-ease);
  }
  .pop-manual-apply:hover:not(:disabled) { background:color-mix(in oklab, var(--tune-ink) 16%, transparent); }
  .pop-manual-apply:disabled { opacity:0.35; cursor:default; }
  .pop-off {
    display:flex; align-items:center; gap:6px;
    padding:4px 6px; border-radius:var(--radius-xs);
    background:var(--tune-caution-bg); color:var(--tune-caution);
    font:var(--tune-type-meta);
  }
  .pop-off-dot { width:6px; height:6px; border-radius:var(--radius-pill); background:var(--tune-caution); flex:none; }
  .pop-off-code { font-family:var(--font-mono); }

  .pop-places {
    display:flex; flex-direction:column; gap:1px;
    padding:0 0 4px;
    border-bottom:1px solid var(--tune-ui);
  }
  .pop-why {
    margin:0; padding:2px 7px 4px;
    font:var(--tune-type-meta); color:var(--tune-muted); text-wrap:pretty;
  }
  .pop-why code { font-family:var(--font-mono); }
  .pop-place {
    border:0; background:transparent; width:100%; box-sizing:border-box;
    display:grid; grid-template-columns:minmax(0,auto) minmax(0,1fr); align-items:baseline; gap:0 8px;
    padding:5px 7px; border-radius:var(--radius-sm);
    font:var(--tune-type-meta); color:var(--tune-muted); text-align:start;
    cursor:pointer;
    transition:background-color var(--lg-dur) var(--lg-ease);
  }
  .pop-place:hover, .pop-place:focus-visible { background:var(--tune-ui); outline:none; }
  .pop-place[data-active="true"] { background:var(--tune-well); color:var(--tune-ink); }
  .pop-place-set { font-family:var(--font-mono); color:var(--tune-ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .pop-place-note { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .pop-place-at { grid-column:1 / -1; overflow:hidden; text-overflow:ellipsis; color:var(--tune-subtle); font-variant-numeric:tabular-nums; white-space:nowrap; }

  .pop-list {
    display:flex; flex-direction:column; gap:1px;
    overflow-y:auto; overscroll-behavior:contain;
  }
  .pop-row {
    border:0; background:transparent; width:100%; box-sizing:border-box;
    display:flex; align-items:center; justify-content:space-between; gap:8px;
    padding:5px 7px; border-radius:var(--radius-sm);
    font:var(--tune-type-label); color:var(--tune-ink); text-align:start;
    cursor:pointer;
    transition:background-color var(--lg-dur) var(--lg-ease);
  }
  .pop-row:hover, .pop-row:focus-visible { background:var(--tune-ui); outline:none; }
  .pop-row[data-active="true"] { background:var(--tune-well); font-weight:500; }
  .pop-row[data-active="true"][data-changed="true"] { color:var(--tune-ink); }
  .pop-row-lead { display:flex; align-items:center; gap:8px; min-width:0; flex:1; }
  .pop-row-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .pop-row-end { display:flex; align-items:center; gap:6px; flex:none; }
  .pop-row-px { font:var(--tune-type-meta); color:var(--tune-subtle); font-variant-numeric:tabular-nums; }
  .pop-row-check { width:12px; height:12px; display:flex; align-items:center; justify-content:center; color:var(--tune-ink); }
  .pop-row[data-changed="true"] .pop-row-check { color:var(--tune-ink); }

  .pop-bar-track {
    width:32px; height:12px; flex:none;
    display:flex; align-items:center;
  }
  .pop-bar {
    height:4px; border-radius:var(--radius-pill);
    background:color-mix(in oklab, var(--tune-muted) 45%, transparent);
    transition:background-color var(--lg-dur) var(--lg-ease);
  }
  .pop-row:hover .pop-bar,
  .pop-row[data-active="true"] .pop-bar { background:var(--tune-ink); }

  .pop-corner-svg { width:16px; height:16px; flex:none; color:var(--tune-muted); }
  .pop-row:hover .pop-corner-svg,
  .pop-row[data-active="true"] .pop-corner-svg { color:var(--tune-ink); }

  @media (prefers-reduced-motion: reduce) {
    .hover, .edge, .reach, .tag, .wash-layer, .band, .pill, .grip, .pop { transition:none; animation:none; }
  }
`;

const flush = (node: HTMLElement) => node.getBoundingClientRect();

/** The name the warm-up's tag shows ({@link tuneMarks} `warm`): an element's, as a pick's shows. */
const WARM_NAME = "div.warm";

/** Once every transition and animation under `node` that has an end has ended. */
const fadesEnded = (node: Element): Promise<unknown> =>
  Promise.all(
    node
      .getAnimations({ subtree: true })
      .filter(
        (one) =>
          one.playState === "running" &&
          Number.isFinite(
            Number(
              one.effect?.getComputedTiming().endTime ??
                Number.POSITIVE_INFINITY
            )
          )
      )
      .map((one) => one.finished.catch(() => undefined))
  );

const place = (node: HTMLElement, rect: DOMRect, radius = "") => {
  node.style.translate = `${rect.left}px ${rect.top}px`;
  node.style.width = `${Math.max(0, rect.width)}px`;
  node.style.height = `${Math.max(0, rect.height)}px`;
  node.style.borderRadius = radius;
};

const div = (className: string): HTMLDivElement => {
  const node = document.createElement("div");
  node.className = className;
  return node;
};

const padOf = (style: CSSStyleDeclaration) => ({
  top: Number.parseFloat(style.paddingTop) || 0,
  right: Number.parseFloat(style.paddingRight) || 0,
  bottom: Number.parseFloat(style.paddingBottom) || 0,
  left: Number.parseFloat(style.paddingLeft) || 0,
});

const marginOf = (style: CSSStyleDeclaration) => ({
  top: Math.max(0, Number.parseFloat(style.marginTop) || 0),
  right: Math.max(0, Number.parseFloat(style.marginRight) || 0),
  bottom: Math.max(0, Number.parseFloat(style.marginBottom) || 0),
  left: Math.max(0, Number.parseFloat(style.marginLeft) || 0),
});

const borderOf = (style: CSSStyleDeclaration) => ({
  top: Number.parseFloat(style.borderTopWidth) || 0,
  right: Number.parseFloat(style.borderRightWidth) || 0,
  bottom: Number.parseFloat(style.borderBottomWidth) || 0,
  left: Number.parseFloat(style.borderLeftWidth) || 0,
});

const radiusOf = (style: CSSStyleDeclaration, scale: number): string =>
  style.borderRadius
    .split(" ")
    .map((each) => `${(Number.parseFloat(each) || 0) * scale}px`)
    .join(" ");

const firstRadiusPx = (style: CSSStyleDeclaration, scale: number): number =>
  (Number.parseFloat(style.borderTopLeftRadius) || 0) * scale;

const scaleOf = (el: Element, rect: DOMRect): number =>
  isA(el, "HTMLElement") && el.offsetWidth > 0
    ? rect.width / el.offsetWidth
    : 1;

const figurePx = (value: string): string => {
  const num = Number.parseFloat(value);
  return Number.isFinite(num) ? String(Math.round(num * 100) / 100) : value;
};

const isFlowElement = (el: Element): boolean => {
  const style = styleOf(el);
  return (
    style.display !== "none" &&
    style.position !== "absolute" &&
    style.position !== "fixed"
  );
};

interface FlowBox {
  radius: number;
  rect: DOMRect;
}

const flowBoxOf = (node: ChildNode): FlowBox | null => {
  if (node.nodeType === Node.ELEMENT_NODE) {
    const child = node as Element;
    if (!isFlowElement(child)) {
      return null;
    }
    const rect = rectOf(child);
    if (rect.width <= 0.5 || rect.height <= 0.5) {
      return null;
    }
    const cap = Math.min(rect.width, rect.height) / 2;
    const radius = Math.min(
      cap,
      firstRadiusPx(styleOf(child), scaleOf(child, rect))
    );
    return { rect, radius };
  }
  if (
    node.nodeType === Node.TEXT_NODE &&
    (node.textContent?.trim().length ?? 0) > 0
  ) {
    const range = (node.ownerDocument ?? document).createRange();
    range.selectNodeContents(node);
    const rect = inTop(node, range.getBoundingClientRect());
    return rect.width > 0.5 && rect.height > 0.5 ? { rect, radius: 0 } : null;
  }
  return null;
};

const collectFlowBoxes = (el: Element): FlowBox[] => {
  const elementBoxes: FlowBox[] = [];
  for (const child of Array.from(el.children)) {
    const box = flowBoxOf(child);
    if (box) {
      elementBoxes.push(box);
    }
  }
  if (elementBoxes.length >= 2) {
    return elementBoxes;
  }
  const nodeBoxes: FlowBox[] = [];
  for (const node of Array.from(el.childNodes)) {
    const box = flowBoxOf(node);
    if (box) {
      nodeBoxes.push(box);
    }
  }
  return nodeBoxes;
};

/** Measures real visual gap lanes between direct flow items inside `el` (rows, columns, and 2D grids). */
const measureGaps = (el: Element): GapGeometry | null => {
  const boxes = collectFlowBoxes(el);
  if (boxes.length < 2) {
    return null;
  }
  const yLanes: GapLane[] = [];
  const xLanes: GapLane[] = [];
  for (let i = 0; i < boxes.length; i += 1) {
    const aBox = boxes[i];
    if (!aBox) {
      continue;
    }
    const { rect: a } = aBox;
    for (let j = i + 1; j < boxes.length; j += 1) {
      const bBox = boxes[j];
      if (!bBox) {
        continue;
      }
      const { rect: b } = bBox;
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      const radius = Math.max(aBox.radius, bBox.radius);
      if (overlapX > 4 && b.top >= a.bottom - 2 && b.top - a.bottom <= 48) {
        const left = Math.max(a.left, b.left);
        yLanes.push({
          rect: new DOMRect(
            left,
            a.bottom,
            overlapX,
            Math.max(0, b.top - a.bottom)
          ),
          radius,
        });
        break;
      }
      if (overlapY > 4 && b.left >= a.right - 2 && b.left - a.right <= 48) {
        const top = Math.max(a.top, b.top);
        xLanes.push({
          rect: new DOMRect(
            a.right,
            top,
            Math.max(0, b.left - a.right),
            overlapY
          ),
          radius,
        });
        break;
      }
    }
  }
  if (yLanes.length >= xLanes.length && yLanes.length > 0) {
    const first = (yLanes[0] as GapLane).rect;
    return {
      axis: "y",
      lanes: yLanes,
      primary: {
        x: first.left + first.width / 2,
        y: first.top + first.height / 2,
      },
    };
  }
  if (xLanes.length > 0) {
    const first = (xLanes[0] as GapLane).rect;
    return {
      axis: "x",
      lanes: xLanes,
      primary: {
        x: first.left + first.width / 2,
        y: first.top + first.height / 2,
      },
    };
  }
  return null;
};

const cornerIcon = (value: string): SVGSVGElement => {
  const num = Number.parseFloat(value);
  let r = 7;
  if (Number.isFinite(num)) {
    if (num <= 0) {
      r = 0.5;
    } else if (num >= 100) {
      r = 14;
    } else {
      r = Math.min(13, Math.max(1.5, 1 + num * 0.62));
    }
  }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "pop-corner-svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<path d="M5 19.5V${5 + r}A${r} ${r} 0 0 1 ${5 + r} 5H19.5"/><path d="M19.5 10v9.5H10" opacity="0.3"/>`;
  return svg;
};

/** The linear cross on a band's Remove. */
const crossIcon = (): SVGSVGElement => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>';
  return svg;
};

const tickIcon = (): SVGSVGElement => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = '<path d="M3.2 8.4 6.5 11.6 12.8 4.8"/>';
  return svg;
};

/** The chosen element's box as bands: each side of its margin outside its border, and of its padding inside it, that isn't 0 (scaled to the drawing). */
const bandRects = (
  rect: DOMRect,
  pad: ReturnType<typeof padOf>,
  margin: ReturnType<typeof marginOf>,
  border: ReturnType<typeof padOf>,
  scale: number
): { band: Band; px: number; rect: DOMRect }[] => {
  const p = {
    top: pad.top * scale,
    right: pad.right * scale,
    bottom: pad.bottom * scale,
    left: pad.left * scale,
  };
  const m = {
    top: margin.top * scale,
    right: margin.right * scale,
    bottom: margin.bottom * scale,
    left: margin.left * scale,
  };
  const b = {
    top: border.top * scale,
    right: border.right * scale,
    bottom: border.bottom * scale,
    left: border.left * scale,
  };
  const inner = new DOMRect(
    rect.left + b.left,
    rect.top + b.top,
    rect.width - b.left - b.right,
    rect.height - b.top - b.bottom
  );
  const middle = inner.height - p.top - p.bottom;
  const rects: Record<Band["kind"], Record<BoxSide, DOMRect>> = {
    margin: {
      top: new DOMRect(
        rect.left - m.left,
        rect.top - m.top,
        rect.width + m.left + m.right,
        m.top
      ),
      bottom: new DOMRect(
        rect.left - m.left,
        rect.bottom,
        rect.width + m.left + m.right,
        m.bottom
      ),
      left: new DOMRect(rect.left - m.left, rect.top, m.left, rect.height),
      right: new DOMRect(rect.right, rect.top, m.right, rect.height),
    },
    padding: {
      top: new DOMRect(inner.left, inner.top, inner.width, p.top),
      bottom: new DOMRect(
        inner.left,
        inner.bottom - p.bottom,
        inner.width,
        p.bottom
      ),
      left: new DOMRect(inner.left, inner.top + p.top, p.left, middle),
      right: new DOMRect(
        inner.right - p.right,
        inner.top + p.top,
        p.right,
        middle
      ),
    },
  };
  const px = { margin, padding: pad };
  return BANDS.flatMap((band) => {
    const at = rects[band.kind][band.side];
    const figure = px[band.kind][band.side];
    return figure > 0 && at.width > 0 && at.height > 0
      ? [{ band, px: figure, rect: at }]
      : [];
  });
};

const washRectsForGap = (gapGeo: GapGeometry): WashRect[] =>
  gapGeo.lanes.map(({ rect: lane, radius }) => {
    const box =
      gapGeo.axis === "y"
        ? new DOMRect(
            lane.left,
            lane.top - (lane.height < 2 ? 2 : 0),
            lane.width,
            Math.max(4, lane.height)
          )
        : new DOMRect(
            lane.left - (lane.width < 2 ? 2 : 0),
            lane.top,
            Math.max(4, lane.width),
            lane.height
          );
    const r = Math.min(
      Math.min(box.width, box.height) / 2,
      Math.max(6, radius)
    );
    return {
      rect: box,
      radius: `${r}px`,
    };
  });

const insideExpanded = (
  pt: { x: number; y: number },
  box: DOMRect,
  pad: number
): boolean =>
  pt.x >= box.left - pad &&
  pt.x <= box.right + pad &&
  pt.y >= box.top - pad &&
  pt.y <= box.bottom + pad;

interface Point {
  x: number;
  y: number;
}
type Spots = Record<HandleId, Point | null>;

/** The grip whose handle stands nearest a point, within the reach that reveals one. */
const nearestGrip = (pt: Point, spots: Spots): TuneGrip | null => {
  let best: TuneGrip | null = null;
  let bestDist = HANDLE_PROXIMITY;
  for (const meta of HANDLES) {
    const spot = spots[meta.id];
    const dist = spot
      ? Math.hypot(pt.x - spot.x, pt.y - spot.y)
      : Number.POSITIVE_INFINITY;
    if (dist <= bestDist) {
      bestDist = dist;
      best = meta.grip;
    }
  }
  return best;
};

/** Which grip zone the pointer is currently approaching, for progressive handle reveal: on an element too small for its handles ({@link spreadSpots}), the nearest one, so no field's zone covers another's. */
const proximityGrip = (
  pt: Point | null,
  rect: DOMRect,
  { crowded, spots }: { crowded: boolean; spots: Spots },
  gapGeo: GapGeometry | null,
  band: Band | null
): TuneGrip | null => {
  if (!pt) {
    return null;
  }
  if (crowded) {
    return nearestGrip(pt, spots);
  }
  if (
    gapGeo &&
    (gapGeo.lanes.some((lane) => insideExpanded(pt, lane.rect, 10)) ||
      (spots.gap !== null &&
        Math.hypot(pt.x - spots.gap.x, pt.y - spots.gap.y) <= HANDLE_PROXIMITY))
  ) {
    return "gap";
  }
  if (band) {
    return bandGrip(band).grip;
  }
  const marginSpot = spots.margin;
  if (
    marginSpot &&
    pt.y >= rect.bottom - 2 &&
    Math.hypot(pt.x - marginSpot.x, pt.y - marginSpot.y) <= MARGIN_PROXIMITY
  ) {
    return "margin";
  }
  let bestGrip: TuneGrip | null = null;
  let bestDist = HANDLE_PROXIMITY;
  for (const meta of HANDLES) {
    if (meta.grip === "gap" || meta.grip === "margin") {
      continue;
    }
    const spot = spots[meta.id];
    if (!spot) {
      continue;
    }
    const dist = Math.hypot(pt.x - spot.x, pt.y - spot.y);
    if (dist <= bestDist) {
      bestDist = dist;
      bestGrip = meta.grip;
    }
  }
  return bestGrip;
};

/** Every way a handle can be moved out from where it belongs. */
const ANY_WAY: readonly Point[] = [
  { x: 0, y: 1 },
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 1, y: 1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: -1, y: -1 },
];
/** The way a padding's or a corner's handle faces, which it is moved by first; none for the gap's and the margin's. */
const facing = (meta: HandleMeta): readonly Point[] =>
  meta.grip === "gap" || meta.grip === "margin"
    ? []
    : [{ x: -meta.inward.x, y: -meta.inward.y }];

/** The fields in the order their handles take the room there is: those that stand inside the element first. */
const ROOM_ORDER: readonly TuneGrip[] = [
  "gap",
  "across",
  "down",
  "corner",
  "margin",
];

/** Whether a handle at a point stands whole inside the window, where a pointer reaches it. */
const inWindow = (at: Point): boolean =>
  at.x >= HANDLE_ROOM / 2 &&
  at.y >= HANDLE_ROOM / 2 &&
  at.x <= window.innerWidth - HANDLE_ROOM / 2 &&
  at.y <= window.innerHeight - HANDLE_ROOM / 2;

/** One way of a label's box: where it belongs, how long it is, the least and most its start may be, and where it goes. */
interface LabelSpan {
  at: number;
  belongs: number;
  least: number;
  most: number;
  size: number;
}
interface LabelBox {
  x: LabelSpan;
  y: LabelSpan;
}

/** The opposite sides of a box, each pair by the way they stand apart. */
const OPPOSITE: readonly (readonly ["x" | "y", BoxSide, BoxSide])[] = [
  ["x", "left", "right"],
  ["y", "top", "bottom"],
];

const heldIn = (span: LabelSpan, at: number): number =>
  Math.max(span.least, Math.min(at, span.most));

/** A label's box (as read, moved by `was`) kept whole in the window, the shortest way, where its mark's is in it; else where it belongs. */
const labelBox = (box: DOMRect, was: Point, near: DOMRect): LabelBox => {
  const { innerHeight, innerWidth } = window;
  const inside =
    near.right > 0 &&
    near.bottom > 0 &&
    near.left < innerWidth &&
    near.top < innerHeight;
  const span = (belongs: number, size: number, room: number): LabelSpan => {
    const made = {
      at: belongs,
      belongs,
      size,
      least: inside ? LABEL_INSET : Number.NEGATIVE_INFINITY,
      most: inside ? room - LABEL_INSET - size : Number.POSITIVE_INFINITY,
    };
    return { ...made, at: heldIn(made, belongs) };
  };
  return {
    x: span(box.left - was.x, box.width, innerWidth),
    y: span(box.top - was.y, box.height, innerHeight),
  };
};

/** Two labels that stand one after the other parted where they meet, each half the way, or one the whole way where the window holds the other. */
const partLabels = (first: LabelSpan, second: LabelSpan): void => {
  const over = () => first.at + first.size + FIGURE_GAP - second.at;
  if (over() <= 0) {
    return;
  }
  const half = over() / 2;
  first.at = heldIn(first, first.at - half);
  second.at = heldIn(second, second.at + half);
  second.at = heldIn(second, second.at + Math.max(0, over()));
  first.at = heldIn(first, first.at - Math.max(0, over()));
};

/** What presses the handles: the side of each one's press area, and the field whose handles a point of the window shows (`zoneAt`), which alone take presses there; null where every one is shown, and every one takes them. */
interface Presser {
  room: number;
  zoneAt: ((at: Point) => TuneGrip | null) | null;
}

/** Whether a field's handle is one that presses get to where it stands: inside the window, shown there, and no other field's press area over it. */
const reachable = (
  meta: HandleMeta,
  spots: Spots,
  { room, zoneAt }: Presser
): boolean => {
  const at = spots[meta.id];
  return (
    at !== null &&
    inWindow(at) &&
    (zoneAt === null || zoneAt(at) === meta.grip) &&
    HANDLES.every((other) => {
      const spot = spots[other.id];
      return (
        other.grip === meta.grip ||
        !spot ||
        Math.abs(spot.x - at.x) > room / 2 ||
        Math.abs(spot.y - at.y) > room / 2
      );
    })
  );
};

/** Whether two handles' press areas, squares of side `room` round each, have nothing in common. */
const areApart = (a: Point, b: Point, room: number): boolean =>
  Math.abs(a.x - b.x) >= room || Math.abs(a.y - b.y) >= room;

/** A field's handles that stand somewhere. */
const handlesOf = (grip: TuneGrip, spots: Spots): HandleMeta[] =>
  HANDLES.filter((meta) => meta.grip === grip && spots[meta.id] !== null);

/** Each field's handles where they belong, but one that would stand over another of its own (the top and bottom of a line of words): they do the same, so the first that is reached stays alone. */
function ownApart(spots: Spots, by: Presser): Spots {
  const out: Spots = { ...spots };
  for (const grip of ROOM_ORDER) {
    const mine = handlesOf(grip, spots);
    const first = [
      ...mine.filter((meta) => reachable(meta, spots, by)),
      ...mine,
    ];
    const kept: Point[] = [];
    for (const meta of new Set(first)) {
      const at = spots[meta.id] as Point;
      if (kept.every((one) => areApart(one, at, by.room))) {
        kept.push(at);
      } else {
        out[meta.id] = null;
      }
    }
  }
  return out;
}

/** Whether the handles that take presses at once stand clear where they belong: by a finger, which every one of them does, each of every other; by a pointer, a handle of each field where its field's alone are shown. */
function haveRoom(spots: Spots, by: Presser): boolean {
  if (by.zoneAt) {
    return ROOM_ORDER.every((grip) => {
      const mine = handlesOf(grip, spots);
      return (
        mine.length === 0 || mine.some((meta) => reachable(meta, spots, by))
      );
    });
  }
  const shown = HANDLES.flatMap((meta) => spots[meta.id] ?? []);
  return shown.every(
    (at, index) =>
      inWindow(at) &&
      shown.slice(index + 1).every((other) => areApart(at, other, by.room))
  );
}

/**
 * The handles with room for each one that shows, at any size of element: no
 * press area of one over another's that takes presses at the same time, so
 * each press opens the field its handle stands for. Where they have none
 * where they belong ({@link haveRoom}), each field in turn takes what is
 * left: a handle of its that stands clear stays, one that doesn't is left
 * out, and where none does one is moved out from the element, the shortest
 * way, to the first place clear of the rest and inside the window.
 */
const spreadSpots = (
  belong: Spots,
  by: Presser
): { crowded: boolean; spots: Spots } => {
  const spots = ownApart(belong, by);
  if (haveRoom(spots, by)) {
    return { crowded: false, spots };
  }
  const out: Spots = { ...belong };
  const taken: Point[] = [];
  const clear = (at: Point): boolean =>
    inWindow(at) && taken.every((one) => areApart(one, at, by.room));
  for (const grip of ROOM_ORDER) {
    const mine = handlesOf(grip, belong);
    let shown = 0;
    for (const meta of mine) {
      const at = belong[meta.id] as Point;
      if (clear(at)) {
        taken.push(at);
        shown += 1;
      } else {
        out[meta.id] = null;
      }
    }
    const moved = shown === 0 ? movedOut(mine, belong, clear) : null;
    if (moved) {
      out[moved.id] = moved.at;
      taken.push(moved.at);
    }
  }
  return { crowded: true, spots: out };
};

/** Of a field's handles, the one clear of the rest after the shortest move out the way it faces, and where; else any way (the window's edge is in the way of its own); null where the window has no room for one. */
const movedOut = (
  handles: HandleMeta[],
  spots: Spots,
  clear: (at: Point) => boolean
): { at: Point; id: HandleId } | null => {
  const furthest = Math.max(window.innerWidth, window.innerHeight);
  return (
    movedBy(handles, spots, clear, furthest, facing) ??
    movedBy(handles, spots, clear, furthest, () => ANY_WAY)
  );
};

/** The first of a field's handles clear of the rest as each is moved out by its `ways`, a step at a time; null where none is. */
const movedBy = (
  handles: HandleMeta[],
  spots: Spots,
  clear: (at: Point) => boolean,
  furthest: number,
  ways: (meta: HandleMeta) => readonly Point[]
): { at: Point; id: HandleId } | null => {
  for (let by = HANDLE_OUT_STEP; by <= furthest; by += HANDLE_OUT_STEP) {
    for (const meta of handles) {
      const from = spots[meta.id] as Point;
      for (const way of ways(meta)) {
        const at = {
          x: Math.round(from.x + way.x * by),
          y: Math.round(from.y + way.y * by),
        };
        if (clear(at)) {
          return { at, id: meta.id };
        }
      }
    }
  }
  return null;
};

const computeHandleSpots = (
  rect: DOMRect,
  pad: ReturnType<typeof padOf>,
  scale: number,
  radPx: number,
  gapGeo: GapGeometry | null,
  marginAt: DOMRect | null,
  room: number
): Spots => {
  const compact = rect.height < 48 || rect.width < 110;
  const cornerIn = Math.round(
    Math.min(
      Math.max(12, radPx * 0.7),
      Math.min(rect.width, rect.height) * 0.28
    )
  );
  const midX = Math.round(rect.left + rect.width / 2);
  const midY = Math.round(rect.top + rect.height / 2);
  const padXLeft = Math.round(
    pad.left > 0 ? rect.left + (pad.left * scale) / 2 : rect.left
  );
  const padXRight = Math.round(
    pad.right > 0 ? rect.right - (pad.right * scale) / 2 : rect.right
  );
  const padYTop = Math.round(
    pad.top > 0 ? rect.top + (pad.top * scale) / 2 : rect.top
  );
  const padYBottom = Math.round(
    pad.bottom > 0 ? rect.bottom - (pad.bottom * scale) / 2 : rect.bottom
  );
  return {
    "across-l": { x: padXLeft, y: midY },
    "across-r": { x: padXRight, y: midY },
    "down-t": { x: midX, y: padYTop },
    "down-b": { x: midX, y: padYBottom },
    "corner-tl": compact
      ? null
      : {
          x: Math.round(rect.left + cornerIn),
          y: Math.round(rect.top + cornerIn),
        },
    "corner-tr": {
      x: Math.round(rect.right - cornerIn),
      y: Math.round(rect.top + cornerIn),
    },
    "corner-br": compact
      ? null
      : {
          x: Math.round(rect.right - cornerIn),
          y: Math.round(rect.bottom - cornerIn),
        },
    "corner-bl": compact
      ? null
      : {
          x: Math.round(rect.left + cornerIn),
          y: Math.round(rect.bottom - cornerIn),
        },
    gap: gapGeo
      ? { x: Math.round(gapGeo.primary.x), y: Math.round(gapGeo.primary.y) }
      : null,
    // On the margin band under the pointer, else just under the element.
    margin: marginAt
      ? {
          x: Math.round(marginAt.left + marginAt.width / 2),
          y: Math.round(marginAt.top + marginAt.height / 2),
        }
      : {
          x: midX,
          // Clear of the bottom padding's handle, which stands on the edge itself where there is no padding.
          y: Math.max(Math.round(rect.bottom + 7), padYBottom + room / 2 + 1),
        },
  };
};

const buildPopManual = (
  grip: TuneGrip,
  info: TuneGripState,
  onPoint: (token: string | null) => void,
  onCommit: (token: string) => void
): HTMLFormElement => {
  const { property } = GRIP_FIELD[grip];
  const form = document.createElement("form");
  form.className = "pop-manual";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "pop-manual-input";
  input.setAttribute("inputmode", "decimal");
  input.setAttribute("spellcheck", "false");
  input.setAttribute("autocomplete", "off");
  input.setAttribute("aria-label", `Manual ${SHORT_TITLE[grip]} value`);
  input.placeholder = "e.g. 13px";
  const initial = info.manual ?? info.value;
  const num = Number.parseFloat(initial);
  input.value =
    info.manual ??
    (Number.isFinite(num) ? `${Math.round(num * 100) / 100}px` : "");

  const apply = document.createElement("button");
  apply.type = "submit";
  apply.className = "pop-manual-apply";
  apply.textContent = "Set";

  const previewCurrent = () => {
    const valid = validManualValue(property, input.value);
    const hasText = input.value.trim().length > 0;
    input.dataset.invalid = String(hasText && valid === null);
    apply.disabled = valid === null;
    if (valid !== null) {
      onPoint(manualStep(valid));
    }
  };

  input.addEventListener("input", previewCurrent);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      return;
    }
    event.stopPropagation();
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const delta =
        (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 4 : 1);
      const parsed = Number.parseFloat(input.value);
      const base = Number.isFinite(parsed) ? parsed : 0;
      const next =
        property === "margin" ? base + delta : Math.max(0, base + delta);
      input.value = `${Math.round(next * 100) / 100}px`;
      previewCurrent();
    }
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const valid = validManualValue(property, input.value);
    if (valid !== null) {
      onPoint(null);
      onCommit(manualStep(valid));
    }
  });
  form.append(input, apply);
  return form;
};

/** Whether a grip's Remove offer takes `side` away alone (or it is the field's one side), and it isn't removed yet: a band's Remove is drawn only then. */
const removesAlone = (info: TuneGripState, side: TuneSide): boolean => {
  const { remove } = info.offer;
  return (
    remove !== null &&
    !info.removed.includes(side) &&
    (remove.alone.includes(side) || remove.sides.every((one) => one === side))
  );
};

const buildPopHeader = (
  grip: TuneGrip,
  info: TuneGripState,
  onReset: () => void,
  onRemove: () => void
): HTMLDivElement => {
  const head = div("pop-head");
  const title = document.createElement("span");
  title.className = "pop-title";
  title.textContent = SHORT_TITLE[grip];
  const acts = div("pop-head-acts");
  head.append(title, acts);
  // Remove: what the title names, while nothing of it is removed yet.
  if (info.offer.remove && info.removed.length === 0) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "pop-remove";
    remove.textContent = tuneFaceWords.remove;
    remove.setAttribute(
      "aria-label",
      tuneFaceWords.removeSaid(tuneWords.grips[grip])
    );
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      onRemove();
    });
    acts.append(remove);
  }
  if (info.changed) {
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "pop-reset";
    reset.textContent = "Reset";
    reset.title = `Reset to ${info.was}`;
    reset.addEventListener("click", (event) => {
      event.stopPropagation();
      onReset();
    });
    acts.append(reset);
  }
  return head;
};

/** What is wrong with a grip's value, a line each ({@link TuneGripState}'s `lines`). */
const buildPopWhy = (lines: string[]): HTMLElement[] =>
  lines.map((line) => {
    const why = document.createElement("p");
    why.className = "pop-why";
    for (const { code, words } of codedRuns(line)) {
      const run = document.createElement(code ? "code" : "span");
      run.textContent = words;
      why.append(run);
    }
    return why;
  });

/** A `places` offer's list: each place the value could come from (what stands there, its condition, its file and line), the one a change writes marked. */
const buildPopPlaces = (
  info: TuneGripState,
  onPick: (index: number) => void
): HTMLDivElement => {
  const { change } = info.offer;
  const box = div("pop-places");
  box.setAttribute("role", "radiogroup");
  box.setAttribute("aria-label", tuneFaceWords.setIn);
  for (const spot of change.places) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "pop-place";
    row.setAttribute("role", "radio");
    row.setAttribute("aria-checked", String(spot.index === change.chosen));
    row.dataset.active = String(spot.index === change.chosen);
    row.title = spot.at;
    const set = document.createElement("span");
    set.className = "pop-place-set";
    set.textContent = spot.set;
    const note = document.createElement("span");
    note.className = "pop-place-note";
    note.textContent = spot.note ?? "";
    const at = document.createElement("span");
    at.className = "pop-place-at";
    at.textContent = spot.at.replace(FILE_DIR, "");
    row.append(set, note, at);
    row.addEventListener("click", (event) => {
      event.stopPropagation();
      if (spot.index !== change.chosen) {
        onPick(spot.index);
      }
    });
    box.append(row);
  }
  return box;
};

const buildPopStepRow = (
  grip: TuneGrip,
  step: TuneStep,
  info: TuneGripState,
  maxPx: number,
  onFocus: (token: string) => void,
  onPick: (token: string) => void
): HTMLButtonElement => {
  const selected = info.token === step.token;
  const row = document.createElement("button");
  row.type = "button";
  row.className = "pop-row";
  row.setAttribute("role", "option");
  row.setAttribute("aria-selected", String(selected));
  row.dataset.active = String(selected);
  row.dataset.changed = String(info.changed);
  row.dataset.token = step.token;

  const lead = div("pop-row-lead");
  if (grip === "corner") {
    lead.append(cornerIcon(step.value));
  } else {
    const track = div("pop-bar-track");
    const bar = div("pop-bar");
    const px = Number.parseFloat(step.value) || 0;
    bar.style.width = `${Math.max(12, Math.min(100, (px / maxPx) * 100))}%`;
    track.append(bar);
    lead.append(track);
  }
  const nameEl = document.createElement("span");
  nameEl.className = "pop-row-name";
  nameEl.textContent = step.name;
  lead.append(nameEl);

  const end = div("pop-row-end");
  const pxEl = document.createElement("span");
  pxEl.className = "pop-row-px";
  pxEl.textContent = figurePx(step.value);
  const check = div("pop-row-check");
  if (selected) {
    check.append(tickIcon());
  }
  end.append(pxEl, check);

  row.append(lead, end);
  row.addEventListener("focus", () => onFocus(step.token));
  row.addEventListener("click", (event) => {
    event.stopPropagation();
    onPick(step.token);
  });
  return row;
};

/** The popover at its handle's centre (`x`, `y`, in the top viewport), beside it and inside the window, at its size as last rendered. */
const placePop = (
  pop: HTMLElement,
  { h: popH, w: popW }: { h: number; w: number },
  x: number,
  y: number
) => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = x + 14;
  if (left + popW > vw - POP_MARGIN) {
    left = x - popW - 14;
  }
  left = Math.max(POP_MARGIN, Math.min(vw - popW - POP_MARGIN, left));
  let top = y - 24;
  if (top + popH > vh - POP_MARGIN) {
    top = vh - popH - POP_MARGIN;
  }
  top = Math.max(POP_MARGIN, top);
  pop.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
};

/** Tune's high-fidelity on-canvas marks and direct-manipulation controls in `shadow`. */
export function tuneMarks(
  shadow: ShadowRoot,
  act: (action: GripAction) => void
) {
  const sheet = document.createElement("style");
  sheet.textContent = STYLE;
  const root = div("tune");
  const ghostLayer = div("");
  const hoverBox = div("box hover");
  const reachLayer = div("");
  const washLayer = div("wash-layer");
  const boxLayer = div("box-layer");
  const edge = div("box edge");

  const tag = div("tag glass");
  const tagName = document.createElement("span");
  tagName.className = "name";
  // What a held handle turns, and its value or what the change moves: each its own element, set apart by the tag's gap.
  const tagField = document.createElement("span");
  tagField.className = "said";
  const tagSaid = document.createElement("span");
  tagSaid.className = "said";
  tag.append(tagName, tagField, tagSaid);

  const pill = div("pill");

  const pop = div("pop glass");
  pop.hidden = true;

  const buttons = new Map<HandleId, HTMLButtonElement>();
  for (const meta of HANDLES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "grip";
    button.dataset.grip = meta.grip;
    button.dataset.handle = meta.id;
    button.dataset.kind = meta.kind;
    button.dataset.reveal = "false";
    button.tabIndex = -1;
    button.setAttribute("aria-hidden", "true");
    button.style.cursor = meta.cursor;
    buttons.set(meta.id, button);
  }

  /** Each band's node: its figure, and Remove for its side while the pointer is on it. */
  const bandNodes = new Map<
    string,
    {
      chip: HTMLDivElement;
      node: HTMLDivElement;
      remove: HTMLButtonElement;
      value: HTMLSpanElement;
    }
  >();
  for (const band of BANDS) {
    const node = div("band");
    node.dataset.kind = band.kind;
    node.dataset.side = band.side;
    node.dataset.axis =
      band.side === "top" || band.side === "bottom" ? "x" : "y";
    node.hidden = true;
    const chip = div("band-chip");
    const value = document.createElement("span");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "band-remove";
    remove.title = tuneFaceWords.remove;
    remove.setAttribute(
      "aria-label",
      tuneFaceWords.removeSaid(`${band.kind} ${band.side}`)
    );
    remove.append(crossIcon());
    remove.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    remove.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      removeBand(band);
    });
    chip.append(value, remove);
    node.append(chip);
    boxLayer.append(node);
    bandNodes.set(`${band.kind}:${band.side}`, { chip, node, remove, value });
  }

  root.append(
    ghostLayer,
    hoverBox,
    reachLayer,
    washLayer,
    boxLayer,
    edge,
    tag,
    ...buttons.values(),
    pill,
    pop
  );
  shadow.append(sheet, root);

  let hovered: Element | null = null;
  let marking: Marking | null = null;
  let pointed: HandleMeta | null = null;
  let held: HandleMeta | null = null;
  /** The open popover: its handle, and its size as rendered, by which each paint stands it at the handle where the handle is drawn. */
  let openPop: {
    handle: HandleMeta;
    size: { h: number; w: number };
    x: number;
    y: number;
  } | null = null;
  let gapGeo: GapGeometry | null = null;
  let pointer: { x: number; y: number } | null = null;
  /** Whether the person last pressed by touch; before any press, whether a finger is what this screen is pressed with. */
  let touched = window.matchMedia("(pointer: coarse)").matches;
  /** Whether the chosen element's handles all stand ({@link FINGER_ROOM}): it was chosen by touch, or touched since. */
  let byFinger = touched;
  /** The chosen element's bands as last drawn, and the one under the pointer. */
  let bands: { band: Band; px: number; rect: DOMRect }[] = [];
  let onBand: Band | null = null;
  /** The margin side a held margin handle grows away from. */
  let marginSide: BoxSide = "bottom";
  let hoverShown = false;
  let selectionShown = false;
  let pillShown = false;
  /** A paint's writes that wait on every one before them having its style ({@link readSettled}): each a transition's second half. */
  let waits: (() => void)[] = [];
  let frame = 0;
  /** How the shown selection goes at the next paint, after another element was chosen or none; null when it stays. */
  let leaving: "ghost" | "hide" | null = null;
  /** What takes back the ask that paints the chosen element once the page is laid out ({@link paintLaidOut}); null when none waits. */
  let laidOut: { disconnect: () => void } | null = null;
  /** The chosen element's box as that notice gave it, for the paint it starts. */
  let laidBox: { box: DOMRectReadOnly; el: Element } | null = null;
  /** The box, in the top viewport, the edge was last drawn at for the element chosen or read; null when none stands. */
  let shownAt: DOMRect | null = null;
  /** An element's box in the top viewport: the notice's where it just gave one, else read (layout clean by then). */
  const boxOf = (el: Element): DOMRect =>
    laidBox?.el === el ? inTop(el, DOMRect.fromRect(laidBox.box)) : rectOf(el);

  /** The step the open menu draws as the pointer or the focus stands on it; null for none. */
  let stepPointed: string | null = null;
  const pointAt = (token: string | null) => {
    if (openPop && token !== stepPointed) {
      stepPointed = token;
      act({ grip: openPop.handle.grip, point: token });
    }
  };

  /**
   * The open popover's words are to be drawn anew for what is marked now:
   * with the next paint's writes, in its frame's step. Written as a message
   * marked the element again, they were laid out by the next settle, with a
   * walk of the page's every layer, 14 ms of a task in WebKit with 400 rows
   * more as a change was handed to the agent with the popover open.
   */
  let popDue = false;
  const closePop = () => {
    if (!openPop) {
      return;
    }
    const {
      handle: { grip },
    } = openPop;
    openPop = null;
    pop.hidden = true;
    pop.replaceChildren();
    stepPointed = null;
    act({ grip, point: null });
    repaint();
  };

  const renderPop = () => {
    if (!(openPop && marking)) {
      pop.hidden = true;
      return;
    }
    const { grip } = openPop.handle;
    const info = marking.grips[grip];
    const opening = pop.hidden !== false;
    pop.hidden = false;
    pop.replaceChildren();
    pop.append(
      buildPopHeader(
        grip,
        info,
        () => {
          act({ grip, reset: true });
          closePop();
        },
        () => {
          act({ grip, remove: [] });
          closePop();
        }
      )
    );
    pop.append(
      buildPopManual(
        grip,
        info,
        (token) => act({ grip, point: token }),
        (token) => {
          act({ grip, step: token });
          closePop();
        }
      )
    );
    if (info.off && !info.manual) {
      const off = div("pop-off");
      const dot = document.createElement("span");
      dot.className = "pop-off-dot";
      const code = document.createElement("span");
      code.className = "pop-off-code";
      code.textContent = info.off;
      const note = document.createElement("span");
      note.textContent = "not a token";
      off.append(dot, code, note);
      pop.append(off);
    }
    pop.append(...buildPopWhy(info.lines));
    if (info.offer.change.places.length > 0 && info.removed.length === 0) {
      pop.append(buildPopPlaces(info, (index) => act({ grip, source: index })));
    }
    {
      const list = div("pop-list");
      list.setAttribute("role", "listbox");
      list.setAttribute("aria-label", SHORT_TITLE[grip]);
      const maxPx = Math.max(
        1,
        ...info.steps.map((s) => {
          const n = Number.parseFloat(s.value);
          return Number.isFinite(n) && n < 200 ? n : 0;
        })
      );
      for (const step of info.steps) {
        list.append(
          buildPopStepRow(grip, step, info, maxPx, pointAt, (token) => {
            pointAt(null);
            if (token !== info.token) {
              act({ grip, step: token });
            }
            closePop();
          })
        );
      }
      pop.append(list);
    }
    measurePop(opening);
  };

  /**
   * The open popover's size read in the next frame's step, laid out with
   * it, and the popover placed there by it, unseen till then as it opens
   * (`opening`): read as it was written, in the press's task or a message's,
   * it laid the page out and walked its every layer, 12 to 24 ms in WebKit
   * with 400 rows more.
   */
  const measurePop = (opening: boolean) => {
    const size = { h: 240, w: 216 };
    const read = () => {
      size.w = pop.offsetWidth || size.w;
      size.h = pop.offsetHeight || size.h;
    };
    const stand = () => {
      pop.style.visibility = "";
      if (openPop) {
        openPop.size = size;
        placePop(pop, size, openPop.x, openPop.y);
      }
    };
    if (inLaidOutFrame(shadow, read, true)) {
      pop.style.visibility = opening ? "hidden" : "";
      inLaidOutFrame(shadow, stand);
    } else {
      // The marks' box out of the document: nothing of it is drawn.
      stand();
    }
  };

  /** The gap's lanes washed while its handle is active; padding and margin stand as bands at all times. */
  const syncWashes = (active: HandleMeta | null) => {
    const rects: WashRect[] =
      active?.grip === "gap" && gapGeo ? washRectsForGap(gapGeo) : [];
    if (rects.length === 0) {
      washLayer.dataset.shown = "false";
      return;
    }
    while (washLayer.childElementCount < rects.length) {
      washLayer.append(div("box wash"));
    }
    while (washLayer.childElementCount > rects.length) {
      washLayer.lastElementChild?.remove();
    }
    for (const [index, entry] of rects.entries()) {
      place(
        washLayer.children[index] as HTMLDivElement,
        entry.rect,
        entry.radius
      );
    }
    washLayer.dataset.shown = "true";
  };

  const updatePill = (one: Marking, spots: Spots) => {
    const active = held ?? pointed;
    const spot = active && !openPop ? spots[active.id] : null;
    if (!(active && spot)) {
      pill.dataset.shown = "false";
      pillShown = false;
      return;
    }
    const info = one.grips[active.grip];
    const below =
      active.id === "corner-tl" ||
      active.id === "corner-tr" ||
      active.id === "down-t";
    pill.dataset.instant = String(!pillShown || held !== null);
    pill.style.left = `${spot.x}px`;
    pill.style.top = `${spot.y}px`;
    pill.dataset.below = String(below);
    if (info.off) {
      pill.dataset.tone = "warn";
    } else if (held || info.changed) {
      pill.dataset.tone = "tune";
    } else {
      pill.dataset.tone = "default";
    }
    pill.textContent = info.said || info.short;
    if (!pillShown) {
      waits.push(() => {
        pill.dataset.instant = String(held !== null);
        pill.dataset.shown = "true";
      });
    }
    pillShown = true;
  };

  const updateHandleButton = (
    meta: HandleMeta,
    button: HTMLButtonElement,
    spot: { x: number; y: number } | null,
    info: TuneGripState,
    revealed: boolean
  ) => {
    if (!spot) {
      button.dataset.reveal = "false";
      button.dataset.state = "rest";
      button.dataset.open = "false";
      button.tabIndex = -1;
      button.setAttribute("aria-hidden", "true");
      return;
    }
    button.style.left = `${spot.x}px`;
    button.style.top = `${spot.y}px`;
    button.tabIndex = 0;
    button.removeAttribute("aria-hidden");
    button.dataset.state = held?.id === meta.id ? "held" : "rest";
    button.dataset.open = openPop?.handle.id === meta.id ? "true" : "false";
    button.dataset.changed = String(info.changed);
    button.dataset.off = String(Boolean(info.off));
    button.dataset.pending = String(info.pending);
    button.toggleAttribute("aria-busy", info.pending);
    orientHandle(meta, button);
    // Shown in the frame that places it: eased in from its starting style where it wasn't shown.
    button.dataset.reveal = String(revealed);
    button.setAttribute(
      "aria-label",
      tuneWords.grip(tuneWords.grips[meta.grip], info.said)
    );
  };

  /** A handle that lies along what it drags: the gap's across its lanes, the margin's across the side band it stands on. */
  const orientHandle = (meta: HandleMeta, button: HTMLButtonElement) => {
    if (meta.id === "gap" && gapGeo) {
      button.dataset.axis = gapGeo.axis;
      button.style.cursor = gapGeo.axis === "x" ? "ew-resize" : "ns-resize";
    }
    if (meta.id === "margin") {
      const onSide = onBand?.kind === "margin" ? onBand.side : "bottom";
      const side = held ? marginSide : onSide;
      const sideways = side === "left" || side === "right";
      button.dataset.upright = String(sideways);
      button.style.cursor = sideways ? "ew-resize" : "ns-resize";
    }
  };

  let lastChosenRect: DOMRect | null = null;
  let lastChosenSpots: ReturnType<typeof spreadSpots> | null = null;
  let lastChosenOne: Marking | null = null;

  /** The open popover stood at its handle as a paint draws it: it follows the element as the marks do. */
  const followPop = (spots: Spots) => {
    const anchor = openPop ? spots[openPop.handle.id] : null;
    if (openPop && anchor) {
      openPop.x = anchor.x;
      openPop.y = anchor.y;
      placePop(pop, openPop.size, anchor.x, anchor.y);
    }
  };

  const placeHandles = (
    one: Marking,
    rect: DOMRect,
    pad: ReturnType<typeof padOf>,
    scale: number,
    radPx: number
  ) => {
    const marginAt =
      onBand?.kind === "margin"
        ? (bands.find(
            (each) =>
              each.band.kind === "margin" && each.band.side === onBand?.side
          )?.rect ?? null)
        : null;
    const room = byFinger ? FINGER_ROOM : HANDLE_ROOM;
    const spotsWith = (at: DOMRect | null) =>
      computeHandleSpots(rect, pad, scale, radPx, gapGeo, at, room);
    // Asked of the handles where they belong, whatever the pointer is over now: they never move under it.
    const belong = spotsWith(null);
    const by: Presser = {
      room,
      zoneAt: byFinger
        ? null
        : (at) =>
            proximityGrip(
              at,
              rect,
              { crowded: false, spots: belong },
              gapGeo,
              bandUnder(at)
            ),
    };
    const spaced = spreadSpots(belong, by);
    // A margin's side under the pointer has the margin's handle on it, which is its field's only one.
    const spread =
      spaced.crowded || !marginAt
        ? spaced
        : {
            crowded: false,
            spots: { ...spaced.spots, margin: spotsWith(marginAt).margin },
          };
    const { spots } = spread;
    lastChosenRect = rect;
    lastChosenSpots = spread;
    lastChosenOne = one;
    followPop(spots);
    const activeGrip =
      held?.grip ??
      openPop?.handle.grip ??
      pointed?.grip ??
      proximityGrip(pointer, rect, spread, gapGeo, onBand);
    for (const meta of HANDLES) {
      const button = buttons.get(meta.id);
      if (button) {
        updateHandleButton(
          meta,
          button,
          spots[meta.id],
          one.grips[meta.grip],
          byFinger || activeGrip === meta.grip
        );
      }
    }
    updatePill(one, spots);
  };

  /** Lightweight pointermove update: refreshes proximity handle reveal without re-measuring layout or computed styles. */
  const updateProximity = () => {
    if (
      byFinger ||
      !(lastChosenOne && lastChosenRect && lastChosenSpots && marking)
    ) {
      return;
    }
    const nowOn = bandAt(pointer);
    if (
      held === null &&
      (nowOn?.kind !== onBand?.kind || nowOn?.side !== onBand?.side)
    ) {
      onBand = nowOn;
      // Its chip turns interactive, and a margin side's handle moves onto it.
      repaint();
      return;
    }
    const activeGrip =
      held?.grip ??
      openPop?.handle.grip ??
      pointed?.grip ??
      proximityGrip(pointer, lastChosenRect, lastChosenSpots, gapGeo, onBand);
    for (const meta of HANDLES) {
      const button = buttons.get(meta.id);
      const spot = lastChosenSpots.spots[meta.id];
      if (!(button && spot)) {
        continue;
      }
      const info = lastChosenOne.grips[meta.grip];
      if (!info) {
        continue;
      }
      const revealed =
        Boolean(spot) &&
        (activeGrip === meta.grip ||
          held?.id === meta.id ||
          openPop?.handle.id === meta.id ||
          pointed?.id === meta.id);
      button.dataset.reveal = String(revealed);
    }
  };

  let tagHeight = 24;
  /** The box the name capsule stands by. */
  let taggedRect: DOMRect | null = null;
  const placeTag = (rect: DOMRect) => {
    taggedRect = rect;
    const below = rect.top - TAG_GAP - tagHeight < 0;
    tag.toggleAttribute("data-below", below);
    tag.style.left = `${Math.max(0, rect.left)}px`;
    tag.style.top = `${below ? rect.bottom + TAG_GAP : rect.top - TAG_GAP}px`;
  };

  /** Every node a paint wrote given its style in one recalculation, the labels read; what is written then: the labels kept inside the window, and what waited on the recalculation. */
  const readSettled = (): (() => void) => {
    flush(root);
    const writes = [placeLabels(), ...waits];
    waits = [];
    return () => {
      for (const write of writes) {
        write();
      }
    };
  };

  /** What the last settling writes once its frame begins, and the paint it settles; null when nothing waits. */
  let settled: { frame: number; write: () => void; paint: number } | null =
    null;
  const writeSettled = () => {
    const due = settled;
    settled = null;
    if (due) {
      cancelAnimationFrame(due.frame);
      due.write();
      wrote(due.paint);
    }
  };

  /** The paints {@link mark} began, counted, and the last of them whose settle is written. */
  let painted = 0;
  let written = 0;
  /** What waits on a paint ({@link drawn}): each released once that paint's settle is written and the browser has drawn it. */
  let drawnWaits: { paint: number; done: () => void }[] = [];
  /** Paint `which` settled and written: what waits on it goes on in a task after the browser's rendering of the frame that wrote it. */
  const wrote = (which: number) => {
    written = Math.max(written, which);
    nextTask().then(() => {
      const due = drawnWaits.filter((one) => one.paint <= written);
      drawnWaits = drawnWaits.filter((one) => one.paint > written);
      for (const one of due) {
        one.done();
      }
    });
  };

  /** The last paint {@link markNow} began, settled and drawn by the browser (the public `drawn`). */
  const drawnNow = (): Promise<void> => {
    if (written >= painted || document.hidden) {
      return Promise.resolve();
    }
    return new Promise((done) => {
      drawnWaits.push({ paint: painted, done });
    });
  };

  /**
   * The root's fades ended ({@link fadesEnded}), read in the next frame's
   * rendering step (laid-out.ts), where the browser has styled and laid out
   * the page: reading the root's animations asks the document's style and
   * layout, and in a task, in Chromium, paid what the page had left due as
   * Tune turned on, a page still hydrating: 118 and 1,369 ms at 4x in dev.
   * At once where the root isn't drawn.
   */
  const fadesLaidOut = (): Promise<unknown> =>
    new Promise((done) => {
      if (!inLaidOutFrame(shadow, () => done(fadesEnded(root)), true)) {
        done(fadesEnded(root));
      }
    });

  /** The warm-up under way ({@link warm}), with the element of Tune's own it draws round; null while none is. */
  let warming: { target: HTMLElement } | null = null;
  let warmed = false;
  /** A pick came while the warm-up stood: the root shows again in the draw that writes the pick's marks. */
  let unseenTillDraw = false;
  const unmask = () => {
    delete root.dataset.unseen;
    root.inert = false;
  };

  /** What takes back the read {@link settleLaidOut} waits for; null while none is due. */
  let settling: (() => void) | null = null;
  /**
   * {@link readSettled} in the next frame's rendering step, once the browser
   * has styled and laid out what a paint wrote (laid-out.ts, a read before
   * any write there), and its writes as the frame after begins: the
   * recalculation of every mark (7 to 10 ms in WebKit, and a walk of every
   * layer of the page for a label moved) is the browser's step both times,
   * never forced in a task of a pick's. Read in an IntersectionObserver's
   * notice instead, which comes after the frame is painted, it paid what
   * the page had changed since (47 to 118 ms in WebKit as Tune turned on
   * with 400 rows more). A paint meanwhile waits for its own, with what
   * waits still.
   */
  const settleLaidOut = () => {
    settling?.();
    const begun = painted;
    const read = () => {
      if (settling !== takeBack) {
        return;
      }
      settling = null;
      settled = {
        frame: requestAnimationFrame(writeSettled),
        write: readSettled(),
        paint: begun,
      };
    };
    const takeBack = inLaidOutFrame(shadow, read, true);
    if (!takeBack) {
      // The marks' box out of the document: what waits is read now.
      settling = null;
      settled = {
        frame: requestAnimationFrame(writeSettled),
        write: readSettled(),
        paint: begun,
      };
      return;
    }
    settling = takeBack;
    holdClock(() => settling === takeBack);
  };

  /** How far each label is moved from where it belongs. */
  const moves = new WeakMap<HTMLElement, Point>();
  /** Where each label stands, as the last settling placed it: asked as the pointer moves, before the browser has styled the frame. */
  const labelsAt = new WeakMap<HTMLElement, DOMRect>();

  const chipOf = (kind: Band["kind"], side: BoxSide) =>
    bandNodes.get(`${kind}:${side}`)?.chip;

  /** Each label shown, where it stands: whole in the window where its mark is in it. */
  const readLabels = (): Map<HTMLElement, LabelBox> => {
    const shown = new Map<HTMLElement, LabelBox>();
    const read = (label: HTMLElement | undefined, near: DOMRect | null) => {
      if (label && near) {
        const was = moves.get(label) ?? { x: 0, y: 0 };
        shown.set(label, labelBox(label.getBoundingClientRect(), was, near));
      }
    };
    for (const { band, rect } of boxLayer.hidden ? [] : bands) {
      read(chipOf(band.kind, band.side), rect);
    }
    read(selectionShown ? tag : undefined, taggedRect);
    read(pillShown ? pill : undefined, taggedRect);
    return shown;
  };

  /** The labels kept inside the window, a side's figure clear of the opposite side's: all read, and what writes them all. */
  const placeLabels = (): (() => void) => {
    const shown = readLabels();
    for (const kind of ["margin", "padding"] as const) {
      for (const [axis, from, to] of OPPOSITE) {
        const first = shown.get(chipOf(kind, from) as HTMLElement);
        const second = shown.get(chipOf(kind, to) as HTMLElement);
        if (first && second) {
          partLabels(first[axis], second[axis]);
        }
      }
    }
    return () => {
      for (const [label, { x, y }] of shown) {
        moveLabel(label, { x: x.at - x.belongs, y: y.at - y.belongs });
        labelsAt.set(label, new DOMRect(x.at, y.at, x.size, y.size));
      }
    };
  };

  const moveLabel = (label: HTMLElement, to: Point) => {
    const was = moves.get(label) ?? { x: 0, y: 0 };
    if (to.x !== was.x || to.y !== was.y) {
      moves.set(label, to);
      label.style.transform =
        to.x || to.y ? `translate(${to.x}px, ${to.y}px)` : "";
    }
  };

  const snapHidden = (node: HTMLElement) => {
    node.dataset.snap = "true";
    node.dataset.shown = "false";
    waits.push(() => {
      node.dataset.snap = "false";
    });
  };

  const spawnGhost = (
    from: HTMLElement,
    className: string,
    currentOpacity: number
  ) => {
    if (
      !(from.style.width && Number.isFinite(currentOpacity)) ||
      currentOpacity < 0.02
    ) {
      return;
    }
    const ghost = div(`box ${className}`);
    ghost.style.translate = from.style.translate;
    ghost.style.width = from.style.width;
    ghost.style.height = from.style.height;
    ghost.style.borderRadius = from.style.borderRadius;
    ghost.dataset.snap = "true";
    ghost.style.opacity = String(currentOpacity);
    ghostLayer.append(ghost);
    waits.push(() => {
      ghost.dataset.snap = "false";
      ghost.style.opacity = "0";
    });
    // Within a frame: a node with a layer taken away is the browser's own step there, else the next task's that computes a style ({@link draw}).
    const remove = () => {
      requestAnimationFrame(() => {
        ghost.remove();
      });
    };
    ghost.addEventListener("transitionend", remove, { once: true });
    setTimeout(remove, 400);
  };

  const insideOf = (pt: Point, box: DOMRect): boolean =>
    pt.x >= box.left &&
    pt.x <= box.right &&
    pt.y >= box.top &&
    pt.y <= box.bottom;
  /** The band whose own rect a point of the top viewport is in. */
  const bandUnder = (pt: Point): Band | null =>
    // Padding first: it lies inside the margin's own box.
    (["padding", "margin"] as const).flatMap((kind) =>
      bands.filter((one) => one.band.kind === kind && insideOf(pt, one.rect))
    )[0]?.band ?? null;
  /** The band the pointer is on: the one under it, or the one it was on while it is over that one's chip, which hangs past it. */
  const bandAt = (pt: Point | null): Band | null => {
    if (!pt) {
      return null;
    }
    const under = bandUnder(pt);
    if (under || !onBand) {
      return under;
    }
    const chip = chipOf(onBand.kind, onBand.side);
    const box = chip && labelsAt.get(chip);
    return box && insideOf(pt, box) ? onBand : null;
  };

  /** The chosen element's box drawn: each band that isn't 0 with its figure, the active grip's bands marked, the one under the pointer offering Remove for its side. */
  const paintBands = (
    one: Marking,
    drawn: { band: Band; px: number; rect: DOMRect }[],
    active: HandleMeta | null
  ) => {
    bands = drawn;
    if (
      onBand &&
      !drawn.some(
        (each) =>
          each.band.kind === onBand?.kind && each.band.side === onBand.side
      )
    ) {
      onBand = null;
    }
    const activeGrip = held?.grip ?? active?.grip ?? null;
    for (const band of BANDS) {
      const parts = bandNodes.get(`${band.kind}:${band.side}`);
      const at = drawn.find(
        (each) => each.band.kind === band.kind && each.band.side === band.side
      );
      if (!parts) {
        continue;
      }
      parts.node.hidden = !at;
      if (!at) {
        continue;
      }
      const { grip } = bandGrip(band);
      const info = one.grips[grip];
      const hover =
        onBand?.kind === band.kind &&
        onBand.side === band.side &&
        held === null;
      place(parts.node, at.rect);
      parts.value.textContent = figurePx(String(at.px));
      parts.node.dataset.active = String(activeGrip === grip);
      parts.node.dataset.hover = String(hover);
      const offered = removesAlone(info, band.side);
      parts.remove.dataset.offered = String(offered);
      parts.remove.tabIndex = hover && offered ? 0 : -1;
    }
  };

  /** Remove pressed on a band: its side alone (a band offers Remove only where its offer takes that side away alone). */
  const removeBand = (band: Band) => {
    const one = marking;
    if (!one) {
      return;
    }
    const { grip } = bandGrip(band);
    if (removesAlone(one.grips[grip], band.side)) {
      act({ grip, remove: [band.side] });
    }
  };

  /** All a paint of the chosen element reads of the page and of its own nodes. */
  const readChosen = (one: Marking) => {
    const rect = boxOf(one.el);
    const style = styleOf(one.el);
    const scale = scaleOf(one.el, rect);
    const measuredTagH = tag.offsetHeight;
    if (measuredTagH > 0) {
      tagHeight = measuredTagH;
    }
    return {
      rect,
      scale,
      pad: padOf(style),
      margin: marginOf(style),
      border: borderOf(style),
      radius: radiusOf(style, scale),
      radPx: firstRadiusPx(style, scale),
      gaps: measureGaps(one.el),
      otherRects: one.reach
        .filter((el) => el !== one.el && isShown(el))
        .map(rectOf),
    };
  };

  /** The selection's outline shown, in the frame that paints it: eased in where none stood, from its starting style (`@starting-style`, the layer it stands in shown in the same frame). */
  const showEdge = () => {
    edge.dataset.shown = "true";
    tag.dataset.shown = "true";
    selectionShown = true;
  };

  const paintChosen = (one: Marking, read: ReturnType<typeof readChosen>) => {
    const { rect, scale, pad, margin, border, radius, radPx, otherRects } =
      read;
    gapGeo = read.gaps;
    place(edge, rect, radius);
    const active = held ?? pointed ?? openPop?.handle ?? null;
    edge.dataset.engaged = String(Boolean(active));
    syncWashes(active);
    paintBands(one, bandRects(rect, pad, margin, border, scale), active);
    placeTag(rect);
    showEdge();
    tagName.textContent = one.name;
    const activeInfo = held ? one.grips[held.grip] : null;
    tagField.textContent = held ? SHORT_TITLE[held.grip] : "";
    tagSaid.textContent = activeInfo ? activeInfo.said : one.tag;
    for (const part of [tagField, tagSaid]) {
      part.hidden = part.textContent === "";
      part.toggleAttribute("data-active", held !== null);
    }
    placeHandles(one, rect, pad, scale, radPx);
    while (reachLayer.childElementCount < otherRects.length) {
      reachLayer.append(div("box reach"));
    }
    while (reachLayer.childElementCount > otherRects.length) {
      reachLayer.lastElementChild?.remove();
    }
    for (const [index, otherRect] of otherRects.entries()) {
      place(reachLayer.children[index] as HTMLElement, otherRect, radius);
    }
  };

  /** An element's box and its corners, as an outline takes them. */
  const readOutline = (el: Element): { radius: string; rect: DOMRect } => {
    const rect = boxOf(el);
    return { rect, radius: radiusOf(styleOf(el), scaleOf(el, rect)) };
  };

  const snapHandleHidden = (button: HTMLButtonElement) => {
    button.dataset.snap = "true";
    button.dataset.reveal = "false";
    button.dataset.state = "rest";
    button.dataset.open = "false";
    waits.push(() => {
      button.dataset.snap = "false";
    });
  };

  const setSelectionVisible = (shown: boolean) => {
    reachLayer.hidden = !shown;
    boxLayer.hidden = !shown;
    if (!shown) {
      edge.dataset.shown = "false";
      tag.dataset.shown = "false";
      washLayer.dataset.shown = "false";
      pill.dataset.shown = "false";
      selectionShown = false;
      pillShown = false;
      for (const button of buttons.values()) {
        button.dataset.reveal = "false";
        button.dataset.state = "rest";
        button.dataset.open = "false";
        button.tabIndex = -1;
        button.setAttribute("aria-hidden", "true");
      }
    }
  };

  /** The old selection let go: faded out as a ghost where another is chosen, hidden where none is. */
  const letGoSelection = (how: "ghost" | "hide", opacity: number) => {
    if (how === "ghost") {
      spawnGhost(edge, "edge", opacity);
      snapHidden(edge);
      for (const button of buttons.values()) {
        snapHandleHidden(button);
      }
    } else {
      edge.dataset.shown = "false";
    }
    tag.dataset.shown = "false";
    selectionShown = false;
  };

  const paintHover = (over: ReturnType<typeof readOutline> | null) => {
    if (!over) {
      hoverBox.dataset.shown = "false";
      hoverShown = false;
      return;
    }
    if (hoverShown) {
      place(hoverBox, over.rect, over.radius);
    } else {
      hoverBox.dataset.snap = "true";
      place(hoverBox, over.rect, over.radius);
      hoverBox.dataset.snap = "false";
    }
    hoverBox.dataset.shown = "true";
    hoverShown = true;
  };

  /** All a paint reads of the page and of the marks' own nodes, what it draws told apart: the chosen element, and the one under the pointer. */
  const readMarks = () => {
    const over =
      hovered && isShown(hovered) && hovered !== marking?.el
        ? readOutline(hovered)
        : null;
    const target = marking?.el ?? null;
    // Under a float of the page that covers the element (a popover opened after the pick), the marks hide, as pins do.
    const stands = target !== null && isShown(target) && !coveredOver(target);
    return {
      of: { marking },
      over,
      chosen: marking && stands ? readChosen(marking) : null,
      // What the outline let go fades from.
      opacity:
        leaving === "ghost"
          ? Number.parseFloat(getComputedStyle(edge).opacity)
          : 0,
    };
  };

  /**
   * The marks drawn anew: every read first ({@link readMarks}), while the
   * page's own layout stands, then every write, as a frame begins, then one
   * recalculation for them all, the browser's own where it can be. A read
   * between two writes would pay one each, and what is written outside a
   * frame is paid by whichever task of a pick's computes a style next.
   */
  const draw = ({
    chosen,
    of,
    opacity,
    over,
  }: ReturnType<typeof readMarks>) => {
    writeSettled();
    if (of.marking !== marking) {
      // Read for what is marked no more: what is marked now has its own paint due.
      return;
    }
    shownAt = chosen?.rect ?? null;
    if (leaving) {
      letGoSelection(leaving, opacity);
      leaving = null;
    }
    paintHover(over);
    root.dataset.touch = String(byFinger);
    setSelectionVisible(chosen !== null);
    if (marking && chosen) {
      paintChosen(marking, chosen);
    }
    if (unseenTillDraw) {
      unseenTillDraw = false;
      unmask();
    }
    if (popDue) {
      popDue = false;
      renderPop();
    }
    settleLaidOut();
  };

  /** Read and drawn in the frame that begins now. */
  const paint = () => {
    frame = 0;
    draw(readMarks());
  };

  /** Whether a float of the page stands over `el`'s middle (top-layer.ts `coveredByFloat`): a tooltip clipping its edge leaves the marks. */
  const coveredOver = (el: Element): boolean => {
    const box = el.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    return coveredByFloat(
      el,
      (float) =>
        x >= float.left &&
        x <= float.right &&
        y >= float.top &&
        y <= float.bottom
    );
  };

  /** The marks drawn anew once: a paint due covers what is asked meanwhile. */
  const repaint = () => {
    if (!(frame || laidOut)) {
      paintLaidOut();
    }
  };
  /**
   * Paints the chosen element in the next frame's rendering step, once the
   * browser has laid the page out for it (laid-out.ts): read there, the
   * marks force nothing of the page's; written there, the outline and the
   * handles are painted in that very frame, the one a press lands in.
   * Every paint is one: no task of a pick's (the press's, the selection's)
   * and no frame's callback reads layout, which would force the page's
   * pending style and layout into it (a handle dragged, painted as its frame
   * began, paid each step's own restyle there: 13 to 24 ms of 12 to 17
   * frames a drag in WebKit with 400 rows more; the marks of an element a
   * keep's update had just taken out, the whole page's, 85 to 114 ms in dev).
   * A repaint asked meanwhile waits for it. As the next frame begins only
   * where the marks' box is out of the document, and nothing of it is drawn.
   */
  const paintLaidOut = () => {
    laidOut?.disconnect();
    laidOut = null;
    cancelAnimationFrame(frame);
    frame = 0;
    const asked = {
      disconnect: () => {
        takeBack?.();
      },
    };
    const takeBack = inLaidOutFrame(shadow, () => {
      if (laidOut !== asked) {
        return;
      }
      laidOut = null;
      paint();
    });
    if (takeBack) {
      laidOut = asked;
    } else {
      frame = requestAnimationFrame(paint);
    }
  };

  onFloats(() => {
    if (marking) {
      repaint();
    }
  });

  const togglePopAt = (meta: HandleMeta) => {
    if (openPop?.handle.id === meta.id) {
      closePop();
      return;
    }
    // Where the last paint drew the handle.
    const at = lastChosenSpots?.spots[meta.id] ?? { x: 0, y: 0 };
    openPop = { handle: meta, size: { w: 0, h: 0 }, x: at.x, y: at.y };
    renderPop();
  };

  /** Whether the held handle drags: a grip with no step to move to drags nowhere, and a press opens its popover, which takes a typed value. */
  const dragsNow = (meta: HandleMeta): boolean =>
    held?.id === meta.id && (marking?.grips[meta.grip].steps.length ?? 0) > 0;

  const wireHandle = (meta: HandleMeta, button: HTMLButtonElement) => {
    const drag: {
      moved: boolean;
      /** The press let go where it began: its click opens the menu. */
      pressed: boolean;
      stepped: number;
      x: number;
      y: number;
    } = { x: 0, y: 0, stepped: 0, moved: false, pressed: false };
    button.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        // Uncaptured pointer fallback.
      }
      held = meta;
      marginSide = onBand?.kind === "margin" ? onBand.side : "bottom";
      drag.x = event.clientX;
      drag.y = event.clientY;
      drag.stepped = 0;
      drag.moved = false;
      drag.pressed = false;
      repaint();
    });
    button.addEventListener("pointermove", (event) => {
      if (!dragsNow(meta)) {
        return;
      }
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < CLICK_SLOP) {
          return;
        }
        drag.moved = true;
        closePop();
      }
      let way = meta.inward;
      if (meta.id === "gap" && gapGeo?.axis === "x") {
        way = { x: 1, y: 0 };
      } else if (meta.id === "margin") {
        way = OUTWARD[marginSide];
      }
      const steps = Math.trunc((dx * way.x + dy * way.y) / STEP_PX);
      if (steps !== drag.stepped) {
        act({ grip: meta.grip, by: steps - drag.stepped });
        drag.stepped = steps;
      }
    });
    const letGo = (event: PointerEvent) => {
      if (held?.id !== meta.id) {
        return;
      }
      drag.pressed = !drag.moved && event.type === "pointerup";
      held = null;
      repaint();
    };
    button.addEventListener("pointerup", letGo);
    button.addEventListener("pointercancel", letGo);
    button.addEventListener("pointerenter", () => {
      pointed = meta;
      repaint();
    });
    button.addEventListener("pointerleave", () => {
      if (pointed?.id === meta.id) {
        pointed = null;
      }
      repaint();
    });
    button.addEventListener("focus", () => {
      pointed = meta;
      repaint();
    });
    button.addEventListener("blur", () => {
      if (pointed?.id === meta.id) {
        pointed = null;
      }
      repaint();
    });
    button.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        togglePopAt(meta);
        return;
      }
      const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[
        event.key
      ];
      if (by !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        act({ grip: meta.grip, by });
      }
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      // At the click, not as the finger lifts: a touch's click lands on what stands under it by then, which would be the menu's own step.
      if (drag.pressed) {
        drag.pressed = false;
        togglePopAt(meta);
        repaint();
      }
    });
  };

  for (const meta of HANDLES) {
    const button = buttons.get(meta.id);
    if (button) {
      wireHandle(meta, button);
    }
  }

  for (const type of ["pointerdown", "mousedown", "click"] as const) {
    pop.addEventListener(type, (event) => {
      event.stopPropagation();
    });
  }
  // The menu hears the pointer for its steps, from the start: once an SVG
  // image has loaded, WebKit restyles the whole page for the next pointer
  // listener added to it, and each opening added one for every step.
  pop.addEventListener("pointerover", ({ target }) => {
    const on = target instanceof Element ? target : null;
    const token = on?.closest<HTMLElement>(".pop-row")?.dataset.token;
    if (token !== undefined || !on?.closest(".pop-list")) {
      pointAt(token ?? null);
    }
  });
  pop.addEventListener("pointerleave", () => pointAt(null));

  /**
   * A press that began on the page ends there: a handle or a figure shown
   * under the pointer meanwhile takes neither its release nor, with it,
   * its click, which the browser would give to the element that holds both
   * (`<html>`), and no pick would be made.
   */
  const pressedOnPage = (on: boolean) => {
    root.toggleAttribute("data-pressed", on);
  };
  const onDocUp = () => {
    pressedOnPage(false);
  };
  const onDocDown = (event: PointerEvent) => {
    pressedOnPage(!event.composedPath().includes(root));
    touched = event.pointerType === "touch";
    if (touched && !byFinger) {
      byFinger = true;
      if (marking) {
        repaint();
      }
    }
    if (!openPop) {
      return;
    }
    const path = event.composedPath();
    if (path.includes(pop)) {
      return;
    }
    for (const button of buttons.values()) {
      if (path.includes(button)) {
        return;
      }
    }
    closePop();
  };
  const onDocKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && openPop) {
      event.preventDefault();
      event.stopPropagation();
      closePop();
    }
  };
  let proximityFrame = 0;
  const scheduleProximity = () => {
    if (!proximityFrame) {
      proximityFrame = requestAnimationFrame(() => {
        proximityFrame = 0;
        updateProximity();
      });
    }
  };
  /** Where the pointer stands in the top viewport, from an event of `view`'s own: a frame's point mapped through each frame it stands in (frames.ts). */
  const onDocMove = (view: Window, event: PointerEvent) => {
    const at = inTop(view.document, new DOMRect(event.clientX, event.clientY));
    pointer = { x: at.x, y: at.y };
    if (event.buttons === 0) {
      // Let go outside the window.
      pressedOnPage(false);
    }
    if (marking) {
      scheduleProximity();
    }
  };
  const onDocLeave = () => {
    pointer = null;
    if (marking) {
      scheduleProximity();
    }
  };
  const onViewportChange = () => {
    if (hovered || marking) {
      repaint();
    }
  };
  let observedEl: Element | null = null;
  // Heard first in each frame's step, through the laid-out probes' observer, before any observer of the page's: its read with the step's reads, its draw after them (laid-out.ts `FirstSizeWatch`); a width's document's element by its frame's own observer.
  // Its size changed: its box read as the notice comes, after this frame's layout and before its paint, and the marks drawn there, in the frame that resized it.
  const resizeObserver = new FirstSizeWatch(() => {
    const target = observedEl;
    if (!target) {
      return;
    }
    laidOut?.disconnect();
    laidOut = null;
    cancelAnimationFrame(frame);
    frame = 0;
    laidBox = { el: target, box: target.getBoundingClientRect() };
    let read: ReturnType<typeof readMarks>;
    try {
      read = readMarks();
    } finally {
      laidBox = null;
    }
    // Drawn once every read of the step has run (laid-out.ts).
    return () => draw(read);
  });
  // Its box moved with its size kept (a sibling above it grew, its list reordered, its root zoomed): the marks stand where the frame that moved it laid it out, from the box the notice brings.
  const moveWatch = new MoveWatch((box) => {
    const target = observedEl;
    // The edge stands at that box already (a scroll's paint drew it there in the frame that moved it), or a frame's paint is asked, which reads the page as the next frame lays it out.
    if (
      !target ||
      frame ||
      (shownAt && sameBox(shownAt, inTop(target, DOMRect.fromRect(box))))
    ) {
      return;
    }
    // Drawn in the next frame, and read there: this notice comes once its frame is painted, and a read in it pays the layout of what the page has changed since (108 ms in Chromium at 4x as a hot update landed).
    paintLaidOut();
  });
  const observeTarget = (el: Element | null) => {
    if (observedEl === el) {
      return;
    }
    if (observedEl) {
      resizeObserver.unobserve(observedEl);
    }
    observedEl = el;
    moveWatch.watch(el);
    if (el) {
      resizeObserver.observe(el);
    }
  };
  /** Every window's listeners, let go together. */
  const heard = new AbortController();
  /** The documents heard: each once, a frame's new document as it loads. */
  const heardDocs = new WeakSet<Document>();
  /**
   * The person heard in `view`: this window, and each same-origin frame's
   * the marks reach (a design graph's width documents), whose presses,
   * keys, pointer, scroll and size never reach this one's listeners.
   */
  const hear = (view: Window) => {
    if (heardDocs.has(view.document)) {
      return;
    }
    heardDocs.add(view.document);
    const { signal } = heard;
    const move = (event: PointerEvent) => onDocMove(view, event);
    view.addEventListener("pointerdown", onDocDown, { capture: true, signal });
    for (const type of ["pointerup", "pointercancel"] as const) {
      view.addEventListener(type, onDocUp, { capture: true, signal });
    }
    view.addEventListener("keydown", onDocKey, { capture: true, signal });
    view.addEventListener("pointermove", move, { passive: true, signal });
    view.addEventListener("scroll", onViewportChange, {
      capture: true,
      passive: true,
      signal,
    });
    view.addEventListener("resize", onViewportChange, {
      passive: true,
      signal,
    });
    view.document.documentElement.addEventListener("pointerleave", onDocLeave, {
      signal,
    });
  };
  hear(window);

  /** `next` marked, or none: its paint begun ({@link paintLaidOut}). */
  const markNow = (next: Marking | null) => {
    const switched = marking?.el !== next?.el;
    if (switched && selectionShown) {
      // The old selection let go as the next paint begins: its ghost and snaps read style, which the press's task doesn't.
      leaving = next ? "ghost" : "hide";
    }
    marking = next;
    painted += 1;
    if (switched) {
      byFinger = touched;
    }
    observeTarget(next?.el ?? null);
    if (!next || switched) {
      held = null;
      pointed = null;
      lastChosenOne = null;
      lastChosenRect = null;
      lastChosenSpots = null;
      closePop();
    } else if (openPop && !pop.contains(shadow.activeElement)) {
      popDue = true;
    }
    paintLaidOut();
  };

  return {
    hover(el: Element | null) {
      if (hovered === el) {
        return;
      }
      hovered = el;
      repaint();
    },
    mark(next: Marking | null) {
      if (warming && next) {
        // A pick while the warm-up stands: the warm selection is let go unseen, and the root shows again as the pick's marks are written.
        warming.target.remove();
        warming = null;
        selectionShown = false;
        leaving = null;
        unseenTillDraw = true;
      }
      markNow(next);
    },
    /** All kept of `doc`'s elements let go, its window having left it: nothing there is outlined. */
    letGoOf(doc: Document) {
      const stays = (el: Element) => el.ownerDocument !== doc;
      if (hovered && !stays(hovered)) {
        hovered = null;
        repaint();
      }
      if (marking && !stays(marking.el)) {
        markNow(null);
      } else if (marking) {
        markNow({ ...marking, reach: marking.reach.filter(stays) });
      }
    },
    /**
     * The last paint {@link mark} began, settled (its labels written as a
     * frame began) and drawn by the browser: a pick reads the page only
     * after it. The browser's first rendering of a selection's marks goes on
     * until that settle is written, and a style the page's elements compute
     * meanwhile shares it: a first pick whose read marked its chain in that
     * window paid 6 to 21 ms more for the marking's restyle in WebKit with
     * 400 rows more (each of 3 that came to it on their own, 3 of 13 made
     * to), against 1 of 394 that marked after it. At once where nothing
     * waits, or the document isn't shown (nothing is drawn).
     */
    drawn: drawnNow,
    /**
     * Each kind of node a selection draws (its outline, the tag with its
     * glass and name, the bands with their figures, the handles) drawn once
     * round an element of Tune's own as Tune first comes on, with the root
     * invisible and inert, then taken down; the root shows again once its
     * fade has ended. A first pick's marks are otherwise the first the
     * browser renders of them. A pick meanwhile takes over (`mark`).
     */
    async warm(): Promise<void> {
      if (warmed || warming || marking || document.hidden) {
        return;
      }
      warmed = true;
      const target = div("warm-target");
      target.inert = true;
      target.setAttribute("aria-hidden", "true");
      shadow.append(target);
      const run = { target };
      warming = run;
      root.dataset.unseen = "true";
      root.inert = true;
      markNow({
        el: target,
        name: WARM_NAME,
        tag: "",
        scope: "line",
        grips: emptyGripStates(),
        reach: [],
      });
      await drawnNow();
      if (warming !== run) {
        return;
      }
      markNow(null);
      await drawnNow();
      await fadesLaidOut();
      if (warming !== run) {
        return;
      }
      warming = null;
      target.remove();
      unmask();
    },
    clear() {
      written = painted;
      for (const one of drawnWaits.splice(0)) {
        one.done();
      }
      laidOut?.disconnect();
      laidOut = null;
      hovered = null;
      marking = null;
      pointed = null;
      held = null;
      pointer = null;
      onBand = null;
      bands = [];
      lastChosenOne = null;
      lastChosenRect = null;
      lastChosenSpots = null;
      observeTarget(null);
      ghostLayer.replaceChildren();
      closePop();
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      if (proximityFrame) {
        cancelAnimationFrame(proximityFrame);
        proximityFrame = 0;
      }
      paint();
    },
    /** The person heard in another window too ({@link hear}). */
    hear,
    destroy() {
      warming?.target.remove();
      warming = null;
      laidOut?.disconnect();
      laidOut = null;
      observeTarget(null);
      resizeObserver.disconnect();
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      if (proximityFrame) {
        cancelAnimationFrame(proximityFrame);
        proximityFrame = 0;
      }
      ghostLayer.replaceChildren();
      heard.abort();
    },
  };
}
