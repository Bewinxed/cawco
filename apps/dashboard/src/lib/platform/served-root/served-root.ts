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

/** What a served region is rendered with on the server (ServedRoot). */
export function serverContext(
  context: Map<unknown, unknown>
): Map<unknown, unknown> {
  return drawingContext(context, SERVER_DRAWING);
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
 * The server's box for `key`: an element of `boxClass` holding the region's
 * markup, its presses held until it is live (`data-held`, `replayHeld`),
 * painted as its markup arrives.
 */
export function servedBox(key: string, boxClass: string, body: string): string {
  return `<div class="${attr(boxClass)}" data-held data-served-root="${attr(key)}">${body}</div>`;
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

/** An element as a path step names it: its tag and its `data-slot`. */
const stepOf = (el: Element): string => {
  const slot = el.getAttribute("data-slot");
  return slot ? `${el.localName}[${slot}]` : el.localName;
};

/**
 * Where the client's draw of a region first parts from the server's nodes,
 * as a path of elements from the box: the first element that differs in
 * its tag or slot, or the first whose children differ in number. Svelte
 * says where a hydration failed only in its dev build (`hydration_mismatch`),
 * so a production page's report names the place itself. Elements alone:
 * the comments are Svelte's markers, and words move with the clock.
 */
function partingOf(server: Node, client: Node): string {
  // Both trees walked in step, depth first: the first pair that differs.
  const walk: { a: Element; b: Element; path: string[] }[] = [
    { a: server as Element, b: client as Element, path: [] },
  ];
  for (let next = walk.pop(); next; next = walk.pop()) {
    const ours = [...next.a.children];
    const theirs = [...next.b.children];
    const count = Math.max(ours.length, theirs.length);
    for (let i = 0; i < count; i += 1) {
      const a = ours[i];
      const b = theirs[i];
      if (!(a && b) || stepOf(a) !== stepOf(b)) {
        return [
          ...next.path,
          `child ${i}: the server drew ${a ? stepOf(a) : "nothing"}, the client ${b ? stepOf(b) : "nothing"}`,
        ].join(" > ");
      }
    }
    for (let i = count - 1; i >= 0; i -= 1) {
      const a = ours[i] as Element;
      walk.push({
        a,
        b: theirs[i] as Element,
        path: [...next.path, `${stepOf(a)}:${i}`],
      });
    }
  }
  return "no element parts";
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
  /** The server's nodes of a region that did not hydrate, to say where the client's draw parts from them. */
  let refused: { error: unknown; nodes: Node } | null = null;
  if (served) {
    const drawing = { now: true };
    // A failed hydration has repaired some of the server's nodes and
    // dropped others by the time it throws (its root's effect is destroyed
    // with what it holds), so they are copied before it: 0.5 to 0.9 ms for
    // the desk rail's 938 elements, measured in Chromium at 1440.
    const nodes = box.cloneNode(true);
    try {
      root = hydrate(component, {
        context: drawingContext(context, drawing),
        props,
        recover: false,
        target: box,
      } as Parameters<typeof hydrate<Props, Record<string, unknown>>>[1]);
      hydrated = true;
    } catch (error) {
      refused = { error, nodes };
      box.replaceChildren();
    } finally {
      drawing.now = false;
    }
  }
  root ??= mount(component, { context, props, target: box });
  if (refused) {
    failed(
      refused.error,
      `${about}: the server's region did not hydrate (${partingOf(refused.nodes, box)})`
    );
  }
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
