/**
 * The page's side of the questions an agent asks on its elements (core
 * element-asks.ts, `artifact_ask`). The pane draws each question over the
 * page, beside a stand-in it holds where the asked element stands; this
 * finds each element by its anchor (as a pin's: page.ts `locate`), tells
 * the pane where it stands as the page scrolls, resizes or is drawn again,
 * puts an option's values on the real element as he moves to it, scrolls
 * the page for the pane, and draws each option's picture: the element
 * wearing it, at its real size.
 *
 * Nothing here answers a question: the pane's own float holds Pick, out of
 * reach of the page's scripts.
 */
import { bringIntoView, scrollersOf } from "@cawco/core/bring-into-view";
import type { AnchorFound, PageAnchor } from "@cawco/core/comments/anchor";
import {
  ASK_MESSAGES,
  type AskedBox,
  type AskedPicture,
  askedAnchor,
  ELEMENT_ASK,
  OPTION_SET,
  type OptionSet,
  ownBlock,
  viewBoxOf,
} from "@cawco/core/element-asks";
import { domToCanvas } from "modern-screenshot";
import { z } from "zod";

/** What the questions need of the page's overlay. */
export interface AsksDeps {
  locate: (anchor: PageAnchor) => AnchorFound<Element> | null;
  post: (type: string, payload: object) => void;
}

/** What one element wears in place of its own: undoes it. */
type Worn = () => void;

/**
 * One question the page follows: its anchor, its element as last found
 * and that element's own block, what the element wears now, and where it
 * stood when it was asked (`near`), for when the page no longer has it.
 */
interface Followed {
  anchor: PageAnchor | null;
  block: Element | null;
  el: Element | null;
  near: PageAnchor[];
  worn: Worn | null;
}

const TRACKED = z.object({
  asks: z.array(
    ELEMENT_ASK.pick({ element: true, near: true }).extend({
      key: z.string(),
    })
  ),
});
const WEAR = z.object({ key: z.string(), set: OPTION_SET.nullable() });
const SCROLL = z.object({ key: z.string(), by: z.number().optional() });
const PICTURE = z.object({ key: z.string(), sets: z.array(OPTION_SET) });

/**
 * The element's whole text set to `text`: where it reads one run of text
 * (a button's label inside its span), that run alone, so what holds it
 * (an icon beside it) stays; else its children replaced by the text.
 * Hands back how to put its own back.
 */
function setText(el: Element, text: string): Worn {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const runs: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.textContent?.trim()) {
      runs.push(node as Text);
    }
  }
  const [only] = runs;
  if (runs.length === 1 && only) {
    const was = only.data;
    only.data = text;
    return () => {
      only.data = was;
    };
  }
  const children = [...el.childNodes];
  el.replaceChildren(text);
  return () => el.replaceChildren(...children);
}

/** The element's attributes set as `attrs` says, null removing one. Hands back how to put its own back. */
function setAttrs(el: Element, attrs: Record<string, string | null>): Worn {
  const was = Object.keys(attrs).map(
    (name) => [name, el.getAttribute(name)] as const
  );
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null) {
      el.removeAttribute(name);
    } else {
      el.setAttribute(name, value);
    }
  }
  return () => {
    for (const [name, value] of was) {
      if (value === null) {
        el.removeAttribute(name);
      } else {
        el.setAttribute(name, value);
      }
    }
  };
}

/** `el` wearing `set`'s values: how to put its own back. */
function wear(el: Element, set: OptionSet): Worn {
  const undo = [
    ...(set.attrs ? [setAttrs(el, set.attrs)] : []),
    ...(set.text === undefined ? [] : [setText(el, set.text)]),
  ];
  return () => {
    for (const one of undo.reverse()) {
      one();
    }
  };
}

