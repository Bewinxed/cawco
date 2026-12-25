/**
 * Which story a design's state is drawn by, and at what width, in a pane
 * so many px across: one rule for every view that opens a design in a pane,
 * its live page and its build alike. It knows the design's stories and the
 * pane's width alone.
 *
 * - In a pane wider than a phone's, the state's own story at the width it is
 *   written for (its `parameters.viewport`), else at the pane's.
 * - In a phone's pane, the story written for a phone where the state has one,
 *   else its own, at the pane's width: what the product shows on the phone
 *   he holds, at full size.
 * - A drawing that keeps a wide layout in a phone's pane, at the width it
 *   keeps, scaled to its subject; and so a story that says it stands at its
 *   own width alone (core `Form.only`), whose subject the phone never shows.
 */
import { FORMS } from "@cawco/core/stage";
import { type NamedStory, PHONE_PANE, twinOf } from "@cawco/core/stage-graph";

/** A state as the choice reads it. */
export interface StateForms {
  /** Its own story stands at its width alone. */
  only?: boolean;
  /** Its own story. */
  story: string;
  /** The width that story is written for, px; null where it names none. */
  width: number | null;
  /** The stories that draw it at other widths. */
  widths: readonly { story: string; width: number }[];
}

/** How a state is drawn in a pane. */
interface StateDrawn {
  /** Scaled to its subject, for it keeps a layout wider than the pane. */
  fit: boolean;
  story: string;
  /** The width it is laid out at, px; null: the pane's own. */
  width: number | null;
}

/** How `state` is drawn in a pane `across` px wide; `keeps`, the width its drawing was found to keep there (core `StageLaid.keeps`), null until one is. */
export function stateDrawn(
  state: StateForms,
  across: number,
  keeps: number | null = null
): StateDrawn {
  if (across >= PHONE_PANE) {
    return { fit: false, story: state.story, width: state.width };
  }
  const phone = state.widths.find((one) => one.width < PHONE_PANE);
  if (!phone && state.only && state.width !== null && state.width > across) {
    return { fit: true, story: state.story, width: state.width };
  }
  return {
    fit: keeps !== null,
    story: phone?.story ?? state.story,
    width: keeps === null ? null : (state.width ?? Math.round(keeps)),
  };
}

/** The story `story` is a state's other drawing of, among its file's `stories`: the one the design groups it under (`group`, by export), else, for a phone twin, its state's; null for a state's own. */
export const heldUnder = (
  story: string,
  stories: readonly NamedStory[],
  group: Readonly<Record<string, string>>
): string | null => {
  const held = group[story];
  if (held && stories.some((one) => one.name === held)) {
    return held;
  }
  const named = stories.find((one) => one.name === story);
  return (named && twinOf(named, stories)?.name) || null;
};

/** The width `story` draws state `of` at, px: the one it is written for, a phone's for a phone twin that names none; null where neither says. */
export const widthUnder = (
  story: NamedStory,
  of: string,
  own: number | null,
  stories: readonly NamedStory[]
): number | null =>
  own ?? (twinOf(story, stories)?.name === of ? FORMS.phone : null);

/** State `story` of a file as its names and widths alone say it (a build's): `widths` by story, `group` the design's own. */
export function stateForms(
  story: string,
  names: readonly string[],
  widths: Readonly<Record<string, number | null>>,
  group: Readonly<Record<string, string>>
): StateForms {
  const stories = names.map((name) => ({ display: null, name }));
  return {
    story,
    width: widths[story] ?? null,
    widths: stories.flatMap((one) => {
      const width =
        heldUnder(one.name, stories, group) === story
          ? widthUnder(one, story, widths[one.name] ?? null, stories)
          : null;
      return width === null ? [] : [{ story: one.name, width }];
    }),
  };
}
