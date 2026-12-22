import { solarGlyphs } from "./glyphs" with { type: "macro" };
/**
 * The icon at a stroke's end and its radial menu (the artifact panel's surface brief, Artifact
 * panel, canvas and ink: "The icon at the stroke's end"), drawn in the
 * overlay's shadow root on the house tokens (the decision-page kit's
 * `tokens.css`, the one generated file every page we serve shares).
 *
 * When the pen lifts, a 24px raised circle with the pen glyph arrives at the
 * stroke's last point as a floating tag does (rising 8px, from 0.96, over
 * `--duration-slow`) and leaves the same way (`--duration-base`) two breaths later or
 * when the next stroke starts. A press on it that moves opens the menu: two
 * 180° sectors round the icon, Comment over Erase, outer radius 56px, in the
 * panel material with the control edge, each with its glyph and, outside the
 * ring, its word. Ink with no comment stays on the page and never reaches
 * the session (the owner's pick, 2026-11-11: "Only when you comment on it"),
 * so the menu offers nothing that sends a drawing without words.
 * The sector under the pointer takes `surface-fill` and its word
 * `selected-ink`; releasing on a sector picks it, releasing within 20px of
 * the centre picks nothing. A tap opens the same menu and a second tap
 * picks. The menu opens over `--duration-slow` on ease-out and closes over
 * `--duration-base`; with reduced motion the icon fades and the menu appears and
 * goes. A pen never works the icon or the menu (a stroke that starts on
 * them is a stroke): they answer a finger, a mouse and the keyboard.
 */
import type { GlyphName } from "./glyphs";
import { motionOk } from "./motion";
import { hostTokens } from "./tokens" with { type: "macro" };
import { witness } from "./witness";

const GLYPHS = solarGlyphs();
const TOKENS = hostTokens();

export type Pick = "comment" | "erase";

/** The sectors, clockwise from the top: what each picks, its glyph, its word. */
const SECTORS: { pick: Pick; glyph: GlyphName; word: string }[] = [
  { pick: "comment", glyph: "comment", word: "Comment" },
  { pick: "erase", glyph: "eraser", word: "Erase" },
];
/** Each sector's sweep, degrees: the ring shared evenly. */
const SPAN = 360 / SECTORS.length;

/** The radial menu's numbers (the artifact panel's canvas and ink). */
const ICON = 24;
const OUTER = 56;
/** The ring's inner edge: the icon's own edge and a step of the ladder past it. */
const INNER = 16;
/** A release this close to the centre picks nothing. */
const DEAD = 20;
/** How far a press moves before it is a drag. Our call, under the dead zone. */
const SLOP = 4;
/** Where a sector's glyph stands, between the ring's edges. */
const GLYPH_R = (INNER + OUTER) / 2;
/** How far a sector's word stands outside the ring, by its nearest edge: a step of the ladder. */
const WORD_GAP = 8;
/** The menu stays this far inside the viewport, words and all. */
const EDGE = 8;
/** The nearest the icon's centre stands to the page's edge, px: half its 24px, whole on the page. */
const ICON_IN = 12;
/** Each sector's word, by its edge nearest the ring: where it stands and which way it runs. */
const WORDS_AT = [
  { x: 0, y: -(OUTER + WORD_GAP), translate: "-50% -100%" },
  { x: 0, y: OUTER + WORD_GAP, translate: "-50% 0" },
] as const;

const svg = (body: string, size = 16) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" width="${size}" height="${size}">${body}</svg>`;

const point = (r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return [r * Math.cos(a), r * Math.sin(a)] as const;
};

/** An annular sector from `from` to `to` degrees (0 is right, clockwise). */
const sectorPath = (from: number, to: number) => {
  const [ox0, oy0] = point(OUTER, from);
  const [ox1, oy1] = point(OUTER, to);
  const [ix1, iy1] = point(INNER, to);
  const [ix0, iy0] = point(INNER, from);
  const f = (n: number) => n.toFixed(2);
  return `M ${f(ox0)} ${f(oy0)} A ${OUTER} ${OUTER} 0 0 1 ${f(ox1)} ${f(oy1)} L ${f(ix1)} ${f(iy1)} A ${INNER} ${INNER} 0 0 0 ${f(ix0)} ${f(iy0)} Z`;
};

/** Each sector's centre angle: Comment up, then clockwise. */
const centreOf = (index: number) => -90 + index * SPAN;

