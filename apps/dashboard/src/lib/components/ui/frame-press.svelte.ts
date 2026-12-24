/**
 * A press on a framed page (a design's drawing, a decision page, a preview)
 * is a press outside every menu open over it, and this document never hears
 * it: the page is a frame of its own origin. The page says it (preview
 * overlay `cawco:press`), whoever holds the frame passes it on
 * ({@link framePressed}), and each kit menu, context menu and select open
 * here shuts, as on a press beside it (floating-presence), the press landing
 * in the page. A popover stays: what stands in one over a drawing (its
 * dials) is worked with the drawing live beside it.
 */
import { getContext, setContext } from "svelte";

const open = new Set<() => void>();

/** A framed page said it was pressed. */
export function framePressed(): void {
  for (const shut of [...open]) {
    shut();
  }
}

/** A menu's root, to what it draws. */
interface MenuRoot {
  readonly open: boolean;
  shut: () => void;
}

const ROOT = Symbol("menu root");

/** Told by a menu's root: whether it is open, and how it shuts. */
export function menuRoot(root: MenuRoot): void {
  setContext(ROOT, root);
}

/** On a menu's surface: while its root is open, a press on a framed page shuts it, `pressed` told first. */
export function shutsOnFramePress(pressed?: () => void): void {
  const root = getContext<MenuRoot | undefined>(ROOT);
  $effect(() => {
    if (!root?.open) {
      return;
    }
    const shut = () => {
      pressed?.();
      root.shut();
    };
    open.add(shut);
    return () => {
      open.delete(shut);
    };
  });
}
