/**
 * The phone's tab switcher (tsk-731, shaping): one hold on a tab, and what
 * the finger does next picks the outcome (Apple's one hold, two outcomes;
 * research §1.1, §5.1).
 *
 * - Pressed, the tab fills as the hold runs (`pressing`): iOS web has no
 *   haptics, so the arming is seen (research §3.1).
 * - Held still to `armMs`, it is armed: the strip's scroll and any text
 *   selection or callout are kept off the touch from here.
 * - Armed and moved past the slop: the list of the strip's open tabs
 *   slides out under the finger (`switching`); the row under it is lit, and
 *   the lift opens it. A lift over nothing, or the browser taking the touch
 *   (`pointercancel`), closes the list and leaves the screen where it was.
 * - Armed and rested `restMs` more, or let go while armed: the tab's own
 *   menu opens (`menu`), as the hold opens it today. Moved from there, the
 *   finger slides onto its items, and the lift chooses the one under it
 *   (Radix's menu contract, research §1.3).
 *
 * A move before the hold is armed is the strip's scroll or the tab's pull,
 * as today. bits-ui's own long press (its trigger's 700ms timer) is ended
 * at the press, so the menu's time is this machine's.
 *
 * The list's order is taken once, as it opens, and holds while it is open
 * (research §8).
 */

import { instanceTitle, lastAt } from "../home/home-state.svelte";
import { boardStore } from "../stores/board.svelte";
import { projectsStore } from "../stores/projects.svelte";
import { projectOfTab } from "./tabs";
import { workspace } from "./workspace.svelte";

export type SwitcherMode = "held" | "tapped" | "shown";

/** What the hold's dials tune: the graph writes them from its story's args. */
export const switcherTune = $state({
  /** How long a still finger holds a tab before it is armed, ms. */
  armMs: 400,
  /** How long an armed finger rests before the tab's menu opens, ms. */
  restMs: 300,
  /**
   * A finger that moves once the menu is open: onto the menu's items, the
   * lift choosing the one under it (`items`, Radix's menu contract,
   * research §1.3), or out of the menu into the list (`switcher`, Apple's
   * hold that becomes a drag at any moment, research §1.1).
   */
  menuMove: "items" as "items" | "switcher",
});

/** How far a finger may drift and still be holding still: bits-ui's (iOS's `allowableMovement`), px. */
const SLOP = 10;

export interface SwitchRow {
  /** When it last moved, ms. */
  at: number;
  /** The conversation in front of the group the hold started in. */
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

/** The press under way, the one the tab draws. */
export const hold = $state({
  phase: "idle" as Phase,
  tab: null as string | null,
});

/** The open list. */
export const switcher = $state({
  open: false,
  /**
   * `held`: a finger is on it, and its lift chooses; `tapped`: opened from
   * the menu, a tap chooses; `shown`: drawn as a slide has it, a row lit,
   * for a states file's first look, a tap choosing as in `tapped`.
   */
  mode: "held" as SwitcherMode,
  leafId: null as string | null,
  /** The tab's box it hangs from. */
  from: null as { bottom: number; left: number; right: number } | null,
  groups: [] as SwitchGroup[],
  /** The row the lift would open. */
  lit: null as string | null,
  /** Where the finger is, while it is on the list. */
  x: 0,
  y: 0,
});

/** The project a conversation belongs to, by its row. */
function projectIdOf(id: string): string {
  return boardStore.instanceIndex.byId.get(id)?.projectId ?? "";
}

/**
 * The conversations open as tabs in the strip the hold started in, never
 * every session (the owner, 18 Dec: "it should only show the open tabs,
 * not all sessions"), grouped by project: each group's newest first, the
 * groups by their newest, conversations in no project last. Read once, as
 * the list opens. A project's own tab is its page, not a conversation, and
 * stands in the strip alone.
 */
function snapshot(leafId: string, frontId: string | null): SwitchGroup[] {
  const ids = (
    workspace.leaves.find((leaf) => leaf.id === leafId)?.tabs ?? []
  ).filter((id) => !projectOfTab(id));
  const byProject = new Map<string, SwitchRow[]>();
  for (const id of ids) {
    const row = boardStore.instanceIndex.byId.get(id);
    const projectId = projectIdOf(id);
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
    name: id ? (projectsStore.project(id)?.name ?? "Project") : "No project",
    rows: rows.sort((a, b) => b.at - a.at),
  }));
  return groups.sort((a, b) => {
    if (!a.id !== !b.id) {
      return a.id ? -1 : 1;
    }
    return (b.rows[0]?.at ?? 0) - (a.rows[0]?.at ?? 0);
  });
}

