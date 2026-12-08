/**
 * The stories the page shows, by key, each from its own states file with
 * its own mocks, and the width its Preview names.
 */
import { slotOf } from "../cards/slot-name";
import { storyOf } from "./story";
export const KNOWN = {
  desk: {
    artifact: "sidebar",
    load: () => import("$lib/cawco/Sidebar.stories"),
    story: "Desk",
    label: "The rail on a desk",
    width: 468,
  },
  sheet: {
    artifact: "sidebar",
    load: () => import("$lib/cawco/Sidebar.stories"),
    story: "PhoneSheet",
    label: "The sheet on a phone",
    width: 390,
  },
  chip: {
    artifact: "chips",
    load: () => import("$lib/cawco/ReferenceChips.stories"),
    story: "SessionShortTitle",
    label: "A short title",
  },
  "chip-long": {
    artifact: "chips",
    load: () => import("$lib/cawco/ReferenceChips.stories"),
    story: "SessionLongTitle",
    label: "A long title",
  },
  "chip-tasks": {
    artifact: "chips",
    load: () => import("$lib/cawco/ReferenceChips.stories"),
    story: "TasksInThreeStages",
    label: "Three tasks",
  },
};
export const isKey = (key) => Object.hasOwn(KNOWN, key);
/** `key`'s story, ready to mount, its states file loaded. */
export async function storyFor(key) {
  const known = KNOWN[key];
  const story = storyOf(await known.load(), known.story);
  if (!story) {
    throw new Error(`${known.artifact} has no story ${known.story}`);
  }
  return story;
}
/** OpenUI Lang's string literal. */
const lit = (text) => JSON.stringify(text);
/**
 * A decision page of `cards`: its program, and each option's story under
 * its slot's name (two options of one story each get a slot of their own).
 */
export function pageOf(cards) {
  const shown = [];
  const lines = [];
  const names = cards.map((card, place) => {
    const name = `card${place}`;
    const options = card.keys.map((key, at) => {
      const known = KNOWN[key];
      const artifact = `${known.artifact}-${shown.length}`;
      shown.push({
        key,
        slot: slotOf(artifact, known.story),
        width: known.width,
      });
      const width = known.width === undefined ? "" : `, ${known.width}`;
      const option = `${name}o${at}`;
      lines.push(
        `${option} = Option(${lit(`o${at}`)}, ${lit(known.label)}, ${lit(`${known.story}, live from its states file.`)}, ${at === 0}, [Preview(${lit(artifact)}, null, [${lit(known.story)}]${width})])`
      );
      return option;
    });
    lines.push(
      `${name} = Decision(${lit(name)}, ${lit(card.question)}, [${options.join(", ")}], "The first is today's.", [], [], false, null, "look")`
    );
    return name;
  });
  return {
    program: [
      `root = Decisions("One page", [${names.join(", ")}])`,
      ...lines,
    ].join("\n"),
    shown,
  };
}