/** A copy of `el` beside it, out of the page's flow and off its viewport, so nothing on the page moves or shows it: taken away by its caller. */
function offPage(el: Element): HTMLElement | SVGElement | null {
  const copy = el.cloneNode(true);
  if (!(copy instanceof HTMLElement || copy instanceof SVGElement)) {
    return null;
  }
  copy.removeAttribute("id");
  copy.setAttribute("aria-hidden", "true");
  copy.setAttribute("inert", "");
  Object.assign(copy.style, {
    position: "fixed",
    insetInlineStart: "0",
    insetBlockStart: "0",
    margin: "0",
    translate: "-200vw 0",
    pointerEvents: "none",
  });
  el.after(copy);
  return copy;
}

/**
 * Whether `el` is as wide as what it holds (a badge, a button), not as
 * wide as the room it stands in (a headline across its column): its copy
 * out of the flow, sized by its content alone, is its width.
 */
function sizedByContent(el: Element): boolean {
  const probe = offPage(el);
  const content = probe?.getBoundingClientRect().width;
  probe?.remove();
  return (
    content !== undefined &&
    Math.abs(content - el.getBoundingClientRect().width) < 1
  );
}

/**
 * A picture of `el` wearing `set`, at its real size: a copy of it wearing
 * the set stands beside it off the page ({@link offPage}), as wide as what
 * it holds where the element is, else as wide as the element, and is
 * drawn; then it goes. Null when it can't be drawn.
 */
async function pictureOf(
  el: Element,
  set: OptionSet
): Promise<AskedPicture | null> {
  const hugsContent = sizedByContent(el);
  const style = getComputedStyle(el);
  const copy = offPage(el);
  if (!copy) {
    return null;
  }
  wear(copy, set);
  if (!hugsContent) {
    copy.style.width = style.width;
    copy.style.boxSizing = style.boxSizing;
  }
  try {
    const { width, height } = copy.getBoundingClientRect();
    if (width < 1 || height < 1) {
      return null;
    }
    // Its words on one line on the page stay on one line in the drawing.
    copy.style.whiteSpace = "nowrap";
    const oneLine = copy.getBoundingClientRect().height === height;
    copy.style.removeProperty("white-space");
    // Drawn in an svg, text measures a hair wider than on the page: the
    // copy's root sizes to what it holds, in a drawing a step wider and
    // taller than the element, so no line breaks where the page's doesn't.
    const room = (px: number) => Math.ceil(px) + 2;
    const canvas = await domToCanvas(copy, {
      width: room(width),
      height: room(height),
      scale: Math.min(devicePixelRatio, 2),
      // The library sets these on its copy's root last, over what it copied.
      style: {
        position: "static",
        translate: "none",
        height: "auto",
        blockSize: "auto",
        minHeight: "0",
        ...(hugsContent
          ? { width: "max-content", inlineSize: "max-content" }
          : {}),
        ...(oneLine ? { whiteSpace: "nowrap" } : {}),
      },
    });
    const [, png] = canvas.toDataURL("image/png").split(",");
    return png ? { png, w: room(width), h: room(height) } : null;
  } catch {
    return null;
  } finally {
    copy.remove();
  }
}

