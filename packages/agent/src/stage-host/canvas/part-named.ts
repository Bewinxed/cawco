/**
 * The one piece of a drawing a read asks for (core stage.ts `PartAsk`),
 * found on the drawing posed: a component by its name (measure.ts
 * `drawnBy`), else an element by its CSS selector, either numbered in the
 * order it stands where several answer; or what stands at a point of the
 * frame's picture.
 */

import type { LayoutBox } from "@cawco/core/layout-guides";
import type { PartAsk, PartStood, PartUse } from "@cawco/core/stage";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import { mappingOf, rectOf } from "@cawco/preview/overlay/frames";
import { derivedName } from "@cawco/providers/derived-name";
import { describe, drawnBy, goesBy, partsNamed, writtenAt } from "./measure";
import { wordsOf } from "./names";

/** A name with the number of the one meant: `LiveDot#2`. An id never starts with a digit, so no selector ends so. */
const NUMBERED = /^(.+)#(\d+)$/u;

/** What a part is looked for in: the drawing and the layers it opened outside it, in the frame its picture is taken of. */
export interface PartRoom {
  drawing: HTMLElement;
  frame: HTMLElement;
  layers: readonly HTMLElement[];
  root: string;
  /** The story, as a refusal names it. */
  story: string;
}

/** A part found: its elements, topmost first, and the component it was named as. */
export interface PartFound {
  component: PartUse | null;
  els: Element[];
}

/** The box round those of `els` that show, in the frame's px; null where none does. */
export function boxRound(
  { frame }: Pick<PartRoom, "frame">,
  els: readonly Element[]
): LayoutBox | null {
  const boxes = els
    .filter((el) => el.checkVisibility({ visibilityProperty: true }))
    .map(rectOf)
    .filter((one) => one.width > 0 && one.height > 0);
  if (boxes.length === 0) {
    return null;
  }
  const at = frame.getBoundingClientRect();
  const zoomed = Number(frame.style.zoom) || 1;
  const x = Math.min(...boxes.map((one) => one.left));
  const y = Math.min(...boxes.map((one) => one.top));
  return {
    x: (x - at.left) / zoomed,
    y: (y - at.top) / zoomed,
    w: (Math.max(...boxes.map((one) => one.right)) - x) / zoomed,
    h: (Math.max(...boxes.map((one) => one.bottom)) - y) / zoomed,
  };
}

/** Every element of the drawing and of each layer it opened, as they stand. */
const everyElement = ({ drawing, layers }: PartRoom): Element[] => [
  ...drawing.querySelectorAll("*"),
  ...layers.flatMap((layer) => [layer, ...layer.querySelectorAll("*")]),
];

const useOf = ({ at, file, name }: PartUse): PartUse => ({ at, file, name });

/** Each use of a component that goes by `name`, in the order they stand: its elements no other of its elements holds. */
function usesNamed(room: PartRoom, name: string): PartFound[] {
  const uses = new Map<object, PartFound>();
  for (const el of everyElement(room)) {
    const one = drawnBy(el, room.root).find((each) => goesBy(each, name));
    if (!one) {
      continue;
    }
    // With no call to tell its uses apart, each topmost element is one.
    const key =
      one.use ??
      [...uses].find(([, use]) => use.els[0]?.contains(el))?.[0] ??
      el;
    const found = uses.get(key) ?? { component: useOf(one), els: [] };
    uses.set(key, found);
    if (!found.els.some((each) => each.contains(el))) {
      found.els.push(el);
    }
  }
  return [...uses.values()];
}

/** Each element `selector` matches, with the component that draws it; null where it is no selector. */
function matching(room: PartRoom, selector: string): PartFound[] | null {
  try {
    return everyElement(room)
      .filter((el) => el.matches(selector))
      .map((el) => elementFound(room, el));
  } catch {
    return null;
  }
}

const elementFound = (room: PartRoom, el: Element): PartFound => {
  const [component] = drawnBy(el, room.root);
  return { component: component ? useOf(component) : null, els: [el] };
};

/** The topmost element painted at `x`, `y` of the frame's picture, whether or not it takes a press; null where nothing of the drawing stands there. */
function standingAt(
  { drawing, frame, layers }: PartRoom,
  { x, y }: { x: number; y: number }
): Element | null {
  const doc = drawing.ownerDocument;
  const at = frame.getBoundingClientRect();
  const zoomed = Number(frame.style.zoom) || 1;
  const map = mappingOf(drawing);
  // A glyph that lets a press through to its button is still what stands there.
  const seen = doc.createElement("style");
  seen.textContent = "* { pointer-events: auto !important; }";
  doc.head.append(seen);
  const hits = doc.elementsFromPoint(
    (at.left + x * zoomed - map.x) / map.sx,
    (at.top + y * zoomed - map.y) / map.sy
  );
  seen.remove();
  return (
    hits.find(
      (el) =>
        el !== drawing && [drawing, ...layers].some((root) => root.contains(el))
    ) ?? null
  );
}

/** A found part as an answer says it; null where none of it shows. */
export function stoodOf(room: PartRoom, found: PartFound): PartStood | null {
  const [el] = found.els;
  const box = boxRound(room, found.els);
  return el && box
    ? {
        box,
        component: found.component,
        el: describe(el),
        source: writtenAt(el, room.root),
        text: derivedName(found.els.map(wordsOf).join(" ")),
      }
    : null;
}

/** The piece `ask` names, or why it names none, or several, each listed as it is named alone. */
export function partNamed(
  room: PartRoom,
  ask: PartAsk
): PartFound | { refused: string } {
  if (typeof ask !== "string") {
    const el = standingAt(room, ask);
    return el
      ? elementFound(room, el)
      : { refused: stageRenderWords.nothingAt(room.story, ask.x, ask.y) };
  }
  const [, before, number] = NUMBERED.exec(ask) ?? [];
  const name = before ?? ask;
  const uses = usesNamed(room, name);
  const seen = (uses.length > 0 ? uses : (matching(room, name) ?? [])).flatMap(
    (found) => {
      const stood = stoodOf(room, found);
      return stood ? [{ found, stood }] : [];
    }
  );
  const [only] = seen;
  const meant =
    number === undefined && seen.length === 1 ? only : seen[Number(number) - 1];
  if (meant) {
    return meant.found;
  }
  return {
    refused: only
      ? stageRenderWords.partInSeveral(
          room.story,
          name,
          seen.map((one) => one.stood)
        )
      : stageRenderWords.noPart(
          room.story,
          name,
          [room.drawing, ...room.layers]
            .flatMap((one) => partsNamed(one, room.root))
            .map((one) => one.name)
        ),
  };
}
