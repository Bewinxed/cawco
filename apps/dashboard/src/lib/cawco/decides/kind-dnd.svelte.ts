/**
 * Dragging a kind's tile from one member's card to another's, on Pragmatic
 * drag and drop as the board's cards are (tasks/board-dnd.svelte.ts): plain
 * attachments, no adapter layer. A drop is the same hand-over a press on the
 * tile and a pick in its list makes (Roster).
 *
 * The page draws the drag itself, in four parts:
 *
 * - Lift: the tile comes off its card as a ghost (drag-ghost.ts), and its
 *   place on the card stays as a dashed outline.
 * - Carry: the ghost tracks the pointer 1:1.
 * - Hover: the card under it is edged, and a slot opens on it where the
 *   tile will stand, the tile's own height, in the kinds' order.
 * - Landing: let go over another card, the ghost settles into that slot from
 *   the hand's speed, and stays there until the hand-over is answered; taken, the tile stands in
 *   its place without a second flight; refused, or let go anywhere else, the
 *   ghost goes back into its outline on the card it came from.
 *
 * Not offered under a coarse pointer, for the board's reason: a long press
 * there scrolls, and the tile's press does the same job by tap.
 */
import { dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter";
import { detach } from "@cawco/core/detach";
import { tick } from "svelte";
import { boxOf, type Ghost, ghostDraggable } from "../drag-ghost";
import type { DragEnd } from "../internal-drag";
import { coarse } from "../workspace/dnd.svelte";

interface KindDrag {
  from: string;
  kind: string;
  type: "cawco/kind";
}

const asDrag = (data: Record<string | symbol, unknown>): KindDrag | null =>
  data.type === "cawco/kind" &&
  typeof data.kind === "string" &&
  typeof data.from === "string"
    ? { type: "cawco/kind", kind: data.kind, from: data.from }
    : null;

/** A member's card as a drop target says whose it is. */
const asCard = (data: Record<string | symbol, unknown>): string | null =>
  data.type === "cawco/kind-card" && typeof data.member === "string"
    ? data.member
    : null;

/** How each card on the page takes a kind, while it is a drop target. */
const takers = new WeakMap<Element, (kind: string) => Promise<boolean>>();

/** The tile off its card, from its lift until it has landed or gone home. */
interface Aloft {
  from: string;
  /** The outline's height, which a slot opens to. */
  height: number;
  kind: string;
  /** The card it is settling into, once let go over one. */
  to: string | null;
}

/** What the cards read while a tile is off its card. */
const hint = $state<{ aloft: Aloft | null; over: string | null }>({
  aloft: null,
  over: null,
});

export const kindDrag = {
  /** The member whose card the ghost is over, from another card. */
  get over() {
    return hint.over;
  },
  /** Whether `member`'s tile for `kind` is the one off its card: drawn as its outline. */
  lifted: (kind: string, member: string): boolean =>
    hint.aloft?.kind === kind && hint.aloft.from === member,
  /** The tile a slot on `member`'s card opens for: hovered over it, or settling into it. */
  slotIn: (member: string): Aloft | null => {
    const { aloft, over } = hint;
    if (aloft === null || aloft.from === member) {
      return null;
    }
    return aloft.to === member || (aloft.to === null && over === member)
      ? aloft
      : null;
  },
  /** Whether `kind`'s tile moves cards under the ghost: no flight of its own, and hidden on its new card until the ghost is down. */
  carried: (kind: string): boolean =>
    hint.aloft?.kind === kind && hint.aloft.to !== null,
};

/** Where `kind`'s tile on `member`'s card stands, or the slot opened for it there. */
const tileOn = (member: string, kind: string) => () =>
  boxOf(
    document.querySelector(
      `[data-member="${CSS.escape(member)}"] [data-kind="${CSS.escape(kind)}"], [data-member="${CSS.escape(member)}"] [data-slot-for="${CSS.escape(kind)}"]`
    )
  );

/**
 * Let go: over another member's card, the ghost settles into its slot while
 * that card hears the kind; refused, it turns back from wherever it is.
 * Anywhere else, it goes home.
 */
async function end(ghost: Ghost, { targets }: DragEnd, now: number) {
  const drag = hint.aloft;
  hint.over = null;
  if (drag === null) {
    ghost.leave();
    return;
  }
  const home = tileOn(drag.from, drag.kind);
  const card = targets.find((one) => asCard(one.data) !== null);
  const to = card ? asCard(card.data) : null;
  const take = card ? takers.get(card.element) : undefined;
  if (to !== null && take && to !== drag.from) {
    hint.aloft = { ...drag, to };
    // The settle leaves the hand on the frame it lets go: the slot it aims
    // at stands open from the hover.
    detach(ghost.settle(tileOn(to, drag.kind), now), "settle");
    if (!(await take(drag.kind))) {
      hint.aloft = drag;
      await tick();
      detach(ghost.settle(home), "settle");
    }
  } else {
    detach(ghost.settle(home, now), "settle");
  }
  await ghost.rest();
  hint.aloft = null;
  ghost.leave();
}

/** A kind's tile that can be dragged: `kind`, held by `from`; none while `held` is false (a write in flight). */
export function dragKind(
  params: () => { kind: string; from: string; held: boolean }
) {
  return (node: HTMLElement) => {
    if (coarse()) {
      return;
    }
    return ghostDraggable(node, {
      canDrag: () => params().held && hint.aloft === null,
      data: () => {
        const { kind, from } = params();
        return { type: "cawco/kind", kind, from };
      },
      onLift: () => {
        const { kind, from } = params();
        hint.aloft = {
          kind,
          from,
          to: null,
          height: node.getBoundingClientRect().height,
        };
      },
      onEnd: end,
    });
  };
}

/**
 * A member's card as a drop target. A drop on the card the tile came from
 * is no hand-over; on any other, `onhand` hears the kind and answers
 * whether it went, the ghost holding the card's slot until it answers.
 */
export function memberDropTarget(
  member: () => string,
  onhand: (kind: string) => Promise<boolean>
) {
  return (node: HTMLElement) => {
    if (coarse()) {
      return;
    }
    takers.set(node, onhand);
    const stop = dropTargetForElements({
      element: node,
      canDrop: ({ source }) => asDrag(source.data) !== null,
      getData: () => ({ type: "cawco/kind-card", member: member() }),
      onDragEnter: () => {
        hint.over = member();
      },
      onDragLeave: () => {
        if (hint.over === member()) {
          hint.over = null;
        }
      },
    });
    return () => {
      stop();
      takers.delete(node);
    };
  };
}
