/**
 * A project's panel empties, each with its figure and its surface's own
 * words (Component Story Format 3, live components): the kit's EmptyState
 * in a pane of its own (EmptyFigureFrame), Caw beside the figure where he
 * has a part.
 */
import { decisionsWords } from "@cawco/core/words/decisions";
import { setupWords } from "@cawco/core/words/onboarding";
import { routinesWords } from "@cawco/core/words/routines";
import EmptyFigureFrame from "./fixtures/EmptyFigureFrame.svelte";

export default {
  title: "Kit/Empty state figures/A project",
  component: EmptyFigureFrame,
  args: {
    scene: "board",
    title: "Nothing on the board yet",
    line: "Tell Caw what to do: the tasks Caw files move through Backlog, In progress, Review and Done.",
    act: "Draft the launch checklist",
  },
};

/** The board with every column empty, its New task the act; Caw beside it. */
export const Board = {};

/** The board before its stages are cut. */
export const NotSetUp = {
  args: {
    scene: "setup",
    title: setupWords.notSetUp,
    line: setupWords.notSetUpLine,
    act: setupWords.askSetup,
  },
};

/** The board's tasks the hub couldn't send. */
export const TasksUnread = {
  args: {
    scene: "board-unread",
    title: "Tasks are not available",
    line: "The tasks for Launch couldn't be read. Nothing was changed.",
    act: undefined,
    way: "retry",
  },
};

/** No decision page yet; Caw beside it. */
export const Decisions = {
  args: {
    scene: "decisions",
    title: decisionsWords.empty,
    line: decisionsWords.emptyCaw,
    act: "Ask which pricing tier to launch with",
  },
};

/** The decisions list the hub couldn't send. */
export const DecisionsUnread = {
  args: {
    scene: "decisions-unread",
    title: decisionsWords.unavailable,
    line: decisionsWords.unavailableLine("Launch", "the hub timed out (504)."),
    act: undefined,
    way: "retry",
  },
};

/** A decision page that didn't open. */
export const DecisionPageFailed = {
  args: {
    scene: "decision-page-failed",
    title: "Pricing tiers didn't open",
    line: "The hub couldn't read the page (502). Nothing was changed.",
    act: undefined,
    way: "retry",
  },
};

/** No routine yet; Caw beside it. */
export const Routines = {
  args: {
    scene: "routines",
    title: routinesWords.empty,
    line: routinesWords.emptyCaw("Launch"),
    act: routinesWords.createRoutine,
  },
};

/** The routines the hub couldn't send. */
export const RoutinesUnread = {
  args: {
    scene: "routines-unread",
    title: routinesWords.unavailable,
    line: routinesWords.unavailableLine("Launch", "the hub timed out (504)."),
    act: undefined,
    way: "retry",
  },
};

/** No event source connected. */
export const Sources = {
  args: {
    scene: "sources",
    title: routinesWords.noSourcesTitle,
    line: routinesWords.noSourcesLine,
    act: routinesWords.connectSource,
  },
};

/** A view that didn't open. */
export const ViewFailed = {
  args: {
    scene: "view-failed",
    title: "This view didn't open",
    line: "The project has no view called release-train.",
    act: "Ask Caw for this view",
    way: "act",
  },
};

/** The board's review column empty: the figure its strip stands for. */
export const Review = {
  args: {
    scene: "review",
    title: "No tasks in review",
    line: "Tasks land here once their checks pass.",
    act: undefined,
  },
};
