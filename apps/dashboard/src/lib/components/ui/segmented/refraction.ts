/**
 * The segmented lens's refraction, where the browser draws an SVG filter in
 * a backdrop (Chromium alone does; elsewhere the lens stays the pure-CSS
 * glass of theme.css `lens`). Its edge bends what is under it as a pane of
 * convex glass with a squircle bevel does, after kube.io's "Liquid Glass in
 * the browser" (Snell's law over the bevel's slope, written into an
 * `feDisplacementMap`'s map).
 *
 * A map is drawn once per whole-pixel size, on an offscreen canvas, and
 * kept as a PNG data URL in a module-level cache, so no map is ever drawn
 * again for a size it has seen, and none while the lens glides or is
 * dragged: a glide asks for its landing size, a drag keeps its size. Each
 * size has two filters, the one at rest and the stronger one a press takes
 * (`data-pressed`), held in one hidden `<svg>` in the lens's own tree (the
 * document, or the shadow root it stands in, as a filter's `url(#…)` is
 * looked up there). The lens names them through `--lens-bend-rest` and
 * `--lens-bend-pressed`, which the `lens` recipe reads, and eases its
 * blur (`--lens-blur`) so the bend stays readable. The segments' words stand
 * over the lens, never under its filter.
 */

/** Glass's refractive index over air's. */
const INDEX = 1.5;
/** The widest the bevel runs in from the lens's edge, px. */
const BEVEL = 12;
/** How far the bend carries what is under the edge, px: at rest, pressed. */
const BEND = { rest: 4, pressed: 7 } as const;
/** The bevel's samples when its strongest bend is found. */
const SAMPLES = 64;

const SVG = "http://www.w3.org/2000/svg";

/** Whether this browser draws a `url()` filter in a backdrop: Chromium's brand alone says so. */
const draws = (): boolean => {
  const data: unknown = Reflect.get(navigator, "userAgentData");
  const brands: unknown =
    typeof data === "object" && data !== null
      ? Reflect.get(data, "brands")
      : undefined;
  return (
    Array.isArray(brands) &&
    brands.some(
      (one: unknown) =>
        typeof one === "object" &&
        one !== null &&
        Reflect.get(one, "brand") === "Chromium"
    )
  );
};
let drawsFilters: boolean | undefined;

/** The bevel's height at `t` of the way in (0 at the edge, 1 where it flattens): a convex squircle. */
const height = (t: number) => (1 - (1 - t) ** 4) ** 0.25;
/** Its slope there. */
const slope = (t: number) => {
  const inner = 1 - (1 - t) ** 4;
  return inner <= 0 ? Number.POSITIVE_INFINITY : (1 - t) ** 3 / inner ** 0.75;
};
/**
 * How far a ray falling straight through the bevel at `t` lands from where
 * it entered, as a share of the bevel's width: the glass's thickness there
 * times the tangent of the ray's turn, the angle of the surface's normal
 * less the angle Snell's law refracts it to.
 */
const shift = (t: number) => {
  const incidence = Math.atan(slope(t));
  const refracted = Math.asin(Math.sin(incidence) / INDEX);
  return (height(t) + 0.25) * Math.tan(incidence - refracted);
};
/** The strongest shift on the bevel, which a map's full channel stands for. */
const STRONGEST = Math.max(
  ...Array.from({ length: SAMPLES + 1 }, (_, at) => shift(at / SAMPLES))
);

/** Maps by size (`w×h`), as PNG data URLs. */
const maps = new Map<string, string>();

/**
 * The displacement map of a `w` by `h` lens with corner radius `radius`:
 * red the shift across, green the shift down, 128 none, pointing in from
 * the nearest edge, so the edge shows what lies further in.
 */
