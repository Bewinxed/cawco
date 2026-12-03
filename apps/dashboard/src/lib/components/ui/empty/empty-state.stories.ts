/**
 * The kit's EmptyState (Component Story Format 3, live components) in a
 * frame of its own (empty-state-frame): a panel's empty with its figure,
 * placed by the kit at its pane's top-start, one reading measure wide, the
 * figure centred over that measure and the words on its start edge; the
 * glyph form an empty takes in one section of a larger page; and the one
 * line a strip has room for. Every panel's figure is on the board once
 * per empty (cawco/empty-figures).
 */
import { commonWords } from "@cawco/core/words/common";
import { connectWords } from "@cawco/core/words/connect";
import { decisionsWords } from "@cawco/core/words/decisions";
import { skillsWords } from "@cawco/core/words/skills";
import { IconBolt, IconTaskList } from "#lib/icons.js";
import EmptyStateFrame from "./empty-state-frame.svelte";

export default {
  title: "Kit/Empty state",
  component: EmptyStateFrame,
  args: {
    icon: IconBolt,
    title: "No skills yet",
    line: skillsWords.noSkills,
    act: skillsWords.fetchSkill,
  },
};

/** A pane with no machine joined: the figure over the words, at the pane's top-start. */
export const InAPane = {
  args: {
    icon: undefined,
    scene: "machines",
    title: commonWords.noMachines,
    line: connectWords.noMachinesLine,
    act: connectWords.addMachine,
  },
};

/** A pane whose why is one short line: the figure stands where it stood, over the same measure. */
export const InAPaneShortLine = {
  args: {
    icon: undefined,
    scene: "decisions",
    title: decisionsWords.empty,
    line: decisionsWords.emptySession,
    act: decisionsWords.newSession,
  },
};

/** An empty group in one section of a page, with the way to fill it. */
export const InASection = {};

/** An empty strip, said in one line. */
export const InAList = {
  args: {
    icon: IconTaskList,
    title: "No tasks in review",
    line: undefined,
    act: undefined,
    inline: true,
  },
};
