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
 *   Liquid Glass handle glides in cleanly.
 * - Whole-pixel even dimensions and rounded coordinates keep every orb and
 *   pill mathematically centered at 1x and 2x pixel ratios.
 * - Drag any handle to step design-system tokens live with a floating Liquid
 *   Glass / obsidian readout pill; click to open a Liquid Glass token popover
 *   with live curved-corner / proportional-spacing previews and one-click Reset.
 */

import { isA, SizeWatch, styleOf } from "@cawco/core/realm";
import {
  GRIP_FIELD,
  manualStep,
  type TuneGrip,
  type TuneGripped,
  type TuneGripState,
  type TuneScope,
  type TuneStep,
  validManualValue,
} from "@cawco/core/stage-tune";
import { tuneFaceWords, tuneWords } from "@cawco/core/words/tune";
import { inTop, rectOf } from "./frames";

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
const PATH_SHORT = /(?:[\w.@~-]+\/)+([\w.-]+\.[a-z]+(?::\d+)?)/giu;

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
    --tune-type-meta:400 var(--text-sm, 0.75rem) / var(--leading-sm, 1rem) var(--font-sans, system-ui, sans-serif);
    --tune-type-label:500 var(--text-base, 0.875rem) / var(--leading-base, 1.25rem) var(--font-sans, system-ui, sans-serif);
  }
  .tune [hidden] { display:none !important; }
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
    font:400 var(--text-sm, 0.75rem) / var(--leading-sm, 1rem) var(--font-mono, ui-monospace, monospace);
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
    display:flex; align-items:center; gap:var(--spacing-space-1);
    max-width:min(22rem, calc(100vw - 24px)); padding:3px 9px;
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
  .tag .spin { flex:none; width:var(--spacing-icon-16); height:var(--spacing-icon-16); color:var(--tune-muted); animation:tune-spin var(--duration-loop) linear infinite; }
  @keyframes tune-spin { to { rotate:1turn; } }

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
  .grip[data-changed="true"][data-reveal="true"]::after { opacity:0.85; }

  .grip[data-off="true"][data-reveal="true"] {
    box-shadow:var(--lift-shadow),
      0 0 0 0.75px var(--tune-caution),
      var(--glass-rim);
  }
  .grip[data-blocked="true"][data-reveal="true"] { opacity:0.5; }
  /* A value whose edit goes to the agent, in the look being picked (the
     host's data-offer-look, tune-offers.ts): \`mark\` draws its handle as a
     hollow ring, the agent's ghost in its readout and its popover's head;
     \`named\` says who makes it at the popover's foot; \`own\` offers Ask the
     agent there once it moved. */
  :host([data-offer-look="mark"]) .grip[data-agent="true"][data-reveal="true"]:not(:hover, [data-state="held"], [data-open="true"]) {
    background:transparent;
    backdrop-filter:none; -webkit-backdrop-filter:none;
    box-shadow:var(--lift-shadow), inset 0 0 0 1.5px var(--tune-ink);
  }
  .agent-glyph { width:14px; height:14px; flex:none; color:var(--tune-ink); }
  .pop-title { display:inline-flex; align-items:center; gap:4px; }
  .pop-agent {
    display:flex; flex-direction:column; gap:6px; align-items:flex-start;
    padding:6px 6px 2px;
    border-top:1px solid color-mix(in oklab, var(--tune-ui) 75%, transparent);
    font:var(--tune-type-meta); color:var(--tune-muted);
  }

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

  .pop-sources {
    display:flex; flex-wrap:wrap; align-items:center; gap:4px;
    padding:2px 4px 4px;
    border-bottom:1px solid var(--tune-ui);
  }
  .pop-sources-label { font:var(--tune-type-meta); color:var(--tune-subtle); margin-right:2px; }
  .pop-src {
    border:1px solid transparent; background:var(--tune-well);
    color:var(--tune-muted); border-radius:var(--radius-xs);
    padding:2px 6px; font:var(--tune-type-meta); font-family:var(--font-mono);
    cursor:pointer; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
  }
  .pop-src[data-active="true"] {
    background:var(--tune-bg); color:var(--tune-ink);
    border-color:var(--tune-ui-2);
  }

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

  .pop-stop {
    padding:4px 6px 6px;
    display:flex; flex-direction:column; gap:8px;
    font:var(--tune-type-meta); color:var(--tune-muted); line-height:1.45;
  }
  .pop-stop-actions { display:flex; flex-wrap:wrap; gap:6px; }
  .pop-act {
    border:1px solid var(--tune-ui-2);
    background:var(--tune-bg);
    color:var(--tune-ink);
    padding:4px 9px; border-radius:var(--radius-sm);
    font:var(--tune-type-meta); font-weight:500; cursor:pointer;
  }
  .pop-act:hover { background:var(--tune-ui); }

  @media (prefers-reduced-motion: reduce) {
    .hover, .edge, .reach, .tag, .wash-layer, .band, .pill, .grip, .pop { transition:none; animation:none; }
  }
