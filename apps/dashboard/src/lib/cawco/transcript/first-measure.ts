/**
 * THE FIRST PAINT MEASURES WHAT ONLY LAYOUT KNOWS, BEFORE IT IS DRAWN. The
 * server draws each composer's stack with its cards where they rest, placed
 * by the page's own flow (StackCard's slot) in the room its CSS works out
 * (ComposerStack.svelte's window); what no CSS can say is measured here, by
 * the root layout's script, which runs once the server's page is parsed and
 * before it is drawn (app.html's `expect` holds the drawing until
 * `#page-drawn`):
 *
 * - an ask's card's needs, its least, and the height the person gave each
 *   kind of card and the split of a question's, which this device keeps
 *   (stack-floors.ts, theme.css `stack-held`, `--spacing-ask-room`);
 * - the tray row, and the transcript's foot fade with it, riding on the
 *   pile's top (stack-geometry.ts `trayLift`);
 * - what the composer stands over its transcript's foot (`footOf`): the
 *   first screen's rows stand clear above the cards, the transcript put at
 *   its end again (first-offset.ts), and the pane keeps the composer's rows.
 *
 * Each is written where the page writes it, as the page writes it, with the
 * same functions the page measures with; and what was measured is left on
 * `window` (first-measured.ts) for the page to start from as it hydrates,
 * so its first render draws what was drawn. Until the page has taken a
 * composer (`release`), a resize (an iPhone's Home Screen launch settling,
 * a window dragged) is measured again on the layout that frame does.
 */
import { stored } from "#lib/platform/storage.js";
import {
  ASK_SPLIT_KEY,
  type FirstCard,
  type FirstFoot,
  type FirstMeasure,
  type FirstStack,
  STACK_SIZES_KEY,
} from "./first-measured";
import {
  askPartsOf,
  FLOORS,
  type FloorKind,
  foldOf,
  needsOf,
} from "./stack-floors";
import {
  footOf,
  gapOf,
  heightOf,
  panelOf,
  readRoom,
  trayLead,
  trayLift,
} from "./stack-geometry";

