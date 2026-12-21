/**
 * The update toast (Component Story Format 3): what an open page offers once
 * the dashboard serves a newer build, with that release's notes.
 */
import UpdateToastFrame from "./update-toast-frame.svelte";

export default {
  title: "Updates/Update toast",
  component: UpdateToastFrame,
};

/** A new build is ready, and here is what changed in it. */
export const Notes = {
  args: {
    version: "nightly 9687",
    notes:
      "- Selection highlights fit their segments again, and popovers like the comment list keep their padding. Since 9679 the animation helper had left some finished animations' sizes and paddings stuck on elements for good.\n- A newly released Claude model shows up in model pickers the day it's released. The shipped delegate types and templates run Opus 5.6 and Sonnet 5.6.\n",
  },
};

/** A big release: the notes scroll and the buttons stay in reach. */
export const LongNotes = {
  args: {
    version: "nightly 9702",
    notes:
      "### New\n- A project's Caw can add a folder you already have.\n- Sessions can start clean, with no instruction files, memory, skills or hooks.\n- Pin a conversation to the top of its project.\n### Improved\n- Switching between 29 open tabs takes a third of the time it did.\n- Find opens over the conversation without moving it.\n- Release notes stand in the update popup again.\n### Fixed\n- The iPhone app's status bar follows the scheme on screen.\n- A preview waiting on you stays up.\n- Popups stand in the corner when nothing is under them.\n",
  },
};

/** A new build is ready, and its release isn't known. */
export const NoRelease = { args: {} };
