/**
 * The comment tools of a page opened in a tab of its own (Projects spec
 * §5.10): no dashboard frames it, so the overlay is its own host. It hears
 * every word the overlay would post to a host (page.ts `post`) and answers
 * with the host's own words (page.ts `fromHost`), so the pins and the
 * draft's pill are the ones the panel's page runs. What the person writes it
 * hands the page as they send it, each field and control known to the
 * witness (witness.ts), which alone says it is theirs. What the panel's pane
 * draws round the pins is drawn here, in the overlay's shadow root, on the
 * house tokens:
 *
 * - the mode, Interact or Comment, one glass capsule at the page's foot,
 *   centred, lifted over the page's own foot bar (`cawco:page-foot`, a
 *   decision page's Send); V and C switch it, Esc goes back to Interact;
 * - the composer beside the draft's pill (`cawco:compose-at`): ↩ comments,
 *   ⇧↩ breaks the line, Esc or a mode switch parks its words on the pill or
 *   lets an empty one go;
 * - a pin's thread beside its pill (`cawco:pin-at`), opened by a press on
 *   the pill: its entries, Resolve or Reopen, Delete, which asks under the
 *   head first as the panel's does, Close, and a reply under them.
 *
 * What the panel's head holds besides (Send, the picks, the dials, history,
 * the artifact menu, held comments and the Comments rail) stays in the
 * panel. A press on any of this is the tools' own, never the page's
 * (page.ts `taken`), and a key typed in its fields never reaches the page.
 */
import type { Pin, PreviewMode, ThreadEntry } from "@cawco/core/comments/model";
import { type HeldSends, waitsStill } from "@cawco/core/held-sends";
import { UNSENT_ASKED } from "@cawco/core/unsent-words";
import { commentWords } from "@cawco/core/words/comments";
import { goesOnce } from "@cawco/core/words/held-sends";
import { previewWords } from "@cawco/core/words/preview";
import type { LinkedPlace } from "./boot";
import type { Box } from "./frames";
import { solarGlyphs } from "./glyphs" with { type: "macro" };
import type { GlyphName } from "./glyphs";
import { markdownNodes } from "./markdown-dom";
import { witness } from "./witness";

const GLYPHS = solarGlyphs();

type Message = Record<string, unknown>;

export interface AloneDeps {
  /** The artifact the page is, by id. */
  artifact: () => string | null;
  /** The comment being written, its words sent: why it wasn't kept, or null once it is. */
  comment: (text: string) => Promise<string | null>;
  /** Hands the overlay a word as its host would say it (page.ts `fromHost`). */
  deliver: (message: Message) => void;
  /** What the person sent of the artifact that its project holds, and why (its doc's `meta.waits`, core held-sends.ts). */
  held: () => HeldSends | undefined;
  /** Whether the page switches modes (Interact, Comment): every kind but a canvas. */
  modes: boolean;
  /** The pin numbered `n`, as the page's doc holds it now. */
  pinNumbered: (n: number) => Pin | undefined;
  /** Pin `id` as the page's doc holds it now. */
  pinOf: (id: string) => Pin | undefined;
  /** Pin `id` deleted: why it wasn't, or null. */
  remove: (id: string) => string | null;
  /** The person's words in pin `id`'s thread: why they weren't kept, or null. */
  reply: (id: string, text: string) => string | null;
  /** Pin `id` resolved, or reopened: why it wasn't, or null. */
  resolve: (id: string, resolved: boolean) => string | null;
  /** The person looked at pin `id`'s thread (core `seePin`). */
  seen: (id: string) => void;
  /** What the person calls the session that made the page, as the hub names it (its doc's `meta.session`, else the overlay tag's `data-session`); null where it named none. */
  session: () => string | null;
  /** The overlay's shadow root, the house tokens already in it (radial.ts `inkChrome`). */
  shadow: ShadowRoot;
}

export interface Alone {
  /** A word the overlay would post to its host. */
  heard: (message: Message) => void;
  /** The place a link named, opened once the page's doc and pins stand: a pin's thread, a decision card or a change brought into view. */
  open: (place: LinkedPlace) => void;
  /** The tools' root: a press inside it is theirs, never the page's. */
  root: HTMLElement;
  /** A key pressed in the tools, which goes no further than the window (page.ts): theirs, and never the page's to hear. */
  typed: (event: KeyboardEvent) => void;
}

/** How far a card stands from its pill and from the viewport's edges, px: `items`. */
const GAP = 8;
/** The tallest a field grows before it scrolls, px: eight lines of `leading-base`. */
const FIELD_MOST = 160;

