/**
 * What Tune draws over the page (core stage-tune.ts `TUNE_MARK`, the
 * pitch's glass layer), in the overlay's shadow root so the page's own
 * styles never reach it: a light layer that takes no press but its grips
 * and leaves the element whole to judge.
 *
 * - While a click chooses, the element under the pointer is edged in a
 *   dashed hairline.
 * - The chosen element is edged in a hairline of the selection's ink, its
 *   content box traced in a dashed hairline, and its name with what a
 *   change moves stands in one glass capsule over its top edge.
 * - Slim glass grips stand on its padding across, its padding down and its
 *   corner. Dragging one, or an arrow key on a focused one, steps its value
 *   (`grip`); its padding is washed faintly only while it is pointed at or
 *   held, and a held grip's step stands in the capsule in place of the
 *   reach.
 * - Every other element the change moves is edged in a dashed hairline.
 *
 * Nothing fills the element. Each box is read again every frame while
 * anything is drawn, so the marks follow a scroll, a resize, a preview's
 * rule and a frame's scale on a stage.
 */

import type { TuneGrip } from "@cawco/core/stage-tune";
import { tuneWords } from "@cawco/core/words/tune";

/** A pointer moves this far along a grip's axis for one step, px. Ours: the frames' grips. */
const STEP_PX = 10;
/** The corner's grip stands this far in from the corner, px of the element. Ours: the frames' grips. */
const CORNER_IN = 11;
/** Between the element's top edge and its capsule, px. Ours: the frames' capsule. */
const TAG_GAP = 4;

