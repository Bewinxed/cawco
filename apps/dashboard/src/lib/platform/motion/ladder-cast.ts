/**
 * The surface ladder's shadow (tokens.css `--lift-shadow`, `--float-shadow`:
 * Fluid Functionalism's drops, one more a level) for what casts it outside
 * a box-shadow: a picture drawn on a canvas (motion/hung-shadow), or an SVG
 * filter on a drawn outline (the grown composer, a tab's hung card). The
 * drops are read where the piece stands, as CSS works them out there, so a
 * level is CSS alone and no script names one.
 */

/** One shadow of a box-shadow list, as computed: px. */
export interface Cast {
  blur: number;
  color: string;
  spread: number;
  x: number;
  y: number;
}

/** The ladder's two shadows: a piece lifted a step where it stands, and a float opened there. */
export type LadderShadow = "--lift-shadow" | "--float-shadow";

/** The commas between a list's items, not those inside a color's parentheses. */
const ITEMS = /,(?![^(]*\))/u;
/** A computed shadow: its color (a function or a word), then its lengths. */
const CAST = /^\s*((?:[a-z-]+\([^)]*\))|#[\da-f]+|[a-z]+)\s+(.+)$/iu;
/** The gaps between a shadow's lengths. */
const SPACES = /\s+/u;

/** A computed `box-shadow` (color first, as engines serialize it), its outer shadows. */
function casts(computed: string): Cast[] {
  if (computed === "none") {
    return [];
  }
  return computed.split(ITEMS).flatMap((item) => {
    const m = CAST.exec(item);
    if (!m || m[2].includes("inset")) {
      return [];
    }
    const [x = 0, y = 0, blur = 0, spread = 0] = m[2]
      .trim()
      .split(SPACES)
      .map((n) => Number.parseFloat(n));
    return [{ color: m[1], x, y, blur, spread }];
  });
}

/**
 * `token`'s shadows as they stand inside `at`, in the scheme they resolve in
 * now: read off an element placed there that is never drawn.
 */
export function castsAt(at: Element, token: LadderShadow): Cast[] {
  const probe = document.createElement("i");
  probe.hidden = true;
  probe.style.boxShadow = `var(${token})`;
  at.append(probe);
  const list = casts(getComputedStyle(probe).boxShadow);
  probe.remove();
  return list;
}

/** An SVG filter's drop layers for the ladder's shadow, and how far they reach past the shape. */
export interface CastFilter {
  /** The primitives that draw each drop, each its own result. */
  primitives: string;
  /** How far past the shape the drops reach (px), for the filter's region. */
  reach: number;
  /** The results to merge, under the shape. */
  results: string[];
}

/**
 * `token`'s drops where `at` stands, as SVG filter primitives cast from the
 * source's alpha: each drop drawn in by its spread (`feMorphology`), blurred
 * by half its blur (as CSS blurs a box-shadow), offset, and filled with the
 * ladder's ink (theme.css `--color-shadow-drop`, which resolves in the
 * scheme the filter is drawn in, so a change of scheme needs no new filter).
 * `prefix` names the results apart in a filter that holds more than this.
 */
export function castFilter(
  at: Element,
  token: LadderShadow,
  prefix = "drop"
): CastFilter {
  const list = castsAt(at, token);
  const results = list.map((_, i) => `${prefix}-${i}`);
  const primitives = list
    .map(({ x, y, blur, spread }, i) => {
      const shape = `${prefix}-shape-${i}`;
      const moved = `${prefix}-moved-${i}`;
      const grown =
        spread === 0
          ? `<feOffset in="SourceAlpha" result="${shape}"/>`
          : `<feMorphology in="SourceAlpha" operator="${spread < 0 ? "erode" : "dilate"}" radius="${Math.abs(spread)}" result="${shape}"/>`;
      return `${grown}<feGaussianBlur in="${shape}" stdDeviation="${blur / 2}"/><feOffset dx="${x}" dy="${y}" result="${moved}"/><feFlood style="flood-color: var(--color-shadow-drop)"/><feComposite in2="${moved}" operator="in" result="${results[i]}"/>`;
    })
    .join("");
  const reach = Math.max(
    0,
    ...list.map((c) => Math.max(Math.abs(c.x), Math.abs(c.y)) + c.blur * 1.5)
  );
  return { primitives, results, reach };
}
