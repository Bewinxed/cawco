/**
 * The phone's tab switcher (tsk-731): a hold anywhere on a group's tab bar
 * and a slide open the list of the tabs open in that bar, and the lift
 * chooses one (the owner, 17 and 18 Dec). What the finger does once the
 * hold is armed picks the outcome, never a race with a clock (Apple's one
 * hold, two outcomes; research §1.1, §5.1):
 *
 * - Pressed, the hold runs (`pressing`) and the bar shows it, a fill on the
 *   tab under the finger or across the bar's own room: iOS web has no
 *   haptics, so the arming is seen (research §3.1).
 * - Held still for {@link arming}'s time, it is armed (`armed`). From there the
 *   bar does not scroll under it, and the lift is no tap.
 * - Armed and moved past the slop, at any time until the lift: the list
 *   (`switching`), even once the tab's menu has opened (that menu gives way
 *   to the list). The row under the finger is lit; the lift opens it. A lift
 *   on nothing, or the browser taking the touch (`pointercancel`), closes
 *   the list and leaves the screen as it was.
 * - Armed and still for {@link REST_MS} more, or let go while armed: on a
 *   tab, that tab's menu, as a hold opens it today (`menu`); on the bar's
 *   empty room, which has no tab to have a menu, the list, which the finger
 *   may still slide onto and which a lift on nothing leaves open for taps,
 *   as the menu's All open opens it (a hold on a strip's own control lists
 *   its tabs' actions in Safari; research §4.4).
 *
 * A move before the hold is armed is the bar's scroll or a tab's pull, as
 * today. bits-ui's own long press (its trigger's 700 ms timer) is ended at
 * the press, so the menu's time is this machine's.
 */
import { instanceTitle, lastAt } from "../home/home-state.svelte";
import { boardStore } from "../stores/board.svelte";
import { projectsStore } from "../stores/projects.svelte";
import { projectOfTab } from "./tabs";
import { warm } from "./warm.svelte";
import { workspace } from "./workspace.svelte";

/**
 * How long a still finger holds the bar before the hold is armed, ms: 400
 * by default, iOS's own long press being 500 (research §1.2). One value
 * for every bar, tuned on the switcher's design graph (its dial).
 */
export const arming = $state({ ms: 400 });
/** How long an armed finger stays still on a tab before its menu opens, ms: the menu at 700, as bits-ui's long press opened it. */
const REST_MS = 300;
/** How far a finger may drift and still be holding still: bits-ui's (iOS's `allowableMovement`), px. */
const SLOP = 10;
/**
 * How long a held lift's own click may follow it, ms: Safari sent one 94 ms
 * after the lift (iOS 27.2 Simulator, 18 Dec). The next press ends the wait
 * sooner.
 */
const LIFT_CLICK_MS = 500;

export interface SwitchRow {
  /** When it last moved, ms. */
  at: number;
  /** The tab in front of the bar. */
  front: boolean;
  id: string;
  title: string;
}

export interface SwitchGroup {
  /** The project's id, or '' for conversations in no project. */
  id: string;
  name: string;
  rows: SwitchRow[];
}

type Phase = "idle" | "pressing" | "armed" | "menu" | "switching";

/** The press under way, as the bar draws it. */
export const hold = $state({
  phase: "idle" as Phase,
  /** The bar's group. */
  leafId: null as string | null,
  /** The tab under the finger, or null on the bar's own room. */
  tab: null as string | null,
});

/**
 * The list on screen, or none. Each bar's list stands built out of sight
 * from the bar's first idle moment (TabSwitcher), so showing it mounts and
 * lays out nothing: the hold reorders its rows as it arms, while the finger
 * is still, and the slide only paints it.
 */
export const switcher = $state({
  /** The bar whose list stands on screen. */
  leafId: null as string | null,
  shown: false,
  /** `held`: a finger is on it, and its lift chooses; `tapped`: a tap chooses. */
  mode: "held" as "held" | "tapped",
  /** The row the lift would open. */
  lit: null as string | null,
});

/**
 * The rows the list on screen shows, as the last hold or tap read them:
 * held by reference, so a read that changed nothing changes nothing.
 */
class ReadRows {
  groups = $state.raw<SwitchGroup[]>([]);
}
export const switchRows = new ReadRows();

/**
 * Where a finger on the list stands, as the list reads it (TabSwitcher):
 * the row it is over, from boxes measured once as the list opened.
 */
export const aim = {
  at: null as ((x: number, y: number) => void) | null,
};

/**
 * Each bar's last read, by group: a read that finds the same tabs, in the
 * same order, with the same titles and times, hands back the same groups,
 * and a row that did not change is the same row, so the list built out of
 * sight redraws only what moved.
 */
const lastRead = new Map<string, { key: string; groups: SwitchGroup[] }>();
const lastRows = new Map<string, SwitchRow>();

