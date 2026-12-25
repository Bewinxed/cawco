/**
 * Kinds of choice, hung from Decision rules' head, on his real fleet: the five
 * built-ins, Design reviewer and Release checker, the six built-in kinds and
 * two he added. Every write stays on the page. Light and dark are the
 * canvas's.
 */
import { decidesWords } from "@cawco/core/words/decides";
import KindsFixture from "./preview/KindsFixture.svelte";

export default {
  title: "Decision rules/Kinds of choice",
  component: KindsFixture,
};

/** Every kind and the member that decides it across the fleet, two he added wearing the pen. */
export const List = {
  parameters: { viewport: 1440 },
};

/** The fleet's own page, Kinds of choice open from its head. */
export const FleetPage = {
  args: { project: null },
  parameters: { viewport: 1440 },
};

/** Add a kind, its first step: the name. */
export const AddingName = {
  args: { adding: { reached: 0 } },
  parameters: { viewport: 1440 },
};

/** Add a kind, its second step: the name folded with Change, what agents read open. */
export const AddingExamples = {
  args: { adding: { reached: 1, name: "Release notes" } },
  parameters: { viewport: 1440 },
};

/** Add a kind, its last step: who decides it, and Add kind in Continue's place. */
export const AddingWho = {
  args: {
    adding: {
      reached: 2,
      name: "Release notes",
      example: "what a changelog line says, which changes make the notes",
      to: "advisor",
    },
  },
  parameters: { viewport: 1440 },
};

/** Add a kind with no name: its words under the field. */
export const NameMissing = {
  args: { adding: { reached: 0, tried: true } },
  parameters: { viewport: 1440 },
};

/** Data and migrations being renamed: its two fields open in place, with Done. */
export const Renaming = {
  args: { renaming: { kind: "data-and-migrations" } },
  parameters: { viewport: 1440 },
};

/** The hub refused a rename: its words under the row, with Try again. */
export const Refused = {
  args: {
    renaming: {
      kind: "data-and-migrations",
      name: "Data, schema and migrations",
    },
    refused: decidesWords.unknownKind("data-and-migrations"),
  },
  parameters: { viewport: 1440 },
};

/** The kinds didn't load: the hub's words and Retry. */
export const FailedToLoad = {
  args: { failed: true },
  parameters: { viewport: 1440 },
};

/** A kind half added and closed: the button says so, one press brings it back. */
export const ClosedWithDraft = {
  args: { open: false, adding: { reached: 1, name: "Release notes" } },
  parameters: { viewport: 1440 },
};