const SHEET = `
  /* No reset here: the overlay's host resets the page's styles, and its scheme (page.ts \`takeTheme\`) reaches every token through it. */
  .alone * { box-sizing: border-box; }
  .a-glass {
    background: oklch(from var(--color-bg) l c h / 0.78);
    -webkit-backdrop-filter: blur(var(--blur-glass)) saturate(1.6);
    backdrop-filter: blur(var(--blur-glass)) saturate(1.6);
    box-shadow: var(--edge-flat-shadow), var(--float-shadow);
    color: var(--color-tx);
    font: var(--font-weight-normal) var(--text-base) / var(--leading-base) var(--font-sans);
    pointer-events: auto;
  }
  @media (prefers-reduced-transparency: reduce) {
    .a-glass { background: var(--color-bg); -webkit-backdrop-filter: none; backdrop-filter: none; }
  }
  .a-bar {
    position: fixed; z-index: 3;
    inset-inline-start: 50%;
    inset-block-end: calc(var(--spacing-groups) + var(--a-foot, 0px) + env(safe-area-inset-bottom, 0px));
    translate: -50% 0;
    display: flex; align-items: center; gap: var(--spacing-inside);
    padding: var(--spacing-inside);
    border-radius: var(--radius-pill);
  }
  .a-seg {
    display: inline-flex; align-items: center; gap: var(--spacing-inside);
    block-size: var(--spacing-row-compact); margin: 0;
    padding-block: 0; padding-inline: var(--spacing-items) calc(var(--spacing) * 3);
    border: 0; border-radius: var(--radius-pill); background: none;
    color: var(--color-tx-2); font: inherit; font-weight: var(--font-weight-medium);
    cursor: pointer; white-space: nowrap;
    transition: background-color var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
  }
  .a-seg:hover { background: var(--color-ui); color: var(--color-tx); }
  .a-seg[aria-pressed="true"] { background: var(--color-ui-2); color: var(--color-tx); }
  .a-away {
    margin: 0; padding-inline: var(--spacing-items) calc(var(--spacing) * 3);
    color: var(--color-danger); font-size: var(--text-sm); line-height: var(--leading-sm);
    white-space: nowrap;
  }
  .a-unsent {
    display: inline-flex; align-items: center; block-size: var(--spacing-row-compact);
    padding-inline: var(--spacing-items) calc(var(--spacing) * 3); border-radius: var(--radius-pill);
    color: var(--color-accent); font-weight: var(--font-weight-medium); text-decoration: none; white-space: nowrap;
  }
  .a-unsent:any-link:hover { background: var(--color-ui); }
  .a-unsent:focus-visible { outline: var(--focus-ring-w, 2px) solid var(--color-accent); outline-offset: var(--focus-ring-offset, 2px); }
  .a-card {
    position: fixed; z-index: 4; inset-block-start: 0; inset-inline-start: 0;
    display: flex; flex-direction: column;
    inline-size: min(var(--container-xs), calc(100vw - ${2 * GAP}px));
    border-radius: var(--radius-lg);
    overflow: hidden;
  }
  .a-card[data-thread] { inline-size: min(calc(var(--container-xs) + var(--spacing-sections) + var(--spacing) * 6), calc(100vw - ${2 * GAP}px)); }
  .a-card[hidden], .a-bar [hidden], .alone [hidden] { display: none; }
  .a-head {
    display: flex; align-items: center; gap: var(--spacing-inside);
    padding: var(--spacing-items) var(--spacing-items) 0 var(--spacing-items);
  }
  .a-num {
    display: inline-grid; place-items: center;
    min-inline-size: var(--spacing-icon-20); block-size: var(--spacing-icon-20);
    padding-inline: var(--spacing-inside);
    border-radius: var(--radius-pill) var(--radius-pill) var(--radius-pill) var(--radius-xs);
    background: var(--color-accent); color: var(--color-on-accent);
    font-size: var(--text-sm); line-height: var(--leading-sm); font-weight: var(--font-weight-medium);
    font-variant-numeric: tabular-nums;
  }
  .a-num[data-resolved] { background: var(--color-ui-2); color: var(--color-tx-2); }
  .a-grow { flex: 1; }
  .a-icon {
    display: inline-grid; place-items: center;
    inline-size: var(--spacing-control-sm); block-size: var(--spacing-control-sm); margin: 0; padding: 0;
    border: 0; border-radius: var(--radius-pill); background: none; color: var(--color-tx-2);
    cursor: pointer;
    transition: background-color var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
  }
  .a-icon:hover { background: var(--color-ui); color: var(--color-tx); }
  .a-icon:active, .a-seg:active, .a-icon[aria-expanded="true"] { background: var(--color-ui-2); }
  /* Delete's question, under the head where it was pressed (the panel's AskHere): a surface a step in, Cancel the quiet one, Delete red ink filled under the pointer. */
  .a-ask {
    display: grid; gap: var(--spacing-items);
    margin: var(--spacing-items) var(--spacing-items) 0; padding: var(--spacing-items);
    border-radius: var(--radius-sm); background: var(--color-bg);
    box-shadow: inset 0 0 0 1px var(--color-ui-2);
  }
  .a-ask p { margin: 0; text-wrap: pretty; }
  .a-ask-title { font-weight: var(--font-weight-medium); }
  .a-ask-body { color: var(--color-tx-2); font-size: var(--text-sm); line-height: var(--leading-sm); }
  .a-acts { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--spacing-items); }
  .a-act {
    block-size: var(--spacing-control-sm); margin: 0; padding-block: 0; padding-inline: var(--spacing-items);
    border: 0; border-radius: var(--radius-sm); background: none; color: var(--color-tx);
    font: inherit; font-weight: var(--font-weight-medium); cursor: pointer; white-space: nowrap;
    transition: background-color var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
  }
  .a-act:hover { background: var(--color-ui); }
  .a-act[data-destructive] { color: var(--color-danger); box-shadow: inset 0 0 0 1px var(--color-ui-2); }
  .a-act[data-destructive]:hover { background: var(--color-danger); color: var(--color-on-accent); box-shadow: none; }
  .a-title {
    margin: var(--spacing-inside) var(--spacing-items) 0;
    color: var(--color-tx); font-weight: var(--font-weight-medium);
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
    overflow-wrap: anywhere;
  }
  .a-thread {
    flex: 1 1 auto; min-block-size: 0; overflow-y: auto; overscroll-behavior: contain;
    margin: 0; padding: var(--spacing-items) var(--spacing-items) 0; list-style: none;
    display: flex; flex-direction: column; gap: var(--spacing-items);
  }
  .a-who {
    display: flex; gap: var(--spacing-items); align-items: baseline;
    margin: 0; color: var(--color-tx-2); font-size: var(--text-sm); line-height: var(--leading-sm);
    font-weight: var(--font-weight-medium);
  }
  /* Meta text: \`tx-2\`, the ink every text role holds 4.5:1 in on both grounds. */
  .a-who time { color: var(--color-tx-2); font-weight: var(--font-weight-normal); font-variant-numeric: tabular-nums; }
  .a-said { margin: var(--spacing-inside) 0 0; overflow-wrap: anywhere; }
  .a-said > :first-child { margin-block-start: 0; }
  .a-said > :last-child { margin-block-end: 0; }
  .a-said p, .a-said ul, .a-said ol, .a-said pre, .a-said blockquote { margin: 0 0 var(--spacing-items); }
  .a-said ul, .a-said ol { padding-inline-start: var(--spacing-groups); }
  .a-said li + li { margin-block-start: var(--spacing-inside); }
  .a-said code { font-family: var(--font-mono); font-size: var(--text-sm); }
  .a-said :not(pre) > code { padding: 0 var(--spacing-inside); border-radius: var(--radius-xs); background: var(--color-ui); }
  .a-said pre { padding: var(--spacing-items); border-radius: var(--radius-sm); background: var(--color-ui); overflow-x: auto; white-space: pre; }
  .a-said blockquote { padding-inline-start: calc(var(--spacing) * 3); border-inline-start: 2px solid var(--color-ui-3); color: var(--color-tx-2); }
  .a-said a { color: var(--color-accent); text-decoration: underline; text-underline-offset: 2px; }
  .a-said hr { border: 0; border-block-start: 1px solid var(--color-ui-2); margin: var(--spacing-items) 0; }
  .a-said[data-person] {
    padding: var(--spacing-items) var(--spacing-items);
    border-radius: var(--radius-sm); background: var(--color-ui);
  }
  .a-fail, .a-err {
    margin: var(--spacing-items) var(--spacing-items) 0;
    color: var(--color-danger); font-size: var(--text-sm); line-height: var(--leading-sm);
  }
  .a-field {
    display: flex; align-items: flex-end; gap: var(--spacing-items);
    margin: var(--spacing-items); padding: var(--spacing-inside) var(--spacing-inside) var(--spacing-inside) var(--spacing-items);
    border-radius: var(--radius-sm);
    box-shadow: inset 0 0 0 1px var(--color-ui-2);
    background: var(--color-bg);
  }
  .a-field:focus-within { box-shadow: inset 0 0 0 1px var(--color-ui-3); }
  .a-field textarea {
    flex: 1; min-inline-size: 0; block-size: var(--spacing-control-sm); max-block-size: ${FIELD_MOST}px;
    margin: 0; padding: var(--spacing-inside) 0; border: 0; outline: none; resize: none;
    background: none; color: var(--color-tx); font: inherit;
    caret-color: var(--color-accent);
  }
  .a-field textarea::placeholder { color: var(--color-tx-3); }
  .a-send {
    display: inline-grid; place-items: center; flex: none;
    inline-size: var(--spacing-control-sm); block-size: var(--spacing-control-sm); margin: 0; padding: 0;
    border: 0; border-radius: var(--radius-pill);
    background: var(--color-accent); color: var(--color-on-accent); cursor: pointer;
    transition: opacity var(--duration-fast) var(--ease-out), scale var(--duration-fast) var(--ease-out);
  }
  .a-send:disabled { opacity: 0.4; cursor: default; }
  .a-send:not(:disabled):active { scale: 0.94; }
  .a-seg:focus-visible, .a-icon:focus-visible, .a-send:focus-visible, .a-act:focus-visible {
    outline: var(--focus-ring-w, 2px) solid var(--color-accent); outline-offset: var(--focus-ring-offset, 2px);
  }
  .a-card[data-arrive] { opacity: 0; scale: 0.96; }
  /* Unseen but focusable: its field takes the keyboard as it opens, before its pill's place is heard. */
  .a-card[data-unplaced] { opacity: 0; pointer-events: none; }
  .a-card { transition: opacity var(--duration-base) var(--ease-out), scale var(--duration-base) var(--ease-out); transform-origin: var(--a-from, top left); }
  @media (prefers-reduced-motion: reduce) { .a-card { transition: opacity var(--duration-fast) linear; } .a-card[data-arrive] { scale: 1; } }
`;