/** `row`, or the last read's same row where nothing of it changed. */
function sameRow(row: SwitchRow): SwitchRow {
  const last = lastRows.get(row.id);
  if (
    last &&
    last.at === row.at &&
    last.front === row.front &&
    last.title === row.title
  ) {
    return last;
  }
  lastRows.set(row.id, row);
  return row;
}

export function groupsOf(leafId: string): SwitchGroup[] {
  const read = readGroups(leafId);
  const key = read
    .map(
      (group) =>
        `${group.id}:${group.name}:${group.rows.map((row) => `${row.id}/${row.at}/${row.front}/${row.title}`).join(",")}`
    )
    .join("|");
  const last = lastRead.get(leafId);
  if (last?.key === key) {
    return last.groups;
  }
  const groups = read.map((group) => ({
    ...group,
    rows: group.rows.map(sameRow),
  }));
  lastRead.set(leafId, { key, groups });
  return groups;
}

/**
 * The conversations open as tabs in the bar, never every session (the
 * owner, 18 Dec: "it should only show the open tabs, not all sessions"),
 * grouped by project: each group's newest first, the groups by their
 * newest, conversations in no project last. Read once, as the list opens,
 * and held while it stands (research §8). A project's own tab is its page,
 * not a conversation: it stays in the bar.
 */
function readGroups(leafId: string): SwitchGroup[] {
  const frontId =
    workspace.leaves.find((leaf) => leaf.id === leafId)?.active ?? null;
  const ids = (
    workspace.leaves.find((leaf) => leaf.id === leafId)?.tabs ?? []
  ).filter((id) => !projectOfTab(id));
  const byProject = new Map<string, SwitchRow[]>();
  for (const id of ids) {
    const row = boardStore.instanceIndex.byId.get(id);
    const projectId = row?.projectId ?? "";
    const rows = byProject.get(projectId) ?? [];
    rows.push({
      id,
      front: id === frontId,
      at: row ? lastAt(row) : 0,
      title: row ? instanceTitle(row) : id.slice(0, 8),
    });
    byProject.set(projectId, rows);
  }
  const groups = [...byProject.entries()].map(([id, rows]) => ({
    id,
    name: id ? (projectsStore.project(id)?.name ?? "Project") : "",
    rows: rows.sort((a, b) => b.at - a.at),
  }));
  return groups.sort((a, b) => {
    if (!a.id !== !b.id) {
      return a.id ? -1 : 1;
    }
    return (b.rows[0]?.at ?? 0) - (a.rows[0]?.at ?? 0);
  });
}

/** Reads `leafId`'s tabs into its list, out of sight: the order it will show. */
function readSwitcher(leafId: string): void {
  switchRows.groups = groupsOf(leafId);
  switcher.leafId = leafId;
  switcher.lit = null;
}

/** Shows `leafId`'s list, as a hold or a tap has it. */
export function openSwitcher(leafId: string, mode: "held" | "tapped"): void {
  if (switcher.leafId !== leafId || !switcher.shown) {
    readSwitcher(leafId);
  }
  switcher.mode = mode;
  switcher.shown = true;
}

/** Puts the list out of sight; it stays built. */
export function closeSwitcher(): void {
  switcher.shown = false;
  switcher.lit = null;
}

/** Brings `id`'s tab in front in its bar, and puts the list away. */
export function choose(id: string): void {
  const { leafId } = switcher;
  closeSwitcher();
  workspace.activate(id, leafId ?? undefined);
}

/**
 * From here to the next press, what a browser sends for a tap (its mouse
 * press, which focuses a field and opens its keyboard, and its click)
 * reaches nothing. `lifted`: the finger is up, and what it sends comes
 * within {@link LIFT_CLICK_MS} or not at all.
 */
function swallowTap(): { done: () => void; lifted: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.type === "click") {
      done();
    }
  };
  const done = () => {
    clearTimeout(timer);
    window.removeEventListener("mousedown", swallow, true);
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("pointerdown", done, true);
  };
  window.addEventListener("mousedown", swallow, true);
  window.addEventListener("click", swallow, true);
  window.addEventListener("pointerdown", done, true);
  return {
    done,
    lifted: () => {
      timer = setTimeout(done, LIFT_CLICK_MS);
    },
  };
}

/**
 * A press outside the list a tap opened puts it away and does nothing else:
 * what it was pressed on hears neither the press nor its tap, however long
 * the finger stays. One that scrolls (`pointercancel`) still scrolls.
 */
export function dismissSwitcher(press: PointerEvent): void {
  press.stopPropagation();
  closeSwitcher();
  const tap = swallowTap();
  const end = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) {
      return;
    }
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", end, true);
    if (event.type === "pointerup") {
      tap.lifted();
    } else {
      tap.done();
    }
  };
  window.addEventListener("pointerup", end, true);
  window.addEventListener("pointercancel", end, true);
}

