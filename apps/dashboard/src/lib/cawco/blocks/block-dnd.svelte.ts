/**
 * Moving a block by its frame, on Pragmatic drag and drop as the board's
 * cards and the fleet's session rows move (`tasks/board-dnd.svelte.ts`,
 * `workspace/dnd.svelte.ts`): plain attachments around it, no adapter layer.
 *
 * The head is the handle: a mouse or pen drags it once it travels, and on a
 * phone the platform lifts it after a held press (iOS Safari's own
 * long-press drag, which Pragmatic listens to: "We are not in control of
 * when the drag starts - we are listening exclusively to the web
 * platforms built in drag and drop events", atlassian/pragmatic-drag-and-drop
 * issue #9). No long-press menu is bound to a head, so the hold is the
 * drag's alone (only a context menu's trigger answers a long press). A
 * press on what the head holds (its action, its ⋯) is that control's.
 *
 * While a block is in the air the page draws two things (wireframe §1.3):
 * the source's slot where it stood, and the drop indicator on the edge of
 * the block nearest the pointer; nothing else moves. What the hand carries
 * is the head alone, at the grab point: the page's own ghost under a mouse
 * or pen (drag-ghost.ts), the platform's lift on a phone.
 *
 * A drop is a request: the arrangement is written, and the blocks reflow when
 * the hub answers. The ghost flies from the hand to where the head will
 * stand at once; its slot goes there with the reflow, and the block is drawn
 * in it once both are down. Refused, or let go anywhere else, the ghost
 * flies back to the slot.
 */
import { dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter";
import { preserveOffsetOnSource } from "@atlaskit/pragmatic-drag-and-drop/utils/preserve-offset-on-source";
import { setCustomNativeDragPreview } from "@atlaskit/pragmatic-drag-and-drop/utils/set-custom-native-drag-preview";
import { attachClosestEdge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/attach-closest-edge";
import { extractClosestEdge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/extract-closest-edge";
import type { Edge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/types";
import { detach } from "@cawco/core/detach";
import { tick } from "svelte";
import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
import { dur, ease } from "#lib/platform/motion/curves.svelte.js";
import { reflowOn } from "#lib/platform/motion/rows.svelte.js";
import {
  type Aim,
  boxOf,
  drawn,
  type Ghost,
  ghostDraggable,
} from "../drag-ghost";
import { type DragEnd, internalDraggable } from "../internal-drag";
import { coarse } from "../workspace/dnd.svelte";

interface BlockDrag {
  block: string;
  kind: "cawco/block";
  page: string;
}

const asDrag = (data: Record<string | symbol, unknown>): BlockDrag | null =>
  data.kind === "cawco/block" &&
  typeof data.block === "string" &&
  typeof data.page === "string"
    ? { kind: "cawco/block", block: data.block, page: data.page }
    : null;

/** What one page's blocks read while one of them is in the air. */
export class BlockDragState {
  /** The block in the air, whose slot stands where it was, until it is down. */
  dragging = $state<string | null>(null);
  /** The block the pointer is nearest, and the edge the drop would take. */
  over = $state<{ block: string; edge: Edge } | null>(null);
  /** Every block of the page in its order, hidden ones included. */
  readonly order: () => string[];
  /** Moves a block to its place in that order; answers whether the hub took it. */
  readonly move: (block: string, to: number) => Promise<boolean>;

  constructor(page: Pick<BlockDragState, "move" | "order">) {
    this.order = page.order;
    this.move = page.move;
  }
}

/** A press on one of these in the head is that control's, never a drag. */
const CONTROLS = "button, a, input, [role='menu'], [role='menuitem']";

/** What the face and the head share, so its words land on the head's. */
const GLYPH = "[data-slot=glyph]";

/** What the hand carries: the head's glyph, title and count, on a float's ground at the head's own corner. */
function faceOf(head: HTMLElement): HTMLElement {
  const face = head.cloneNode(true);
  if (!(face instanceof HTMLElement)) {
    throw new TypeError("A block's head is an element");
  }
  for (const tool of face.querySelectorAll("[data-block-tools]")) {
    tool.remove();
  }
  face.setAttribute("data-block-preview", "");
  face.classList.add(
    ...elevatedVariants({ look: "float", class: "rounded-sm p-0" })
      .split(" ")
      .filter(Boolean)
  );
  face.style.inlineSize = "max-content";
  return face;
}

/**
 * The head as the block's drag handle, its face under the pointer at the
 * grab point.
 */
export function dragHead(
  state: BlockDragState,
  params: () => { block: string; page: string }
) {
  return (head: HTMLElement) => {
    const source = {
      canDrag: ({ x, y }: { x: number; y: number }) =>
        state.dragging === null &&
        !document.elementFromPoint(x, y)?.closest(CONTROLS),
      data: () => ({ kind: "cawco/block", ...params() }),
    };
    const lift = () => {
      state.dragging = params().block;
    };
    if (!coarse()) {
      return ghostDraggable(head, {
        ...source,
        face: () => {
          const node = faceOf(head);
          // The ghost's own edge, which it sets down as it lands.
          node.style.boxShadow = "none";
          return { node, part: GLYPH };
        },
        onLift: lift,
        onEnd: (ghost, drop, now) => land(state, { ghost, head }, drop, now),
      });
    }
    return internalDraggable(head, {
      ...source,
      onStart: lift,
      onEnd: (drop) => {
        const { dragging: block } = state;
        state.dragging = null;
        state.over = null;
        const to = block === null ? null : placeOf(state.order(), block, drop);
        if (block !== null && to !== null) {
          detach(state.move(block, to), "move");
        }
      },
      preview: ({ nativeSetDragImage, location }) => {
        // Where the head was taken hold of, kept inside the preview, which
        // is only as wide as its glyph, title and count.
        const grab = preserveOffsetOnSource({
          element: head,
          input: location.current.input,
        });
        setCustomNativeDragPreview({
          nativeSetDragImage,
          getOffset: (args) => {
            const at = grab(args);
            return {
              x: Math.min(at.x, args.container.getBoundingClientRect().width),
              y: at.y,
            };
          },
          render: ({ container }) => {
            container.append(faceOf(head));
          },
        });
      },
    });
  };
}

/** Let go at `now`: the ghost flies to where its block's head will stand, or back to where it does. */
async function land(
  state: BlockDragState,
  { ghost, head }: { ghost: Ghost; head: HTMLElement },
  drop: DragEnd,
  now: number
) {
  const { dragging: block } = state;
  const section = head.closest<HTMLElement>("[data-block]");
  const here: Aim = () => boxOf(head.querySelector(GLYPH));
  state.over = null;
  const to = block === null ? null : placeOf(state.order(), block, drop);
  if (block !== null && to !== null && section) {
    const next = state.order().filter((one) => one !== block);
    next.splice(to, 0, block);
    detach(
      ghost.settle(() => inOrder(section, next, here), now),
      "settle"
    );
    const moved = await state.move(block, to);
    await tick();
    const grid = section.parentElement;
    if (moved && grid) {
      // The blocks go to their places from this frame, as the ghost is
      // already on its way: the head's place is read before they start.
      reflowOn(grid, {
        start: Number(document.timeline.currentTime),
        duration: dur("--duration-slow"),
        easing: ease("--ease-in-out"),
      });
    }
    detach(ghost.settle(here), "settle");
    // Its slot is down too once the slide the reflow gave it is over.
    await drawn();
    await Promise.allSettled(
      section.getAnimations().map((run) => run.finished)
    );
  } else {
    detach(ghost.settle(here, now), "settle");
  }
  await ghost.rest();
  state.dragging = null;
  ghost.leave();
}

/** What `aim` finds with the blocks beside `section` laid out in `order`, the page drawn as it was. */
function inOrder(section: HTMLElement, order: string[], aim: Aim) {
  const blocks = [
    ...(section.parentElement?.querySelectorAll<HTMLElement>(
      ":scope > [data-block]"
    ) ?? []),
  ];
  for (const one of blocks) {
    one.style.order = String(order.indexOf(one.dataset.block ?? ""));
  }
  const box = aim();
  for (const one of blocks) {
    one.style.order = "";
  }
  return box;
}

/**
 * A block as a drop target: its closest edge says where the dragged block
 * would go, before it (top, or its leading side on a row of several) or
 * after it. On one column only its top and bottom edges take it.
 */
export function dropOnBlock(
  state: BlockDragState,
  params: () => { block: string; columns: number; page: string }
) {
  /**
   * The indicator on the edge the drop would take. Heard as the pointer
   * enters the block, so the line is drawn from that frame, and then on
   * every frame it moves over it (Pragmatic throttles `onDrag` to frames).
   */
  const point = ({
    self,
    source,
  }: {
    self: { data: Record<string | symbol, unknown> };
    source: { data: Record<string | symbol, unknown> };
  }) => {
    const { block } = params();
    const edge = extractClosestEdge(self.data);
    if (asDrag(source.data)?.block === block || edge === null) {
      if (state.over?.block === block) {
        state.over = null;
      }
      return;
    }
    if (state.over?.block !== block || state.over.edge !== edge) {
      state.over = { block, edge };
    }
  };
  return (node: HTMLElement) =>
    dropTargetForElements({
      element: node,
      canDrop: ({ source }) => {
        const drag = asDrag(source.data);
        return drag !== null && drag.page === params().page;
      },
      getData: ({ input, element }) => {
        const { block, columns, page } = params();
        return attachClosestEdge(
          { kind: "cawco/block-target", block, page },
          {
            element,
            input,
            allowedEdges:
              columns > 1
                ? ["top", "right", "bottom", "left"]
                : ["top", "bottom"],
          }
        );
      },
      onDragEnter: point,
      onDrag: point,
      onDragLeave: () => {
        if (state.over?.block === params().block) {
          state.over = null;
        }
      },
      onDrop: () => {
        state.over = null;
      },
    });
}

/** The place in `order` a drop gives `block`; null for one on itself, on nothing, or that moves nothing. */
function placeOf(
  order: string[],
  block: string,
  { targets }: DragEnd
): number | null {
  const [target] = targets;
  const edge = target ? extractClosestEdge(target.data) : null;
  const onto = target?.data.block;
  return typeof onto === "string" && edge && onto !== block
    ? placeAt(order, block, onto, edge)
    : null;
}

/**
 * Where `block` lands, dropped at `onto`'s `edge`: before the target (its
 * top or leading side) or after it, counted in the order `block` has
 * already left. Null when it would not move.
 */
function placeAt(
  order: string[],
  block: string,
  onto: string,
  edge: Edge
): number | null {
  const from = order.indexOf(block);
  const at = order.indexOf(onto);
  if (from < 0 || at < 0) {
    return null;
  }
  let to = edge === "top" || edge === "left" ? at : at + 1;
  if (from < to) {
    to -= 1;
  }
  return to === from ? null : to;
}