const svg = (name: GlyphName, size = 16) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" width="${size}" height="${size}">${GLYPHS[name]}</svg>`;

/** An element with its class and, when given, its words. */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = className;
  if (text !== undefined) {
    made.textContent = text;
  }
  return made;
}

/** A glyph-only button, named for what it does. */
function iconButton(glyph: GlyphName, label: string): HTMLButtonElement {
  const button = el("button", "a-icon");
  button.type = "button";
  button.innerHTML = svg(glyph);
  button.setAttribute("aria-label", label);
  button.title = label;
  return button;
}

/** When an entry was written: its time today, else its day too. */
function whenOf(at: string): { short: string; full: string } {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) {
    return { short: "", full: "" };
  }
  const today = new Date().toDateString() === date.toDateString();
  return {
    short: today
      ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : date.toLocaleDateString([], { month: "short", day: "numeric" }),
    full: date.toLocaleString(),
  };
}

/** What ↩ does in each field, by its text box ({@link Alone.typed}). */
const submits = new WeakMap<EventTarget, () => void>();

/** A field that grows with its words up to {@link FIELD_MOST}, its send beside it; ↩ submits, ⇧↩ breaks the line. */
function field(placeholder: string, sendLabel: string, onSubmit: () => void) {
  const form = el("form", "a-field");
  const area = el("textarea", "");
  area.rows = 1;
  area.placeholder = placeholder;
  area.setAttribute("aria-label", placeholder);
  const send = el("button", "a-send");
  send.type = "submit";
  send.innerHTML = svg("send");
  send.setAttribute("aria-label", sendLabel);
  send.title = sendLabel;
  const fit = () => {
    area.style.blockSize = "auto";
    // Measured while its card is hidden it says 0: it stands at its one line (the sheet's) until it is typed in.
    area.style.blockSize = area.scrollHeight
      ? `${Math.min(area.scrollHeight, FIELD_MOST)}px`
      : "";
    send.disabled = area.value.trim() === "";
  };
  area.addEventListener("input", fit);
  submits.set(area, onSubmit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    onSubmit();
  });
  form.append(area, send);
  fit();
  return {
    form,
    area,
    send,
    fit,
    set: (value: string) => {
      area.value = value;
      fit();
    },
  };
}