/** The page's questions: started once, with the messages from the pane that drive them. */
export function startAsks(deps: AsksDeps) {
  const followed = new Map<string, Followed>();

  /** `key`'s element now: the one last found while it stands in its document, else found again. */
  const elementOf = (key: string): Element | null => {
    const one = followed.get(key);
    if (!one?.anchor) {
      return null;
    }
    if (one.el?.isConnected) {
      return one.el;
    }
    one.worn = null;
    one.el = deps.locate(one.anchor)?.el ?? null;
    one.block = one.el ? ownBlock(one.el) : null;
    return one.el;
  };

  /** Where `key`'s element stood, when the page no longer has it: the first of its places the page still has. */
  const placeOf = (key: string): Element | null => {
    for (const near of followed.get(key)?.near ?? []) {
      const found = deps.locate(near)?.el;
      if (found) {
        return found;
      }
    }
    return null;
  };

  /** Where each question's element stands now, told to the pane. */
  const tell = () => {
    if (followed.size === 0) {
      return;
    }
    const at: Record<string, AskedBox | null> = {};
    for (const [key, one] of followed) {
      if (!one.anchor) {
        continue;
      }
      const el = elementOf(key);
      if (!el) {
        const place = placeOf(key);
        at[key] = place
          ? { ...viewBoxOf(place), gone: true, radius: "0px" }
          : null;
        continue;
      }
      const block = followed.get(key)?.block;
      at[key] = {
        ...viewBoxOf(el),
        ...(block?.isConnected ? { block: viewBoxOf(block) } : {}),
        radius: getComputedStyle(el).borderRadius,
      };
    }
    deps.post(ASK_MESSAGES.at, { at });
  };
  let frame = 0;
  const soon = () => {
    if (!frame && followed.size > 0) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        tell();
      });
    }
  };
  addEventListener("scroll", soon, { capture: true, passive: true });
  addEventListener("resize", soon, { passive: true });
  // The page drew itself again (a rebuild, a list that streamed): each
  // element is found again and told where it stands.
  const drawn = new MutationObserver(soon);
  const sized = new ResizeObserver(soon);

  /** The questions followed are `asks` now: one left out puts its element's own look back. */
  const follow = (asks: z.infer<typeof TRACKED>["asks"]) => {
    const keys = new Set(asks.map((one) => one.key));
    for (const [key, one] of followed) {
      if (!keys.has(key)) {
        one.worn?.();
        followed.delete(key);
      }
    }
    for (const one of asks) {
      if (!followed.has(one.key)) {
        followed.set(one.key, {
          anchor: one.element ? askedAnchor(one.element) : null,
          block: null,
          el: null,
          near: (one.near ?? []).map(askedAnchor),
          worn: null,
        });
      }
    }
  };

  const track = (message: unknown) => {
    const read = TRACKED.safeParse(message);
    if (!read.success) {
      return;
    }
    follow(read.data.asks);
    drawn.disconnect();
    sized.disconnect();
    if (followed.size > 0 && document.body) {
      drawn.observe(document.body, { childList: true, subtree: true });
      for (const key of followed.keys()) {
        const el = elementOf(key);
        if (el) {
          sized.observe(el);
        }
      }
    }
    tell();
  };

  const wearNow = (message: unknown) => {
    const read = WEAR.safeParse(message);
    if (!read.success) {
      return;
    }
    const { key, set } = read.data;
    const el = elementOf(key);
    const one = followed.get(key);
    if (!(el && one)) {
      return;
    }
    one.worn?.();
    one.worn = set ? wear(el, set) : null;
    tell();
  };

  const scroll = (message: unknown) => {
    const read = SCROLL.safeParse(message);
    const el = read.success ? elementOf(read.data.key) : null;
    if (!(read.success && el)) {
      return;
    }
    const { by } = read.data;
    const smooth = matchMedia("(prefers-reduced-motion: no-preference)").matches
      ? "smooth"
      : "instant";
    if (by === undefined) {
      bringIntoView(el, { at: "third", behavior: "instant" });
      return;
    }
    const scroller = scrollersOf(el).find(
      (one) => one.el.scrollHeight > one.el.clientHeight
    );
    scroller?.el.scrollBy({ top: by, behavior: smooth });
  };

  const picture = async (message: unknown) => {
    const read = PICTURE.safeParse(message);
    const el = read.success ? elementOf(read.data.key) : null;
    if (!(read.success && el)) {
      return;
    }
    const pictures: (AskedPicture | null)[] = [];
    for (const set of read.data.sets) {
      pictures.push(await pictureOf(el, set));
    }
    deps.post(ASK_MESSAGES.pictures, { key: read.data.key, pictures });
  };

  return {
    [ASK_MESSAGES.track]: track,
    [ASK_MESSAGES.wear]: wearNow,
    [ASK_MESSAGES.scroll]: scroll,
    [ASK_MESSAGES.picture]: picture,
  };
}
