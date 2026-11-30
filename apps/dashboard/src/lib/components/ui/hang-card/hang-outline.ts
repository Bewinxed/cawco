/**
 * The one outline a tab and its hang (HangCard `tab`) are drawn in, and the
 * shape's one shadow: an svg over the page, above the card, drawing the
 * silhouette (motion/hang-shape) as one path with one stroke, and the same
 * shape's cast below the shelf.
 *
 * - Its layer: the top layer (top-layer.ts), entered each time the hang
 *   stands drawn out of its tab, which is after its card entered it as it
 *   opened, so it stands over the card and under every layer opened from
 *   the card after (a list), as those enter it later still.
 *
 * - The stroke: 1px, on the outline `HALF` in from the silhouette's edge, so
 *   it lies wholly inside it and covers whole device px at every scale
 *   (`vector-effect: non-scaling-stroke`). Its ink is the tab's rim at the
 *   strength the tab wears it (`--hang-rim`, PaneTabs) across the tab's top,
 *   running into the hang's edge (`border-control`) down the tab's flanks,
 *   whole by the top of the foot: the foot, the joint and the hang are one
 *   ink.
 * - The cast: a level-2 float's shadow under the edge rule (theme.css
 *   `edge-float`: the contact 0 1px 2px, the step 0 2px 4px and the first
 *   tier 0 4px 8px, a blur of half each radius, in their tokens' inks) of
 *   the same silhouette under the shelf,
 *   drawn only outside the shape (an `out` composite), so it draws no edge
 *   of its own, and cut at the shelf, so none falls on the tab.
 */
import type { HangGeometry } from "#lib/platform/motion/hang-shape.js";
import { hangClip, hangOutline } from "#lib/platform/motion/hang-shape.js";
import { raise } from "../top-layer.js";

const NS = "http://www.w3.org/2000/svg";

export interface OutlineLayer {
  /** Draws the silhouette `shape`, its rim in `rim` (a colour). */
  draw: (shape: HangGeometry, rim: string) => void;
  remove: () => void;
  /** Shown while the hang stands drawn out of its tab. */
  show: (shown: boolean) => void;
}

/** How many layers have been made: each one's defs are named apart. */
let made = 0;

/** The outline layer of a tab's hung card, on its own layer over the hang layer. */
export function outlineLayer(): OutlineLayer {
  made += 1;
  const id = `hang-outline-${made}`;
  // The svg stands in a box of the page's own that enters the top layer
  // (an svg cannot): over the page and the card, never in the way of a
  // press; the hang's edge, and the cast's two inks, in the tokens'.
  const host = document.createElement("div");
  host.setAttribute("class", "pointer-events-none fixed inset-0");
  host.setAttribute("data-slot", "hang-outline");
  host.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "absolute inset-0 size-full overflow-visible");
  svg.innerHTML = `<defs>
<linearGradient id="${id}-ink" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="1"><stop offset="0" data-slot="rim"/><stop offset="1" class="[stop-color:var(--color-ui-2)]"/></linearGradient>
<clipPath id="${id}-under"><rect data-slot="under" x="-100000" y="0" width="200000" height="200000"/></clipPath>
<filter id="${id}-cast" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">
<feGaussianBlur in="SourceAlpha" stdDeviation="2"/><feOffset dy="4" result="tier"/><feFlood style="flood-color: var(--edge-tier-ink)"/><feComposite in2="tier" operator="in" result="tierInk"/>
<feGaussianBlur in="SourceAlpha" stdDeviation="1"/><feOffset dy="2" result="step"/><feFlood style="flood-color: var(--edge-step-ink)"/><feComposite in2="step" operator="in" result="stepInk"/>
<feGaussianBlur in="SourceAlpha" stdDeviation="0.5"/><feOffset dy="1" result="contact"/><feFlood style="flood-color: var(--edge-contact-ink)"/><feComposite in2="contact" operator="in" result="contactInk"/>
<feMerge result="both"><feMergeNode in="tierInk"/><feMergeNode in="stepInk"/><feMergeNode in="contactInk"/></feMerge>
<feComposite in="both" in2="SourceAlpha" operator="out"/>
</filter>
</defs>
<path data-slot="cast" filter="url(#${id}-cast)" clip-path="url(#${id}-under)"/>
<path data-slot="line" fill="none" stroke="url(#${id}-ink)" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
  const gradient = svg.querySelector("linearGradient");
  const rimStop = svg.querySelector('[data-slot="rim"]');
  const under = svg.querySelector('[data-slot="under"]');
  const cast = svg.querySelector('[data-slot="cast"]');
  const line = svg.querySelector('[data-slot="line"]');
  if (!(gradient && rimStop instanceof SVGElement && under && cast && line)) {
    throw new Error("The hang outline's markup is missing a part.");
  }
  host.append(svg);
  host.style.display = "none";
  document.body.append(host);
  return {
    draw(shape, rim) {
      line.setAttribute("d", hangOutline(shape));
      cast.setAttribute("d", hangClip(shape, { x: 0, y: 0 }));
      under.setAttribute("y", String(shape.tab.bottom));
      gradient.setAttribute("y1", String(shape.tab.top + shape.box.radius));
      gradient.setAttribute("y2", String(shape.tab.bottom - shape.box.flare));
      rimStop.style.setProperty("stop-color", rim || "var(--color-ui-2)");
    },
    show(shown) {
      const was = host.style.display !== "none";
      host.style.display = shown ? "" : "none";
      if (shown && !was) {
        raise(host);
      }
    },
    remove() {
      host.remove();
    },
  };
}
