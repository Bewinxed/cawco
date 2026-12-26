/**
 * What runs inside a design graph's page as its stories are drawn one after
 * another in one document (stage-steady.ts), each read as a person sees it.
 * Handed to Playwright as page.ts's are: a function closes over nothing but
 * its arguments and the page's globals.
 */
import type { StageReach, StageReached } from "@cawco/core/stage-graph";

declare global {
  interface Window {
    /** What came of the state a walk last asked its page for ({@link reachNow}). */
    __cawcoReached?: { failed: string | null } | undefined;
  }
}

/** Run before a page's own scripts: its `Date` begins at `at`, as every page of a walk's does, so a time a story says ("4 min ago") is the same in each. It only runs on: a story may date what it says, and its app keep the newest. */
export function walkClock(at: number): void {
  const opened = performance.now();
  const now = () => at + Math.round(performance.now() - opened);
  window.Date = class extends Date {
    constructor(...given: unknown[]) {
      super(...((given.length > 0 ? given : [now()]) as [number]));
    }
    static override now(): number {
      return now();
    }
  } as DateConstructor;
}

/** Settles once the page's script, whose load it names `name` (core stage-graph.ts `LISTENING`), hears what it is asked. */
export const listensNow = (name: string): Promise<unknown> =>
  Promise.resolve(Reflect.get(window, name)).then(() => null);

/** The page asked to stand at a state (`reach`), as its panel asks it; what comes of it is read by {@link reachedNow}. */
export function reachNow({
  answered,
  asked,
  reach,
}: {
  answered: string;
  asked: string;
  reach: StageReach;
}): void {
  window.__cawcoReached = undefined;
  const hear = (event: Event) => {
    const { detail } = event as CustomEvent<StageReached>;
    if (detail.ask === reach.ask) {
      removeEventListener(answered, hear);
      window.__cawcoReached = { failed: detail.failed?.message ?? null };
    }
  };
  addEventListener(answered, hear);
  dispatchEvent(new CustomEvent(asked, { detail: reach }));
}

/** What kept the page from the state it was last asked for, null where it stands; undefined until it is known. */
export const reachedNow = (): string | null | undefined =>
  window.__cawcoReached?.failed;

/**
 * The document a story is drawn in as a person sees it: each element that paints, by its place
 * among those seen, with its words, box, colours and weight. Its motions
 * stand at their end, a loop at its start. Nothing a person can't see is in
 * it: an id, a class, an attribute.
 */
export function seenNow(): Record<string, string> {
  const loops: Animation[] = [];
  for (const one of document.getAnimations()) {
    try {
      if (
        one.effect?.getComputedTiming().endTime === Number.POSITIVE_INFINITY
      ) {
        one.pause();
        // Where its round begins: a loop kept in step with others by its delay is else read wherever the clock has it.
        one.currentTime = one.effect.getTiming().delay ?? 0;
        loops.push(one);
      } else {
        one.finish();
      }
    } catch {
      // One with no effect, or no end to go to, moves nothing.
    }
  }
  const at = document.getElementById("cawco-frame")?.getBoundingClientRect();
  const seen: Record<string, string> = {};
  const unseen = ["LINK", "META", "SCRIPT", "STYLE", "TEMPLATE", "TITLE"];
  /** The words a stylesheet writes at the start or the end of `el`. */
  const said = (el: Element, part: string): string => {
    const { content } = getComputedStyle(el, part);
    return ["none", "normal", '""'].includes(content) ? "" : content;
  };
  /** What tells a canvas's picture from another: its PNG's size and its end, where its checksums stand. One that shows another origin's can't be read. */
  const pictureOf = (canvas: HTMLCanvasElement): string => {
    try {
      const url = canvas.toDataURL();
      return `${url.length} ${url.slice(-48)}`;
    } catch {
      return "";
    }
  };
  const drawnBy = (el: Element, style: CSSStyleDeclaration): string | null => {
    const words = [...el.childNodes]
      .flatMap((node) =>
        node.nodeType === Node.TEXT_NODE ? [node.textContent?.trim()] : []
      )
      .filter(Boolean)
      .join("|");
    let shown = [
      words,
      ...["::before", "::after"].map((part) => said(el, part)),
    ]
      .filter(Boolean)
      .join("|");
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      shown += `=${el.value}${"checked" in el && el.checked ? "✓" : ""}`;
    } else if (el instanceof HTMLImageElement) {
      shown += `=${el.currentSrc}`;
    } else if (el instanceof HTMLCanvasElement) {
      shown += `=${pictureOf(el)}`;
    } else if (el instanceof SVGElement) {
      shown += `=${el.getAttribute("d") ?? ""}`;
    }
    const paints =
      shown ||
      style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
      style.backgroundImage !== "none" ||
      style.boxShadow !== "none" ||
      style.borderTopWidth !== "0px" ||
      style.borderBottomWidth !== "0px" ||
      el instanceof HTMLIFrameElement;
    return paints ? shown : null;
  };
  const read = (el: Element, place: string, through: number): void => {
    const style = getComputedStyle(el);
    const opacity = through * Number(style.opacity);
    if (style.display === "none" || opacity === 0) {
      return;
    }
    const box = el.getBoundingClientRect();
    if (style.visibility === "visible" && box.width > 0 && box.height > 0) {
      const shown = drawnBy(el, style);
      if (shown !== null) {
        seen[place] = [
          `<${el.tagName.toLowerCase()}> ${shown}`,
          `${Math.round(box.x - (at?.x ?? 0))},${Math.round(box.y - (at?.y ?? 0))}`,
          `${Math.round(box.width)}x${Math.round(box.height)}`,
          style.color,
          style.backgroundColor,
          style.borderTopColor,
          style.fontWeight,
          opacity.toFixed(2),
        ].join(" · ");
      }
    }
    let nth = 0;
    for (const child of [...(el.shadowRoot?.children ?? []), ...el.children]) {
      if (!unseen.includes(child.tagName.toUpperCase())) {
        read(child, `${place}/${nth}`, opacity);
        nth += 1;
      }
    }
  };
  read(document.body, "", 1);
  for (const one of loops) {
    one.play();
  }
  return seen;
}