`;

const flush = (node: HTMLElement) => node.getBoundingClientRect();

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

/** The agent's ghost (the dashboard's IconAgent, Solar's ghost-smile bold duotone), on a value whose edit goes to the agent. */
const agentIcon = (): SVGSVGElement => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "agent-glyph");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML =
    '<g fill="currentColor"><path d="M22 12V19.2058C22 20.4896 20.649 21.3245 19.5008 20.7504C18.5727 20.2864 17.4672 20.3552 16.6039 20.9308C15.6326 21.5782 14.3674 21.5782 13.3961 20.9308L13.0435 20.6957C12.4116 20.2744 11.5884 20.2744 10.9565 20.6957L10.6039 20.9308C9.63264 21.5782 8.36736 21.5782 7.39614 20.9308C6.5328 20.3552 5.42726 20.2864 4.4992 20.7504C3.35098 21.3245 2 20.4896 2 19.2058V12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12Z" opacity=".5"/><path d="M9.44661 14.3975C9.11385 14.1508 8.64413 14.2206 8.39747 14.5534C8.15082 14.8862 8.22062 15.3559 8.55339 15.6025C9.5258 16.3233 10.715 16.75 12 16.75C13.285 16.75 14.4742 16.3233 15.4466 15.6025C15.7794 15.3559 15.8492 14.8862 15.6025 14.5534C15.3559 14.2206 14.8862 14.1508 14.5534 14.3975C13.825 14.9373 12.9459 15.25 12 15.25C11.0541 15.25 10.175 14.9373 9.44661 14.3975Z"/><path d="M16 9.5C16 10.3284 15.5523 11 15 11C14.4477 11 14 10.3284 14 9.5C14 8.67157 14.4477 8 15 8C15.5523 8 16 8.67157 16 9.5Z"/><path d="M9 11C9.55228 11 10 10.3284 10 9.5C10 8.67157 9.55228 8 9 8C8.44772 8 8 8.67157 8 9.5C8 10.3284 8.44772 11 9 11Z"/></g>';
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

/** Which grip zone the pointer is currently approaching, for progressive handle reveal. */
const proximityGrip = (
  pt: { x: number; y: number } | null,
  rect: DOMRect,
  spots: Record<HandleId, { x: number; y: number } | null>,
  gapGeo: GapGeometry | null,
  band: Band | null
): TuneGrip | null => {
  if (!pt) {
    return null;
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

const computeHandleSpots = (
  rect: DOMRect,
  pad: ReturnType<typeof padOf>,
  scale: number,
  radPx: number,
  gapGeo: GapGeometry | null,
  marginAt: DOMRect | null
): Record<HandleId, { x: number; y: number } | null> => {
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
      : { x: midX, y: Math.round(rect.bottom + 7) },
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

const buildPopHeader = (
  grip: TuneGrip,
  info: TuneGripState,
  onReset: () => void,
  onRemove: () => void,
  ghost = false
): HTMLDivElement => {
  const head = div("pop-head");
  const title = document.createElement("span");
  title.className = "pop-title";
  title.textContent = SHORT_TITLE[grip];
  if (ghost) {
    title.append(agentIcon());
  }
  const acts = div("pop-head-acts");
  head.append(title, acts);
  // Remove: what the title names, while nothing of it is removed yet.
  if (info.remove && info.removed.length === 0) {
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

const buildPopSources = (
  info: TuneGripState,
  onPick: (index: number) => void
): HTMLDivElement => {
  const sources = div("pop-sources");
  const lbl = document.createElement("span");
  lbl.className = "pop-sources-label";
  lbl.textContent = tuneFaceWords.setIn;
  sources.append(lbl);
  for (const choice of info.choices) {
    const srcBtn = document.createElement("button");
    srcBtn.type = "button";
    srcBtn.className = "pop-src";
    srcBtn.dataset.active = String(choice.index === info.chosen);
    srcBtn.title = choice.at;
    srcBtn.textContent = choice.at.replace(FILE_DIR, "");
    srcBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      if (choice.index !== info.chosen) {
        onPick(choice.index);
      }
    });
    sources.append(srcBtn);
  }
  return sources;
};

const buildPopStop = (
  scope: TuneScope,
  info: TuneGripState,
  onScope: (next: TuneScope) => void,
  onAsk: () => void
): HTMLDivElement => {
  const stopBox = div("pop-stop");
  const msg = document.createElement("div");
  msg.textContent = (info.stop?.words ?? "").replace(PATH_SHORT, "$1");
  const actions = div("pop-stop-actions");
  const other: TuneScope = scope === "line" ? "every" : "line";
  const offersOther = info.stop?.offers.includes(other) ?? false;
  if (offersOther) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pop-act";
    btn.textContent =
      other === "every" ? tuneFaceWords.useEveryUse : tuneFaceWords.useThisLine;
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      onScope(other);
    });
    actions.append(btn);
  }
  if ((info.stop?.offers.includes("pin") ?? false) || !offersOther) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pop-act";
    btn.textContent = tuneFaceWords.askAgent;
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      onAsk();
    });
    actions.append(btn);
  }
  stopBox.append(msg, actions);
  return stopBox;
};

/** A value written off the design system's steps, said at the popover's top. */
const buildPopOff = (written: string): HTMLDivElement => {
  const off = div("pop-off");
  const dot = document.createElement("span");
  dot.className = "pop-off-dot";
  const code = document.createElement("span");
  code.className = "pop-off-code";
  code.textContent = written;
  const note = document.createElement("span");
  note.textContent = "not a token";
  off.append(dot, code, note);
  return off;
};

/** The foot of a value whose edit goes to the agent (`look` named only for one): who makes it (`named`), or its own Ask the agent once it moved (`own`); none for `mark`, whose ghost stands in the head. */
const buildPopAgent = (
  look: string | null,
  info: TuneGripState,
  onAsk: () => void
): HTMLDivElement[] => {
  if (!(look === "named" || (look === "own" && info.changed))) {
    return [];
  }
  const foot = div("pop-agent");
  if (look === "named") {
    foot.textContent = tuneFaceWords.agent.makes;
    return [foot];
  }
  const ask = document.createElement("button");
  ask.type = "button";
  ask.className = "pop-act";
  ask.textContent = tuneFaceWords.agent.send(1);
  ask.addEventListener("click", (event) => {
    event.stopPropagation();
    onAsk();
  });
  foot.append(ask);
  return [foot];
};

const buildPopStepRow = (
  grip: TuneGrip,
  step: TuneStep,
  info: TuneGripState,
  maxPx: number,
  onPoint: (token: string | null) => void,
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
  row.addEventListener("pointerenter", () => onPoint(step.token));
  row.addEventListener("focus", () => onPoint(step.token));
  row.addEventListener("click", (event) => {
    event.stopPropagation();
    onPick(step.token);
  });
  return row;
};

const clampPop = (pop: HTMLElement, x: number, y: number) => {
  const popW = pop.offsetWidth || 216;
  const popH = pop.offsetHeight || 240;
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
  const tagSaid = document.createElement("span");
  tagSaid.className = "said";
  const spin = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  spin.setAttribute("class", "spin");
  spin.setAttribute("viewBox", "0 0 24 24");
  spin.setAttribute("fill", "none");
  spin.setAttribute("stroke", "currentColor");
  spin.setAttribute("aria-hidden", "true");
  spin.innerHTML =
    '<circle cx="12" cy="12" r="9" stroke-width="2.5" opacity="0.25"/><circle cx="12" cy="12" r="9" stroke-width="2.5" pathLength="100" stroke-dasharray="25 100" stroke-linecap="round"/>';
  tag.append(tagName, tagSaid, spin);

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
    { node: HTMLDivElement; remove: HTMLButtonElement; value: HTMLSpanElement }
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
      removeBand(band, remove);
    });
    chip.append(value, remove);
    node.append(chip);
    boxLayer.append(node);
    bandNodes.set(`${band.kind}:${band.side}`, { node, remove, value });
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
  let reading: { el: Element; name: string } | null = null;
  let pointed: HandleMeta | null = null;
  let held: HandleMeta | null = null;
  let openPop: { handle: HandleMeta; x: number; y: number } | null = null;
  let gapGeo: GapGeometry | null = null;
  let pointer: { x: number; y: number } | null = null;
  /** The chosen element's bands as last drawn, and the one under the pointer. */
  let bands: { band: Band; px: number; rect: DOMRect }[] = [];
  let onBand: Band | null = null;
  /** The margin side a held margin handle grows away from. */
  let marginSide: BoxSide = "bottom";
  let hoverShown = false;
  let selectionShown = false;
  let pillShown = false;
  let frame = 0;
  /** The agent offer's look being picked, as the host names it (tune-offers.ts); null draws a refused value as today. */
  const offerLook = (): string | null =>
    shadow.host.getAttribute("data-offer-look");
  /** A grip's offer as the look draws it: whether the agent makes its edit, or it is refused as today draws a refusal (no steps, its reason and its ways out). */
  const offerOf = (info: TuneGripState) => {
    const look = offerLook();
    const agent = look !== null && info.stop?.code === "agent";
    return { look, agent, blocked: info.stop !== null && !agent };
  };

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
    act({ grip, point: null });
    repaint();
  };

  const renderPop = () => {
    if (!(openPop && marking)) {
      pop.hidden = true;
      return;
    }
    const { handle, x, y } = openPop;
    const { grip } = handle;
    const info = marking.grips[grip];
    const { look, agent, blocked } = offerOf(info);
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
          if (info.remove && !("refusal" in info.remove)) {
            closePop();
          }
        },
        look === "mark" && agent
      )
    );
    if (!blocked) {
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
    }
    if (info.off && !info.manual && !blocked) {
      pop.append(buildPopOff(info.off));
    }
    if (info.choices.length > 1 && !blocked) {
      pop.append(
        buildPopSources(info, (index) => act({ grip, source: index }))
      );
    }
    if (blocked) {
      pop.append(
        buildPopStop(
          marking.scope,
          info,
          (next) => act({ grip, scope: next }),
          () => {
            act({ grip, ask: true });
            closePop();
          }
        )
      );
    } else {
      const list = div("pop-list");
      list.setAttribute("role", "listbox");
      list.setAttribute("aria-label", SHORT_TITLE[grip]);
      list.addEventListener("pointerleave", () => act({ grip, point: null }));
      const maxPx = Math.max(
        1,
        ...info.steps.map((s) => {
          const n = Number.parseFloat(s.value);
          return Number.isFinite(n) && n < 200 ? n : 0;
        })
      );
      for (const step of info.steps) {
        list.append(
          buildPopStepRow(
            grip,
            step,
            info,
            maxPx,
            (token) => act({ grip, point: token }),
            (token) => {
              act({ grip, point: null });
              if (token !== info.token) {
                act({ grip, step: token });
              }
              closePop();
            }
          )
        );
      }
      pop.append(list);
    }
    pop.append(
      ...buildPopAgent(agent ? look : null, info, () => {
        act({ grip, ask: true });
        closePop();
      })
    );
    clampPop(pop, x, y);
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

  const updatePill = (
    one: Marking,
    spots: Record<HandleId, { x: number; y: number } | null>
  ) => {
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
    if (info.off && !info.stop) {
      pill.dataset.tone = "warn";
    } else if (held || info.changed) {
      pill.dataset.tone = "tune";
    } else {
      pill.dataset.tone = "default";
    }
    pill.textContent = info.said || info.short;
    if (offerLook() === "mark" && info.stop?.code === "agent") {
      pill.prepend(agentIcon());
    }
    if (!pillShown) {
      flush(pill);
      pill.dataset.instant = String(held !== null);
    }
    pill.dataset.shown = "true";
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
    const wasRevealed = button.dataset.reveal === "true";
    button.style.left = `${spot.x}px`;
    button.style.top = `${spot.y}px`;
    button.tabIndex = 0;
    button.removeAttribute("aria-hidden");
    button.dataset.state = held?.id === meta.id ? "held" : "rest";
    button.dataset.open = openPop?.handle.id === meta.id ? "true" : "false";
    button.dataset.changed = String(info.changed);
    button.dataset.off = String(Boolean(info.off && !info.stop));
    const { agent, blocked } = offerOf(info);
    button.dataset.blocked = String(blocked);
    button.dataset.agent = String(agent);
    orientHandle(meta, button);
    if (revealed && !wasRevealed) {
      flush(button);
    }
    button.dataset.reveal = String(revealed);
    button.setAttribute(
      "aria-label",
      tuneWords.grip(
        tuneWords.grips[meta.grip],
        info.said.replaceAll(" · ", ", ")
      )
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
  let lastChosenSpots: ReturnType<typeof computeHandleSpots> | null = null;
  let lastChosenOne: Marking | null = null;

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
    const spots = computeHandleSpots(rect, pad, scale, radPx, gapGeo, marginAt);
    lastChosenRect = rect;
    lastChosenSpots = spots;
    lastChosenOne = one;
    const activeGrip =
      held?.grip ??
      openPop?.handle.grip ??
      pointed?.grip ??
      proximityGrip(pointer, rect, spots, gapGeo, onBand);
    for (const meta of HANDLES) {
      const button = buttons.get(meta.id);
      if (button) {
        updateHandleButton(
          meta,
          button,
          spots[meta.id],
          one.grips[meta.grip],
          activeGrip === meta.grip
        );
      }
    }
    updatePill(one, spots);
  };

  /** Lightweight pointermove update: refreshes proximity handle reveal without re-measuring layout or computed styles. */
  const updateProximity = () => {
    if (!(lastChosenOne && lastChosenRect && lastChosenSpots && marking)) {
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
      const spot = lastChosenSpots[meta.id];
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
  const placeTag = (rect: DOMRect) => {
    const below = rect.top - TAG_GAP - tagHeight < 0;
    tag.toggleAttribute("data-below", below);
    tag.style.left = `${Math.max(0, rect.left)}px`;
    tag.style.top = `${below ? rect.bottom + TAG_GAP : rect.top - TAG_GAP}px`;
  };

  const snapHidden = (node: HTMLElement) => {
    node.dataset.snap = "true";
    node.dataset.shown = "false";
    flush(node);
    node.dataset.snap = "false";
  };

  const spawnGhost = (from: HTMLElement, className: string) => {
    if (!from.style.width) {
      return;
    }
    const currentOpacity = Number.parseFloat(getComputedStyle(from).opacity);
    if (!Number.isFinite(currentOpacity) || currentOpacity < 0.02) {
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
    flush(ghost);
    ghost.dataset.snap = "false";
    ghost.style.opacity = "0";
    const remove = () => ghost.remove();
    ghost.addEventListener("transitionend", remove, { once: true });
    setTimeout(remove, 400);
  };

  /** The band under a point of the top viewport: a band's own rect, or its chip where that hangs past it. */
  const bandAt = (pt: { x: number; y: number } | null): Band | null => {
    if (!pt) {
      return null;
    }
    const inside = (box: DOMRect) =>
      pt.x >= box.left &&
      pt.x <= box.right &&
      pt.y >= box.top &&
      pt.y <= box.bottom;
    // Padding first: it lies inside the margin's own box.
    const hit =
      bands.find((one) => one.band.kind === "padding" && inside(one.rect)) ??
      bands.find((one) => one.band.kind === "margin" && inside(one.rect)) ??
      (onBand
        ? bands.find((one) => {
            const chip = bandNodes
              .get(`${one.band.kind}:${one.band.side}`)
              ?.node.querySelector(".band-chip");
            return (
              one.band.kind === onBand?.kind &&
              one.band.side === onBand.side &&
              chip !== null &&
              chip !== undefined &&
              inside(chip.getBoundingClientRect())
            );
          })
        : undefined);
    return hit?.band ?? null;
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
      const offered = info.remove !== null && !info.removed.includes(band.side);
      parts.remove.dataset.offered = String(offered);
      parts.remove.tabIndex = hover && offered ? 0 : -1;
    }
  };

  /** Remove pressed on a band: its side alone, where the field can take it away alone; refused, the grip's popover opens there and says why. */
  const removeBand = (band: Band, from: HTMLElement) => {
    const one = marking;
    if (!one) {
      return;
    }
    const { grip, handle } = bandGrip(band);
    const info = one.grips[grip];
    act({ grip, remove: [band.side] });
    const goes =
      info.remove &&
      !("refusal" in info.remove) &&
      (info.remove.alone.includes(band.side) ||
        info.remove.sides.every((side) => side === band.side));
    const meta = HANDLES.find((each) => each.id === handle);
    if (!goes && meta) {
      const box = from.getBoundingClientRect();
      openPop = {
        handle: meta,
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
      };
      renderPop();
    }
  };

  const paintChosen = (one: Marking) => {
    // Read all layout and computed styles before any DOM writes to avoid forced sync reflow.
    const rect = rectOf(one.el);
    const style = styleOf(one.el);
    const scale = scaleOf(one.el, rect);
    const pad = padOf(style);
    const margin = marginOf(style);
    const border = borderOf(style);
    const radius = radiusOf(style, scale);
    const radPx = firstRadiusPx(style, scale);
    const measuredTagH = tag.offsetHeight;
    if (measuredTagH > 0) {
      tagHeight = measuredTagH;
    }
    gapGeo = measureGaps(one.el);
    const others = one.reach.filter((el) => el !== one.el && el.isConnected);
    const otherRects = others.map(rectOf);

    place(edge, rect, radius);
    const active = held ?? pointed ?? openPop?.handle ?? null;
    edge.dataset.engaged = String(Boolean(active));
    syncWashes(active);
    paintBands(one, bandRects(rect, pad, margin, border, scale), active);
    placeTag(rect);
    if (!selectionShown) {
      flush(edge);
    }
    edge.dataset.shown = "true";
    tag.dataset.shown = "true";
    selectionShown = true;
    tagName.textContent = one.name;
    const activeInfo = held ? one.grips[held.grip] : null;
    const said = activeInfo
      ? `${SHORT_TITLE[held?.grip ?? "across"]} · ${activeInfo.said}`
      : one.tag;
    tagSaid.textContent = said ? `· ${said}` : "";
    tagSaid.toggleAttribute("data-active", Boolean(held));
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

  const paintReading = (target: { el: Element; name: string }) => {
    const rect = rectOf(target.el);
    place(edge, rect, radiusOf(styleOf(target.el), scaleOf(target.el, rect)));
    placeTag(rect);
    if (!selectionShown) {
      flush(edge);
    }
    edge.dataset.shown = "true";
    tag.dataset.shown = "true";
    selectionShown = true;
    tagName.textContent = target.name;
    tagSaid.textContent = "";
  };

  const snapHandleHidden = (button: HTMLButtonElement) => {
    button.dataset.snap = "true";
    button.dataset.reveal = "false";
    button.dataset.state = "rest";
    button.dataset.open = "false";
    flush(button);
    button.dataset.snap = "false";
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

  const paint = () => {
    frame = 0;
    const showHover = Boolean(
      hovered?.isConnected && hovered !== marking?.el && hovered !== reading?.el
    );
    if (hovered && showHover) {
      const hoverRect = rectOf(hovered);
      const hoverRadius = radiusOf(
        styleOf(hovered),
        scaleOf(hovered, hoverRect)
      );
      if (hoverShown) {
        place(hoverBox, hoverRect, hoverRadius);
      } else {
        hoverBox.dataset.snap = "true";
        place(hoverBox, hoverRect, hoverRadius);
        hoverBox.dataset.snap = "false";
      }
      hoverBox.dataset.shown = "true";
      hoverShown = true;
    } else {
      hoverBox.dataset.shown = "false";
      hoverShown = false;
    }
    const one = reading ? null : marking;
    const shown = one?.el.isConnected === true;
    spin.style.display = reading ? "" : "none";
    setSelectionVisible(shown);
    if (one && shown) {
      paintChosen(one);
    } else if (reading?.el.isConnected) {
      paintReading(reading);
    }
  };

  const repaint = () => {
    if (!frame) {
      frame = requestAnimationFrame(paint);
    }
  };

  const togglePopAt = (meta: HandleMeta, button: HTMLButtonElement) => {
    if (openPop?.handle.id === meta.id) {
      closePop();
      return;
    }
    const box = button.getBoundingClientRect();
    openPop = {
      handle: meta,
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
    };
    renderPop();
  };

  const wireHandle = (meta: HandleMeta, button: HTMLButtonElement) => {
    const drag: { moved: boolean; stepped: number; x: number; y: number } = {
      x: 0,
      y: 0,
      stepped: 0,
      moved: false,
    };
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
      repaint();
    });
    button.addEventListener("pointermove", (event) => {
      if (held?.id !== meta.id) {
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
      const wasClick = !drag.moved && event.type === "pointerup";
      held = null;
      if (wasClick) {
        togglePopAt(meta, button);
      }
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
        togglePopAt(meta, button);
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

  const onDocDown = (event: PointerEvent) => {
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
    if (hovered || marking || reading) {
      repaint();
    }
  };
  let observedEl: Element | null = null;
  // Each element watched by an observer of its own window's: a width's document's element by its frame's (core realm.ts).
  const resizeObserver = new SizeWatch(() => {
    if (marking || reading) {
      repaint();
    }
  });
  const observeTarget = (el: Element | null) => {
    if (observedEl === el) {
      return;
    }
    if (observedEl) {
      resizeObserver.unobserve(observedEl);
    }
    observedEl = el;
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

  return {
    hover(el: Element | null) {
      if (hovered === el) {
        return;
      }
      hovered = el;
      repaint();
    },
    reading(next: { el: Element; name: string } | null) {
      reading = next;
      observeTarget(next?.el ?? marking?.el ?? null);
      if (next) {
        closePop();
      }
      repaint();
    },
    mark(next: Marking | null) {
      const switched = marking?.el !== next?.el;
      if (switched && selectionShown) {
        if (next) {
          spawnGhost(edge, "edge");
          snapHidden(edge);
          for (const button of buttons.values()) {
            snapHandleHidden(button);
          }
        } else {
          edge.dataset.shown = "false";
        }
        tag.dataset.shown = "false";
        selectionShown = false;
      }
      reading = null;
      marking = next;
      observeTarget(next?.el ?? null);
      if (!next || switched) {
        held = null;
        pointed = null;
        lastChosenOne = null;
        lastChosenRect = null;
        lastChosenSpots = null;
        closePop();
      } else if (openPop && !pop.contains(shadow.activeElement)) {
        renderPop();
      }
      repaint();
    },
    clear() {
      hovered = null;
      marking = null;
      reading = null;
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
