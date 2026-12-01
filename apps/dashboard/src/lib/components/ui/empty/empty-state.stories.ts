/**
 * The kit's EmptyState (Component Story Format 3, live components) in a
 * frame of its own (empty-state-frame): the glyph form an empty takes in
 * one section of a larger page, and the one line a strip has room for. A
 * panel's empty, with its figure, is on the board once per empty
 * (cawco/empty-figures).
 */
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