function mapOf(w: number, h: number, radius: number): string {
  const key = `${w}×${h}×${radius}`;
  const held = maps.get(key);
  if (held) {
    return held;
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("2d");
  if (!context) {
    return "";
  }
  const image = context.createImageData(w, h);
  const r = Math.min(radius, w / 2, h / 2);
  const bevel = Math.max(1, Math.min(BEVEL, r || h / 2));
  const halfW = w / 2;
  const halfH = h / 2;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      // The pixel's distance in from the rounded box's edge, and the way out.
      const px = x + 0.5 - halfW;
      const py = y + 0.5 - halfH;
      const qx = Math.abs(px) - (halfW - r);
      const qy = Math.abs(py) - (halfH - r);
      let outX = 0;
      let outY = 0;
      let inside: number;
      if (qx > 0 && qy > 0) {
        const corner = Math.hypot(qx, qy);
        inside = r - corner;
        outX = (qx / corner) * Math.sign(px);
        outY = (qy / corner) * Math.sign(py);
      } else if (qx > qy) {
        inside = r - qx;
        outX = Math.sign(px);
      } else {
        inside = r - qy;
        outY = Math.sign(py);
      }
      let dx = 0;
      let dy = 0;
      if (inside > 0 && inside < bevel) {
        const amount = shift(inside / bevel) / STRONGEST;
        dx = -outX * amount;
        dy = -outY * amount;
      }
      const at = (y * w + x) * 4;
      image.data[at] = Math.round(128 + dx * 127);
      image.data[at + 1] = Math.round(128 + dy * 127);
      image.data[at + 2] = 128;
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const url = canvas.toDataURL("image/png");
  maps.set(key, url);
  return url;
}

/** Each tree's hidden `<svg>` of filters, and the filters it holds by id. */
const sheets = new WeakMap<
  Document | ShadowRoot,
  { defs: SVGDefsElement; ids: Set<string> }
>();

const sheetOf = (root: Document | ShadowRoot) => {
  const held = sheets.get(root);
  if (held) {
    return held;
  }
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "absolute";
  svg.style.pointerEvents = "none";
  const defs = document.createElementNS(SVG, "defs");
  svg.append(defs);
  (root instanceof Document ? root.body : root).append(svg);
  const sheet = { defs, ids: new Set<string>() };
  sheets.set(root, sheet);
  return sheet;
};

/** The id of the filter bending a `w` by `h` lens by `bend`, made in `root` if it is not there yet. */
function filterIn(
  root: Document | ShadowRoot,
  w: number,
  h: number,
  radius: number,
  bend: number
): string {
  const id = `lens-refraction-${w}-${h}-${radius}-${bend}`;
  const sheet = sheetOf(root);
  if (sheet.ids.has(id)) {
    return id;
  }
  const filter = document.createElementNS(SVG, "filter");
  filter.id = id;
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("color-interpolation-filters", "sRGB");
  filter.setAttribute("x", "0");
  filter.setAttribute("y", "0");
  filter.setAttribute("width", String(w));
  filter.setAttribute("height", String(h));
  const image = document.createElementNS(SVG, "feImage");
  image.setAttribute("href", mapOf(w, h, radius));
  image.setAttribute("x", "0");
  image.setAttribute("y", "0");
  image.setAttribute("width", String(w));
  image.setAttribute("height", String(h));
  image.setAttribute("result", "map");
  const displace = document.createElementNS(SVG, "feDisplacementMap");
  displace.setAttribute("in", "SourceGraphic");
  displace.setAttribute("in2", "map");
  // The map's channels run 0 to 1 about 0.5: a scale of twice the bend.
  displace.setAttribute("scale", String(bend * 2));
  displace.setAttribute("xChannelSelector", "R");
  displace.setAttribute("yChannelSelector", "G");
  filter.append(image, displace);
  sheet.defs.append(filter);
  sheet.ids.add(id);
  return id;
}

/** The size each lens was last given its filters for. */
const given = new WeakMap<HTMLElement, string>();

/**
 * Gives `lens` the refraction for a `w` by `h` box, where the browser draws
 * it; a size it already has costs a lookup. Its corner is read off the lens
 * once per size.
 */
export function refract(lens: HTMLElement, w: number, h: number): void {
  drawsFilters ??= draws();
  if (!drawsFilters || w < 1 || h < 1) {
    return;
  }
  const size = `${w}×${h}`;
  if (given.get(lens) === size) {
    return;
  }
  const root = lens.getRootNode();
  if (!(root instanceof Document || root instanceof ShadowRoot)) {
    return;
  }
  const radius = Math.round(
    Number.parseFloat(getComputedStyle(lens).borderTopLeftRadius) || 0
  );
  const rest = filterIn(root, w, h, radius, BEND.rest);
  const pressed = filterIn(root, w, h, radius, BEND.pressed);
  lens.style.setProperty("--lens-bend-rest", `url(#${rest})`);
  lens.style.setProperty("--lens-bend-pressed", `url(#${pressed})`);
  lens.style.setProperty("--lens-blur", "calc(var(--spacing) / 2)");
  given.set(lens, size);
}