/** What this device keeps under `key`, read as JSON; none for nothing or no storage. */
function kept(key: string): unknown {
  const raw = stored("local", key);
  try {
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

/** A length in px, or none. */
const px = (value: number | null | undefined): string | null =>
  value === null || value === undefined ? null : `${value}px`;

/** `name` on `node` at `value` (none: taken off); whether it changed. */
function write(node: HTMLElement, name: string, value: string | null): boolean {
  const was = node.style.getPropertyValue(name);
  if (value === null) {
    if (was === "") {
      return false;
    }
    node.style.removeProperty(name);
    return true;
  }
  if (was === value) {
    return false;
  }
  node.style.setProperty(name, value);
  return true;
}

/** Each kind's kept height, px, as the page reads it (composer-stack.svelte.ts `stackSizes`); a question's is never kept, whatever an older page stored. */
function keptHeights(): Partial<Record<FloorKind, number>> {
  const heights = kept(STACK_SIZES_KEY);
  if (!heights || typeof heights !== "object") {
    return {};
  }
  const out: Partial<Record<FloorKind, number>> = {};
  for (const [kind, value] of Object.entries(heights)) {
    if (
      kind !== "ask" &&
      kind in FLOORS &&
      typeof value === "number" &&
      value > 0
    ) {
      out[kind as FloorKind] = value;
    }
  }
  return out;
}

/** A question card's kept split, as the page reads it (ask-size.svelte.ts). */
function keptSplit(): number | null {
  const split = kept(ASK_SPLIT_KEY) as { read?: unknown } | null;
  const read = split?.read;
  return typeof read === "number" && read >= 0 && read <= 1 ? read : null;
}

/** The parts of a composer the first paint measures. */
interface Composer {
  cards: HTMLElement[];
  conversation: string;
  dock: HTMLElement;
  lift: HTMLElement | null;
  panel: HTMLElement;
  pile: HTMLElement;
  pill: HTMLElement;
  shell: HTMLElement;
  strip: HTMLElement | null;
}

/** The composer whose dock is `dock`, with cards on the pile it shows; none otherwise. */
function composerOf(dock: HTMLElement): Composer | null {
  const conversation = dock.dataset.showing;
  const shell = dock.querySelector<HTMLElement>('[data-slot="shell"]');
  const pill = shell?.querySelector<HTMLElement>('[data-slot="cin"]');
  const panel = dock.querySelector<HTMLElement>('[data-slot="composer"]');
  const pile = shell?.querySelector<HTMLElement>(
    `[data-stack-of="${CSS.escape(conversation ?? "")}"]`
  );
  if (!(conversation && shell && pill && panel && pile)) {
    return null;
  }
  const cards = [
    ...pile.querySelectorAll<HTMLElement>(':scope > [data-slot="stack-card"]'),
  ];
  if (cards.length === 0) {
    return null;
  }
  return {
    cards,
    conversation,
    dock,
    lift: dock.querySelector<HTMLElement>('[data-slot="lift"]'),
    panel,
    pile,
    pill,
    shell,
    strip: shell.querySelector<HTMLElement>('[data-slot="stack-strip"]'),
  };
}

/** A card's root, the element its kind's least is measured from (`data-floor-of`). */
const rootOf = (card: HTMLElement) =>
  card.querySelector<HTMLElement>("[data-floor-of]");

/** An ask's card's needs and least written on its root as the page writes them (Prompt, ParkedPrompt); whether any changed. */
function writeNeeds(root: HTMLElement): boolean {
  const parts = askPartsOf(root);
  if (!parts) {
    return false;
  }
  const needs = needsOf(parts);
  const answer = write(root, "--ask-answer", px(needs.answer));
  const read = write(root, "--ask-read", px(needs.read));
  const floor = write(
    root,
    "--stack-floor",
    needs.floor > 0 ? px(needs.floor) : null
  );
  return answer || read || floor;
}

/**
 * One card's lengths written on its root as the page writes them: the
 * height the person gave its kind and a question's split, as kept; an ask's
 * needs, every card's least and where one that scrolls folds, measured.
 * Whether any changed what is laid out.
 */
function writeCard(
  card: HTMLElement,
  heights: Partial<Record<FloorKind, number>>,
  split: number | null
): boolean {
  const root = rootOf(card);
  const kind = root?.dataset.floorOf;
  if (!(root && kind && kind in FLOORS)) {
    return false;
  }
  const of = kind as FloorKind;
  const held = write(root, "--stack-h", px(heights[of]));
  if (of === "ask") {
    const share = write(
      root,
      "--ask-read-share",
      split === null ? null : String(split)
    );
    return writeNeeds(root) || held || share;
  }
  const floor = FLOORS[of](root) ?? 0;
  const least = write(root, "--stack-floor", floor > 0 ? px(floor) : null);
  return write(root, "--stack-fold", px(foldOf(root, of))) || least || held;
}

/** Each card as it stands now, by its key. */
function readCards(composer: Composer): Record<string, FirstCard> {
  const cards: Record<string, FirstCard> = {};
  for (const card of composer.cards) {
    const { key } = card.dataset;
    const [, body] = card.children;
    const root = rootOf(card);
    const kind = root?.dataset.floorOf as FloorKind | undefined;
    if (!(
      key &&
      body instanceof HTMLElement &&
      root &&
      kind &&
      kind in FLOORS
    )) {
      continue;
    }
    const parts = kind === "ask" ? askPartsOf(root) : null;
    const needs = parts ? needsOf(parts) : undefined;
    cards[key] = {
      floor: needs ? needs.floor : (FLOORS[kind](root) ?? 0),
      fold: kind === "ask" ? null : foldOf(root, kind),
      height: heightOf(body),
      needs,
    };
  }
  return cards;
}

/**
 * One composer measured and written: its cards' lengths until they hold
 * (an ask's needs change its height, which its least is read on), then its
 * room, the tray row on its pile's top, and its foot on its pane.
 */
function measure(composer: Composer): FirstStack {
  const heights = keptHeights();
  const split = keptSplit();
  // An ask's needs set its height, and its least is read at that height:
  // twice settles it, as the page's two frames do.
  for (const _round of [1, 2, 3]) {
    let changed = false;
    for (const card of composer.cards) {
      changed = writeCard(card, heights, split) || changed;
    }
    if (!changed) {
      break;
    }
  }
  const { dock, lift, panel, pill, shell } = composer;
  const room = readRoom({
    dock,
    left: 0,
    pill,
    shell,
  });
  // How high the pile stands over the pill: its slots, as the flow stands them.
  let top = 0;
  for (const card of composer.cards) {
    top += heightOf(card);
  }
  const { panel: panelHeight, track } = panelOf(panel);
  const liftHeight = lift?.clientHeight ?? 0;
  // A keyboard can't be up before the page: the tray row rides where
  // something stands in it.
  const trayStands = lift?.dataset.trayStands !== undefined;
  // Nothing is open over the pill before the page: what waits is what is drawn.
  const rise = top > 0 ? room.base + top : 0;
  const foot = footOf({
    aside: 0,
    drawnRise: rise,
    find: 0,
    lift: liftHeight,
    panel: panelHeight,
    rise,
    track,
    trayRides: trayStands,
    trayStands,
  });
  const lifted = trayStands ? trayLift(top, trayLead(track, room.base)) : 0;
  const rides = lifted > 0 ? `0 ${-lifted}px` : null;
  for (const node of [lift, ...fadesOf(composer.conversation)]) {
    if (node) {
      write(node, "translate", rides);
    }
  }
  const first: FirstFoot = {
    lift: liftHeight,
    over: foot.over,
    panel: panelHeight,
    rises: foot.rises,
    rows: foot.rows,
    track,
  };
  writeFoot(composer.conversation, first);
  return {
    ...room,
    cards: readCards(composer),
    foot: first,
    gap: gapOf(shell),
    strip: composer.strip ? heightOf(composer.strip) : 0,
  };
}

/** The foot fades of `conversation`'s pane, which ride with the tray row (composer-stack.svelte.ts `rideTray`). */
const fadesOf = (conversation: string) =>
  document.querySelectorAll<HTMLElement>(
    `[data-pane-body="${CSS.escape(conversation)}"] [data-slot="foot-fade"]`
  );

/**
 * What the composer stands over its pane's foot, written where the pane
 * writes it (SessionPane's body, the transcript's first screen and its
 * dock), each by the conversation it is of.
 */
function writeFoot(conversation: string, foot: FirstFoot): void {
  const of = CSS.escape(conversation);
  for (const body of document.querySelectorAll<HTMLElement>(
    `[data-pane-body="${of}"]`
  )) {
    write(body, "--composer-room", px(foot.rows));
  }
  for (const node of document.querySelectorAll<HTMLElement>(
    `[data-parked-of="${of}"]`
  )) {
    write(node, "--parked-room", px(foot.rises));
  }
  for (const node of document.querySelectorAll<HTMLElement>(
    `[data-latest-of="${of}"]`
  )) {
    write(node, "--parked-room", px(foot.over));
  }
  window.cawcoFirstOffset?.put();
}

/** Measures every composer the server drew with cards, leaves the measure on `window`, and keeps it as the layout changes until the page takes each. */
export function firstMeasure(): void {
  const composers = [
    ...document.querySelectorAll<HTMLElement>(
      '[data-slot="dock"][data-showing]'
    ),
  ]
    .map(composerOf)
    .filter((one) => one !== null);
  const record: FirstMeasure = {
    feet: {},
    release: () => undefined,
    stacks: {},
  };
  window.cawcoFirstMeasure = record;
  if (composers.length === 0) {
    return;
  }
  const take = (composer: Composer) => {
    const stack = measure(composer);
    record.stacks[composer.conversation] = stack;
    record.feet[composer.conversation] = stack.foot;
  };
  for (const composer of composers) {
    take(composer);
  }
  // Measured again on the layout of the frame a size changes in, before it
  // is drawn, until the page takes the composer. Only what the page's
  // frame observer (frame-observer.ts) is not yet there to hear: the dock
  // and the pill, which nothing written here resizes, so no delivery
  // reaches a box it has passed.
  const watching = new Map(composers.map((one) => [one.dock, one]));
  // biome-ignore lint/style/noRestrictedGlobals: the page's code, its frame observer with it, is not loaded yet; it answers inside the delivery because the first paint must be drawn measured, and it resizes neither box it observes.
  const sizes = new ResizeObserver((entries) => {
    const again = new Set<Composer>();
    for (const { target } of entries) {
      const dock = target.closest<HTMLElement>('[data-slot="dock"]');
      const composer = dock ? watching.get(dock) : undefined;
      if (composer) {
        again.add(composer);
      }
    }
    for (const composer of again) {
      take(composer);
    }
  });
  for (const composer of composers) {
    sizes.observe(composer.dock);
    sizes.observe(composer.pill);
  }
  record.release = (conversation) => {
    for (const [dock, composer] of watching) {
      if (composer.conversation !== conversation) {
        continue;
      }
      watching.delete(dock);
      sizes.unobserve(dock);
      sizes.unobserve(composer.pill);
    }
    if (watching.size === 0) {
      sizes.disconnect();
    }
  };
}
