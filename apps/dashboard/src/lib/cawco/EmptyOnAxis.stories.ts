/**
 * The board's empty states, in the project page's pane inset
 * (ProjectPaneFrame), each placed as the kit places every panel's empty
 * (ui/empty): at the pane's top-start, one reading measure wide, its
 * figure (Caw beside it where he can start) centred over that measure,
 * the title, the line and the suggestions or the button on its start edge.
 */
import type { ProjectSuggestion } from "@cawco/core/project-suggestions";
import { inProjectPane } from "#lib/cawco/project/fixtures/pane-frame.js";
import EmptyOnAxis from "./empty-on-axis-frame.svelte";

const suggestions: ProjectSuggestion[] = [
  {
    glyph: "stages",
    text: "Set up the stages this project moves through",
    place: "board",
    reason: null,
  },
  {
    glyph: "tasks",
    text: "Turn the open issues into tasks",
    place: "board",
    reason: null,
  },
  {
    glyph: "routine",
    text: "Check the build every morning",
    place: "board",
    reason: null,
  },
  {
    glyph: "search",
    text: "Find what changed since last week",
    place: "board",
    reason: null,
  },
];

export default {
  title: "Empty/On the axis",
  component: EmptyOnAxis,
  args: { look: "setup", suggestions },
  // The board it stands in, at a desk's width; the canvas's widths draw it on a phone.
  decorators: [inProjectPane],
  parameters: { viewport: 1440 },
};

/** The project isn't set up yet, so Caw offers to set it up. */
export const NotSetUp = { args: { look: "setup" } };

/** An empty board: Caw over four things to start him on. */
export const Suggestions = { args: { look: "suggestions" } };

/** Not set up, and Caw can't start it: nothing to press. */
export const NoAction = { args: { look: "none" } };
