/**
 * Project Kestrel, a deal team's project whose work lives in its folder:
 * the page as it ships inside the app's shell, its one rail on Kestrel's
 * files and Home the open view (knowledge-project-live.svelte), fed the
 * project's tasks, asks, pages and folder (kestrel.fixtures.ts) through the
 * hub's own client (kestrel-hub.ts). The person reads what needs them,
 * answers the market pages' question in place, and opens deliverables
 * beside Home.
 */

import { DECK, LBO, MEMO, REDLINE } from "./kestrel.fixtures";
import { seedKestrel } from "./kestrel-seed";
import KnowledgeProjectLive from "./knowledge-project-live.svelte";

export default {
  title: "Project/Knowledge work",
  component: KnowledgeProjectLive,
  args: {
    opened: null,
    openedTask: null,
    reviewShown: false,
    filesShown: false,
  },
  parameters: { viewport: "desk" },
  beforeEach: seedKestrel,
};

/** Back at Kestrel with the IC memo open beside Home: one pick waits, the model is being checked. */
export const MemoOpen = { args: { opened: MEMO } };

/** The LBO open beside Home in the file card, its formula bar editable. */
export const WorkbookOpen = { args: { opened: LBO } };

/** The Trask MSA redline open beside Home, its review pane hung down the card: its tracked changes, and its comment a tab away. */
export const RedlineOpen = { args: { opened: REDLINE, reviewShown: true } };

/** The market pages open beside Home, one slide at a time. */
export const DeckOpen = { args: { opened: DECK } };

/** Kestrel’s Home on its own, nothing open beside it: two columns on a desk. */
export const HomeAlone = {};

/** The QoE tie-out’s task open beside Home, opened by its name. */
export const TaskOpen = { args: { openedTask: "tsk-9" } };

/** Kestrel on a phone: Home the one scroller, the views bar at its foot. */
export const PhoneHome = { parameters: { viewport: "phone" } };

/** On a phone, Kestrel’s files in the rail’s sheet, opened from the views bar. */
export const PhoneFiles = {
  args: { filesShown: true },
  parameters: { viewport: "phone" },
};