const boxOf = (value: unknown): Box | null => {
  const box = value as Partial<Box> | null | undefined;
  return box &&
    [box.x, box.y, box.w, box.h].every(
      (n) => typeof n === "number" && Number.isFinite(n)
    )
    ? (box as Box)
    : null;
};

/**
 * `card` stood beside `mark` (a pill, in the viewport): after it where it
 * has room, else before it, else under it, else over it, kept {@link GAP}
 * inside the viewport and over `vh`, the top of what stands at its foot
 * (the mode's capsule), which it never covers; it grows out of the pill's
 * side, as tall as that room at most.
 */
function standBeside(card: HTMLElement, mark: Box, vh: number) {
  const vw = document.documentElement.clientWidth;
  card.style.maxBlockSize = `${Math.max(0, vh - 2 * GAP)}px`;
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  const clamp = (n: number, most: number) =>
    Math.max(GAP, Math.min(n, Math.max(GAP, most)));
  let x: number;
  let y: number;
  let from: string;
  if (mark.x + mark.w + GAP + w <= vw - GAP) {
    x = mark.x + mark.w + GAP;
    y = clamp(mark.y, vh - h - GAP);
    from = "top left";
  } else if (mark.x - GAP - w >= GAP) {
    x = mark.x - GAP - w;
    y = clamp(mark.y, vh - h - GAP);
    from = "top right";
  } else if (mark.y + mark.h + GAP + h <= vh - GAP) {
    x = clamp(mark.x, vw - w - GAP);
    y = mark.y + mark.h + GAP;
    from = "top center";
  } else {
    x = clamp(mark.x, vw - w - GAP);
    y = clamp(mark.y - GAP - h, vh - h - GAP);
    from = "bottom center";
  }
  card.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
  card.style.setProperty("--a-from", from);
  card.removeAttribute("data-unplaced");
}

