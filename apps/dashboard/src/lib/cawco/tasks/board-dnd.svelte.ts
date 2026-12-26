/**
 * Dragging a task's card from one stage's column to another's, on Pragmatic
 * drag and drop as the workspace's tabs are (`workspace/dnd.svelte.ts`):
 * plain attachments around it, no adapter layer.
 *
 * The card in the hand is its ghost (drag-ghost.ts), and its place in its
 * column stays, dimmed. A drop is a request, not a fact: the board shows the
 * card in the column it was dropped on while the hub checks the move against
 * the project's moves, and the ghost flies from the hand into that place and
 * becomes the card there. A refusal puts the card back with the hub's
 * sentence (the page owns that), and a ghost still on its way turns home. Let
 * go anywhere else, it flies home.
 *
 * Not offered under a coarse pointer, for the workspace's reason: a long
 * press there scrolls the board and opens nothing, and the task drawer's
 * stage picker does the same job by tap.
 */
import { dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter";
import { bringIntoView } from "@cawco/core/bring-into-view";
import { detach } from "@cawco/core/detach";
import { tick } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import {
  type Aim,
  boxOf,
  drawn,
  type Face,
  type Ghost,
  ghostDraggable,
} from "../drag-ghost";
import type { DragEnd } from "../internal-drag";
import { coarse } from "../workspace/dnd.svelte";

interface TaskDrag {
  from: string;
  kind: "cawco/task";
  taskId: string;
}

const asDrag = (data: Record<string | symbol, unknown>): TaskDrag | null =>
  data.kind === "cawco/task" &&
  typeof data.taskId === "string" &&
  typeof data.from === "string"
    ? { kind: "cawco/task", taskId: data.taskId, from: data.from }
    : null;

/** Moves a task to a stage; answers whether the hub took it. */
type Move = (taskId: string, stage: string) => Promise<boolean>;

/** A column taking drops: its stage, and what a drop on it does. */
const takers = new WeakMap<Element, { onmove: Move; stage: () => string }>();

/** What the columns read while a card is in the hand. */
const hint = $state<{ from: string | null; over: string | null }>({
  from: null,
  over: null,
});

/** The stage each card off its column left, from its lift until its ghost is down. */
const aloft = new SvelteMap<string, string>();

export const boardDrag = {
  /** The stage the card in the hand left, or null when nothing is dragged. */
  get from() {
    return hint.from;
  },
  /** The stage whose column the pointer is over. */
  get over() {
    return hint.over;
  },
  /** Whether a ghost carries this task's card: it has no other flight. */
  aloft: (taskId: string): boolean => aloft.has(taskId),
  /** Whether its card in `stage` is the place its ghost left. */
  lifted: (taskId: string, stage: string): boolean =>
    aloft.get(taskId) === stage,
  /** Whether its card in `stage` is the place its ghost is flying to. */
  carried: (taskId: string, stage: string): boolean =>
    aloft.has(taskId) && aloft.get(taskId) !== stage,
};

const cardIn = (column: Element | null, taskId: string) =>
  column?.querySelector(
    `[data-task-card][data-task="${CSS.escape(taskId)}"]`
  ) ?? null;

/** The card's copy in a row that says what its own does: the card draws by it. */
function faceOf(card: HTMLElement): Face {
  const node = document.createElement("li");
  node.className = "group/task list-none";
  const row = card.parentElement;
  for (const state of ["data-pickable", "data-picked"]) {
    node.toggleAttribute(state, row?.hasAttribute(state) ?? false);
  }
  node.append(card.cloneNode(true));
  return { node };
}

/** Let go at `now`: the ghost flies into the place the task has, then is the card there. */
async function end(
  { ghost, home, taskId }: { ghost: Ghost; home: Aim; taskId: string },
  { targets }: DragEnd,
  now: number
) {
  const from = aloft.get(taskId);
  hint.from = null;
  hint.over = null;
  const column = targets.find((one) => takers.has(one.element))?.element;
  const taker = column && takers.get(column);
  if (column && taker && taker.stage() !== from) {
    const there: Aim = () => {
      const card = cardIn(column, taskId);
      if (card) {
        // Its place may be past the column's fold.
        bringIntoView(card);
      }
      return boxOf(card);
    };
    let refused = false;
    const turn = async () => {
      if (!(await taker.onmove(taskId, taker.stage()))) {
        refused = true;
        await tick();
        await ghost.settle(home);
      }
    };
    detach(turn(), "turn");
    await ghost.settle(there, now);
    // The column holds what the person reads still as a card arrives above it
    // (motion/rows, its own anchoring): the place is looked for again then.
    await drawn();
    if (!refused) {
      await ghost.settle(there);
    }
  } else {
    await ghost.settle(home, now);
  }
  await ghost.rest();
  aloft.delete(taskId);
  ghost.leave();
}

/** A card that can be dragged: `taskId` in stage `from`. */
export function dragTask(params: () => { taskId: string; from: string }) {
  return (node: HTMLElement) => {
    if (coarse()) {
      return;
    }
    let taskId = "";
    let column: Element | null = null;
    return ghostDraggable(node, {
      // A press that starts on a button over the card ("+N") is the button's.
      canDrag: ({ x, y }) =>
        !(
          aloft.has(params().taskId) ||
          document.elementFromPoint(x, y)?.closest("button")
        ),
      data: () => ({ kind: "cawco/task", ...params() }),
      face: () => faceOf(node),
      onLift: () => {
        const { from, ...task } = params();
        ({ taskId } = task);
        column = node.closest("[data-slot=column]");
        hint.from = from;
        aloft.set(taskId, from);
      },
      onEnd: (ghost, drop, now) => {
        const [id, left] = [taskId, column];
        const home = () => boxOf(cardIn(left, id));
        return end({ ghost, home, taskId: id }, drop, now);
      },
    });
  };
}

/**
 * A stage's column as a drop target. A drop on the column the card came
 * from is no move; anywhere else, `onmove` hears the task and the stage.
 */
export function stageDropTarget(stage: () => string, onmove: Move) {
  return (node: HTMLElement) => {
    if (coarse()) {
      return;
    }
    takers.set(node, { onmove, stage });
    const stop = dropTargetForElements({
      element: node,
      canDrop: ({ source }) => asDrag(source.data) !== null,
      getData: () => ({ stage: stage() }),
      onDragEnter: () => {
        hint.over = stage();
      },
      onDragLeave: () => {
        if (hint.over === stage()) {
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
