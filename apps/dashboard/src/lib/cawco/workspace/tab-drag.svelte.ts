/**
 * A tab dragged by the pointer moves the tab itself, as a browser's tab
 * strip does (owner: "right now it just shows a stale capture, which
 * captures a bit of the adjacent tab, it should work like the tab drag
 * rearrange in chrome"). No snapshot, no drag image, no ghost: the real tab
 * lifts out of the stack, follows the pointer 1:1 along its strip, clamped
 * to the strip's ends, its rim and feet with it, and its neighbours slide
 * into the slot it leaves as its middle passes theirs. Let go, it settles
 * into its slot and the order is written once; Escape, or the press being
 * taken away, sends everything back where it was.
 *
 * Pointer events, one path, a mouse's or a pen's. A finger's press on a tab
 * is its scroll, its pull and its held menu (PaneTabs `pullMenu`), and a
 * coarse pointer offers no drag at all (dnd.svelte.ts).
 *
 * Carried off its strip, the tab stays in it where the pointer's x puts it,
 * every neighbour back in its place, and the drop is what lies under the
 * pointer, with that target's own hint: another group's strip takes it at
 * the place the pointer is between its tabs; a group's pane splits at its
 * edge or takes it into its tabs (dnd.svelte.ts `paneEdgeAt`); anywhere
 * else it goes back.
 *
 * Motion: the tab follows the pointer with no easing, as a hand moves it,
 * and let go it springs into its slot from where it is drawn at the speed
 * the hand left it (motion/carried). Its neighbours move on the strip's own
 * slide (`--duration-slow`, `--ease-drawer`, PaneTabs `slide`): as a
 * transition of `translate` they can take over mid-way, and on release as
 * the strip's FLIP of the order it writes. With less motion nothing eases:
 * the neighbours stand in their slots at once, and so does the tab once let
 * go.
 *
 * One drag has a strip at a time, from its lift until its tab has settled
 * (`landings`). A press on the settling tab stops it where it is drawn, and
 * a new drag in the strip takes it from there, every other tab from where
 * it is drawn too.
 */