/** How long a card waits to hear where its pill stands before it stands at the viewport's top end, ms. Our call: a few frames. */
const UNPLACED_MS = 120;

/**
 * A card arrives as a floating card does, from 0.96 and clear over
 * `--duration-base`, unseen until its pill's place is heard (`stand`); a pill that says none (its element off the page)
 * leaves it at the viewport's top end.
 */
function arrive(card: HTMLElement, stand: (mark: Box) => void) {
  if (!card.hidden) {
    return;
  }
  card.hidden = false;
  card.toggleAttribute("data-arrive", true);
  card.toggleAttribute("data-unplaced", true);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => card.removeAttribute("data-arrive"))
  );
  setTimeout(() => {
    if (card.hasAttribute("data-unplaced") && !card.hidden) {
      const vw = document.documentElement.clientWidth;
      stand({ x: vw - GAP, y: GAP, w: 0, h: 0 });
    }
  }, UNPLACED_MS);
}

/** The dashboard this browser reaches by the page's own host, else the first the hub names on a name of its own (preview proxy.ts `scriptText`): one on `localhost` is this computer's, or no one's. None where the hub has heard of none yet. */
const dashboardHere = (): string | undefined => {
  const all =
    (window as unknown as { __cawcoParents?: readonly string[] })
      .__cawcoParents ?? [];
  const hosts = all.map((one) => ({ host: new URL(one).hostname, one }));
  return (
    hosts.find(({ host }) => host === location.hostname) ??
    hosts.find(({ host }) => host !== "localhost")
  )?.one;
};

