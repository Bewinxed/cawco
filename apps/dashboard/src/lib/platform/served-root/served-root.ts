/**
 * A region the server draws as a Svelte root of its own, which the page
 * takes over when it chooses (`ServedRoot.svelte` draws it).
 *
 * The server renders the region with `render()` from `svelte/server`,
 * handing it the contexts where it stands and an id prefix of its own, and
 * writes it into its box through `{@html}`: the box element is the html
 * block's one node, so the page's own hydration walks past it whole and
 * never reads what is inside. In the browser the block holds a value that is
 * never written, so the box keeps the server's nodes until its owner takes
 * them: `hydrate()` keeps every one of them and makes them live, or the
 * region stays static, drawn once by the server.
 *
 * svelte.dev/docs/svelte/imperative-component-api: `hydrate()` "will reuse
 * up any HTML rendered by Svelte's SSR output (from the `render` function)
 * inside the target".
 */
import { type Component, getContext, hydrate, mount, unmount } from "svelte";

/** Whether a root is still drawing the server's markup: the server's render, or its hydration. */
interface Drawing {
  readonly now: boolean;
}

const DRAWING = Symbol("served-drawing");

/** `context`, with the root told it draws the server's markup while `drawing` says so. */
function drawingContext(
  context: Map<unknown, unknown>,
  drawing: Drawing
): Map<unknown, unknown> {
  return new Map(context).set(DRAWING, drawing);
}

/**
 * Whether the component asking, as it is made, draws markup the server
 * drew: in the server's render of a served region, and in its hydration.
 * A component made later in the same root, or in a root mounted fresh,
 * draws its own. Read as the component is made, never later.
 */
export function drawsServed(): boolean {
  return getContext<Drawing | undefined>(DRAWING)?.now ?? false;
}

const SERVER_DRAWING: Drawing = { now: true };

const STILL = Symbol("served-still");

/**
 * Whether the component asking draws in a region the browser never takes
 * (ServedRoot `still`): what it draws is final as the server writes it, so
 * it draws whole there what the browser would finish after it mounts.
 * Only ever on the server.
 */
export function drawsStill(): boolean {
  return getContext<boolean | undefined>(STILL) ?? false;
}

/** What a served region is rendered with on the server (ServedRoot): `still`, never taken in the browser. */
export function serverContext(
  context: Map<unknown, unknown>,
  still: boolean
): Map<unknown, unknown> {
  const drawn = drawingContext(context, SERVER_DRAWING);
  return still ? drawn.set(STILL, true) : drawn;
}

/**
 * What the browser's `{@html}` holds for a served box: never written, never
 * read. Not empty, so hydration walks the server's box as the block's node
 * (svelte `html.js`: an empty value only steps one node).
 */
export const UNWRITTEN = " ";

/** Attribute words, escaped for a double-quoted attribute. */
const attr = (words: string) =>
  words
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");

/**
 * The prefix of every id a served region's components make (`$props.id()`),
 * named for the region, so two regions' ids never meet in one page. The
 * server renders with it; hydration reads each id from the server's markup.
 * Svelte refuses a prefix holding `--`.
 */
export function servedPrefix(name: string): string {
  let hash = 5381;
  for (const char of name) {
    hash = (hash * 33 + (char.codePointAt(0) ?? 0)) % 2 ** 32;
  }
  return `r${hash.toString(36)}`;
}

/**
 * What a served box is painted once it holds whole: its last child, the
 * end mark, parsed. The page paints as its HTML arrives, and a box painted
 * with part of its markup parsed laid that part out alone (a split's first
 * composer stood at half its width over the pane's edge until the rest of
 * it came, 0.08 of a two-pane load at 4x CPU).
 */
const WHOLE = "not-has-[>[data-served-end]]:invisible";

/**
 * The server's box for `key`: an element of `boxClass` holding the region's
 * markup, its presses held until it is live (`data-held`, `replayHeld`),
 * painted once its markup is parsed whole (`WHOLE`), or as it arrives
 * (`streamed`): a region whose parts stand where they will from the first
 * of them, top to bottom. Hidden until its end came, a box is styled twice
 * where its HTML comes in more than one piece: the rail's 1,760 elements
 * were restyled at once as its end was parsed, 100 ms at 4x CPU.
 */
