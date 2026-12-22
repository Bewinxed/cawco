/**
 * A box whose own content changed, from the height it was drawn at to its
 * new one (`refolds`, `refold`). Both ends are heights read off the page,
 * which no stylesheet has; what folds from nothing to its content's height
 * and back is the kit's `Fold` and `Unfold` (ui/collapsible).
 */
import { motionOk } from "./curves.svelte";
import { foldLanded, foldSetOut } from "./rows.svelte";

export interface RefoldOptions {
  easing: string;
  ms: number;
}

const running = new WeakMap<HTMLElement, Animation>();

/**
 * Every element a `refold` is moving now, and who hears one start. A
 * `morph` around it (motion/morph) follows it frame by frame instead of
 * tweening: it is a height change no mutation announces, so a tween the
 * morph started for something else (a label, a line of text) and this
 * would each set the box's height, and the box would jump between them.
 */
export const folding = new Set<HTMLElement>();
export const foldStarts = new Set<(node: HTMLElement) => void>();
/** The drawn height now, including a refold in flight. */
const drawn = (node: HTMLElement) => node.getBoundingClientRect().height;

/**
 * Moves `node` from `was`, the height it was drawn at, to its content's
 * height now, or to nothing where it was left with none (`empty`). With
 * reduced motion it is there at once.
 */
export function refold(
  node: HTMLElement,
  was: number,
  { ms, easing }: RefoldOptions,
  empty = false
): void {
  running.get(node)?.cancel();
  running.delete(node);
  // Clipped from the first measurement to the last frame: a clipped box holds
  // its children's margins, so the start, the end and every frame between are
  // read in the same geometry.
  node.style.overflow = "hidden";
  node.style.height = "";
  const to = empty ? 0 : node.offsetHeight;
  const settle = () => {
    node.style.overflow = empty ? "hidden" : "";
    node.style.height = empty ? "0px" : "";
  };
  if (!motionOk.current) {
    settle();
    return;
  }
  // The height moves: every `reflow` around reads past it, from where it
  // set out, until it lands (motion/rows `foldSetOut`).
  foldSetOut(node, [["height", `${was}px`]]);
  for (const heard of foldStarts) {
    heard(node);
  }
  // CSS can't: it runs between two heights read off the page, one of them part way through its last run.
  const animation = node.animate(
    [
      { height: `${was}px`, overflow: "hidden" },
      { height: `${to}px`, overflow: "hidden" },
    ],
    { duration: ms, easing }
  );
  running.set(node, animation);
  folding.add(node);
  animation.finished.then(
    () => {
      if (running.get(node) === animation) {
        running.delete(node);
        folding.delete(node);
        settle();
        animation.cancel();
        foldLanded(node);
      }
    },
    () => {
      // Superseded by the next one, which owns the node now; cancelled by
      // anything else, nothing moves it any more.
      if (!running.has(node)) {
        folding.delete(node);
        foldLanded(node);
      }
    }
  );
}

/**
 * A box whose own content changes its height when `key` changes (a line
 * whose words are replaced, a row whose status moves onto a line of its
 * own): an attachment that takes it from the height it was drawn at to its
 * new one, so what stands after it moves with it instead of stepping.
 * The height is read before the change is drawn and the move starts after
 * it; the first value only lands.
 */
export function refolds(key: () => unknown, options: RefoldOptions) {
  return (node: HTMLElement) => {
    let was: number | null = null;
    let first = true;
    $effect.pre(() => {
      key();
      was = first ? null : drawn(node);
    });
    $effect(() => {
      key();
      if (first) {
        first = false;
        return;
      }
      if (was !== null && Math.abs(node.offsetHeight - was) > 0.5) {
        refold(node, was, options);
      }
    });
  };
}