export function startAlone(deps: AloneDeps): Alone {
  const root = el("div", "alone");
  const sheet = document.createElement("style");
  sheet.textContent = SHEET;

  // ---- The mode ------------------------------------------------------------

  let mode: PreviewMode = "interact";
  const bar = el("div", "a-bar a-glass");
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", previewWords.mode);
  const segment = (
    to: "interact" | "comment",
    glyph: GlyphName,
    key: string
  ) => {
    const button = el("button", "a-seg");
    button.type = "button";
    button.innerHTML = `${svg(glyph)}<span>${previewWords.modes[to]}</span>`;
    button.title = `${previewWords.modeTips[to]} (${key})`;
    button.addEventListener("click", () => setMode(to));
    return button;
  };
  const interactSeg = segment("interact", "interact", "V");
  const commentSeg = segment("comment", "commentMode", "C");
  const away = el("p", "a-away", commentWords.hubAway);
  away.title = commentWords.hubAwayKept;
  away.setAttribute("role", "status");
  away.hidden = true;
  // Words this page kept from before (core unsent-words.ts), which only the
  // dashboard may show for sending: how many, and the way to them. The tab
  // carries them there itself, for a browser may keep a page's storage in
  // its own tab apart from its storage in a frame (WebKit does); told from
  // this origin (`origin`, whatever the page's own policy), which is what
  // the dashboard takes them by.
  const unsent = el("a", "a-unsent");
  unsent.referrerPolicy = "origin";
  unsent.hidden = true;
  bar.append(interactSeg, commentSeg, unsent, away);
  // A canvas's bar says only that the hub is away.
  interactSeg.hidden = !deps.modes;
  commentSeg.hidden = !deps.modes;
  /**
   * The capsule shown or put away, and the room it takes over the page's
   * foot told to the page (`cawco:foot-room`), as the panel's changes tag
   * tells it: a page that scrolls scrolls that much further, so its last
   * line comes clear of the capsule. A page that fits its viewport is told
   * none: room under it would only make it scroll. The page's own foot bar,
   * which the capsule stands over, is the page's own ({@link foot}).
   */
  let foot = 0;
  /** The room last told: the page's height less it is its own. */
  let told = 0;
  const tellRoom = () => {
    const page = document.scrollingElement ?? document.documentElement;
    const scrolls = page.scrollHeight - told > page.clientHeight;
    const px =
      bar.hidden || !scrolls
        ? 0
        : Math.round(
            window.innerHeight - bar.getBoundingClientRect().top - foot
          );
    if (px !== told) {
      told = px;
      deps.deliver({ type: "cawco:foot-room", px });
    }
  };
  const drawBar = () => {
    bar.hidden = !deps.modes && away.hidden && unsent.hidden;
    requestAnimationFrame(tellRoom);
  };
  // The page's height moves as it draws (an app rendering after its load): the room follows it.
  if (document.body) {
    new ResizeObserver(() => requestAnimationFrame(tellRoom)).observe(
      document.body
    );
  }

  /** Where each card's pill was last heard to stand. */
  const marks = new Map<HTMLElement, Box>();
  /** `card` stood beside `mark`, clear of the mode's capsule. */
  const stand = (one: HTMLElement, mark: Box) => {
    marks.set(one, mark);
    standBeside(
      one,
      mark,
      bar.hidden ? window.innerHeight : bar.getBoundingClientRect().top
    );
  };
  // A card that grows (a reply, its question, the words typed), or the capsule, moves what it has room for: it stands again beside its pill.
  const grown = new ResizeObserver(() => {
    for (const [one, mark] of marks) {
      if (!(one.hidden || one.hasAttribute("data-unplaced"))) {
        stand(one, mark);
      }
    }
  });
  grown.observe(bar);

  const drawMode = () => {
    interactSeg.setAttribute("aria-pressed", String(mode === "interact"));
    commentSeg.setAttribute("aria-pressed", String(mode === "comment"));
  };

  function setMode(next: PreviewMode) {
    if (next === mode) {
      return;
    }
    // A mode switch closes the composer: its words park on the pill, an empty one goes.
    closeComposer();
    mode = next;
    deps.deliver({ type: "cawco:mode", mode: next });
    drawMode();
  }

  // ---- The composer --------------------------------------------------------

  const composer = el("section", "a-card a-glass");
  composer.setAttribute("role", "dialog");
  composer.setAttribute("aria-label", commentWords.comment);
  composer.hidden = true;
  let composing = false;
  let commenting = false;
  const composeField = field(
    commentWords.composeHint.full,
    commentWords.comment,
    async () => {
      const text = composeField.area.value.trim();
      if (!text || commenting) {
        return;
      }
      commenting = true;
      composeError.hidden = true;
      const refused = await deps.comment(text);
      commenting = false;
      if (refused === null) {
        composing = false;
        composer.hidden = true;
        composeField.set("");
        return;
      }
      composeError.textContent = refused;
      composeError.hidden = false;
    }
  );
  witness.said(composeField.area, composeField.send, () =>
    composing ? "comment" : null
  );
  const composeError = el("p", "a-err");
  composeError.setAttribute("role", "alert");
  composeError.hidden = true;
  composer.append(composeField.form, composeError);
  grown.observe(composer);

  function openComposer() {
    closeCard();
    composing = true;
    arrive(composer, (mark) => stand(composer, mark));
    composeField.area.focus({ preventScroll: true });
  }

  /** The composer closed: its words park on the draft's pill, or an empty one lets the draft go. */
  function closeComposer() {
    if (!composing) {
      return;
    }
    composing = false;
    commenting = false;
    composer.hidden = true;
    composeError.hidden = true;
    if (composeField.area.value.trim()) {
      deps.deliver({ type: "cawco:compose-park" });
    } else {
      composeField.set("");
      deps.deliver({ type: "cawco:compose-cancel" });
    }
  }

  // ---- A pin's thread ------------------------------------------------------

  const card = el("section", "a-card a-glass");
  card.toggleAttribute("data-thread", true);
  card.setAttribute("role", "dialog");
  card.hidden = true;
  const head = el("header", "a-head");
  const number = el("span", "a-num");
  const resolveButton = iconButton("resolve", commentWords.resolve);
  const deleteButton = iconButton("trash", commentWords.deleteComment);
  const closeButton = iconButton("close", commentWords.close);
  head.append(
    number,
    el("span", "a-grow"),
    resolveButton,
    deleteButton,
    closeButton
  );
  const title = el("p", "a-title");
  const thread = el("ol", "a-thread");
  const notSent = el("p", "a-fail");
  notSent.setAttribute("role", "status");
  const replyField = field(
    commentWords.replyHint.full,
    commentWords.reply,
    () => {
      const text = replyField.area.value.trim();
      if (!(text && openId)) {
        return;
      }
      if (kept(deps.reply(openId, text))) {
        replyField.set("");
        drawCard();
      }
    }
  );
  witness.said(replyField.area, replyField.send, () =>
    openId ? { pin: openId } : null
  );
  const cardError = el("p", "a-err");
  cardError.setAttribute("role", "alert");
  cardError.hidden = true;
  const ask = el("section", "a-ask");
  const askTitle = el("p", "a-ask-title");
  const askBody = el("p", "a-ask-body");
  const askActs = el("div", "a-acts");
  const actButton = (label: string) => {
    const button = el("button", "a-act", label);
    button.type = "button";
    return button;
  };
  const cancelDelete = actButton(commentWords.deleteCancel);
  const confirmDelete = actButton(commentWords.deleteComment);
  confirmDelete.toggleAttribute("data-destructive", true);
  askActs.append(cancelDelete, confirmDelete);
  ask.append(askTitle, askBody, askActs);
  card.append(head, title, ask, thread, notSent, replyField.form, cardError);
  grown.observe(card);

  let openId: string | null = null;
  /** Why a write on the open thread wasn't kept, said on its card; whether it was. */
  const kept = (refused: string | null): boolean => {
    cardError.textContent = refused ?? "";
    cardError.hidden = refused === null;
    return refused === null;
  };
  /** The open thread's pin, and what its head's button makes of it: resolved, or open again. */
  const turned = () => {
    const pin = openId ? deps.pinOf(openId) : undefined;
    return pin ? { pin: pin.id, resolved: !pin.resolvedAt } : null;
  };
  witness.acts(resolveButton, () => {
    const to = turned();
    return to && { kind: "resolve", ...to };
  });

  /** Whether the open thread's Delete stands asked, by a press of the person's: a script's press asks nothing. */
  let asking = false;
  const askDelete = (on: boolean) => {
    asking = on;
    ask.hidden = !on;
    deleteButton.setAttribute("aria-expanded", String(on));
  };
  askDelete(false);
  /** Answered no: the focus goes back to the Delete that asked. */
  const keepComment = () => {
    askDelete(false);
    deleteButton.focus({ preventScroll: true });
  };
  witness.acts(confirmDelete, () =>
    asking && openId ? { kind: "delete", pin: openId } : null
  );
  deleteButton.addEventListener("click", (event) => {
    if (!event.isTrusted) {
      return;
    }
    if (asking) {
      askDelete(false);
      return;
    }
    askDelete(true);
    cancelDelete.focus({ preventScroll: true });
  });
  cancelDelete.addEventListener("click", keepComment);
  confirmDelete.addEventListener("click", () => {
    if (asking && openId && kept(deps.remove(openId))) {
      drawCard();
    }
  });

  closeButton.addEventListener("click", () => closeCard());
  resolveButton.addEventListener("click", () => {
    const to = turned();
    if (to && kept(deps.resolve(to.pin, to.resolved))) {
      drawCard();
    }
  });

  const entryOf = (entry: ThreadEntry) => {
    const item = el("li", "");
    const who = el("p", "a-who");
    who.append(
      el(
        "span",
        "",
        entry.by === "person"
          ? commentWords.you
          : (deps.session() ?? commentWords.agent)
      )
    );
    const when = whenOf(entry.at);
    if (when.short) {
      const time = el("time", "", when.short);
      time.dateTime = entry.at;
      time.title = when.full;
      who.append(time);
    }
    // Its words as the panel draws them, markdown (markdown-dom.ts).
    const said = el("div", "a-said");
    said.append(...markdownNodes(entry.text));
    said.toggleAttribute("data-person", entry.by === "person");
    const attached = entry.attachments?.length ?? 0;
    if (!entry.text.trim() && attached > 0) {
      said.textContent = commentWords.attached(attached);
    }
    item.append(who, said);
    return item;
  };

  /** The open thread drawn from the doc as it is now; gone from it, the card closes. */
  /** Why no session has comment `pin`: what it waits for on the project, or why none took it. */
  function whyNotSent(pin: Pin): string | undefined {
    const waits = waitsStill(pin.waitedAt, deps.held());
    return waits ? goesOnce(waits) : pin.notSent?.why;
  }

  function drawCard() {
    const pin = openId ? deps.pinOf(openId) : undefined;
    if (!pin) {
      if (openId) {
        closeCard();
      }
      return;
    }
    const resolved = !!pin.resolvedAt;
    number.textContent = String(pin.number);
    number.toggleAttribute("data-resolved", resolved);
    card.setAttribute("aria-label", commentWords.numbered(pin.number));
    title.textContent = pin.title ?? "";
    title.hidden = !pin.title;
    askTitle.textContent = commentWords.deleteTitle(pin.number);
    askBody.textContent = previewWords.deletePinBody(!!pin.ink);
    const label = resolved ? commentWords.reopen : commentWords.resolve;
    resolveButton.innerHTML = svg(resolved ? "reopen" : "resolve");
    resolveButton.setAttribute("aria-label", label);
    resolveButton.title = label;
    const hint = resolved
      ? commentWords.reopenHint.full
      : commentWords.replyHint.full;
    replyField.area.placeholder = hint;
    replyField.area.setAttribute("aria-label", hint);
    const atEnd =
      thread.scrollHeight - thread.scrollTop - thread.clientHeight < GAP;
    const was = thread.childElementCount;
    thread.replaceChildren(...pin.thread.map(entryOf));
    // A new entry is read where it lands: the thread follows it when it stood at its end.
    if (was === 0 || (atEnd && pin.thread.length > was)) {
      thread.scrollTop = thread.scrollHeight;
    }
    const why = whyNotSent(pin);
    notSent.textContent = why ? commentWords.notSent(why) : "";
    notSent.hidden = !why;
  }

  function openCard(id: string) {
    if (openId !== id) {
      replyField.set("");
      cardError.hidden = true;
      askDelete(false);
      thread.replaceChildren();
    }
    openId = id;
    drawCard();
    if (!openId) {
      return;
    }
    arrive(card, (mark) => stand(card, mark));
    deps.deliver({ type: "cawco:track-pin", id });
    deps.seen(id);
  }

  function closeCard() {
    if (!openId) {
      return;
    }
    openId = null;
    askDelete(false);
    card.hidden = true;
    deps.deliver({ type: "cawco:track-pin", id: null });
  }

  // ---- What the overlay says ----------------------------------------------

  /** A key the page left to its host: V, C and ⇧C, and Esc unwinding the composer, the thread, then Comment. */
  const keyed = (key: unknown) => {
    const inTools = root.contains(deps.shadow.activeElement);
    if (key === "Escape") {
      if (composing) {
        closeComposer();
      } else if (asking) {
        keepComment();
      } else if (openId) {
        closeCard();
      } else {
        setMode("interact");
      }
      return;
    }
    if (inTools) {
      return;
    }
    if (key === "v") {
      setMode("interact");
    } else if (key === "c") {
      setMode("comment");
    } else if (key === "C") {
      pinsShown = !pinsShown;
      deps.deliver({ type: "cawco:pins-shown", shown: pinsShown });
    }
  };
  let pinsShown = true;

  const said: Record<string, (message: Message) => void> = {
    "cawco:compose": () => openComposer(),
    "cawco:compose-at": (message) => {
      const mark = boxOf(message.mark);
      if (mark && composing) {
        stand(composer, mark);
      }
    },
    "cawco:pin-open": (message) => {
      if (typeof message.id === "string") {
        if (composing) {
          closeComposer();
        }
        openCard(message.id);
      }
    },
    "cawco:pin-at": (message) => {
      const mark = boxOf(message.mark);
      if (mark && message.id === openId) {
        stand(card, mark);
      }
    },
    "cawco:doc": () => drawCard(),
    // A press on the page out of Comment mode: the open thread closes.
    "cawco:press": () => closeCard(),
    "cawco:key": (message) => keyed(message.key),
    "cawco:sync": (message) => {
      if (message.state === "lost") {
        away.textContent = commentWords.hubAway;
        away.title = commentWords.hubAwayKept;
      }
      away.hidden = message.state !== "lost";
      drawBar();
    },
    "cawco:unsent": (message) => {
      const drafts = Array.isArray(message.drafts) ? message.drafts : [];
      const id = deps.artifact();
      const at = dashboardHere();
      unsent.hidden = drafts.length === 0;
      unsent.textContent = commentWords.unsentHere(drafts.length);
      if (id && at) {
        unsent.href = `${at}/preview/${id}?${UNSENT_ASKED}#${encodeURIComponent(JSON.stringify(drafts))}`;
      }
      drawBar();
    },
    // What the hub would not keep, in its words.
    "cawco:error": (message) => {
      if (message.of === "state" && typeof message.message === "string") {
        away.textContent = message.message;
        away.title = "";
        away.hidden = false;
        drawBar();
      }
    },
    // The page's own foot bar (a decision page's Send): the mode stands over it.
    "cawco:page-foot": (message) => {
      const px = typeof message.px === "number" ? message.px : 0;
      foot = Math.max(0, px);
      bar.style.setProperty("--a-foot", `${foot}px`);
      // Its first paint is where it stands: unseen until the page's foot was read.
      bar.style.removeProperty("visibility");
      grown.unobserve(bar);
      grown.observe(bar);
    },
  };

  // Placed again as the window's size changes: a card stands inside the viewport.
  addEventListener("resize", () => {
    if (openId) {
      deps.deliver({ type: "cawco:track-pin", id: openId });
    }
  });

  drawMode();
  // Laid out but unseen until the page's foot bar is read (page.ts `tellPageFoot`, said as the tools stand), so it never moves once drawn.
  bar.style.setProperty("visibility", "hidden");
  drawBar();
  root.append(sheet, bar, composer, card);
  deps.shadow.append(root);

  return {
    root,
    typed: (event) => {
      const [area] = event.composedPath();
      const submit = area && submits.get(area);
      if (
        submit &&
        event.key === "Enter" &&
        !event.shiftKey &&
        !event.isComposing
      ) {
        event.preventDefault();
        submit();
      }
    },
    open: (place) => {
      if ("pin" in place) {
        const pin = deps.pinNumbered(place.pin);
        if (pin) {
          deps.deliver({ type: "cawco:focus-pin", id: pin.id, scroll: true });
          openCard(pin.id);
        }
        return;
      }
      if ("card" in place) {
        deps.deliver({
          type: "cawco:show-element",
          selector: `#decision-${CSS.escape(place.card)}`,
          outline: "flash",
        });
        return;
      }
      if (!place.change.startsWith("removed:")) {
        deps.deliver({
          type: "cawco:show-element",
          selector: place.change,
          outline: "chosen",
        });
      }
    },
    heard: (message) => {
      const type = typeof message.type === "string" ? message.type : "";
      said[type]?.(message);
    },
  };
}