export function servedBox(
  key: string,
  boxClass: string,
  body: string,
  streamed = false
): string {
  const look = streamed ? boxClass : `${boxClass} ${WHOLE}`;
  return `<div class="${attr(look)}" data-held data-served-root="${attr(key)}">${body}<i data-served-end hidden></i></div>`;
}

/* ── Presses before a region is live ─────────────────────────────────
   A served region stands as the server drew it until its owner takes it
   (hydrated a task after the page) or the live part that replaces it is
   drawn (a transcript's first screen, still). A press on one of its
   buttons, or a right-click on what has the app's menu, in that gap is held
   and pressed again once the region is live, as app.html holds the page's
   own until the page has hydrated: on the same node when it was kept, else
   on whatever stands at the point pressed. Links are left alone: the page's
   router has them. */

const HELD = "[data-held]";

interface HeldPress {
  readonly button: Element | null;
  readonly menu: boolean;
  readonly x: number;
  readonly y: number;
}

let held: HeldPress[] = [];

function hold(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  if (!target?.closest(HELD)) {
    return;
  }
  const menu = event.type === "contextmenu";
  const button = menu ? null : target.closest("button");
  if (menu ? !target.closest("[data-context-menu-trigger]") : !button) {
    return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
  held.push({ button, menu, x: event.clientX, y: event.clientY });
}

if (typeof document !== "undefined") {
  document.addEventListener("click", hold, true);
  document.addEventListener("contextmenu", hold, true);
}

/** Each press held on a region now live, pressed again; a press on one still held waits for it. */
export function replayHeld(): void {
  const waiting: HeldPress[] = [];
  for (const press of held) {
    const kept =
      press.button?.isConnected && !press.button.closest(HELD)
        ? press.button
        : null;
    const at = kept ?? document.elementFromPoint(press.x, press.y);
    if (!at || at.closest(HELD)) {
      waiting.push(press);
      continue;
    }
    if (press.menu) {
      at.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          button: 2,
          cancelable: true,
          clientX: press.x,
          clientY: press.y,
        })
      );
    } else {
      at.closest<HTMLElement>("button")?.click();
    }
  }
  held = waiting;
}

/**
 * The box the server drew for `key`, once: a second ask finds none, so a
 * region the page builds again (closed and opened) is mounted fresh.
 */
export function claimServed(key: string): HTMLElement | null {
  const box = document.querySelector<HTMLElement>(
    `[data-served-root="${CSS.escape(key)}"]`
  );
  box?.removeAttribute("data-served-root");
  return box;
}

/** The box the server drew in `host`, its own child, once (`claimServed`). */
export function claimIn(host: HTMLElement): HTMLElement | null {
  const box = host.querySelector<HTMLElement>(":scope > [data-served-root]");
  box?.removeAttribute("data-served-root");
  return box;
}

/** A region the page owns: live from the server's nodes, or built in its box. */
export interface TakenRoot {
  readonly destroy: () => void;
  /** Its nodes are the server's, hydrated. */
  readonly served: boolean;
}

/**
 * Makes `component` live in `box`: on the server's nodes when `served`,
 * built into the empty box otherwise. A served box that does not hydrate is
 * a defect, never a path: the first client render drew other markup than
 * the server's. It is said to `failed` with the region's name, and the
 * region is built afresh so the page still works.
 */
export function takeRoot<Props extends Record<string, unknown>>(
  component: Component<Props>,
  {
    box,
    served,
    props,
    context,
    about,
    failed,
  }: {
    about: string;
    box: HTMLElement;
    context: Map<unknown, unknown>;
    /** Hears a served region that did not hydrate, the page's error report. */
    failed: (error: unknown, about: string) => void;
    props: Props;
    served: boolean;
  }
): TakenRoot {
  let root: Record<string, unknown> | null = null;
  let hydrated = false;
  if (served) {
    const drawing = { now: true };
    try {
      root = hydrate(component, {
        context: drawingContext(context, drawing),
        props,
        recover: false,
        target: box,
      } as Parameters<typeof hydrate<Props, Record<string, unknown>>>[1]);
      hydrated = true;
    } catch (error) {
      failed(error, `${about}: the server's region did not hydrate`);
      box.replaceChildren();
    } finally {
      drawing.now = false;
    }
  }
  root ??= mount(component, { context, props, target: box });
  box.removeAttribute("data-held");
  replayHeld();
  const live = root;
  return {
    served: hydrated,
    destroy() {
      unmount(live);
    },
  };
}