import type { Edge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/types";
import { detach } from "@cawco/core/detach";
import { LET_GO } from "@cawco/core/let-go";
import { flushSync } from "svelte";
import { Carried } from "#lib/platform/motion/carried.js";
import { motionOk } from "#lib/platform/motion/curves.svelte.js";
import { Release } from "#lib/platform/motion/spring.js";
import {
  clearHints,
  coarse,
  dropInStrip,
  dropOnPane,
  paneEdgeAt,
  showPaneHint,
  showTabHint,
  stripIndexAt,
} from "./dnd.svelte";
import { workspace } from "./workspace.svelte";

/**
 * How far a pressed tab travels before it is a drag, px. Our own call: a
 * click that wobbles a pixel or two still chooses, and the tab answers well
 * before the hand has moved a tab's pad.
 */
const START = 4;
/** How near a scrolling strip's end the pointer scrolls it, px. */
const EDGE = 32;
/** The fastest that scroll goes, at the very end, px a frame. */
const SCROLL_MAX = 12;

/** What a drop here would do. */
type Target =
  | { kind: "strip" }
  | { kind: "pane"; leafId: string; edge: Edge | null }
  | { kind: "group"; leafId: string; index: number }
  | { kind: "none" };

export interface TabDrag {
  leafId: string;
  /** Heard as the tab lifts: anything its press would otherwise open shuts. */
  onlift: () => void;
  sessionId: string;
}

/** A drag let go of, its tab on its way to its slot. */
interface Landing {
  /** Springs the tab home at `v` px/ms, the strip at rest once it and its neighbours are. */
  go: (v: number) => void;
  held: Carried;
  /** Its tab is down: what says it is carried comes off it. */
  setDown: () => void;
  tab: HTMLElement;
}

/** Each strip's drag that has not landed yet, by its track. */
const landings = new WeakMap<Element, Landing>();

/** Whether the pointer has `tab`: not one let go of and on its way to its slot. */
export const inHand = (tab: HTMLElement): boolean => {
  const track = tab.closest('[data-slot="ff-tabs-list"]');
  return (
    tab.hasAttribute("data-following") &&
    (track ? landings.get(track)?.tab : null) !== tab
  );
};

/** Where each tab is drawn now: its left edge in the viewport. */
const leftsOf = (tabs: HTMLElement[]): number[] =>
  tabs.map((el) => el.getBoundingClientRect().left);

/** The session a strip's tab element stands for. */
const idOf = (tab: Element) =>
  tab.querySelector("[data-session-tab]")?.getAttribute("data-session-tab") ??
  "";

/** A strip's tabs that are in its order now (not one leaving), in that order. */
function tabsOf(track: Element, order: string[]): HTMLElement[] {
  const byId = new Map<string, HTMLElement>();
  for (const el of track.children) {
    if (el instanceof HTMLElement && el.dataset.slot === "tab") {
      byId.set(idOf(el), el);
    }
  }
  return order.flatMap((id) => byId.get(id) ?? []);
}

/**
 * A press on a tab: a drag once it travels past `START`, else left to be the
 * click it is. Called from the tab's `pointerdown`.
 */
export function pressTab(
  event: PointerEvent & { currentTarget: HTMLElement },
  drag: TabDrag
): void {
  if (
    event.button !== 0 ||
    !event.isPrimary ||
    event.pointerType === "touch" ||
    coarse()
  ) {
    return;
  }
  const tab = event.currentTarget;
  const x0 = event.clientX;
  const y0 = event.clientY;
  const pointer = event.pointerId;
  const armed = new AbortController();
  // Pressed while it settles, it stands where it is drawn under the hand.
  const track = tab.closest('[data-slot="ff-tabs-list"]');
  const landing = track ? landings.get(track) : undefined;
  const caught = landing?.tab === tab ? landing.held.at() : null;
  if (caught) {
    landing?.held.stand(caught.x);
  }
  window.addEventListener(
    "pointermove",
    (e) => {
      if (
        e.pointerId === pointer &&
        Math.hypot(e.clientX - x0, e.clientY - y0) > START
      ) {
        armed.abort(LET_GO);
        carry(tab, drag, pointer, x0, e);
      }
    },
    { signal: armed.signal }
  );
  const disarm = (e: PointerEvent) => {
    if (e.pointerId === pointer) {
      armed.abort(LET_GO);
      if (caught) {
        landing?.go(caught.v);
      }
    }
  };
  window.addEventListener("pointerup", disarm, { signal: armed.signal });
  window.addEventListener("pointercancel", disarm, { signal: armed.signal });
}

/** The tab is a drag: it lifts and follows the pointer until let go. */
function carry(
  tab: HTMLElement,
  drag: TabDrag,
  pointer: number,
  x0: number,
  first: PointerEvent
): void {
  const track = tab.closest<HTMLElement>('[data-slot="ff-tabs-list"]');
  const strip = tab.closest<HTMLElement>("[data-strip]");
  const order = workspace.leaf(drag.leafId)?.tabs ?? [];
  if (!(track && strip && order.includes(drag.sessionId))) {
    return;
  }
  const tabs = tabsOf(track, order);
  // Where the last drag here, or a slide, has every tab drawn. Then each is
  // measured where it rests, with nothing moving it (a switch's
  // come-forward moves no box: TabsList).
  const drawn = leftsOf(tabs);
  const last = landings.get(track);
  landings.delete(track);
  last?.held.stand(0);
  last?.setDown();
  track.removeAttribute("data-reordering");
  for (const el of tabs) {
    el.style.removeProperty("translate");
    for (const run of el.getAnimations()) {
      if (run.id === "tab-slide") {
        run.cancel();
      }
    }
  }
  const scroll0 = track.scrollLeft;
  const ids = tabs.map(idOf);
  const from = ids.indexOf(drag.sessionId);
  /** Each tab's left edge and width at rest, in the track's content. */
  const rest = new Map(
    tabs.map((el) => {
      const r = el.getBoundingClientRect();
      return [idOf(el), { left: r.left + scroll0, width: r.width }] as const;
    })
  );
  const at = (id: string) => rest.get(id) ?? { left: 0, width: 0 };
  const own = at(drag.sessionId);
  const firstLeft = at(ids[0] ?? "").left;
  const end = at(ids.at(-1) ?? "");
  /** How far the tab may move each way, so it stays within the strip's ends. */
  const least = firstLeft - own.left;
  const most = end.left + end.width - (own.left + own.width);
  const others = ids.filter((id) => id !== drag.sessionId);
  /**
   * Each other tab's middle at rest: the line the dragged tab's middle
   * crosses. Clamped at the strip's ends, a tab wider than the end tab
   * beside it would never bring its middle past that tab's: there the line
   * stands just inside where its middle can go, so every slot is reachable.
   */
  const centre = own.left + own.width / 2;
  const middles = others.map((id) =>
    Math.min(
      centre + most - 0.5,
      Math.max(centre + least + 0.5, at(id).left + at(id).width / 2)
    )
  );

  /** Each tab's left edge with the dragged one at `slot` among the rest. */
  const layout = (slot: number) => {
    const next = [...others];
    next.splice(slot, 0, drag.sessionId);
    const lefts = new Map<string, number>();
    let x = firstLeft;
    for (const id of next) {
      lefts.set(id, x);
      x += at(id).width;
    }
    return lefts;
  };

  /** How far from its rest each tab was drawn as the drag took the strip. */
  const off = tabs.map(
    (el, i) => (drawn[i] ?? 0) - (at(idOf(el)).left - scroll0)
  );
  /** Where the pointer took the tab: mid-settle, not 0. */
  const base = off[from] ?? 0;
  /** The tab's place along the strip, the hand's to set until it lets go. */
  const held = new Carried(tab, (x) => ({ translate: `${x}px 0` }));
  /** Where the tab was drawn at each step, for the speed it is let go at. */
  const hand = new Release();

  let offset = base;
  let index = from;
  let target: Target = { kind: "strip" };
  let px = first.clientX;
  let py = first.clientY;
  let frame = 0;

  drag.onlift();
  tab.setPointerCapture(pointer);
  tab.toggleAttribute("data-lifted", true);
  tab.toggleAttribute("data-following", true);
  // A neighbour caught on its way stands there first, and goes on to its
  // slot from it: the transition comes on once that has been laid out.
  let moving = false;
  tabs.forEach((el, i) => {
    const by = off[i] ?? 0;
    if (el !== tab && Math.abs(by) >= 0.5) {
      el.style.translate = `${by}px 0`;
      moving = true;
    }
  });
  if (moving && motionOk.current) {
    leftsOf(tabs);
  }
  track.toggleAttribute("data-reordering", true);

  /** The other tabs stand where the dragged one at `to` puts them. */
  const arrange = (to: number) => {
    const lefts = layout(to);
    tabs.forEach((el, i) => {
      const id = ids[i];
      if (id === undefined || id === drag.sessionId) {
        return;
      }
      const shift = (lefts.get(id) ?? 0) - at(id).left;
      el.style.translate = Math.abs(shift) < 0.5 ? "" : `${shift}px 0`;
    });
  };

  /** What lies under the pointer, off the strip. */
  const targetAt = (x: number, y: number): Target => {
    const s = strip.getBoundingClientRect();
    if (x >= s.left && x <= s.right && y >= s.top && y <= s.bottom) {
      return { kind: "strip" };
    }
    const hit = document.elementFromPoint(x, y);
    const other = hit?.closest<HTMLElement>("[data-strip]");
    const otherId = other?.dataset.strip;
    if (other && otherId && otherId !== drag.leafId) {
      const otherTrack = other.querySelector('[data-slot="ff-tabs-list"]');
      const otherTabs = otherTrack
        ? tabsOf(otherTrack, workspace.leaf(otherId)?.tabs ?? [])
        : [];
      return {
        kind: "group",
        leafId: otherId,
        index: stripIndexAt(otherTabs, x),
      };
    }
    const pane = hit?.closest<HTMLElement>("[data-drop-leaf]");
    const paneId = pane?.dataset.dropLeaf;
    if (pane && paneId) {
      return {
        kind: "pane",
        leafId: paneId,
        edge: paneEdgeAt(
          paneId,
          pane,
          { clientX: x, clientY: y },
          drag.leafId,
          workspace.leaf(paneId)?.tabs.length ?? 0
        ),
      };
    }
    return { kind: "none" };
  };

  const place = (now: number) => {
    const scrolled = track.scrollLeft - scroll0;
    offset = Math.min(most, Math.max(least, base + px - x0 + scrolled));
    held.stand(offset);
    hand.push(offset - scrolled, now);
    target = targetAt(px, py);
    const middle = centre + offset;
    const to =
      target.kind === "strip"
        ? middles.filter((line) => line < middle).length
        : from;
    if (to !== index) {
      index = to;
      arrange(index);
    }
    if (target.kind === "pane") {
      showPaneHint(target.leafId, target.edge);
    } else if (target.kind === "group") {
      showTabHint(target.leafId, target.index);
    } else {
      clearHints();
    }
  };

  /** Near a scrolling strip's end, the strip scrolls under the pointer. */
  const scroll = () => {
    frame = requestAnimationFrame(scroll);
    if (target.kind !== "strip" || track.scrollWidth <= track.clientWidth) {
      return;
    }
    const t = track.getBoundingClientRect();
    const into = Math.max(t.left + EDGE - px, px - (t.right - EDGE));
    if (into <= 0) {
      return;
    }
    const step = SCROLL_MAX * Math.min(1, into / EDGE);
    const was = track.scrollLeft;
    track.scrollLeft = was + (px < t.left + t.width / 2 ? -step : step);
    if (track.scrollLeft !== was) {
      place(performance.now());
    }
  };

  const listening = new AbortController();
  const { signal } = listening;
  const letGo = () => {
    listening.abort(LET_GO);
    cancelAnimationFrame(frame);
    clearHints();
  };

  const setDown = () => {
    tab.removeAttribute("data-following");
    tab.removeAttribute("data-lifted");
  };

  /** The other tabs' transitions still running, their ends. */
  const sliding = () =>
    Promise.all(
      tabs
        .filter((el) => el !== tab)
        .flatMap((el) => el.getAnimations())
        .filter(
          (run) =>
            run instanceof CSSTransition &&
            run.transitionProperty === "translate"
        )
        .map((run) => run.finished.catch(() => undefined))
    );

  /**
   * The tab springs to its slot from `x` px off it, at `speed` px/ms, no
   * further than the strip's ends: `ends`, from that slot. The strip rests
   * once it and its neighbours stand, unless another drag has it by then.
   */
  const land = (x: number, speed: number, ends: readonly [number, number]) => {
    const go = async (v: number, start?: number) => {
      const stands = await held.settle(0, { from: start, v, within: ends });
      if (stands) {
        await sliding();
      }
      if (!stands || landings.get(track) !== landing || held.moving) {
        return;
      }
      landings.delete(track);
      track.removeAttribute("data-reordering");
      for (const el of tabs) {
        el.style.removeProperty("translate");
      }
      setDown();
    };
    const landing: Landing = {
      go: (v) => detach(go(v), "tab settle"),
      held,
      setDown,
      tab,
    };
    landings.set(track, landing);
    detach(go(speed, x), "tab settle");
  };

  /** Escape, a lost press, a drop on nothing: every tab goes back. */
  const goBack = (now: number) => {
    letGo();
    for (const el of tabs) {
      if (el !== tab) {
        el.style.translate = "";
      }
    }
    land(offset, hand.velocity(now), [least, most]);
  };

  /** The other tabs' offsets go: the order they stood for is written. */
  const leaveOthers = () => {
    track.removeAttribute("data-reordering");
    for (const el of tabs) {
      if (el !== tab) {
        el.style.removeProperty("translate");
      }
    }
  };

  /**
   * Let go in another slot of its strip. Written with every tab still drawn
   * where it stands, so the strip's FLIP reads those places and slides the
   * others on from there (the one in the hand it leaves to this: PaneTabs
   * `noteOrder`); the translates go in the same task, before anything paints.
   */
  const reorder = (now: number) => {
    const slot = (layout(index).get(drag.sessionId) ?? 0) - own.left;
    flushSync(() => dropInStrip(drag.leafId, index, drag.sessionId, tab));
    leaveOthers();
    land(offset - slot, hand.velocity(now), [least - slot, most - slot]);
  };

  /** Let go at `now`: the order is written once, or the drop goes where it points. */
  const release = (now: number) => {
    letGo();
    swallowClick(tab);
    if (target.kind === "strip") {
      if (index === from) {
        goBack(now);
        return;
      }
      reorder(now);
      return;
    }
    if (target.kind === "none") {
      goBack(now);
      return;
    }
    // Off to another group: the flight starts where the tab is drawn now.
    flushSync(() => {
      if (target.kind === "pane") {
        dropOnPane(
          target.leafId,
          target.edge,
          drag.sessionId,
          drag.leafId,
          tab
        );
      } else if (target.kind === "group") {
        dropInStrip(target.leafId, target.index, drag.sessionId, tab);
      }
    });
    if (workspace.leaf(drag.leafId)?.tabs.includes(drag.sessionId)) {
      // The group refused it (a split past the layout's limit): it goes back.
      goBack(now);
      return;
    }
    // The tab leaves from where it is drawn; the rest close up from theirs.
    leaveOthers();
  };

  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerId === pointer) {
        px = e.clientX;
        py = e.clientY;
        place(e.timeStamp);
      }
    },
    { signal }
  );
  window.addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerId === pointer) {
        release(e.timeStamp);
      }
    },
    { signal }
  );
  window.addEventListener(
    "pointercancel",
    (e) => {
      if (e.pointerId === pointer) {
        goBack(e.timeStamp);
      }
    },
    { signal }
  );
  tab.addEventListener("lostpointercapture", (e) => goBack(e.timeStamp), {
    signal,
  });
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        goBack(e.timeStamp);
        // The button still held lands on the tab as a click: it is not one.
        window.addEventListener("pointerup", () => swallowClick(tab), {
          once: true,
        });
      }
    },
    { capture: true, signal }
  );
  arrange(index);
  place(first.timeStamp);
  frame = requestAnimationFrame(scroll);
}

/**
 * A tab's only drag is the pointer's. A native one from it (a text
 * selection pressed on the tab) would carry the page's text, and a field
 * let go over would type it (internal-drag.ts): it never starts.
 */
export function noNativeDrag(node: HTMLElement): () => void {
  const refuse = (event: DragEvent) => event.preventDefault();
  node.addEventListener("dragstart", refuse);
  return () => node.removeEventListener("dragstart", refuse);
}

/** The click a drag's (or a pull's) release would send the tab is not one. */
export function swallowClick(node: HTMLElement): void {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  node.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => node.removeEventListener("click", swallow, true), 400);
}