/** Each grip's way in toward the content: dragging along it opens the padding or rounds the corner. */
const INWARD: Record<TuneGrip, { x: number; y: number }> = {
  across: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
  corner: { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
};

const STYLE = `
  .tune { position:fixed; inset:0; pointer-events:none; }
  .tune [hidden] { display:none !important; }
  .box { position:fixed; top:0; left:0; box-sizing:border-box; pointer-events:none; }
  .hover { outline:1px dashed var(--color-border-control); outline-offset:2px; }
  .reach { outline:1px dashed color-mix(in oklab, var(--color-tune-ink) 50%, transparent); outline-offset:2px; }
  .edge { outline:1px solid color-mix(in oklab, var(--color-tune-ink) 80%, transparent); outline-offset:1px; }
  .content { border:1px dashed color-mix(in oklab, var(--color-tune-ink) 40%, transparent); border-radius:var(--radius-xs); }
  .wash { background:var(--color-tune-wash); }
  .glass {
    border:1px solid var(--color-border-hairline);
    background:var(--color-material-panel);
    box-shadow:var(--shadow-tile);
    backdrop-filter:blur(calc(var(--material-blur) * 1.4)) saturate(var(--material-saturate));
    -webkit-backdrop-filter:blur(calc(var(--material-blur) * 1.4)) saturate(var(--material-saturate));
  }
  @media (prefers-reduced-transparency: reduce) {
    .glass { background:var(--color-surface-raised); border-color:var(--color-border-contrast); backdrop-filter:none; -webkit-backdrop-filter:none; }
  }
  @media (prefers-contrast: more) {
    .glass { background:var(--color-surface-raised); border-color:var(--color-border-contrast); }
  }
  .tag {
    position:fixed; top:0; left:0; box-sizing:border-box; pointer-events:none;
    display:flex; align-items:center; gap:var(--spacing-space-1);
    max-width:min(20rem, 100vw); padding:var(--spacing-space-1) var(--spacing-space-2);
    border-radius:var(--radius-pill); font:var(--type-meta); white-space:nowrap;
    translate:0 -100%;
  }
  .tag[data-below] { translate:none; }
  .tag .name { min-width:0; overflow:hidden; text-overflow:ellipsis; color:var(--color-ink-strong); }
  .tag .said { flex:none; color:var(--color-ink-muted); font-variant-numeric:tabular-nums; }
  .tag .spin { flex:none; width:var(--spacing-icon-sm); height:var(--spacing-icon-sm); color:var(--color-ink-muted); animation:tune-spin var(--duration-loop) linear infinite; }
  @keyframes tune-spin { to { rotate:1turn; } }
  .grip {
    position:fixed; top:0; left:0; box-sizing:border-box; padding:0; margin:0;
    pointer-events:auto; touch-action:none; border-radius:var(--radius-pill);
    border-color:color-mix(in oklab, var(--color-tune-ink) 50%, transparent);
    translate:-50% -50%;
    transition-property:width, height, background-color, border-color;
    transition-duration:var(--duration-control); transition-timing-function:ease-out;
  }
  .grip::before { content:""; position:absolute; left:50%; top:50%; width:44px; height:44px; translate:-50% -50%; }
  .grip:focus-visible { outline:2px solid var(--color-focus-ring); outline-offset:2px; }
  .grip[data-grip="across"] { width:var(--spacing-space-1); height:var(--spacing-space-5); cursor:ew-resize; }
  .grip[data-grip="down"] { width:var(--spacing-space-5); height:var(--spacing-space-1); cursor:ns-resize; }
  .grip[data-grip="corner"] { width:var(--spacing-space-2); height:var(--spacing-space-2); cursor:nesw-resize; }
  .grip:hover, .grip[data-state="held"] { border-color:var(--color-tune-ink); }
  .grip[data-grip="across"]:hover { width:var(--spacing-space-2); }
  .grip[data-grip="down"]:hover { height:var(--spacing-space-2); }
  .grip[data-grip="corner"]:hover { width:var(--spacing-space-3); height:var(--spacing-space-3); }
  .grip[data-state="held"] { background:var(--color-tune-ink); }
  @media (prefers-reduced-motion: reduce) { .grip { transition:none; } }
`;

/** A box placed at a rect, px of the viewport. */
const place = (node: HTMLElement, rect: DOMRect, radius = "") => {
  node.style.translate = `${rect.left}px ${rect.top}px`;
  node.style.width = `${rect.width}px`;
  node.style.height = `${rect.height}px`;
  node.style.borderRadius = radius;
};

const div = (className: string): HTMLDivElement => {
  const node = document.createElement("div");
  node.className = className;
  return node;
};

/** What the marks draw for the chosen element. */
export interface Marking {
  el: Element;
  /** Each grip's step, said while it is held and to a reader. */
  grips: Record<TuneGrip, string>;
  name: string;
  /** The other elements the change moves. */
  reach: Element[];
  /** What a change moves, beside the name. */
  tag: string;
}

/** A side's padding, px, as the element computes it. */
const padOf = (style: CSSStyleDeclaration) => ({
  top: Number.parseFloat(style.paddingTop) || 0,
  right: Number.parseFloat(style.paddingRight) || 0,
  bottom: Number.parseFloat(style.paddingBottom) || 0,
  left: Number.parseFloat(style.paddingLeft) || 0,
});

/** An element's corners as drawn, at the scale it is drawn at. */
const radiusOf = (style: CSSStyleDeclaration, scale: number): string =>
  style.borderRadius
    .split(" ")
    .map((each) => `${(Number.parseFloat(each) || 0) * scale}px`)
    .join(" ");

/** How much an element is drawn larger than its own layout (a stage frame's fit). */
const scaleOf = (el: Element, rect: DOMRect): number =>
  el instanceof HTMLElement && el.offsetWidth > 0
    ? rect.width / el.offsetWidth
    : 1;

/** Tune's marks in `shadow`: `grip` is told each grip's step. */
export function tuneMarks(
  shadow: ShadowRoot,
  grip: (which: TuneGrip, by: number) => void
) {
  const sheet = document.createElement("style");
  sheet.textContent = STYLE;
  const root = div("tune");
  const hoverBox = div("box hover");
  const reachLayer = div("");
  const washes = [div("box wash"), div("box wash")];
  const content = div("box content");
  const edge = div("box edge");
  const tag = div("tag glass");
  const tagName = document.createElement("span");
  tagName.className = "name";
  const tagSaid = document.createElement("span");
  tagSaid.className = "said";
  // The kit's spinner (DESIGN.md, Spinner): a ring at 25% with a 25% arc, turning once a loop; it keeps turning under reduced motion.
  const spin = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  spin.setAttribute("class", "spin");
  spin.setAttribute("viewBox", "0 0 24 24");
  spin.setAttribute("fill", "none");
  spin.setAttribute("stroke", "currentColor");
  spin.setAttribute("aria-hidden", "true");
  spin.innerHTML =
    '<circle cx="12" cy="12" r="9" stroke-width="2.5" opacity="0.25"/><circle cx="12" cy="12" r="9" stroke-width="2.5" pathLength="100" stroke-dasharray="25 100" stroke-linecap="round"/>';
  tag.append(tagName, tagSaid, spin);
  const grips = {} as Record<TuneGrip, HTMLButtonElement>;
  for (const which of ["across", "down", "corner"] as const) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "grip glass";
    button.dataset.grip = which;
    grips[which] = button;
  }
  root.append(
    hoverBox,
    reachLayer,
    ...washes,
    content,
    edge,
    tag,
    ...Object.values(grips)
  );
  shadow.append(sheet, root);

  let hovered: Element | null = null;
  let marking: Marking | null = null;
  /** The element a click chose, while the page reads and traces it: edged, its capsule turning. */
  let reading: { el: Element; name: string } | null = null;
  /** The grip pointed at, and the one held. */
  let pointed: TuneGrip | null = null;
  let held: TuneGrip | null = null;
  let frame = 0;

  const drawn = (): boolean =>
    hovered !== null || marking !== null || reading !== null;

  /** The padding the active grip sets, washed: across its left and right, down its top and bottom. */
  const wash = (
    rect: DOMRect,
    pad: ReturnType<typeof padOf>,
    scale: number
  ) => {
    const active = held ?? pointed;
    const [first, second] = washes as [HTMLDivElement, HTMLDivElement];
    const shown = active === "across" || active === "down";
    first.hidden = !shown;
    second.hidden = !shown;
    if (active === "across") {
      place(
        first,
        new DOMRect(rect.left, rect.top, pad.left * scale, rect.height)
      );
      place(
        second,
        new DOMRect(
          rect.right - pad.right * scale,
          rect.top,
          pad.right * scale,
          rect.height
        )
      );
    } else if (active === "down") {
      place(
        first,
        new DOMRect(rect.left, rect.top, rect.width, pad.top * scale)
      );
      place(
        second,
        new DOMRect(
          rect.left,
          rect.bottom - pad.bottom * scale,
          rect.width,
          pad.bottom * scale
        )
      );
    }
  };

  /** Each grip at its place: the middle of the left padding, of the top padding, and in from the top right corner. */
  const placeGrips = (
    one: Marking,
    rect: DOMRect,
    pad: ReturnType<typeof padOf>,
    scale: number
  ) => {
    const spots: Record<TuneGrip, { x: number; y: number }> = {
      across: {
        x: rect.left + (pad.left * scale) / 2,
        y: rect.top + rect.height / 2,
      },
      down: {
        x: rect.left + rect.width / 2,
        y: rect.top + (pad.top * scale) / 2,
      },
      corner: {
        x: rect.right - CORNER_IN * scale,
        y: rect.top + CORNER_IN * scale,
      },
    };
    for (const which of ["across", "down", "corner"] as const) {
      const button = grips[which];
      button.style.left = `${spots[which].x}px`;
      button.style.top = `${spots[which].y}px`;
      button.dataset.state = held === which ? "held" : "rest";
      button.setAttribute(
        "aria-label",
        tuneWords.grip(
          tuneWords.grips[which],
          one.grips[which].replaceAll(" · ", ", ")
        )
      );
    }
  };

  /** Every other element the change moves, edged. */
  const placeReach = (one: Marking, radius: string) => {
    const others = one.reach.filter((el) => el !== one.el && el.isConnected);
    while (reachLayer.childElementCount < others.length) {
      reachLayer.append(div("box reach"));
    }
    while (reachLayer.childElementCount > others.length) {
      reachLayer.lastElementChild?.remove();
    }
    for (const [index, el] of others.entries()) {
      place(
        reachLayer.children[index] as HTMLElement,
        el.getBoundingClientRect(),
        radius
      );
    }
  };

  /**
   * The capsule over the element's top edge, clear of its text; where the
   * viewport has no room above it, under its bottom edge instead.
   */
  const placeTag = (rect: DOMRect) => {
    const below = rect.top - TAG_GAP - tag.offsetHeight < 0;
    tag.toggleAttribute("data-below", below);
    tag.style.left = `${Math.max(0, rect.left)}px`;
    tag.style.top = `${below ? rect.bottom + TAG_GAP : rect.top - TAG_GAP}px`;
  };

  /** The chosen element's marks, read off it as it stands now. */
  const paintChosen = (one: Marking) => {
    const rect = one.el.getBoundingClientRect();
    const style = getComputedStyle(one.el);
    const scale = scaleOf(one.el, rect);
    const pad = padOf(style);
    const radius = radiusOf(style, scale);
    place(edge, rect, radius);
    place(
      content,
      new DOMRect(
        rect.left + pad.left * scale,
        rect.top + pad.top * scale,
        Math.max(0, rect.width - (pad.left + pad.right) * scale),
        Math.max(0, rect.height - (pad.top + pad.bottom) * scale)
      )
    );
    wash(rect, pad, scale);
    // Over its top edge: the capsule's own -100% lifts it clear of the element.
    placeTag(rect);
    tagName.textContent = one.name;
    const said = held ? one.grips[held] : one.tag;
    tagSaid.textContent = said ? `· ${said}` : "";
    placeGrips(one, rect, pad, scale);
    placeReach(one, radius);
  };

  const paint = () => {
    frame = 0;
    hoverBox.hidden = !(
      hovered?.isConnected &&
      hovered !== marking?.el &&
      hovered !== reading?.el
    );
    if (hovered && !hoverBox.hidden) {
      place(hoverBox, hovered.getBoundingClientRect());
    }
    const one = reading ? null : marking;
    const shown = one?.el.isConnected === true;
    spin.style.display = reading ? "" : "none";
    for (const node of [
      content,
      edge,
      tag,
      ...washes,
      reachLayer,
      ...Object.values(grips),
    ]) {
      node.hidden = !shown;
    }
    if (one && shown) {
      paintChosen(one);
    } else if (reading?.el.isConnected) {
      // Read under way: its edge and its capsule, the grips and the reach once it is read.
      edge.hidden = false;
      tag.hidden = false;
      const rect = reading.el.getBoundingClientRect();
      place(
        edge,
        rect,
        radiusOf(getComputedStyle(reading.el), scaleOf(reading.el, rect))
      );
      placeTag(rect);
      tagName.textContent = reading.name;
      tagSaid.textContent = "";
    }
    if (drawn()) {
      frame = requestAnimationFrame(paint);
    }
  };
  const repaint = () => {
    if (!frame) {
      frame = requestAnimationFrame(paint);
    }
  };

  for (const which of ["across", "down", "corner"] as const) {
    const button = grips[which];
    let from = { x: 0, y: 0, stepped: 0 };
    button.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        // A pointer the platform no longer tracks: the drag goes on uncaptured.
      }
      held = which;
      from = { x: event.clientX, y: event.clientY, stepped: 0 };
      repaint();
    });
    button.addEventListener("pointermove", (event) => {
      if (held !== which) {
        return;
      }
      const way = INWARD[which];
      const along =
        (event.clientX - from.x) * way.x + (event.clientY - from.y) * way.y;
      const steps = Math.trunc(along / STEP_PX);
      if (steps !== from.stepped) {
        grip(which, steps - from.stepped);
        from.stepped = steps;
      }
    });
    const letGo = () => {
      if (held === which) {
        held = null;
        repaint();
      }
    };
    button.addEventListener("pointerup", letGo);
    button.addEventListener("pointercancel", letGo);
    button.addEventListener("pointerenter", () => {
      pointed = which;
      repaint();
    });
    button.addEventListener("pointerleave", () => {
      pointed = null;
      repaint();
    });
    button.addEventListener("focus", () => {
      pointed = which;
      repaint();
    });
    button.addEventListener("blur", () => {
      pointed = null;
      repaint();
    });
    button.addEventListener("keydown", (event) => {
      const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[
        event.key
      ];
      if (by !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        grip(which, by);
      }
    });
    // A grip's press is its own: it never reaches the page or chooses an element.
    button.addEventListener("click", (event) => {
      event.stopPropagation();
    });
  }

  return {
    /** The element under the pointer while a click chooses; null for none. */
    hover: (el: Element | null) => {
      if (el !== hovered) {
        hovered = el;
        repaint();
      }
    },
    /** The element a click chose while it is read, or none (its read refused): the chosen element's marks stand again. */
    reading: (next: { el: Element; name: string } | null) => {
      reading = next;
      repaint();
    },
    /** The chosen element's marks, or none. */
    mark: (next: Marking | null) => {
      reading = null;
      marking = next;
      if (!next) {
        held = null;
        pointed = null;
      }
      repaint();
    },
  };
}