const CHROME = `
  .ink-icon {
    position: fixed; z-index: 2; box-sizing: border-box;
    inline-size: ${ICON}px; block-size: ${ICON}px; margin: 0; padding: 0;
    translate: -50% -50%;
    display: grid; place-items: center;
    border: 0; border-radius: 50%;
    background: var(--color-bg); color: var(--color-tx);
    box-shadow: var(--edge-flat-shadow), var(--float-shadow); cursor: pointer; pointer-events: auto;
    touch-action: none;
  }
  .ink-icon:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .ink-icon::after { content: ""; position: absolute; inset: -10px; }
  .ink-menu {
    position: fixed; z-index: 1; inline-size: ${OUTER * 2}px; block-size: ${OUTER * 2}px;
    translate: -50% -50%; pointer-events: auto; touch-action: none;
  }
  .ink-ring {
    position: absolute; inset: 0; border-radius: 50%;
    -webkit-backdrop-filter: blur(var(--blur-glass)) saturate(1.6);
    backdrop-filter: blur(var(--blur-glass)) saturate(1.6);
    -webkit-mask: radial-gradient(circle, transparent ${INNER}px, #000 ${INNER + 0.5}px);
    mask: radial-gradient(circle, transparent ${INNER}px, #000 ${INNER + 0.5}px);
  }
  @media (prefers-reduced-transparency: reduce) { .ink-ring { display: none; } }
  .ink-menu > svg { position: absolute; inset: 0; overflow: visible; }
  .ink-sector {
    fill: oklch(from var(--color-bg) l c h / 0.72); stroke: var(--color-ui-2); stroke-width: 1;
    transition: fill var(--duration-fast) var(--ease-out);
  }
  @media (prefers-reduced-transparency: reduce) { .ink-sector { fill: var(--color-bg); } }
  .ink-sector[data-hot] { fill: var(--color-ui); }
  .ink-glyph { color: var(--color-tx); pointer-events: none; }
  .ink-word {
    position: absolute; margin: 0; padding: 2px 6px;
    border: 0; border-radius: var(--radius-xs); background: none;
    color: var(--color-tx-2); font: var(--font-weight-medium) var(--text-base) / var(--leading-base) var(--font-sans); white-space: nowrap;
    cursor: pointer; transition: color var(--duration-fast) var(--ease-out);
  }
  .ink-word[data-hot] { color: var(--color-accent); }
  .ink-word:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 0; }
  .ink-said {
    position: fixed; z-index: 2; translate: -50% 12px; max-inline-size: 280px;
    color: var(--color-tx-2); font: var(--font-weight-normal) var(--text-sm) / var(--leading-sm) var(--font-sans); pointer-events: none;
  }
`;

export interface InkChrome {
  /** The tokens read so far let go: the scheme the overlay draws in changed (page.ts `takeTheme`). */
  forgetTokens: () => void;
  /** The icon leaves (the next stroke starts). */
  hideIcon: () => void;
  /** A duration token in ms. */
  ms: (name: string) => number;
  /** One sentence in meta ink over the ink at `x`, `y`, gone after two breaths. */
  say: (message: string, x: number, y: number) => void;
  /** The icon at `x`, `y` (the viewport's px) for the group just drawn; picks come back through `onPick`. */
  showIcon: (x: number, y: number, onPick: (pick: Pick) => void) => void;
  /** A token's value as the page computes it (a colour, a font, a length as `width` reads it). */
  token: (name: string, property?: TokenProperty) => string;
  /**
   * Many tokens' values in one style pass: each asked on its own probe, all
   * written before any is read, so the page's style is computed once for
   * all of them, not once each ({@link InkChrome.token} in a loop).
   */
  tokens: <K extends string>(
    asked: Record<K, readonly [name: string, property?: TokenProperty]>
  ) => Record<K, string>;
}

/** A computed `transition-duration` ("150ms", "0.15s") in ms. */
export const durationMs = (value: string): number =>
  value.endsWith("ms")
    ? Number.parseFloat(value)
    : Number.parseFloat(value) * 1000;

/** The property a token is read through: what makes its value computed (a colour resolved, a length in px). */
type TokenProperty =
  | "box-shadow"
  | "color"
  | "font"
  | "font-family"
  | "font-size"
  | "opacity"
  | "transition-duration"
  | "transition-timing-function"
  | "width";

