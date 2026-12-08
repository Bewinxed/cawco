/**
 * The stories the page shows, by key, each from its own states file with
 * its own mocks: the width its Preview names, and the words its option
 * says on the decision page.
 */
import { slotOf } from "../cards/slot-name";
import { storyOf } from "./story";
export const KNOWN = {
  desk: {
    artifact: "sidebar",
    load: () => import("$lib/cawco/Sidebar.stories"),
    story: "Desk",
    label: "Open beside the page",
    line: "Every project and session stays one press away.",
    cost: "The rail takes 228px of the page's width.",
    builds: "Nothing: today's sidebar.",
    width: 468,
  },
  away: {
    artifact: "sidebar",
    load: () => import("$lib/cawco/Sidebar.stories"),
    story: "PutAway",
    label: "Put away",
    line: "The conversation takes the whole width, its tabs in the top bar.",
    cost: "Another session is a press on the toggle away.",
    builds: "Nothing: the rail's own Hide sidebar.",
    width: 468,
  },
  sheet: {
    artifact: "sidebar",
    load: () => import("$lib/cawco/Sidebar.stories"),
    story: "PhoneSheet",
    label: "The sheet on a phone",
    line: "The sidebar slides in over the page.",
    width: 390,
  },
  chip: {
    artifact: "chips",
    load: () => import("$lib/cawco/ReferenceChips.stories"),
    story: "SessionShortTitle",
    label: "A short title",
    line: "A session in a sentence.",
  },
  "chip-long": {
    artifact: "chips",
    load: () => import("$lib/cawco/ReferenceChips.stories"),
    story: "SessionLongTitle",
    label: "A long title",
    line: "A title that runs past the line.",
  },
  "chip-tasks": {
    artifact: "chips",
    load: () => import("$lib/cawco/ReferenceChips.stories"),
    story: "TasksInThreeStages",
    label: "Three tasks",
    line: "Three tasks, each at its stage.",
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
 * A decision page titled `title`, of `cards` (each `{ question, why, keys }`):
 * its program, and each option's story under its slot's name (two options
 * of one story each get a slot of their own). The first option of a card is
 * its recommendation.
 */
export function pageOf(title, cards) {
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
      const words = (text) => (text === undefined ? "null" : lit(text));
      lines.push(
        `${option} = Option(${lit(`o${at}`)}, ${lit(known.label)}, ${words(known.line)}, ${at === 0}, [Preview(${lit(artifact)}, null, [${lit(known.story)}]${width})], ${words(known.cost)}, false, ${words(known.builds)})`
      );
      return option;
    });
    lines.push(
      `${name} = Decision(${lit(name)}, ${lit(card.question)}, [${options.join(", ")}], ${lit(card.why)}, [], [], false, null, "look")`
    );
    return name;
  });
  return {
    program: [
      `root = Decisions(${lit(title)}, [${names.join(", ")}])`,
      ...lines,
    ].join("\n"),
    shown,
  };
}
