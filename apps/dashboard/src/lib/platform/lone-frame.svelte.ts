/**
 * An iframe no window but this one can name (core page-writes.ts): it stands
 * in a closed shadow root, whose frames `window.frames` lists for no one
 * (HTML Standard, "document-tree child navigables"), and under a name with a
 * part nobody can guess, so `open("", name)` finds it for no page either. It
 * is made anew for each address it loads: a window an earlier page in it
 * opened holds the element that page stood in, on every address (measured on
 * plain http and on localhost, whose opener policy leaves a frame's own
 * popups their opener), and that one goes once the next page is in.
 *
 * Its host is what the page's own document knows of it: the element that
 * takes its classes and has the focus while the frame does. {@link frameIn}
 * and {@link framesUnder} go from one to the other.
 */

import { type FramePlace, framePlaceName } from "@cawco/core/page-wire";
import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { newId } from "./id";
import { moveInto } from "./move-node";

/** A frame and what holds it. */
export interface LoneFrameHeld {
  host: HTMLElement;
  node: HTMLIFrameElement;
  /** Closed: nothing reaches it from the host. */
  root: ShadowRoot;
}

/** The mark on each host, for a selector to name. */
const LONE_FRAME = "data-lone-frame";
/** The frame fills its host, which stands it where it goes. */
const FILLS =
  "position:absolute;inset:0;display:block;width:100%;height:100%;border:0";
/** How long the page before stands under one that never loads, ms. Our call. */
const GONE_AFTER_MS = 10_000;

const frames = new WeakMap<Element, HTMLIFrameElement>();

/** The frame `host` stands for; `node` itself where it is a frame, null for any other. */
export const frameIn = (node: Element | null): HTMLIFrameElement | null => {
  if (node instanceof HTMLIFrameElement) {
    return node;
  }
  return (node && frames.get(node)) ?? null;
};

/** The element `frame` is styled and played by: its host, or itself where it stands in the page's own tree. */
export const hostOf = (frame: HTMLIFrameElement): Element => {
  const root = frame.getRootNode();
  return root instanceof ShadowRoot ? root.host : frame;
};

/** Every frame under `node`, those that stand alone among them. */
export const framesUnder = (node: Element): HTMLIFrameElement[] =>
  [...node.querySelectorAll(`iframe,[${LONE_FRAME}]`)].flatMap(
    (one) => frameIn(one) ?? []
  );

/** A host with nothing in its root yet. */
const makeHost = (): Omit<LoneFrameHeld, "node"> => {
  const host = document.createElement("div");
  return { host, root: host.attachShadow({ mode: "closed" }) };
};
const makeHeld = (): LoneFrameHeld => {
  const held = makeHost();
  const node = document.createElement("iframe");
  held.root.append(node);
  return { ...held, node };
};

let alone: boolean | undefined;
/**
 * Whether this browser keeps such a frame from every other window, looked at
 * once: the count any window that holds this one reads of its frames
 * (`length`) stands as it was with one in it. What the hub is told as an
 * address is asked for one (core page-writes.ts, `alone`).
 */
export const framesStandAlone = (): boolean => {
  if (alone === undefined) {
    const before = window.length;
    const { host } = makeHeld();
    host.hidden = true;
    document.documentElement.append(host);
    alone = window.length === before;
    host.remove();
  }
  return alone;
};

/** What a frame is given: each of the iframe's own, but `name`, said as the place it stands its page in. */
export interface LoneFrameAttributes {
  allow?: string;
  /** The host's: its classes and `data-*`, and whether it is inert. */
  host: Record<string, boolean | string>;
  loading?: "lazy";
  place: FramePlace;
  src: string;
  title: string;
}

/** Sets each of `values` on `node`: true stands with none, false is left out. */
const setAll = (
  node: Element,
  values: Record<string, boolean | string | undefined>
): void => {
  for (const [name, value] of Object.entries(values)) {
    if (value === false || value === undefined) {
      node.removeAttribute(name);
    } else {
      node.setAttribute(name, value === true ? "" : value);
    }
  }
};

/**
 * Stands such a frame in the box it is attached to, following `attributes`:
 * the frame `ahead` hands over, moved in as it runs, else a new one. `made`
 * hears each element, and whether it stands in place of another, whose page
 * is left drawn until this one's loads; `loaded`, each load.
 */
export const loneFrame =
  (
    attributes: () => LoneFrameAttributes,
    {
      ahead,
      loaded,
      made,
    }: {
      ahead?: (src: string) => (LoneFrameHeld & { src: string }) | undefined;
      loaded: () => void;
      made: (node: HTMLIFrameElement, again: boolean) => void;
    }
  ): Attachment =>
  (box) => {
    const handed = untrack(() => ahead?.(attributes().src));
    // Moved by itself, out of the host it was made in: with that host, Firefox 162 loads it again.
    const { host, root, ...first } = handed
      ? { ...makeHost(), node: handed.node }
      : makeHeld();
    let { node } = first;
    let own = newId();
    // As `src` is set the frame loads what it names: an address it already holds is left.
    let src = handed?.src ?? null;
    /** `node` is the frame now, heard, and known by its host, which says its load to what listens round it: a load leaves no shadow root. */
    const stands = () => {
      node.addEventListener("load", () => {
        loaded();
        host.dispatchEvent(new Event("load"));
      });
      frames.set(host, node);
    };
    stands();
    host.setAttribute(LONE_FRAME, "");
    host.style.cssText = "";
    const follow = () => {
      const { host: onHost, place, src: to, ...onFrame } = attributes();
      const another = to !== src;
      const before = another && src !== null ? node : null;
      if (before) {
        node = document.createElement("iframe");
        own = newId();
        stands();
        const gone = () => before.remove();
        node.addEventListener("load", gone, { once: true });
        setTimeout(gone, GONE_AFTER_MS);
      }
      node.style.cssText = FILLS;
      setAll(host, onHost);
      setAll(node, { ...onFrame, name: framePlaceName(place, own) });
      if (another) {
        src = to;
        node.src = to;
      }
      if (before) {
        // Under the page before it, till it loads: the later of two stands over.
        root.prepend(node);
        untrack(() => made(node, true));
      }
    };
    // Its address is on it before it stands: a frame with none loads a blank page first.
    untrack(follow);
    box.append(host);
    if (handed) {
      moveInto(root, node);
      handed.host.remove();
    }
    untrack(() => made(node, false));
    $effect.pre(follow);
    return () => host.remove();
  };