/** The icon, the menu and the overlay's tokens, in the overlay's shadow root. */
export function inkChrome(shadow: ShadowRoot): InkChrome {
  const sheet = document.createElement("style");
  sheet.textContent = `${TOKENS}\n${CHROME}`;
  shadow.prepend(sheet);
  /**
   * Each token's probe, by property and name: made and put in the shadow
   * root the first time it is asked, and kept, so reading a token writes
   * nothing to the page. Probes made and taken out on every read put nodes
   * in and out and restyled the page on every draw of the pins.
   */
  const probes = new Map<string, HTMLSpanElement>();
  const probeOf = (name: string, property: TokenProperty) => {
    const key = `${property} ${name}`;
    let probe = probes.get(key);
    if (!probe) {
      probe = document.createElement("span");
      probe.style.cssText =
        "position:fixed;visibility:hidden;pointer-events:none";
      probe.style.setProperty(property, `var(${name})`);
      shadow.append(probe);
      probes.set(key, probe);
    }
    return probe;
  };

  /**
   * Each token's value as read, by property and name. A token is the
   * overlay's own (its sheet on the shadow root's host, tokens.ts), so its
   * value changes only with the scheme the host draws in: kept until that
   * changes ({@link InkChrome.forgetTokens}, the system's scheme below).
   * Read afresh on every draw, a draw in the middle of the page's own work
   * (a fold opening, a resize) made the page compute its whole style there
   * and then, to answer a value that had not changed.
   */
  const read = new Map<string, string>();
  const forgetTokens = () => read.clear();
  // Until the host says a theme, the overlay draws in the system's scheme.
  matchMedia("(prefers-color-scheme: dark)").addEventListener(
    "change",
    forgetTokens
  );
  const token: InkChrome["token"] = (name, property = "color") => {
    const key = `${property} ${name}`;
    let value = read.get(key);
    if (value === undefined) {
      value = getComputedStyle(probeOf(name, property)).getPropertyValue(
        property
      );
      read.set(key, value);
    }
    return value;
  };
  const tokens: InkChrome["tokens"] = (asked) => {
    const entries = Object.entries(asked).map(([key, entry]) => {
      const [name, property = "color"] = entry as readonly [
        string,
        TokenProperty?,
      ];
      return { key, name, property };
    });
    // Every probe in before any is read: the page's style is computed once for all.
    for (const { name, property } of entries) {
      if (!read.has(`${property} ${name}`)) {
        probeOf(name, property);
      }
    }
    return Object.fromEntries(
      entries.map(({ key, name, property }) => [key, token(name, property)])
    ) as Record<keyof typeof asked, string>;
  };
  const ms = (name: string) => durationMs(token(name, "transition-duration"));
  /** `--ease-out`, the curve every entrance and exit here runs on. */
  const easeOut = () => token("--ease-out", "transition-timing-function");

  let icon: HTMLButtonElement | null = null;
  let menu: HTMLDivElement | null = null;
  let leave: ReturnType<typeof setTimeout> | undefined;
  let picked: ((pick: Pick) => void) | null = null;

  const dropIcon = (now = false) => {
    clearTimeout(leave);
    const going = icon;
    icon = null;
    if (!going) {
      return;
    }
    if (now) {
      going.remove();
      return;
    }
    const run = going.animate(
      motionOk()
        ? [
            { opacity: 1, translate: "-50% -50%", scale: "1" },
            { opacity: 0, translate: "-50% calc(-50% + 8px)", scale: "0.96" },
          ]
        : [{ opacity: 1 }, { opacity: 0 }],
      { duration: ms("--duration-base"), easing: easeOut(), fill: "forwards" }
    );
    run.id = "ink-icon";
    run.finished.then(
      () => going.remove(),
      () => going.remove()
    );
  };

  const closeMenu = (refocus = false) => {
    const going = menu;
    menu = null;
    if (!going) {
      return;
    }
    icon?.setAttribute("aria-expanded", "false");
    if (refocus) {
      icon?.focus();
    }
    if (motionOk()) {
      const run = going.animate(
        [
          { opacity: 1, scale: "1" },
          { opacity: 0, scale: "0.5" },
        ],
        { duration: ms("--duration-base"), easing: easeOut(), fill: "forwards" }
      );
      run.id = "ink-menu";
      run.finished.then(
        () => going.remove(),
        () => going.remove()
      );
    } else {
      going.remove();
    }
    if (icon) {
      // Back to the icon's own clock: it leaves two breaths after the menu does.
      clearTimeout(leave);
      leave = setTimeout(() => dropIcon(), 2 * (2 * ms("--duration-loop")));
    }
  };

  const pick = (choice: Pick) => {
    const handed = picked;
    closeMenu();
    dropIcon();
    handed?.(choice);
  };

  /** The sector a point (viewport px) lies in, or null within the dead zone. */
  const sectorAt = (x: number, y: number): number | null => {
    if (!menu) {
      return null;
    }
    const box = menu.getBoundingClientRect();
    const dx = x - (box.left + box.width / 2);
    const dy = y - (box.top + box.height / 2);
    if (Math.hypot(dx, dy) <= DEAD) {
      return null;
    }
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const count = SECTORS.length;
    return ((Math.round((deg + 90) / SPAN) % count) + count) % count;
  };

  const heat = (index: number | null) => {
    for (const el of menu?.querySelectorAll("[data-index]") ?? []) {
      el.toggleAttribute(
        "data-hot",
        Number((el as HTMLElement).dataset.index) === index
      );
    }
  };

  /**
   * The part of the viewport the page stands in: the host's box, `inset: 0`
   * and fixed. `innerWidth` counts a scrollbar and the gutter kept for one
   * (preview proxy `GUTTER_FLOOR`), where a press reaches no element.
   */
  const room = () => shadow.host.getBoundingClientRect();

  /**
   * A stroke that ends near the viewport's edge would put the ring or a word
   * past it: the menu and its icon move in until all of it is EDGE inside.
   * Picks read from the menu's own centre, so a drag still runs true.
   */
  const keepInView = (built: HTMLDivElement) => {
    const parts = [built, ...built.querySelectorAll(".ink-word")].map((el) =>
      el.getBoundingClientRect()
    );
    const left = Math.min(...parts.map((r) => r.left));
    const right = Math.max(...parts.map((r) => r.right));
    const top = Math.min(...parts.map((r) => r.top));
    const bottom = Math.max(...parts.map((r) => r.bottom));
    const shift = (low: number, high: number, size: number) => {
      if (low < EDGE) {
        return EDGE - low;
      }
      return high > size - EDGE ? size - EDGE - high : 0;
    };
    const { width, height } = room();
    const dx = shift(left, right, width);
    const dy = shift(top, bottom, height);
    // The icon is the ring's centre: it moves in with it.
    for (const el of [built, icon]) {
      if (el) {
        el.style.left = `${Number.parseFloat(el.style.left) + dx}px`;
        el.style.top = `${Number.parseFloat(el.style.top) + dy}px`;
      }
    }
  };

  const openMenu = (focusFirst = false) => {
    if (!icon || menu) {
      return;
    }
    clearTimeout(leave);
    const at = icon.getBoundingClientRect();
    const built = document.createElement("div");
    built.className = "ink-menu";
    built.setAttribute("role", "menu");
    built.setAttribute("aria-label", "Stroke options");
    built.style.left = `${at.left + at.width / 2}px`;
    built.style.top = `${at.top + at.height / 2}px`;
    const ring = document.createElement("div");
    ring.className = "ink-ring";
    const paths = SECTORS.map((sector, index) => {
      const from = centreOf(index) - SPAN / 2;
      const to = centreOf(index) + SPAN / 2;
      const [gx, gy] = point(GLYPH_R, centreOf(index));
      return `<path class="ink-sector" data-index="${index}" data-pick="${sector.pick}" data-from="${from}" data-to="${to}" data-inner="${INNER}" data-outer="${OUTER}" d="${sectorPath(from, to)}"/><g class="ink-glyph" transform="translate(${(gx - 8).toFixed(2)} ${(gy - 8).toFixed(2)})">${svg(GLYPHS[sector.glyph])}</g>`;
    }).join("");
    built.innerHTML = `<svg aria-hidden="true" viewBox="${-OUTER} ${-OUTER} ${OUTER * 2} ${OUTER * 2}">${paths}</svg>`;
    built.prepend(ring);
    SECTORS.forEach((sector, index) => {
      const { x: wx, y: wy, translate } = WORDS_AT[index];
      const word = document.createElement("button");
      word.type = "button";
      word.className = "ink-word";
      word.setAttribute("role", "menuitem");
      word.dataset.index = String(index);
      word.dataset.pick = sector.pick;
      word.tabIndex = -1;
      word.textContent = sector.word;
      word.style.left = `${OUTER + wx}px`;
      word.style.top = `${OUTER + wy}px`;
      word.style.translate = translate;
      built.append(word);
    });
    built.addEventListener("keydown", (event) => {
      const words = [...built.querySelectorAll<HTMLButtonElement>(".ink-word")];
      const focused = words.indexOf(shadow.activeElement as HTMLButtonElement);
      if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        event.preventDefault();
        words[(focused + 1) % words.length]?.focus();
      } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        event.preventDefault();
        words[(focused + words.length - 1) % words.length]?.focus();
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        const choice = (shadow.activeElement as HTMLElement | null)?.dataset
          .pick as Pick | undefined;
        if (choice) {
          pick(choice);
        }
      }
    });
    // A tap, once the menu stands open: on a sector it picks; anywhere else it closes.
    built.addEventListener("pointerup", (event) => {
      if (event.pointerType === "pen" || dragging) {
        return;
      }
      const index = sectorAt(event.clientX, event.clientY);
      if (index === null) {
        closeMenu();
      } else {
        pick(SECTORS[index].pick);
      }
    });
    built.addEventListener("pointermove", (event) => {
      if (event.pointerType !== "pen") {
        heat(sectorAt(event.clientX, event.clientY));
      }
    });
    menu = built;
    witness.erases([icon, built]);
    shadow.append(built);
    keepInView(built);
    icon.setAttribute("aria-expanded", "true");
    if (motionOk()) {
      const run = built.animate(
        [
          { opacity: 0, scale: "0.5" },
          { opacity: 1, scale: "1" },
        ],
        { duration: ms("--duration-slow"), easing: easeOut() }
      );
      run.id = "ink-menu";
    }
    if (focusFirst) {
      built.querySelector<HTMLButtonElement>(".ink-word")?.focus();
    }
  };

  /** A press on the icon that has moved: the menu runs under the pointer until it lifts. */
  let dragging = false;

  const showIcon: InkChrome["showIcon"] = (x, y, onPick) => {
    closeMenu();
    dropIcon(true);
    picked = onPick;
    const made = document.createElement("button");
    made.type = "button";
    made.className = "ink-icon";
    made.setAttribute("aria-label", "Stroke options");
    made.setAttribute("aria-haspopup", "menu");
    made.setAttribute("aria-expanded", "false");
    made.innerHTML = svg(GLYPHS.pen);
    // A stroke may lift over the gutter or past the page's edge: the icon stands where a press reaches it.
    const { width, height } = room();
    made.style.left = `${Math.max(ICON_IN, Math.min(x, width - ICON_IN))}px`;
    made.style.top = `${Math.max(ICON_IN, Math.min(y, height - ICON_IN))}px`;
    let press: { id: number; x: number; y: number } | null = null;
    made.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "pen") {
        return;
      }
      event.preventDefault();
      made.setPointerCapture(event.pointerId);
      press = { id: event.pointerId, x: event.clientX, y: event.clientY };
      dragging = false;
    });
    made.addEventListener("pointermove", (event) => {
      if (press?.id !== event.pointerId) {
        return;
      }
      if (
        !dragging &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) > SLOP
      ) {
        dragging = true;
        openMenu();
      }
      if (dragging) {
        heat(sectorAt(event.clientX, event.clientY));
      }
    });
    /** A drag lets go: on a sector it picks; within the dead zone, or cancelled, it closes. */
    const dropped = (event: PointerEvent) => {
      const index =
        event.type === "pointerup"
          ? sectorAt(event.clientX, event.clientY)
          : null;
      if (index === null) {
        closeMenu();
      } else {
        pick(SECTORS[index].pick);
      }
    };
    const lift = (event: PointerEvent) => {
      if (press?.id !== event.pointerId) {
        return;
      }
      press = null;
      if (dragging) {
        dragging = false;
        dropped(event);
      } else if (event.type === "pointerup" && menu) {
        closeMenu();
      } else if (event.type === "pointerup") {
        // A tap: the menu opens and waits for the second tap.
        openMenu();
      }
    };
    made.addEventListener("pointerup", lift);
    made.addEventListener("pointercancel", lift);
    made.addEventListener("keydown", (event) => {
      if (
        event.key === "Enter" ||
        event.key === " " ||
        event.key === "ArrowDown"
      ) {
        event.preventDefault();
        openMenu(true);
      }
    });
    icon = made;
    shadow.append(made);
    const run = made.animate(
      motionOk()
        ? [
            { opacity: 0, translate: "-50% calc(-50% + 8px)", scale: "0.96" },
            { opacity: 1, translate: "-50% -50%", scale: "1" },
          ]
        : [{ opacity: 0 }, { opacity: 1 }],
      { duration: ms("--duration-slow"), easing: easeOut() }
    );
    run.id = "ink-icon";
    leave = setTimeout(() => dropIcon(), 2 * (2 * ms("--duration-loop")));
  };

  const say: InkChrome["say"] = (message, x, y) => {
    const line = document.createElement("p");
    line.className = "ink-said";
    line.setAttribute("role", "status");
    line.textContent = message;
    line.style.left = `${x}px`;
    line.style.top = `${y}px`;
    shadow.append(line);
    setTimeout(() => line.remove(), 2 * (2 * ms("--duration-loop")));
  };

  return {
    forgetTokens,
    token,
    tokens,
    ms,
    showIcon,
    hideIcon: () => {
      closeMenu();
      dropIcon();
    },
    say,
  };
}