export function openSwitcher(
  leafId: string,
  tab: HTMLElement,
  frontId: string | null,
  mode: SwitcherMode
): void {
  const box = tab.getBoundingClientRect();
  switcher.groups = snapshot(leafId, frontId);
  switcher.leafId = leafId;
  switcher.from = { bottom: box.bottom, left: box.left, right: box.right };
  switcher.mode = mode;
  switcher.lit = null;
  switcher.open = true;
}

export function closeSwitcher(): void {
  switcher.open = false;
  switcher.lit = null;
}

/** Brings `id`'s tab in front in its strip. */
export function choose(id: string): void {
  closeSwitcher();
  workspace.activate(id, switcher.leafId ?? undefined);
}

/**
 * Where the finger stands on the list, read by the list itself while it is
 * open (TabSwitcher `aim`).
 */
export const aim = {
  at: null as ((x: number, y: number) => void) | null,
};

interface HoldOptions {
  frontId: string | null;
  leafId: string;
  /** Opens the tab's menu under its box (PaneTabs `openMenu`). */
  openMenu: (tab: HTMLElement) => void;
  sessionId: string;
}

/**
 * The menu item under a finger, in the menu the hold opened: by its box, as
 * the open menu holds the page's hit testing while it stands.
 */
function menuItemAt(x: number, y: number): HTMLElement | null {
  const items = document.querySelectorAll<HTMLElement>(
    '[data-context-menu-content][data-state="open"] [role="menuitem"]:not([aria-disabled="true"])'
  );
  for (const item of items) {
    const r = item.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      return item;
    }
  }
  return null;
}

/**
 * A press on a phone's tab: the hold's machine, from its press to its
 * lift. The tab's own non-passive `touchmove` (`keepTouch`) keeps the
 * strip's scroll off the touch once the hold is armed.
 */
export function holdTab(
  event: PointerEvent & { currentTarget: HTMLElement },
  options: HoldOptions
): void {
  if (!event.isPrimary || event.button !== 0) {
    return;
  }
  const tab = event.currentTarget;
  const pointer = event.pointerId;
  const x0 = event.clientX;
  const y0 = event.clientY;
  // bits-ui's long press ends here: the menu opens on this machine's time.
  tab.querySelector("[data-context-menu-trigger]")?.dispatchEvent(
    new PointerEvent("pointercancel", {
      pointerId: pointer,
      pointerType: "touch",
    })
  );
  hold.phase = "pressing";
  hold.tab = options.sessionId;
  let timer = setTimeout(arm, switcherTune.armMs);
  let menuItem: HTMLElement | null = null;

  function arm() {
    hold.phase = "armed";
    timer = setTimeout(rest, switcherTune.restMs);
  }
  function rest() {
    hold.phase = "menu";
    options.openMenu(tab);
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
        if (far) {
          clearTimeout(timer);
          hold.phase = "switching";
          openSwitcher(options.leafId, tab, options.frontId, "held");
          switcher.x = e.clientX;
          switcher.y = e.clientY;
        }
        return;
      case "switching":
        switcher.x = e.clientX;
        switcher.y = e.clientY;
        aim.at?.(e.clientX, e.clientY);
        return;
      case "menu": {
        if (switcherTune.menuMove === "switcher") {
          if (far) {
            // The menu gives way to the list, as Escape puts it away.
            document.dispatchEvent(
              new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
            );
            hold.phase = "switching";
            openSwitcher(options.leafId, tab, options.frontId, "held");
            switcher.x = e.clientX;
            switcher.y = e.clientY;
          }
          return;
        }
        const item = menuItemAt(e.clientX, e.clientY);
        if (item !== menuItem) {
          menuItem = item;
          item?.focus();
        }
        return;
      }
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
    if (phase === "armed") {
      options.openMenu(tab);
    } else if (phase === "switching") {
      const { lit } = switcher;
      if (lit) {
        choose(lit);
      } else {
        closeSwitcher();
      }
    } else if (phase === "menu" && menuItem) {
      menuItem.click();
    }
    if (phase !== "pressing") {
      swallowNextClick();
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
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", cancel, true);
  }
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", cancel, true);
}

/** The click a held press's lift sends is no tap: nothing under it takes it. */
function swallowNextClick(): void {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, true), 60);
}

/**
 * The tab's own `touchmove`, not passive and standing before any finger
 * lands (WebKit honours a prevented move only where its listener stood
 * before the touch began, motion/side-drag): once a hold is armed, no move
 * of that touch scrolls the strip or the page.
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