interface BarHold {
  /** Puts the open tab's menu away, as the list takes its place. */
  closeMenu: () => void;
  leafId: string;
  /** Opens a tab's menu under its box (PaneTabs `openMenu`). */
  openMenu: (tab: HTMLElement) => void;
}

/**
 * A press on a phone's tab bar, from its press to its lift: the bar's
 * own `pointerdown` (PaneTabs). The bar's non-passive `touchmove`
 * ({@link keepTouch}) keeps the scroll off a touch once its hold is armed.
 */
export function holdBar(
  event: PointerEvent & { currentTarget: HTMLElement },
  options: BarHold
): void {
  if (!event.isPrimary || event.button !== 0) {
    return;
  }
  // A press on the bar puts away a list a tap opened: the hold may bring it back.
  if (switcher.shown) {
    closeSwitcher();
  }
  const tab =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>('[data-slot="tab"]')
      : null;
  const pointer = event.pointerId;
  const x0 = event.clientX;
  const y0 = event.clientY;
  // bits-ui's own long press ends here, by its trigger's cancel: the
  // menu opens on this machine's time.
  tab?.querySelector("[data-context-menu-trigger]")?.dispatchEvent(
    new PointerEvent("pointercancel", {
      pointerId: pointer,
      pointerType: "touch",
    })
  );
  hold.phase = "pressing";
  hold.leafId = options.leafId;
  hold.tab =
    tab?.querySelector<HTMLElement>("[data-session-tab]")?.dataset.sessionTab ??
    null;
  let timer = setTimeout(arm, arming.ms);
  /** The list stood out from a rest on the bar's room: a lift on nothing leaves it for taps. */
  let rested = false;

  function arm() {
    hold.phase = "armed";
    // A hold is no reach for its tab: its pane, warmed by the press for a
    // tap (warm.svelte.ts), goes cold, and lays out nothing while the finger
    // moves.
    if (hold.tab) {
      warm.leave(options.leafId, hold.tab);
    }
    // The list read now, out of sight, while the finger is still.
    readSwitcher(options.leafId);
    timer = setTimeout(rest, REST_MS);
  }
  /** Still after arming: the tab's menu, or on the bar's room the list for taps. */
  function rest() {
    if (tab) {
      hold.phase = "menu";
      options.openMenu(tab);
    } else {
      rested = true;
      hold.phase = "switching";
      openSwitcher(options.leafId, "held");
    }
  }
  function slide(x: number, y: number) {
    clearTimeout(timer);
    if (hold.phase === "menu") {
      options.closeMenu();
    }
    hold.phase = "switching";
    openSwitcher(options.leafId, "held");
    aim.at?.(x, y);
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== pointer) {
      return;
    }
    const far = Math.hypot(e.clientX - x0, e.clientY - y0) > SLOP;
    switch (hold.phase) {
      case "pressing":
        if (far) {
          end();
        }
        return;
      case "armed":
      case "menu":
        if (far) {
          slide(e.clientX, e.clientY);
        }
        return;
      case "switching":
        aim.at?.(e.clientX, e.clientY);
        return;
      case "idle":
        return;
      default:
        return hold.phase satisfies never;
    }
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== pointer) {
      return;
    }
    const { phase } = hold;
    end();
    if (phase === "pressing") {
      return;
    }
    // The tap a held press's lift sends is the hold's, not what is under it.
    swallowTap().lifted();
    if (phase === "armed") {
      if (tab) {
        options.openMenu(tab);
      } else {
        openSwitcher(options.leafId, "tapped");
      }
    } else if (phase === "switching") {
      const { lit } = switcher;
      if (lit) {
        choose(lit);
      } else if (rested) {
        switcher.mode = "tapped";
      } else {
        closeSwitcher();
      }
    }
  }
  function cancel(e: PointerEvent) {
    if (e.pointerId !== pointer) {
      return;
    }
    const { phase } = hold;
    end();
    if (phase === "switching") {
      closeSwitcher();
    }
  }
  function end() {
    clearTimeout(timer);
    hold.phase = "idle";
    hold.tab = null;
    hold.leafId = null;
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", cancel, true);
  }
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", cancel, true);
}

/**
 * The bar's own `touchmove`, not passive and standing before any finger
 * lands (WebKit honours a prevented move only where its listener stood
 * before the touch began, motion/side-drag): once a hold is armed, no move
 * of that touch scrolls the bar or the page.
 */
export function keepTouch(node: HTMLElement): () => void {
  const move = (event: TouchEvent) => {
    if (
      hold.phase !== "idle" &&
      hold.phase !== "pressing" &&
      event.cancelable
    ) {
      event.preventDefault();
    }
  };
  node.addEventListener("touchmove", move, { passive: false });
  return () => node.removeEventListener("touchmove", move);
}
